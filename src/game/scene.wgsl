// 폭풍 바다와 그 위의 모든 것.
struct U {
  world: mat4x4f,
  eye: vec3f, time: f32,
  right: vec3f, wide: f32,
  up: vec3f, tangent: f32,
  ahead: vec3f, swell: f32,
  moon: vec3f, flash: f32,
  deep: vec3f, grid: f32,
  glow: vec3f, count: f32,
  lengths: vec4f,
  region: vec4f,   // 물결과 빛을 담은 그림이 덮는 곳: 반쪽 크기 둘, 가운데 둘
  arena: vec4f,    // 오리가 다니는 곳: 좌우, 위, 아래, 밝기
}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var edge: sampler;
@group(0) @binding(3) var moved: texture_2d_array<f32>;
@group(0) @binding(4) var slopes: texture_2d_array<f32>;
@group(0) @binding(5) var ripple: texture_2d<f32>;
@group(0) @binding(6) var lamps: texture_2d<f32>;

fn spot(p: vec2f) -> vec2f { return (p - u.region.zw) / u.region.xy * 0.5 + 0.5; }
fn inside(q: vec2f) -> f32 {
  let e = min(q, 1.0 - q);
  return smoothstep(0.0, 0.06, min(e.x, e.y));
}
fn sky(d: vec3f) -> vec3f {
  let h = clamp(d.y, 0.0, 1.0);
  return mix(u.glow * 0.42, u.deep * 1.5 + vec3f(0.015, 0.02, 0.04), pow(h, 0.6)) + vec3f(0.6, 0.7, 1.0) * u.flash * 0.35;
}

struct Sea { @builtin(position) pos: vec4f, @location(0) p: vec3f, @location(1) flat_: vec2f }
/** 화면을 덮는 그물을 물에 비춰 놓는다. 어느 비율의 화면이든 빈틈이 없다. */
@vertex fn sea(@builtin(vertex_index) i: u32) -> Sea {
  let n = u32(u.grid);
  let g = (vec2f(f32(i % n), f32(i / n)) / (u.grid - 1.0) * 2.0 - 1.0) * 1.14;
  let d = u.ahead + u.right * g.x * u.tangent * u.wide + u.up * g.y * u.tangent;
  let p = u.eye.xz - d.xz * (u.eye.y / min(d.y, -0.02));
  var push = vec3f(0.0);
  for (var k = 0; k < i32(u.count); k++) { push += textureSampleLevel(moved, smp, p / u.lengths[k], k, 0.0).xyz; }
  push *= u.swell;
  let q = spot(p);
  push.y += textureSampleLevel(ripple, edge, q, 0.0).x * inside(q);
  let at = vec3f(p.x, 0.0, p.y) + push;
  return Sea(u.world * vec4f(at, 1.0), at, p);
}
fn hash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn noise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = p - i;
  let s = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2f(1.0, 0.0)), s.x), mix(hash(i + vec2f(0.0, 1.0)), hash(i + vec2f(1.0, 1.0)), s.x), s.y);
}
@fragment fn water(v: Sea) -> @location(0) vec4f {
  var s = vec2f(0.0);
  var froth = 0.0;
  for (var k = 0; k < i32(u.count); k++) {
    s += textureSample(slopes, smp, v.flat_ / u.lengths[k], k).xy;
    froth += textureSample(moved, smp, v.flat_ / u.lengths[k], k).w;
  }
  s *= u.swell;
  let q = spot(v.flat_);
  let r = textureSampleLevel(ripple, edge, q, 0.0) * inside(q);
  s += r.zw;
  let n = normalize(vec3f(-s.x, 1.0, -s.y));
  let to = normalize(u.eye - v.p);
  let cosine = max(dot(n, to), 0.0);
  let bounce = 0.03 + 0.97 * pow(1.0 - cosine, 5.0);
  let m = reflect(-to, n);
  var c = u.deep * (1.0 + 1.6 * clamp(v.p.y * 1.4 + 0.4 - s.y * 0.9, 0.0, 1.6)) + u.glow * 0.1 * clamp(v.p.y * 0.9 + length(s) * 0.45, 0.0, 1.0);
  c = mix(c, sky(vec3f(m.x, abs(m.y), m.z)), bounce * 1.6 + 0.05);
  c += vec3f(0.75, 0.85, 1.0) * pow(max(dot(m, u.moon), 0.0), 220.0) * 0.28;
  // 탄의 빛이 물에 비친다: 물결이 기운 만큼 비껴 보인다
  let near = textureSampleLevel(lamps, edge, q + n.xz * vec2f(0.03, 0.022), 0.0).rgb;
  let spread = textureSampleLevel(lamps, edge, q + n.xz * vec2f(0.12, 0.09), 0.0).rgb;
  c += (near * 0.2 + spread * (0.1 + 0.9 * pow(1.0 - cosine, 1.5))) * inside(q);
  let grain = noise(v.flat_ * 3.1) * 0.55 + noise(v.flat_ * 9.0) * 0.45;
  let cover = smoothstep(0.1, 0.8, froth * 0.4 + abs(r.y) * 0.07 + abs(r.x) * 0.5 - grain * 0.5);
  c = mix(c, (u.glow * 0.3 + vec3f(0.13, 0.16, 0.2)) + near * 0.35, cover * 0.24);
  // 다닐 수 있는 곳의 가장자리
  let z = (u.arena.y + u.arena.z) * 0.5;
  let box = abs(v.flat_ - vec2f(0.0, z)) - vec2f(u.arena.x, (u.arena.z - u.arena.y) * 0.5);
  let off = max(box.x, box.y);
  let dash_ = 0.55 + 0.45 * step(0.5, fract((v.flat_.x + v.flat_.y) * 0.8 + u.time * 0.25));
  c += u.glow * u.arena.w * exp(-abs(off) * 26.0) * dash_ * 0.55;
  c *= 1.0 - 0.3 * smoothstep(0.0, 3.0, off);
  return vec4f(c, 1.0);
}

// ---- 오리와 보스 ----
struct Toy { @builtin(position) pos: vec4f, @location(0) p: vec3f, @location(1) n: vec3f, @location(2) c: vec4f, @location(3) tint: vec4f }
@vertex fn toy(
  @location(0) q: vec3f, @location(1) n: vec3f, @location(2) c: vec4f, @location(3) sway: f32,
  @location(4) a: vec4f, @location(5) b: vec4f, @location(6) d: vec4f, @location(7) e: vec4f, @location(8) tint: vec4f,
) -> Toy {
  var o = q;
  let t = u.time * 3.0 + q.x * 1.7 + q.z * 1.3;
  o += vec3f(sin(t), cos(t * 0.8) * 0.6, cos(t * 1.1)) * sway * 0.16;
  let m = mat3x3f(a.xyz, b.xyz, d.xyz);
  let p = m * o + e.xyz;
  return Toy(u.world * vec4f(p, 1.0), p, normalize(m * n), c, tint);
}
@fragment fn paint(v: Toy) -> @location(0) vec4f {
  let n = normalize(v.n);
  let to = normalize(u.eye - v.p);
  let light = max(dot(n, u.moon) * 0.62 + 0.14, 0.0);
  let q = spot(v.p.xz + n.xz * 0.7);
  let lamp = textureSampleLevel(lamps, edge, q, 0.0).rgb;
  var c = v.c.rgb * (vec3f(0.95, 0.95, 1.05) * light + u.glow * 0.14 + 0.06 + lamp * 0.35);
  c += pow(max(dot(n, normalize(u.moon + to)), 0.0), 60.0) * 0.35;
  c += u.glow * pow(1.0 - max(dot(n, to), 0.0), 3.0) * 0.4;
  c = mix(c, v.c.rgb * 2.2, v.c.a);
  c *= mix(0.35, 1.0, smoothstep(-0.25, 0.25, v.p.y));
  return vec4f(c + v.tint.rgb, 1.0);
}

// ---- 탄, 불꽃, 고리, 벼락 ----
struct I {
  @location(0) at: vec4f,     // 자리 셋, 크기
  @location(1) color: vec4f,  // 색, 종류
  @location(2) more: vec4f,   // 각도, 길이의 배, 세기, 물에 비치는 빛
}
struct S { @builtin(position) pos: vec4f, @location(0) q: vec2f, @location(1) @interpolate(flat) color: vec4f, @location(2) @interpolate(flat) more: vec4f }
fn corner(i: u32) -> vec2f { return array<vec2f, 6>(vec2f(-1, -1), vec2f(1, -1), vec2f(1, 1), vec2f(-1, -1), vec2f(1, 1), vec2f(-1, 1))[i]; }
@vertex fn sprite(@builtin(vertex_index) i: u32, b: I) -> S {
  let q = corner(i);
  let t = vec2f(sin(b.more.x), cos(b.more.x));
  let e = q * vec2f(b.more.y, 1.0) * b.at.w;
  let w = t * e.x + vec2f(-t.y, t.x) * e.y;      // 물 위의 (x, z) 방향
  var p = b.at.xyz;
  if (b.color.w >= 4.0) { p += vec3f(w.x, 0.0, w.y); }
  else { p += u.right * w.x - u.up * w.y; }
  return S(u.world * vec4f(p, 1.0), q, b.color, b.more);
}
@fragment fn shine(v: S) -> @location(0) vec4f {
  let d = length(v.q);
  let k = v.more.z;
  let c = v.color.rgb;
  let kind = i32(v.color.w + 0.5);
  if (kind == 0) { // 보통 탄: 흰 속과 진한 테
    let core = smoothstep(0.27, 0.19, d);
    let rim = smoothstep(0.52, 0.46, d);
    let halo = pow(max(1.0 - d, 0.0), 2.6) * 0.6;
    return vec4f((mix(c * 1.25, vec3f(1.25), core) * rim + c * halo * (1.0 - rim)) * k, max(rim, halo * 0.35) * k);
  }
  if (kind == 1) { // 금빛: 도는 별
    let a = atan2(v.q.y, v.q.x) + u.time * 5.0;
    let star = d * (1.0 + 0.42 * cos(a * 4.0));
    let core = smoothstep(0.42, 0.34, star);
    let rim = smoothstep(0.62, 0.54, star);
    let ring = smoothstep(0.07, 0.0, abs(d - 0.86 - 0.05 * sin(u.time * 20.0)));
    let halo = pow(max(1.0 - d, 0.0), 2.0) * 0.8;
    return vec4f(mix(c * 1.7, vec3f(1.7, 1.45, 0.75), core) * rim + c * (halo * (1.0 - rim) + ring * 1.2), max(rim, max(halo * 0.3, ring * 0.7)));
  }
  if (kind == 2) { // 터질 탄: more.z 가 남은 정도
    let rim = smoothstep(0.72, 0.68, d);
    let ring = smoothstep(0.05, 0.0, abs(d - mix(0.7, 0.98, k)));
    let blink = 0.6 + 0.4 * sin(u.time * mix(60.0, 14.0, k));
    let dark = smoothstep(0.5, 0.44, d);
    return vec4f(mix(c * 1.6, c * 0.25 + vec3f(1.4, 0.5, 0.4) * blink * (1.0 - k), dark) * rim + c * ring * 1.5, max(rim, ring * 0.8));
  }
  if (kind == 3) { // 불꽃
    let g = pow(max(1.0 - d, 0.0), 1.8) * k;
    return vec4f(c * g, g * 0.3);
  }
  if (kind == 4) { // 물 위로 번지는 고리
    let g = smoothstep(0.16, 0.0, abs(d - 0.84)) * k;
    return vec4f(c * g * 1.5, g * 0.35);
  }
  if (kind == 5) { // 맞는 점
    let core = smoothstep(0.3, 0.22, d);
    let rim = smoothstep(0.5, 0.42, d);
    return vec4f(mix(c, vec3f(2.2), core) * rim, rim);
  }
  if (kind == 6) { // 벼락의 예고. more.z 가 남은 정도
    let e = abs(v.q.y);
    let line = smoothstep(0.1, 0.02, abs(e - 0.95)) + 0.16 + 0.35 * step(k, e);
    return vec4f(c * line * 0.75, 0.2);
  }
  if (kind == 7) { // 벼락
    let j = (noise(vec2f(v.q.x * 40.0, floor(u.time * 45.0))) - 0.5) * 0.5;
    let e = abs(v.q.y - j);
    let g = exp(-e * 5.0) * 2.4 + smoothstep(1.0, 0.8, abs(v.q.y)) * 0.6;
    return vec4f((c * g + vec3f(1.6) * exp(-e * 16.0)) * k, min(g, 1.0) * k * 0.7);
  }
  // 8: 방어막과 스침 게이지. more.y 는 그대로 1, more.w 가 채운 정도
  let a = atan2(v.q.x, v.q.y) / 6.2831853 + 0.5;
  let g = smoothstep(0.07, 0.0, abs(d - 0.88)) * k * mix(0.16, 1.0, step(a, v.more.w));
  return vec4f(c * g * 1.6, g * 0.6);
}

// 위에서 본 빛의 그림. 바다가 이것을 비춘다
@vertex fn lamp(@builtin(vertex_index) i: u32, b: I) -> S {
  let q = corner(i);
  let t = vec2f(sin(b.more.x), cos(b.more.x));
  let long = b.color.w >= 6.0 && b.color.w < 7.5;
  let wide = select(vec2f(max(b.at.w * 3.4, 0.5)), vec2f(b.more.y * b.at.w, b.at.w * 3.0), long);
  let e = q * wide;
  let p = (b.at.xz + t * e.x + vec2f(-t.y, t.x) * e.y - u.region.zw) / u.region.xy;
  let keep = select(0.0, 1.0, b.more.w > 0.0 && b.color.w != 8.0);
  return S(vec4f(p.x * keep, -p.y * keep, 0.5, 1.0), q, b.color, b.more);
}
@fragment fn cast_light(v: S) -> @location(0) vec4f {
  let long = v.color.w >= 6.0;
  let d = select(length(v.q), abs(v.q.y), long);
  let g = pow(max(1.0 - d, 0.0), 2.0) * v.more.w;
  return vec4f(v.color.rgb * g, 1.0);
}
