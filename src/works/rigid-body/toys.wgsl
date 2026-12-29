struct U {
  world: mat4x4f,
  eye: vec3f, pad: f32,
}
@group(0) @binding(0) var<uniform> u: U;
struct I {
  @location(0) at: vec4f,     // 자리 셋, 각도
  @location(1) half: vec4f,   // 반쪽 크기 셋, 종류 (0 상자 1 공 2 바닥 3 빛나는 표시)
  @location(2) color: vec4f,  // 색, 그림자인가
}
struct V { @builtin(position) pos: vec4f, @location(0) p: vec3f, @location(1) n: vec3f, @location(2) q: vec3f, @location(3) @interpolate(flat) half: vec4f, @location(4) @interpolate(flat) color: vec4f }
const SUN = vec3f(0.36, 0.8, 0.48);
@vertex fn vs(@builtin(vertex_index) i: u32, b: I) -> V {
  var q: vec3f;
  var n: vec3f;
  let c = array<vec2f, 6>(vec2f(0, 0), vec2f(1, 0), vec2f(1, 1), vec2f(0, 0), vec2f(1, 1), vec2f(0, 1))[i % 6u];
  if (b.half.w == 1.0) {
    let k = i / 6u;
    let a = (vec2f(f32(k % 28u), f32(k / 28u)) + c) * vec2f(6.2831853 / 28.0, 3.14159265 / 14.0);
    n = vec3f(cos(a.x) * sin(a.y), cos(a.y), sin(a.x) * sin(a.y));
    q = n * b.half.x;
  } else {
    let f = i / 6u;
    let side = select(-1.0, 1.0, (f & 1u) == 1u);
    let e = c * 2.0 - 1.0;
    let axis = f / 2u;
    n = select(select(vec3f(0.0, 0.0, side), vec3f(0.0, side, 0.0), axis == 1u), vec3f(side, 0.0, 0.0), axis == 0u);
    q = select(select(vec3f(e, side), vec3f(e.x, side, e.y), axis == 1u), vec3f(side, e), axis == 0u) * b.half.xyz;
  }
  let t = vec2f(cos(b.at.w), sin(b.at.w));
  let turn = mat3x3f(vec3f(t, 0.0), vec3f(-t.y, t.x, 0.0), vec3f(0.0, 0.0, 1.0));
  var p = turn * q + b.at.xyz;
  if (b.color.w > 0.5) { p = vec3f(p.xz - SUN.xz * max(p.y, 0.0) / SUN.y, 0.004).xzy; }
  return V(u.world * vec4f(p, 1.0), p, turn * n, q, b.half, b.color);
}
fn hash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn noise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = p - i;
  let s = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2f(1.0, 0.0)), s.x), mix(hash(i + vec2f(0.0, 1.0)), hash(i + vec2f(1.0, 1.0)), s.x), s.y);
}
@fragment fn fs(v: V) -> @location(0) vec4f {
  let away = length(v.p.xz) * 0.055;
  let floor_ = mix(vec3f(0.93, 0.88, 0.8), vec3f(0.8, 0.85, 0.89), clamp(away, 0.0, 1.0));
  if (v.color.w > 0.5) { return vec4f(floor_ * vec3f(0.7, 0.69, 0.74), 1.0); }
  if (v.half.w == 2.0) { return vec4f(floor_, 1.0); }
  if (v.half.w == 3.0) { return vec4f(v.color.rgb, 1.0); }
  var n = normalize(v.n);
  var c = v.color.rgb;
  if (v.half.w == 1.0) { // 공: 도는 것이 보이게 띠를 두른다
    c = mix(c, vec3f(0.98, 0.95, 0.88), smoothstep(0.02, 0.0, abs(v.q.y) - v.half.x * 0.2));
  } else {
    // 모서리를 둥글게 깎은 듯이 법선을 눕힌다
    let e = max(v.half.xyz - abs(v.q), vec3f(0.0));
    let r = 0.045;
    n = normalize(n + sign(v.q) * max(vec3f(r) - e, vec3f(0.0)) / r * 0.8 * (1.0 - abs(v.n)));
    let g = v.q.x * 1.3 + noise(vec2f(v.q.x * 0.9, v.q.y * 7.0 + v.q.z * 5.0)) * 0.5;
    c *= 0.94 + 0.1 * noise(vec2f(g * 2.0, v.q.y * 30.0 + v.q.z * 22.0));
  }
  let eye = normalize(u.eye - v.p);
  let light = max(dot(n, SUN), 0.0);
  c *= vec3f(1.0, 0.95, 0.86) * light * 0.75 + vec3f(0.5, 0.52, 0.6) * (0.65 + 0.35 * n.y);
  c += pow(max(dot(n, normalize(SUN + eye)), 0.0), 50.0) * 0.22;
  return vec4f(c, 1.0);
}
