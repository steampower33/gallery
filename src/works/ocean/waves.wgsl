// 바다의 높이를 만든다: 스펙트럼을 시간만큼 돌리고, 빠른 푸리에 변환으로 물결로 바꾼다.
const N = __N__u;                 // 한 변의 점 수
const BITS = __BITS__u;           // 2 를 몇 번 곱하면 N 인가
struct W { time: f32, chop: f32, count: f32, dt: f32, lengths: vec4f }
@group(0) @binding(0) var<uniform> w: W;
@group(0) @binding(1) var<storage, read> start: array<vec4f>;        // h0(k) 와 h0(-k) 의 켤레
struct Cell { a: vec4f, b: vec4f }                                    // 복소수 넷 = 실수 여덟 장
@group(0) @binding(2) var<storage, read_write> cells: array<Cell>;
@group(0) @binding(3) var<storage, read_write> foam: array<f32>;
@group(0) @binding(4) var moved: texture_storage_2d_array<rgba16float, write>;
@group(0) @binding(5) var slopes: texture_storage_2d_array<rgba16float, write>;

fn mul(a: vec2f, b: vec2f) -> vec2f { return vec2f(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x); }
fn turn(x: f32) -> vec2f { return vec2f(cos(x), sin(x)); }
fn place(p: vec2u, layer: u32) -> u32 { return (layer * N + p.y) * N + p.x; }

// 1. 파도 하나하나를 제 빠르기로 돌린다: 긴 파도가 빠르다
@compute @workgroup_size(8, 8) fn evolve(@builtin(global_invocation_id) id: vec3u) {
  let at = place(id.xy, id.z);
  let n = vec2f(vec2i(id.xy) - select(vec2i(0), vec2i(i32(N)), id.xy >= vec2u(N / 2u)));
  let k = n * 6.2831853 / w.lengths[id.z];
  let m = max(length(k), 1e-6);
  let spin = turn(-sqrt(9.81 * m) * w.time);
  let s = start[at];
  let h = mul(s.xy, spin) + mul(s.zw, vec2f(spin.x, -spin.y));
  let ih = vec2f(-h.y, h.x);                       // i 를 곱한 것
  let dx = ih * k.x / m;                           // 옆으로 밀기
  let dz = ih * k.y / m;
  let hx = ih * k.x;                               // 기울기
  let hz = ih * k.y;
  let xx = -h * k.x * k.x / m;                     // 옆으로 민 것의 기울기
  let zz = -h * k.y * k.y / m;
  let xz = -h * k.x * k.y / m;
  // 결과가 실수인 것 둘을 복소수 하나에 싣는다: 첫째 + i 둘째
  cells[at].a = vec4f(h + vec2f(-dx.y, dx.x), dz + vec2f(-hx.y, hx.x));
  cells[at].b = vec4f(hz + vec2f(-xx.y, xx.x), zz + vec2f(-xz.y, xz.x));
}

// 2. 빠른 푸리에 변환: 한 줄을 통째로 가져와 짝끼리 더하고 빼기를 BITS 번
var<workgroup> line: array<Cell, N>;
fn flip(i: u32) -> u32 { return reverseBits(i) >> (32u - BITS); }
fn transform(me: u32) {
  for (var s = 0u; s < BITS; s++) {
    let half = 1u << s;
    for (var j = me; j < N / 2u; j += 64u) {
      let low = (j >> s) * half * 2u + (j & (half - 1u));
      let t = turn(3.14159265 * f32(j & (half - 1u)) / f32(half));
      let p = line[low];
      let q = line[low + half];
      let a = vec4f(mul(q.a.xy, t), mul(q.a.zw, t));
      let b = vec4f(mul(q.b.xy, t), mul(q.b.zw, t));
      line[low] = Cell(p.a + a, p.b + b);
      line[low + half] = Cell(p.a - a, p.b - b);
    }
    workgroupBarrier();
  }
}
@compute @workgroup_size(64) fn rows(@builtin(local_invocation_index) me: u32, @builtin(workgroup_id) g: vec3u) {
  for (var i = me; i < N; i += 64u) { line[flip(i)] = cells[place(vec2u(i, g.x), g.y)]; }
  workgroupBarrier();
  transform(me);
  for (var i = me; i < N; i += 64u) { cells[place(vec2u(i, g.x), g.y)] = line[i]; }
}
@compute @workgroup_size(64) fn columns(@builtin(local_invocation_index) me: u32, @builtin(workgroup_id) g: vec3u) {
  for (var i = me; i < N; i += 64u) { line[flip(i)] = cells[place(vec2u(g.x, i), g.y)]; }
  workgroupBarrier();
  transform(me);
  for (var i = me; i < N; i += 64u) { cells[place(vec2u(g.x, i), g.y)] = line[i]; }
}

// 3. 그림 두 장에 적는다. 물이 겹치도록 밀린 곳에는 거품을 남긴다
@compute @workgroup_size(8, 8) fn finish(@builtin(global_invocation_id) id: vec3u) {
  let at = place(id.xy, id.z);
  let c = cells[at];
  let xx = w.chop * c.b.y;
  let zz = w.chop * c.b.z;
  let xz = w.chop * c.b.w;
  let area = (1.0 + xx) * (1.0 + zz) - xz * xz;    // 물의 넓이가 몇 배가 되었나
  let made = clamp((0.8 - area) * 3.0, 0.0, 1.0);
  foam[at] = max(foam[at] * exp(-w.dt * 0.55), made);
  textureStore(moved, id.xy, id.z, vec4f(w.chop * c.a.y, c.a.x, w.chop * c.a.z, foam[at]));
  textureStore(slopes, id.xy, id.z, vec4f(c.a.w, c.b.x, xx, zz));
}
