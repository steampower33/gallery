// 재질을 외우는 아주 작은 신경망. 앞의 두 함수가 그릴 때 픽셀마다 도는 전부이고, 나머지는 배울 때만 쓴다.
struct Ask {
  seed: u32, batch: u32, width: u32, turn: u32,  // 한 걸음에 보는 점의 수, 층의 폭, 몇째 걸음
  model: u32, levels: f32, rate: f32, rateTable: f32, // 0 꺾은선 1 물결 2 표와 함께, 표의 눈금 수, 배우는 빠르기
}
@group(0) @binding(0) var<uniform> ask: Ask;
@group(0) @binding(1) var<storage, read_write> weights: array<mat4x4f>;
@group(0) @binding(2) var<storage, read_write> table: array<vec4f>; // 배운 표 둘: 64×64 와 32×32, 칸마다 수 넷
@group(0) @binding(3) var<storage, read_write> truth: array<vec4f>; // 원본. 텍셀마다 여덟 갈래
@group(0) @binding(4) var<storage, read_write> acts: array<vec4f>;
@group(0) @binding(5) var<storage, read_write> deltas: array<vec4f>;
@group(0) @binding(6) var<storage, read_write> grads: array<mat4x4f>;
@group(0) @binding(7) var<storage, read_write> moments: array<mat4x4f>;
@group(0) @binding(8) var<storage, read_write> pull: array<atomic<i32>>;
@group(0) @binding(9) var<storage, read_write> tableMoment: array<vec4f>;
@group(0) @binding(10) var<storage, read_write> score: array<atomic<u32>>;

var<private> x0: array<vec4f, 4>; // 들어오는 수 16
var<private> x1: array<vec4f, 8>; // 첫째 층 32
var<private> x2: array<vec4f, 8>; // 둘째 층 32
var<private> z1: array<vec4f, 8>; // 꺾거나 출렁이게 하기 전의 값
var<private> z2: array<vec4f, 8>;
struct Out { a: vec4f, b: vec4f } // 색 셋과 거칠기, 방향 둘과 쇠붙이와 그늘

const PI = 3.14159265;
fn cell(level: u32, c: vec2u) -> u32 { let n = 64u >> level; return level * 4096 + (c.y % n) * n + c.x % n; }
/// 표를 읽는다. 저장할 때처럼 눈금에 맞춰 반올림하고, 둘레 넷을 섞는다
fn pickUp(level: u32, uv: vec2f) -> vec4f {
  let q = fract(uv) * f32(64u >> level);
  let c = vec2u(q);
  let t = fract(q);
  var s = vec4f(0);
  for (var k = 0u; k < 4; k++) {
    let o = vec2u(k & 1, k >> 1);
    let w = mix(1 - t, t, vec2f(o));
    s += round(table[cell(level, c + o)] * ask.levels) / ask.levels * w.x * w.y;
  }
  return s * 2 - 1;
}
fn bend(z: vec4f) -> vec4f { return select(max(z, vec4f(0)), sin(z * 30), ask.model == 1); }
fn keep(k: u32) -> vec4f { return vec4f(vec4u(0, 1, 2, 3) + k * 4 < vec4u(ask.width)); } // 폭을 줄이면 뒤쪽 칸은 쉰다

/// 신경망: 자리를 넣으면 여덟 갈래의 재질이 나온다
fn think(uv: vec2f) -> Out {
  let p = fract(uv);
  x0[0] = vec4f(p * 2 - 1, 0, 1);
  x0[1] = vec4f(0);
  x0[2] = vec4f(0);
  x0[3] = vec4f(0);
  if (ask.model == 2) {
    x0[1] = pickUp(0, uv);
    x0[2] = pickUp(1, uv);
    x0[3] = vec4f(sin(p * 128 * PI), cos(p * 128 * PI)); // 칸 안에서 어디쯤인가
  }
  for (var i = 0u; i < 8; i++) {
    var s = vec4f(0);
    for (var j = 0u; j < 4; j++) { s += weights[i * 4 + j] * x0[j]; }
    z1[i] = s;
    x1[i] = bend(s) * keep(i);
  }
  x1[0].x = 1; // 늘 1 인 칸
  for (var i = 0u; i < 8; i++) {
    var s = vec4f(0);
    for (var j = 0u; j < 8; j++) { s += weights[32 + i * 8 + j] * x1[j]; }
    z2[i] = s;
    x2[i] = bend(s) * keep(i);
  }
  x2[0].x = 1;
  var o = Out(vec4f(0), vec4f(0));
  for (var j = 0u; j < 8; j++) { o.a += weights[96 + j] * x2[j]; o.b += weights[104 + j] * x2[j]; }
  return o;
}

// ======== 여기부터는 배울 때만 ========
fn hash(a: u32) -> u32 { let s = a * 747796405u + 2891336453u; let w = ((s >> ((s >> 28) + 4)) ^ s) * 277803737u; return (w >> 22) ^ w; }
fn slot(k: u32, i: u32) -> u32 { return k * ask.batch + i; }
fn slope(z: vec4f) -> vec4f { return select(vec4f(z > vec4f(0)), 30 * cos(z * 30), ask.model == 1); }

// ---- 앞으로 갔다가, 틀린 만큼의 책임을 거꾸로 나눈다 ----
@compute @workgroup_size(64) fn study(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= ask.batch) { return; }
  let px = vec2u(hash(i * 2 + ask.seed), hash(i * 2 + 1 + ask.seed)) % 256;
  let uv = (vec2f(px) + 0.5) / 256;
  let o = think(uv);
  let at = (px.y * 256 + px.x) * 2;
  let da = o.a - truth[at];
  let db = o.b - truth[at + 1];
  atomicAdd(&score[0], u32(min((dot(da, da) + dot(db, db)) / 8, 4.0) * 16384));
  var d2: array<vec4f, 8>;
  var d1: array<vec4f, 8>;
  for (var k = 0u; k < 8; k++) { d2[k] = (da * weights[96 + k] + db * weights[104 + k]) * slope(z2[k]) * keep(k); }
  d2[0].x = 0;
  for (var k = 0u; k < 8; k++) {
    var s = vec4f(0);
    for (var j = 0u; j < 8; j++) { s += d2[j] * weights[32 + j * 8 + k]; }
    d1[k] = s * slope(z1[k]) * keep(k);
  }
  d1[0].x = 0;
  for (var k = 0u; k < 4; k++) { acts[slot(k, i)] = x0[k]; }
  for (var k = 0u; k < 8; k++) {
    acts[slot(4 + k, i)] = x1[k];
    acts[slot(12 + k, i)] = x2[k];
    deltas[slot(k, i)] = d1[k];
    deltas[slot(8 + k, i)] = d2[k];
  }
  deltas[slot(16, i)] = da;
  deltas[slot(17, i)] = db;
  if (ask.model != 2) { return; }
  for (var l = 0u; l < 2; l++) { // 표도 배운다. 반올림은 없던 셈 친다
    var s = vec4f(0);
    for (var j = 0u; j < 8; j++) { s += d1[j] * weights[j * 4 + 1 + l]; }
    let q = uv * f32(64u >> l);
    let c = vec2u(q);
    let t = fract(q);
    for (var k = 0u; k < 4; k++) {
      let e = vec2u(k & 1, k >> 1);
      let w = mix(1 - t, t, vec2f(e));
      let g = vec4i(clamp(s * w.x * w.y, vec4f(-50), vec4f(50)) * 262144);
      for (var n = 0u; n < 4; n++) { atomicAdd(&pull[cell(l, c + e) * 4 + n], g[n]); }
    }
  }
}
// ---- 가중치마다, 모든 점에서 온 (책임 × 들어온 값) 을 더한다 ----
var<workgroup> part: array<mat4x4f, 64>;
@compute @workgroup_size(64) fn gather(@builtin(workgroup_id) id: vec3u, @builtin(local_invocation_index) me: u32) {
  let w = id.x;
  var a_ = w % 4;
  var d_ = w / 4;
  if (w >= 96) { a_ = 12 + (w - 96) % 8; d_ = 16 + (w - 96) / 8; }
  else if (w >= 32) { a_ = 4 + (w - 32) % 8; d_ = 8 + (w - 32) / 8; }
  var sum = mat4x4f();
  for (var i = me; i < ask.batch; i += 64) {
    let a = acts[slot(a_, i)];
    let d = deltas[slot(d_, i)];
    sum += mat4x4f(d * a.x, d * a.y, d * a.z, d * a.w);
  }
  part[me] = sum;
  workgroupBarrier();
  for (var n = 32u; n > 0; n /= 2) {
    if (me < n) { part[me] += part[me + n]; }
    workgroupBarrier();
  }
  if (me == 0) { grads[w] = part[0]; }
}
// ---- 고친다 (Adam) ----
@compute @workgroup_size(56) fn learn(@builtin(global_invocation_id) id: vec3u) {
  let t = f32(ask.turn);
  for (var c = 0; c < 4; c++) {
    let g = grads[id.x][c];
    let m = mix(g, moments[id.x][c], 0.9);
    let v = mix(g * g, moments[id.x + 112][c], 0.999);
    moments[id.x][c] = m;
    moments[id.x + 112][c] = v;
    weights[id.x][c] -= ask.rate * (m / (1 - pow(0.9, t))) / (sqrt(v / (1 - pow(0.999, t))) + 1e-8);
  }
}
@compute @workgroup_size(64) fn learnTable(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  var g = vec4f(0);
  for (var e = 0u; e < 4; e++) { g[e] = f32(atomicExchange(&pull[i * 4 + e], 0)) / 262144; }
  let m = mix(g, tableMoment[i * 2], 0.9);
  let v = mix(g * g, tableMoment[i * 2 + 1], 0.99);
  tableMoment[i * 2] = m;
  tableMoment[i * 2 + 1] = v;
  table[i] = saturate(table[i] - ask.rateTable * m / (sqrt(v) + 1e-6)); // 0 과 1 사이에 머물러야 눈금으로 저장할 수 있다
}
