// 사진 몇 장에서 공간을 배운다. 한 걸음은 광선 고르기 → 앞으로 → 빛 쌓기 → 거꾸로 → 기울기 모으기 → 고치기.
struct Set {
  seed: u32, rays: u32, steps: u32, photos: u32,  // 광선의 수, 광선마다 재는 곳의 수, 쓰는 사진의 수
  model: u32, bands: u32, sees: u32, turn: u32,   // 0 신경망만 1 격자를 곁들임, 물결의 겹수, 방향을 보는가, 몇째 걸음
  rate: vec4f,                                    // 배우는 빠르기 (신경망, 격자), 쓰지 않음, 단면의 높이
  eye: vec4f, f: vec4f, r: vec4f, up: vec4f,      // 보여 줄 카메라. eye.w 는 시야, f.w 는 무엇을 그리는가
  mark: vec4f,                                    // 살펴볼 광선의 자리 (0~1)
}
@group(0) @binding(0) var<uniform> ask: Set;
@group(0) @binding(1) var<storage, read_write> weights: array<mat4x4f>;
@group(0) @binding(2) var<storage, read_write> grads: array<mat4x4f>;
@group(0) @binding(3) var<storage, read_write> moments: array<mat4x4f>;
@group(0) @binding(4) var<storage, read_write> acts: array<vec4f>;     // 층마다의 값
@group(0) @binding(5) var<storage, read_write> deltas: array<vec4f>;   // 층마다의 책임
@group(0) @binding(6) var<storage, read_write> outs: array<vec4f>;     // 재는 곳마다 빽빽함과 색, 나중에는 그 책임
@group(0) @binding(7) var<storage, read_write> photos: array<u32>;
@group(0) @binding(8) var<storage, read_write> grid: array<vec4f>;
@group(0) @binding(9) var<storage, read_write> gridGrad: array<atomic<i32>>;
@group(0) @binding(10) var<storage, read_write> gridMoment: array<vec4f>;
@group(0) @binding(11) var<storage, read_write> image: array<vec4f>;
@group(0) @binding(12) var<storage, read_write> score: array<atomic<u32>>;

const SIDE = 96u;           // 사진의 가로세로
const VIEW = 144u;          // 보여 줄 그림의 가로세로
const TAN = 0.33;
const FOG = 20.0;

// ---- 신경망: 수 4 개씩 묶어 4×4 행렬로 셈한다 ----
// 층   들어오는 묶음  나가는 묶음
// 0    10 자리        16
// 1    16             16
// 2    16              1  → 빽빽함
// 3    17 (방향까지)   8
// 4     8              1  → 색
const INS = array(10u, 16u, 16u, 17u, 8u);
const OUTS = array(16u, 16u, 1u, 8u, 1u);
const BASE = array(0u, 160u, 416u, 432u, 568u); // 가중치가 시작하는 자리. 모두 576 묶음 = 9,216 개
const ACT = array(0u, 10u, 26u, 26u, 43u);      // 들어오는 값이 적힌 자리
const DEL = array(0u, 16u, 0u, 32u, 0u);        // 나가는 쪽의 책임이 적힌 자리
const TOTAL = 576u;
var<private> v0: array<vec4f, 10>;
var<private> v1: array<vec4f, 16>;
var<private> v2: array<vec4f, 17>;
var<private> v3: array<vec4f, 8>;

const LEVELS = array(16u, 32u, 64u);
const START = array(0u, 4096u, 36864u);
fn node(level: u32, c: vec3u) -> u32 { let n = LEVELS[level]; return START[level] + c.x + n * (c.y + n * c.z); }

/// 자리를 신경망에 넣을 값으로 바꾼다
fn encode(p: vec3f) {
  for (var i = 0; i < 10; i++) { v0[i] = vec4f(0); }
  v0[0] = vec4f(p, 1);
  if (ask.model == 0) { // 사인과 코사인을 점점 촘촘하게
    for (var b = 0u; b < ask.bands; b++) {
      let w = p * 3.14159265 * f32(1u << b);
      let s = sin(w);
      let c = cos(w);
      let at = 4 + b * 6;
      for (var k = 0u; k < 3; k++) {
        v0[(at + k) / 4][(at + k) % 4] = s[k];
        v0[(at + 3 + k) / 4][(at + 3 + k) % 4] = c[k];
      }
    }
    return;
  }
  for (var l = 0u; l < 3; l++) { // 성긴 격자부터 촘촘한 격자까지, 여덟 귀퉁이를 섞어 읽는다
    let q = clamp(p * 0.5 + 0.5, vec3f(0), vec3f(0.9999)) * f32(LEVELS[l] - 1);
    let c = vec3u(q);
    let t = fract(q);
    var sum = vec4f(0);
    for (var k = 0u; k < 8; k++) {
      let o = vec3u(k & 1, (k >> 1) & 1, k >> 2);
      let w = mix(1 - t, t, vec3f(o));
      sum += grid[node(l, c + o)] * w.x * w.y * w.z;
    }
    v0[1 + l] = sum;
  }
}
/// 빽빽함. 방향은 보지 않는다
fn thickness(p: vec3f) -> f32 {
  encode(p);
  for (var i = 0u; i < 16; i++) {
    var s = vec4f(0);
    for (var j = 0u; j < 10; j++) { s += weights[i * 10 + j] * v0[j]; }
    v1[i] = max(s, vec4f(0));
  }
  v1[15].w = 1; // 늘 1 인 칸이 하나 있으면 더하는 값(편향)을 따로 둘 필요가 없다
  var o = 0.0;
  for (var i = 0u; i < 16; i++) {
    var s = vec4f(0);
    for (var j = 0u; j < 16; j++) { s += weights[160 + i * 16 + j] * v1[j]; }
    v2[i] = max(s, vec4f(0));
  }
  v2[15].w = 1;
  for (var j = 0u; j < 16; j++) { o += (weights[416 + j] * v2[j]).x; }
  return o;
}
/// 색. 여기서만 보는 방향을 함께 넣는다
fn tint(d: vec3f) -> vec3f {
  v2[16] = vec4f(d * f32(ask.sees), 1);
  for (var i = 0u; i < 8; i++) {
    var s = vec4f(0);
    for (var j = 0u; j < 17; j++) { s += weights[432 + i * 17 + j] * v2[j]; }
    v3[i] = max(s, vec4f(0));
  }
  v3[7].w = 1;
  var o = vec4f(0);
  for (var j = 0u; j < 8; j++) { o += weights[568 + j] * v3[j]; }
  return o.yzw;
}
fn softplus(x: f32) -> f32 { return select(log(1 + exp(x)), x, x > 20); }
fn sigmoid(x: vec3f) -> vec3f { return 1 / (1 + exp(-x)); }

// ---- 광선 ----
fn hash(a: u32) -> u32 { let s = a * 747796405u + 2891336453u; let w = ((s >> ((s >> 28) + 4)) ^ s) * 277803737u; return (w >> 22) ^ w; }
fn unit(a: u32) -> f32 { return f32(hash(a) >> 8) / 16777216; }
/// 사진을 찍은 자리. 반구에 고르게
fn station(k: u32) -> vec3f {
  let y = 0.12 + 0.8 * fract(f32(k) * 0.618034 + 0.3);
  let a = f32(k) * 2.39996;
  return vec3f(cos(a) * sqrt(1 - y * y), y, sin(a) * sqrt(1 - y * y)) * 3.4;
}
fn shoot(eye: vec3f, uv: vec2f) -> Ray {
  let f = normalize(vec3f(0, -0.1, 0) - eye);
  let r = normalize(cross(f, vec3f(0, 1, 0)));
  return clip(eye, normalize(f + ((uv.x * 2 - 1) * r + (1 - uv.y * 2) * cross(r, f)) * TAN));
}
struct Pick { ray: Ray, at: u32 }
fn pick(i: u32) -> Pick { // i 번째 광선: 아무 사진의 아무 픽셀
  let k = hash(i * 3 + ask.seed) % ask.photos;
  let q = vec2u(hash(i * 3 + 1 + ask.seed), hash(i * 3 + 2 + ask.seed)) % SIDE;
  return Pick(shoot(station(k), (vec2f(q) + 0.5) / f32(SIDE)), (k * SIDE + q.y) * SIDE + q.x);
}
fn depthOf(ray: Ray, i: u32, s: u32) -> f32 { // 고른 간격 안에서 조금씩 흔든다
  return mix(ray.near, ray.far, (f32(s) + unit(i * 4099 + s * 17 + ask.seed * 3)) / f32(ask.steps));
}

// ---- 1. 앞으로 ----
fn slot(k: u32, i: u32) -> u32 { return k * ask.rays * ask.steps + i; }
@compute @workgroup_size(64) fn forward(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= ask.rays * ask.steps) { return; }
  let ray = pick(i / ask.steps).ray;
  let raw = thickness(ray.o + ray.d * depthOf(ray, i / ask.steps, i % ask.steps));
  outs[i] = vec4f(raw, tint(ray.d));
  for (var k = 0u; k < 10; k++) { acts[slot(k, i)] = v0[k]; }
  for (var k = 0u; k < 16; k++) { acts[slot(10 + k, i)] = v1[k]; }
  for (var k = 0u; k < 17; k++) { acts[slot(26 + k, i)] = v2[k]; }
  for (var k = 0u; k < 8; k++) { acts[slot(43 + k, i)] = v3[k]; }
}
// ---- 2. 광선을 따라 쌓고, 사진과 견주어, 곳마다 얼마나 책임이 있는지 구한다 ----
@compute @workgroup_size(64) fn march(@builtin(global_invocation_id) id: vec3u) {
  let r = id.x;
  if (r >= ask.rays) { return; }
  let p = pick(r);
  var T: array<f32, 65>;     // 여기까지 빛이 남아 있는 정도
  var shut: array<f32, 64>;  // 이 토막이 막는 정도
  let gap = (p.ray.far - p.ray.near) / f32(ask.steps);
  T[0] = 1.0;
  var color = vec3f(0);
  for (var s = 0u; s < ask.steps; s++) {
    let o = outs[r * ask.steps + s];
    shut[s] = 1 - exp(-FOG * softplus(o.x - 3) * gap);
    color += T[s] * shut[s] * sigmoid(o.yzw);
    T[s + 1] = T[s] * (1 - shut[s]);
  }
  color += T[ask.steps] * GROUND;
  let off = color - unpack4x8unorm(photos[p.at]).rgb; // 사진과의 차이
  atomicAdd(&score[0], u32(dot(off, off) / 3 * 65536));
  var after = GROUND;                                 // 이 뒤쪽만 보았을 때의 색
  for (var k = 0u; k < ask.steps; k++) {
    let s = ask.steps - 1 - k;
    let o = outs[r * ask.steps + s];
    let c = sigmoid(o.yzw);
    let clear = 1 - shut[s];
    let thick = T[s] * clear * gap * FOG * sigmoid(vec3f(o.x - 3)).x * dot(off, c - after);
    after = shut[s] * c + clear * after;
    outs[r * ask.steps + s] = vec4f(thick, T[s] * shut[s] * off * c * (1 - c));
  }
}
// ---- 3. 거꾸로: 책임을 앞쪽 층으로 나누어 준다 ----
@compute @workgroup_size(64) fn backward(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= ask.rays * ask.steps) { return; }
  let top = outs[i];
  var d3: array<vec4f, 8>;
  var d2: array<vec4f, 16>;
  var d1: array<vec4f, 16>;
  for (var k = 0u; k < 8; k++) {
    d3[k] = select(vec4f(0), vec4f(0, top.yzw) * weights[568 + k], acts[slot(43 + k, i)] > vec4f(0));
  }
  d3[7].w = 0;
  for (var k = 0u; k < 16; k++) {
    var s = vec4f(top.x, 0, 0, 0) * weights[416 + k];
    for (var j = 0u; j < 8; j++) { s += d3[j] * weights[432 + j * 17 + k]; }
    d2[k] = select(vec4f(0), s, acts[slot(26 + k, i)] > vec4f(0));
  }
  d2[15].w = 0;
  for (var k = 0u; k < 16; k++) {
    var s = vec4f(0);
    for (var j = 0u; j < 16; j++) { s += d2[j] * weights[160 + j * 16 + k]; }
    d1[k] = select(vec4f(0), s, acts[slot(10 + k, i)] > vec4f(0));
  }
  d1[15].w = 0;
  for (var k = 0u; k < 16; k++) { deltas[slot(k, i)] = d1[k]; deltas[slot(16 + k, i)] = d2[k]; }
  for (var k = 0u; k < 8; k++) { deltas[slot(32 + k, i)] = d3[k]; }
  if (ask.model == 0) { return; }
  // 격자도 배운다. 읽을 때 섞은 비율대로 여덟 귀퉁이에 나누어 준다
  let ray = pick(i / ask.steps).ray;
  let p = ray.o + ray.d * depthOf(ray, i / ask.steps, i % ask.steps);
  for (var l = 0u; l < 3; l++) {
    var s = vec4f(0);
    for (var j = 0u; j < 16; j++) { s += d1[j] * weights[j * 10 + 1 + l]; }
    if (all(abs(s) < vec4f(1e-7))) { continue; }
    let q = clamp(p * 0.5 + 0.5, vec3f(0), vec3f(0.9999)) * f32(LEVELS[l] - 1);
    let c = vec3u(q);
    let t = fract(q);
    for (var k = 0u; k < 8; k++) {
      let o = vec3u(k & 1, (k >> 1) & 1, k >> 2);
      let w = mix(1 - t, t, vec3f(o));
      let g = vec4i(clamp(s * w.x * w.y * w.z, vec4f(-50), vec4f(50)) * 1048576);
      let n = node(l, c + o) * 4;
      for (var e = 0u; e < 4; e++) { if (g[e] != 0) { atomicAdd(&gridGrad[n + e], g[e]); } }
    }
  }
}
// ---- 4. 가중치마다, 모든 곳에서 온 (책임 × 들어온 값) 을 더한다 ----
var<workgroup> part: array<mat4x4f, 64>;
@compute @workgroup_size(64) fn gather(@builtin(workgroup_id) id: vec3u, @builtin(local_invocation_index) me: u32) {
  var layer = 4u;
  while (id.x < BASE[layer]) { layer--; }
  let k = id.x - BASE[layer];
  let from_ = ACT[layer] + k % INS[layer];
  let to_ = DEL[layer] + k / INS[layer];
  let all_ = ask.rays * ask.steps;
  var sum = mat4x4f();
  for (var i = me; i < all_; i += 64) {
    let a = acts[slot(from_, i)];
    var d: vec4f;
    if (layer == 2) { d = vec4f(outs[i].x, 0, 0, 0); }
    else if (layer == 4) { d = vec4f(0, outs[i].yzw); }
    else { d = deltas[slot(to_, i)]; }
    sum += mat4x4f(d * a.x, d * a.y, d * a.z, d * a.w);
  }
  part[me] = sum;
  workgroupBarrier();
  for (var n = 32u; n > 0; n /= 2) {
    if (me < n) { part[me] += part[me + n]; }
    workgroupBarrier();
  }
  if (me == 0) { grads[id.x] = part[0]; }
}
// ---- 5. 고친다 (Adam): 기울기의 평균과 흔들림을 기억해 걸음을 고르게 한다 ----
@compute @workgroup_size(64) fn learn(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= TOTAL) { return; }
  let t = f32(ask.turn);
  for (var c = 0; c < 4; c++) {
    let g = grads[id.x][c];
    let m = mix(g, moments[id.x][c], 0.9);
    let v = mix(g * g, moments[id.x + TOTAL][c], 0.999);
    moments[id.x][c] = m;
    moments[id.x + TOTAL][c] = v;
    weights[id.x][c] -= ask.rate.x * (m / (1 - pow(0.9, t))) / (sqrt(v / (1 - pow(0.999, t))) + 1e-8);
  }
}
@compute @workgroup_size(64) fn learnGrid(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= arrayLength(&grid)) { return; }
  var g = vec4f(0);
  for (var e = 0u; e < 4; e++) { g[e] = f32(atomicExchange(&gridGrad[i * 4 + e], 0)) / 1048576; }
  if (all(g == vec4f(0))) { return; } // 이번에 아무 광선도 지나지 않은 칸은 그대로
  let m = mix(g, gridMoment[i * 2], 0.9);
  let v = mix(g * g, gridMoment[i * 2 + 1], 0.99);
  gridMoment[i * 2] = m;
  gridMoment[i * 2 + 1] = v;
  grid[i] -= ask.rate.y * m / (sqrt(v) + 1e-6);
}
