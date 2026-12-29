// 위치 기반 유체. 알갱이마다 둘레의 밀도를 재고, 물의 밀도가 되도록 자리를 조금씩 고친다.
struct Sim {
  count: vec4u,  // 알갱이 수, 격자의 칸 수 x y z
  size: vec4f,   // 닿는 거리 h, 알갱이 사이 거리 d, 시간 조각, 중력
  tank: vec4f,   // 수조의 크기, 왼쪽 벽의 자리
  ball: vec4f,   // 공의 자리와 반지름
  opt: vec4f,    // 밀어내는 힘 k, 이웃과 빠르기 섞기, 모자란 밀도도 당기는가, 부드럽게 하는 값
}
@group(0) @binding(0) var<uniform> sim: Sim;
@group(0) @binding(1) var<storage, read_write> place: array<vec4f>;   // 자리, w 에 밀도
@group(0) @binding(2) var<storage, read_write> speed: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> near: array<vec4f>;    // 칸 차례로 늘어놓은, 고쳐 가는 자리
@group(0) @binding(4) var<storage, read_write> old: array<vec4f>;     // 늘어놓은, 움직이기 전의 자리
@group(0) @binding(5) var<storage, read_write> pace: array<vec4f>;    // 늘어놓은 빠르기
@group(0) @binding(6) var<storage, read_write> next: array<vec4f>;
@group(0) @binding(7) var<storage, read_write> cells: array<atomic<u32>>; // 앞 절반: 칸마다 시작하는 번호, 뒤 절반: 채워 가는 번호
@group(0) @binding(8) var<storage, read_write> lambda: array<f32>;

const PI = 3.14159265;
fn cellOf(p: vec3f) -> vec3i { return clamp(vec3i(floor(p / sim.size.x)), vec3i(0), vec3i(sim.count.yzw) - 1); }
fn indexOf(c: vec3i) -> u32 { return u32(c.x) + sim.count.y * (u32(c.y) + sim.count.z * u32(c.z)); }
fn total() -> u32 { return sim.count.y * sim.count.z * sim.count.w; }

/// 가까울수록 큰 무게. 밀도를 잴 때 쓴다. d³ 을 곱해 고르게 놓였을 때 1 쯤이 되게 한다.
fn weight(r2: f32) -> f32 {
  let h = sim.size.x;
  let q = max(0.0, h * h - r2);
  return 315 / (64 * PI * pow(h, 9.0)) * q * q * q * pow(sim.size.y, 3.0);
}
/// 밀어낼 방향. 바짝 붙어도 0 이 되지 않는 다른 모양을 쓴다.
fn slope(v: vec3f, r: f32) -> vec3f {
  let h = sim.size.x;
  if (r >= h || r < 1e-6) { return vec3f(0); }
  return -45 / (PI * pow(h, 6.0)) * (h - r) * (h - r) * pow(sim.size.y, 3.0) * v / r;
}
/// 수조의 벽과 공 밖으로
fn keep(q: vec3f, i: u32) -> vec3f {
  var p = q;
  let edge = sim.size.y * 0.5;
  let v = p - sim.ball.xyz;
  let far = length(v);
  if (far < sim.ball.w + edge && far > 1e-5) { p = sim.ball.xyz + v / far * (sim.ball.w + edge); }
  let shake = fract(sin(f32(i) * 12.9898) * 43758.5453) * sim.size.y * 0.02; // 벽에 줄 맞춰 서지 않게
  return clamp(p, vec3f(sim.tank.w + edge + shake, edge + shake, edge + shake), vec3f(sim.tank.xyz) - edge - shake);
}

// ---- 1. 우선 가고 싶은 대로 가 본다 ----
@compute @workgroup_size(64) fn guess(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= sim.count.x) { return; }
  var v = speed[i].xyz;
  v.y -= sim.size.w * sim.size.z;
  let most = sim.size.x * 0.45 / sim.size.z; // 한 번에 너무 멀리 가지 못하게
  v *= min(1.0, most / max(length(v), 1e-5));
  let p = keep(place[i].xyz + v * sim.size.z, i);
  next[i] = vec4f(p, 0);
  speed[i] = vec4f(v, 0);
  atomicAdd(&cells[indexOf(cellOf(p)) + total()], 1);
}
// ---- 2. 이웃 찾기: 칸마다 몇인지 세고, 앞에서부터 더해, 칸 차례로 늘어놓는다 ----
@compute @workgroup_size(1) fn scan() {
  let n = total();
  var sum = 0u;
  for (var c = 0u; c < n; c++) {
    let k = atomicLoad(&cells[c + n]);
    atomicStore(&cells[c], sum);
    atomicStore(&cells[c + n], sum);
    sum += k;
  }
  atomicStore(&cells[2 * n], sum);
}
@compute @workgroup_size(64) fn sort(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= sim.count.x) { return; }
  let k = atomicAdd(&cells[indexOf(cellOf(next[i].xyz)) + total()], 1);
  near[k] = next[i];
  old[k] = place[i];
  pace[k] = speed[i];
}
/// 옆으로 나란한 세 칸은 번호가 이어지므로 한꺼번에 훑는다. 그래서 스물일곱 칸이 아홉 줄이다.
fn row(c: vec3i, k: i32) -> vec2u {
  let y = c.y + k % 3 - 1;
  let z = c.z + k / 3 - 1;
  let side = vec3i(sim.count.yzw);
  if (y < 0 || z < 0 || y >= side.y || z >= side.z) { return vec2u(0); }
  let a = indexOf(vec3i(max(c.x - 1, 0), y, z));
  let b = indexOf(vec3i(min(c.x + 1, side.x - 1), y, z)) + 1;
  // 마지막 칸의 끝은 전체 수다. 그 밖에는 다음 칸의 시작이 이 칸의 끝이다.
  return vec2u(atomicLoad(&cells[a]), select(atomicLoad(&cells[b]), sim.count.x, b >= total()));
}
// ---- 3. 밀도를 재고, 얼마나 고칠지 정한다 ----
@compute @workgroup_size(64) fn measure(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= sim.count.x) { return; }
  let p = near[i].xyz;
  let c = cellOf(p);
  var density = 0.0;
  var mine = vec3f(0);
  var steep = 0.0;
  for (var k = 0; k < 9; k++) {
    let r = row(c, k);
    for (var j = r.x; j < r.y; j++) {
      let v = p - near[j].xyz;
      let r2 = dot(v, v);
      if (r2 >= sim.size.x * sim.size.x) { continue; }
      density += weight(r2);
      if (j == i) { continue; }
      let g = slope(v, sqrt(r2));
      mine += g;
      steep += dot(g, g);
    }
  }
  old[i].w = density;
  let over = max(density - 1, -sim.opt.z); // 넘친 만큼. opt.z 가 0 이면 모자란 것은 내버려 둔다
  lambda[i] = -over / (steep + dot(mine, mine) + sim.opt.w / (sim.size.x * sim.size.x));
}
// ---- 4. 이웃과 함께 자리를 고친다 ----
@compute @workgroup_size(64) fn fix(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= sim.count.x) { return; }
  let p = near[i].xyz;
  let c = cellOf(p);
  let h = sim.size.x;
  let mark = weight(0.04 * h * h);
  var move_ = vec3f(0);
  for (var k = 0; k < 9; k++) {
    let r = row(c, k);
    for (var j = r.x; j < r.y; j++) {
      if (j == i) { continue; }
      let v = p - near[j].xyz;
      let r2 = dot(v, v);
      if (r2 >= h * h) { continue; }
      let w = weight(r2) / mark;
      let apart = -sim.opt.x * h * h * w * w * w * w;       // 너무 붙은 것끼리 따로 밀어낸다
      move_ += (lambda[i] + lambda[j] + apart) * slope(v, sqrt(r2));
    }
  }
  let far = length(move_);
  move_ *= min(1.0, 0.25 * h / max(far, 1e-6));
  next[i] = vec4f(keep(p + move_, i), 0);
}
@compute @workgroup_size(64) fn settle(@builtin(global_invocation_id) id: vec3u) {
  if (id.x < sim.count.x) { near[id.x] = next[id.x]; }
}
// ---- 5. 옮겨 간 만큼이 곧 빠르기다 ----
@compute @workgroup_size(64) fn derive(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i < sim.count.x) { pace[i] = vec4f((near[i].xyz - old[i].xyz) / sim.size.z, 0); }
}
@compute @workgroup_size(64) fn finish(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= sim.count.x) { return; }
  let p = near[i].xyz;
  let v = pace[i].xyz;
  let c = cellOf(p);
  var drift = vec3f(0);
  for (var k = 0; k < 9; k++) {
    let r = row(c, k);
    for (var j = r.x; j < r.y; j++) {
      let u = p - near[j].xyz;
      drift += (pace[j].xyz - v) * weight(dot(u, u));
    }
  }
  speed[i] = vec4f(v + sim.opt.y * drift, 0);
  place[i] = vec4f(p, old[i].w);
}
