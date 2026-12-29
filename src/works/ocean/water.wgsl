struct U {
  world: mat4x4f,
  eye: vec3f, time: f32,
  sun: vec3f, chop: f32,
  right: vec3f, wide: f32,
  up: vec3f, tangent: f32,
  ahead: vec3f, block: f32,       // 0 끝없는 바다, 그 밖에는 물덩이의 반쪽 길이
  size: vec2f, count: f32, waves: f32, // 겹의 수, 직접 더하는 파도의 수 (0 이면 푸리에)
  grid: vec2f, span: f32, yaw: f32,
  foam: f32, mirror: f32, view: f32, split: f32,
  lengths: vec4f,
  duck: vec4f,                    // 자리 둘, 크기, 마릿수
  list: array<vec4f, 24>,         // 방향 둘, 물결수, 높이
}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var moved: texture_2d_array<f32>;
@group(0) @binding(3) var slopes: texture_2d_array<f32>;

struct Wave { push: vec3f, slope: vec4f }
/** 파도 몇 개를 그대로 더한다 (거스트너). */
fn direct(p: vec2f) -> Wave {
  var o = Wave(vec3f(0.0), vec4f(0.0));
  for (var i = 0; i < i32(u.waves); i++) {
    let v = u.list[i];
    if (u.split > 0.5 && (i == 0) != (p.y > 0.0)) { continue; }
    let a = dot(v.xy, p) * v.z - sqrt(9.81 * v.z) * u.time;
    let s = sin(a);
    let c = cos(a);
    o.push += vec3f(-u.chop * v.x * s, c, -u.chop * v.y * s) * v.w;
    o.slope += vec4f(-v.x * s, -v.y * s, -u.chop * v.x * v.x * c, -u.chop * v.y * v.y * c) * v.w * v.z;
  }
  return o;
}
fn wave(p: vec2f, away: f32) -> Wave {
  if (u.waves > 0.5) { return direct(p); }
  var o = Wave(vec3f(0.0), vec4f(0.0));
  for (var i = 0; i < i32(u.count); i++) {
    let cell = u.lengths[i] * __INV__;
    let lod = clamp(log2(max(away * u.grid.x / cell, 1.0)), 0.0, 6.0);
    o.push += textureSampleLevel(moved, smp, p / u.lengths[i], i, lod).xyz;
    o.slope += textureSampleLevel(slopes, smp, p / u.lengths[i], i, lod);
  }
  return o;
}

fn sky(d: vec3f) -> vec3f {
  let day = smoothstep(0.02, 0.6, u.sun.y);
  let low = mix(vec3f(1.0, 0.55, 0.32), vec3f(0.72, 0.84, 0.95), day);
  let high = mix(vec3f(0.17, 0.27, 0.5), vec3f(0.16, 0.38, 0.78), day);
  let near = max(dot(d, u.sun), 0.0);
  var c = mix(low, high, pow(clamp(d.y, 0.0, 1.0), 0.55));
  c += mix(vec3f(0.9, 0.35, 0.1), vec3f(0.3, 0.3, 0.25), day) * pow(near, 7.0) * 0.55;
  return c;
}
const GLOW = vec3f(1.0, 0.78, 0.5);
fn tone(c: vec3f) -> vec3f { return pow(1.0 - exp(-c * 1.35), vec3f(1.0 / 1.25)); }

struct V { @builtin(position) pos: vec4f, @location(0) p: vec3f, @location(1) flat_: vec2f }
@vertex fn sea(@builtin(vertex_index) i: u32) -> V {
  let nx = u32(u.grid.y);
  let g = vec2f(f32(i % nx), f32(i / nx)) / (u.grid.y - 1.0);
  var p: vec2f;
  var away = 0.0;
  if (u.block > 0.0) { p = (g * 2.0 - 1.0) * u.block; }
  else { // 부채꼴: 가까울수록 촘촘하게
    away = 0.6 * pow(9000.0, g.y);
    let a = u.yaw + (g.x - 0.5) * u.span;
    p = u.eye.xz + vec2f(sin(a), cos(a)) * away;
  }
  let w = wave(p, away);
  let q = vec3f(p.x, 0.0, p.y) + w.push;
  return V(u.world * vec4f(q, 1.0), q, p);
}
fn hash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn noise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = p - i;
  let s = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2f(1.0, 0.0)), s.x), mix(hash(i + vec2f(0.0, 1.0)), hash(i + vec2f(1.0, 1.0)), s.x), s.y);
}
@fragment fn water(v: V) -> @location(0) vec4f {
  var s = vec4f(0.0);
  var froth = 0.0;
  if (u.waves > 0.5) { s = direct(v.flat_).slope; }
  else {
    for (var i = 0; i < i32(u.count); i++) {
      let uv = v.flat_ / u.lengths[i];
      s += textureSample(slopes, smp, uv, i);
      froth += textureSample(moved, smp, uv, i).w;
    }
  }
  let away = distance(u.eye, v.p);
  var n = normalize(vec3f(-s.x / max(1.0 + s.z, 0.2), 1.0, -s.y / max(1.0 + s.w, 0.2)));
  let to = (u.eye - v.p) / away;
  if (dot(n, to) < 0.02) { n = normalize(n + to * (0.02 - dot(n, to))); }
  let cosine = max(dot(n, to), 0.0);
  let bounce = 0.02 + 0.98 * pow(1.0 - cosine, 5.0);         // 비스듬할수록 거울이 된다
  var r = reflect(-to, n);
  r.y = abs(r.y);
  let day = smoothstep(0.02, 0.6, u.sun.y);
  let deep = mix(vec3f(0.02, 0.055, 0.1), vec3f(0.01, 0.1, 0.17), day);
  let green = mix(vec3f(0.05, 0.3, 0.28), vec3f(0.05, 0.42, 0.42), day);
  // 물마루가 얇아서 해가 비쳐 든다
  let crest = clamp(v.p.y * 0.35 + 0.25, 0.0, 1.2);
  let through = pow(max(dot(-to, normalize(vec3f(u.sun.x, 0.0, u.sun.z))), 0.0), 3.0) * 0.8 + 0.2;
  let inside = deep + green * crest * through * (0.35 + 0.65 * cosine);
  let h = max(dot(r, u.sun), 0.0);
  let sharp = mix(900.0, 90.0, smoothstep(5.0, 400.0, away)); // 멀면 잔물결이 뭉개지니 반짝임도 넓게
  let glint = GLOW * pow(h, sharp) * mix(14.0, 3.0, smoothstep(5.0, 400.0, away));
  var c = inside;
  if (u.mirror > 0.5) { c = mix(inside, sky(r) + glint, bounce); }
  if (u.foam > 0.5 && u.waves < 0.5) {
    let grain = noise(v.flat_ * 2.3) * 0.5 + noise(v.flat_ * 7.1) * 0.3 + noise(v.flat_ * 19.0) * 0.2;
    let cover = smoothstep(0.0, 0.45, froth - grain * 0.75) * mix(1.0, 0.5, smoothstep(100.0, 900.0, away));
    let white = mix(vec3f(0.85, 0.68, 0.62), vec3f(0.95), day);
    c = mix(c, white * (0.75 + 0.25 * n.y), cover * 0.92);
  }
  if (u.block > 0.0) { return vec4f(tone(c), 1.0); }
  let level = normalize(vec3f(-to.x, 0.0, -to.z));
  c = mix(c, sky(level), 1.0 - exp(-away / 2600.0));
  if (u.view > 2.5) { // 타일의 경계
    let e = abs(fract(v.flat_ / u.lengths.x) - 0.5) * u.lengths.x;
    c = mix(c, vec3f(1.6, 0.9, 0.1), step(0.5 * u.lengths.x - max(0.25, away * 0.0016), max(e.x, e.y)));
  }
  return vec4f(tone(c), 1.0);
}

// 물덩이의 옆면
struct S { @builtin(position) pos: vec4f, @location(0) p: vec3f, @location(1) top: f32 }
@vertex fn side(@builtin(vertex_index) i: u32) -> S {
  let cells = u32(u.grid.y) - 1u;
  let q = i / 6u;
  let c = array<vec2u, 6>(vec2u(0, 0), vec2u(1, 0), vec2u(1, 1), vec2u(0, 0), vec2u(1, 1), vec2u(0, 1))[i % 6u];
  let t = (f32(q % cells + c.x) / f32(cells)) * 2.0 - 1.0;
  let p = array<vec2f, 4>(vec2f(t, 1.0), vec2f(1.0, -t), vec2f(-t, -1.0), vec2f(-1.0, t))[q / cells] * u.block;
  let w = wave(p, 0.0);
  let top = vec3f(p.x, 0.0, p.y) + w.push;
  let at = select(vec3f(p.x, -u.block * 0.42, p.y), top, c.y == 1u);
  return S(u.world * vec4f(at, 1.0), at, w.push.y);
}
@fragment fn wall(v: S) -> @location(0) vec4f {
  let n = normalize(cross(dpdx(v.p), dpdy(v.p)));
  let d = max(v.top - v.p.y, 0.0);
  var c = mix(vec3f(0.1, 0.5, 0.56), vec3f(0.015, 0.1, 0.2), 1.0 - exp(-d * 5.0 / u.block));
  c *= 0.85 + 0.3 * abs(n.x);
  c += vec3f(0.35, 0.55, 0.55) * exp(-d * 60.0 / u.block);
  return vec4f(tone(c), 1.0);
}

// 고무 오리: 물에 실려 다닌다
struct D { @builtin(position) pos: vec4f, @location(0) p: vec3f, @location(1) n: vec3f, @location(2) q: vec3f }
@vertex fn duck(@location(0) q: vec3f, @location(1) n: vec3f, @builtin(instance_index) i: u32) -> D {
  var at = u.duck.xy;
  if (i == 1u) { at = vec2f(at.x, -at.y); }
  let w = wave(at, 0.0);
  let up = normalize(vec3f(-w.slope.x, 1.0, -w.slope.y));
  let z = normalize(cross(select(vec3f(-0.75, 0.0, 0.66), vec3f(0.94, 0.0, -0.34), u.block > 0.0), up));
  let turn = mat3x3f(cross(up, z), up, z);
  let p = vec3f(at.x, 0.0, at.y) + w.push + turn * (q - vec3f(0.0, 0.2, 0.0)) * u.duck.z;
  return D(u.world * vec4f(p, 1.0), p, turn * n, q);
}
@fragment fn rubber(v: D) -> @location(0) vec4f {
  let n = normalize(v.n);
  let to = normalize(u.eye - v.p);
  var c = vec3f(1.0, 0.76, 0.1);
  if (v.q.z > 0.665 && v.q.y > 0.7 && v.q.y < 1.0) { c = vec3f(0.95, 0.36, 0.08); }
  if (length((vec2f(abs(v.q.x), v.q.y) - vec2f(0.17, 1.04)) / vec2f(0.06, 0.075)) < 1.0 && v.q.z > 0.4) { c = vec3f(0.03); }
  let day = smoothstep(0.02, 0.6, u.sun.y);
  let lit = mix(GLOW, vec3f(1.0, 0.96, 0.88), day) * max(dot(n, u.sun) * 0.8 + 0.2, 0.0) + sky(vec3f(n.x, abs(n.y), n.z)) * 0.62;
  let shine = pow(max(dot(n, normalize(u.sun + to)), 0.0), 70.0) * 0.6;
  return vec4f(tone(c * lit + shine), 1.0);
}

struct F { @builtin(position) pos: vec4f, @location(0) uv: vec2f }
@vertex fn full(@builtin(vertex_index) i: u32) -> F {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0;
  return F(vec4f(p, 1.0, 1.0), p);
}
@fragment fn above(v: F) -> @location(0) vec4f {
  let d = normalize(u.ahead + u.right * v.uv.x * u.tangent * u.wide + u.up * v.uv.y * u.tangent);
  if (u.block > 0.0) { return vec4f(mix(vec3f(0.87, 0.9, 0.93), vec3f(0.66, 0.76, 0.84), v.uv.y * 0.5 + 0.5), 1.0); }
  var c = sky(vec3f(d.x, max(d.y, 0.0), d.z));
  let s = dot(d, u.sun);
  c += GLOW * (smoothstep(0.99985, 0.99992, s) * 6.0 + pow(max(s, 0.0), 700.0) * 0.8);
  return vec4f(tone(c), 1.0);
}

// 스펙트럼과 높이를 나란히
@group(0) @binding(4) var<storage, read> start: array<vec4f>;
@fragment fn maps(v: F) -> @location(0) vec4f {
  let tall = u.size.y > u.size.x;
  let box = select(vec2f(u.size.x * 0.5, u.size.y), vec2f(u.size.x, u.size.y * 0.5), tall);
  let px = v.pos.xy;
  let second = select(px.x > box.x, px.y > box.y, tall);
  let local = px - select(vec2f(0.0), select(vec2f(box.x, 0.0), vec2f(0.0, box.y), tall), second);
  let side = min(box.x, box.y) * 0.8;
  let uv = (local - box * vec2f(0.5, 0.54)) / side + 0.5;
  let bg = vec3f(0.075, 0.085, 0.12);
  if (any(uv < vec2f(0.0)) || any(uv > vec2f(1.0))) { return vec4f(bg, 1.0); }
  let n = i32(1.0 / __INV__);
  if (!second) { // 가운데가 가장 긴 파도. 가운데 언저리만 키워 본다
    let q = (vec2i(floor((uv - 0.5) * f32(n) * 0.5)) + n) % n;
    let e = length(start[q.y * n + q.x].xy);
    let t = clamp(log(e * 400.0 + 1.0) * 0.32, 0.0, 1.0);
    return vec4f(mix(mix(vec3f(0.03, 0.04, 0.09), vec3f(0.1, 0.45, 0.65), smoothstep(0.0, 0.5, t)), vec3f(1.0, 0.92, 0.6), smoothstep(0.4, 1.0, t)), 1.0);
  }
  let h = textureSampleLevel(moved, smp, uv, 0, 0.0).y;
  let t = clamp(h * 0.28 + 0.5, 0.0, 1.0);
  return vec4f(mix(mix(vec3f(0.02, 0.1, 0.25), vec3f(0.1, 0.5, 0.62), smoothstep(0.0, 0.55, t)), vec3f(0.97, 0.98, 0.93), smoothstep(0.45, 1.0, t)), 1.0);
}
