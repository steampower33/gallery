// 골목을 G-버퍼에 그린다: 바탕색, 울퉁불퉁한 법선과 거칠기, 매끈한 법선, 깊이.
struct Scene {
  camera: mat4x4f,
  light: mat4x4f,
  eye: vec4f,
  sun: vec4f,
  size: vec4f,
  a: vec4f,
  b: vec4f,
  forward: vec4f,
  right: vec4f,
  up: vec4f,
}
struct Solid { at: vec4f, half: vec4f, color: vec4f } // at.w 돌린 각, half.w 재질
@group(0) @binding(0) var<uniform> scene: Scene;
@group(0) @binding(1) var<storage, read> solids: array<Solid>;

struct Out { @builtin(position) clip: vec4f, @location(0) at: vec3f, @location(1) n: vec3f, @location(2) local: vec3f, @location(3) ln: vec3f, @location(4) @interpolate(flat) id: u32 }
fn turn(v: vec3f, a: f32) -> vec3f { let c = cos(a); let s = sin(a); return vec3f(v.x * c + v.z * s, v.y, v.z * c - v.x * s); }

fn boxCorner(i: u32) -> array<vec3f, 2> {
  let face = i / 6;
  let q = array(vec2f(-1, -1), vec2f(1, -1), vec2f(-1, 1), vec2f(-1, 1), vec2f(1, -1), vec2f(1, 1))[i % 6];
  let s = select(-1.0, 1.0, (face & 1) == 1);
  switch face / 2 {
    case 0 { return array(vec3f(s, q.x * s, q.y), vec3f(s, 0, 0)); }
    case 1 { return array(vec3f(q.y, s, q.x * s), vec3f(0, s, 0)); }
    default { return array(vec3f(q.x * s, q.y, s), vec3f(0, 0, s)); }
  }
}
/// 원기둥(shape 1)과 공(shape 2). 둘레 32, 높이 16.
fn round(i: u32, ball: bool) -> array<vec3f, 2> {
  let c = array(vec2u(0, 0), vec2u(1, 0), vec2u(0, 1), vec2u(0, 1), vec2u(1, 0), vec2u(1, 1))[i % 6];
  let cell = i / 6;
  let a = f32(cell % 32 + c.x) / 32 * 6.2831853;
  let j = cell / 32 + c.y;
  let dir = vec3f(sin(a), 0, cos(a));
  if (ball) {
    let b = (f32(j) / 16 - 0.5) * 3.14159265;
    let p = dir * cos(b) + vec3f(0, sin(b), 0);
    return array(p, p);
  }
  if (j <= 1) { return array(vec3f(0, -1, 0) + dir * f32(j), vec3f(0, -1, 0)); }
  if (j >= 15) { return array(vec3f(0, 1, 0) + dir * f32(16 - j), vec3f(0, 1, 0)); }
  return array(vec3f(0, select(-1.0, 1.0, j > 8), 0) + dir, dir);
}
fn build(i: u32, id: u32) -> Out {
  let s = solids[id];
  let kind = i32(s.color.w);
  var p: array<vec3f, 2>;
  if (kind == 0) { p = boxCorner(i); } else { p = round(i, kind == 2); }
  var o: Out;
  o.local = p[0] * s.half.xyz;
  o.ln = p[1];
  o.at = s.at.xyz + turn(o.local, s.at.w);
  o.n = turn(p[1], s.at.w);
  o.id = id;
  return o;
}
@vertex fn vs(@builtin(vertex_index) i: u32, @builtin(instance_index) id: u32) -> Out {
  var o = build(i, id);
  o.clip = scene.camera * vec4f(o.at, 1);
  return o;
}
@vertex fn vsShadow(@builtin(vertex_index) i: u32, @builtin(instance_index) id: u32) -> @builtin(position) vec4f {
  return scene.light * vec4f(build(i, id).at, 1);
}

fn hash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn noise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3 - 2 * f);
  return mix(mix(hash(i), hash(i + vec2f(1, 0)), u.x), mix(hash(i + vec2f(0, 1)), hash(i + vec2f(1, 1)), u.x), u.y);
}
/// 재질의 높이. x 높이, yzw 색.
fn material(kind: i32, q: vec2f) -> vec4f {
  if (kind == 0) { // 벽돌
    let row = floor(q.y / 0.13);
    let p = vec2f(q.x / 0.36 + 0.5 * f32(i32(row) & 1), q.y / 0.13);
    let e = min(min(fract(p.x), 1 - fract(p.x)) * 0.36, min(fract(p.y), 1 - fract(p.y)) * 0.13);
    let b = smoothstep(0.004, 0.014, e);
    let tone = hash(floor(p));
    let c = mix(vec3f(0.42, 0.17, 0.12), vec3f(0.56, 0.29, 0.2), tone);
    return vec4f(b * (0.9 + 0.2 * tone) + 0.16 * noise(q * 60), mix(vec3f(0.42, 0.4, 0.37), c * (0.85 + 0.3 * noise(q * 25)), b));
  }
  if (kind == 1) { // 바닥판
    let f = abs(fract(q / 1.2) - 0.5) * 1.2;
    let e = 0.6 - max(f.x, f.y);
    let b = smoothstep(0.004, 0.014, e);
    let g = 0.3 + 0.1 * noise(q * 3) + 0.05 * noise(q * 30);
    return vec4f(b + 0.12 * noise(q * 45), vec3f(g, g * 0.98, g * 0.94) * (0.6 + 0.4 * b));
  }
  if (kind == 2) { // 널빤지
    let p = q.y / 0.2;
    let b = smoothstep(0.0, 0.05, min(fract(p), 1 - fract(p)));
    let g = noise(vec2f(q.x * 3, q.y * 60 + floor(p) * 9)) * 0.5 + noise(vec2f(q.x * 8, q.y * 130)) * 0.5;
    return vec4f(b + g * 0.3, mix(vec3f(0.36, 0.23, 0.12), vec3f(0.58, 0.41, 0.24), g) * (0.55 + 0.45 * b));
  }
  if (kind == 3) { // 드럼통
    let r = smoothstep(0.035, 0.0, abs(abs(q.y) - 0.19));
    return vec4f(r, mix(vec3f(0.12, 0.3, 0.36), vec3f(0.35, 0.18, 0.09), smoothstep(0.55, 0.75, noise(q * 6))));
  }
  let g = 0.62 + 0.08 * noise(q * 5);
  return vec4f(0.35 * noise(q * 20) + 0.2 * noise(q * 70), vec3f(g, g * 0.95, g * 0.84));
}
struct Target { @location(0) color: vec4f, @location(1) bumped: vec4f, @location(2) flat_: vec4f }
@fragment fn fs(v: Out) -> Target {
  let kind = i32(solids[v.id].half.w);
  let n = normalize(v.n);
  // 면마다 재질의 가로와 세로
  let a = abs(v.ln);
  var q = v.local.xy;
  var t = vec3f(1, 0, 0);
  var b = vec3f(0, 1, 0);
  if (kind == 3) { q = vec2f(atan2(v.local.x, v.local.z) * 0.36, v.local.y); t = vec3f(v.ln.z, 0, -v.ln.x); }
  else if (a.x > 0.7) { q = v.local.zy; t = vec3f(0, 0, 1); }
  else if (a.y > 0.7) { q = v.local.xz; b = vec3f(0, 0, 1); }
  let far = distance(v.at, scene.eye.xyz);
  let e = max(0.0015, far * 0.0012);
  var color = vec3f(0.93, 0.92, 0.9);
  var bump = n;
  var rough = 0.35;
  if (kind != 4) {
    let m = material(kind, q);
    let dx = material(kind, q + vec2f(e, 0)).x - m.x;
    let dy = material(kind, q + vec2f(0, e)).x - m.x;
    let yaw = solids[v.id].at.w;
    bump = normalize(n - (turn(t, yaw) * dx + turn(b, yaw) * dy) * 0.0035 / e);
    color = m.yzw;
    rough = select(0.85, 0.4, kind == 3);
  }
  var o: Target;
  o.color = vec4f(sqrt(color), select(1.0, 0.0, kind == 4)); // 알파: 데칼을 받는가
  o.bumped = vec4f(bump * 0.5 + 0.5, rough);
  o.flat_ = vec4f(n * 0.5 + 0.5, 1);
  return o;
}
