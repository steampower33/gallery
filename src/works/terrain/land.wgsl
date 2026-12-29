struct U {
  world: mat4x4f,
  eye: vec3f, cell: f32,          // 지도 한 칸의 너비 (미터)
  sun: vec3f, block: f32,
  right: vec3f, wide: f32,
  up: vec3f, tangent: f32,
  ahead: vec3f, morph: f32,
  size: vec2f, grid: f32, levels: f32, // 고리 하나의 칸 수, 고리의 수
  paint: f32, tri: f32, fog: f32, view: f32,
  shadow: f32, coarse: f32, snow: f32, extent: f32, // extent: 지도 한 변 (미터)
  rise: f32, tall: f32, pad: vec2f, // 높이 한 칸은 몇 미터인가
}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var heights: texture_2d<f32>;
@group(0) @binding(3) var shapes: texture_2d<f32>;
@group(0) @binding(4) var rock: texture_2d<f32>;

fn one(p: vec2f, level: i32) -> f32 {
  let n = i32(textureDimensions(heights, level).x);
  let q = p / u.extent * f32(n) - 0.5;
  let c = vec2i(floor(q));
  let f = q - floor(q);
  let a = (c % n + n) % n;
  let b = (a + 1) % n;
  return mix(mix(textureLoad(heights, a, level).x, textureLoad(heights, vec2i(b.x, a.y), level).x, f.x),
             mix(textureLoad(heights, vec2i(a.x, b.y), level).x, textureLoad(heights, b, level).x, f.x), f.y);
}
/** 지도에서 높이를 읽는다. 멀수록 작게 줄인 지도에서. */
fn height(p: vec2f, lod: f32) -> f32 {
  let l = i32(floor(lod));
  let f = lod - floor(lod);
  let a = one(p, l);
  return select(mix(a, one(p, l + 1), f), a, f == 0.0) * u.rise;
}

struct V { @builtin(position) pos: vec4f, @location(0) p: vec3f, @location(1) grid: vec2f, @location(2) level: f32, @location(3) bend: f32 }
const CORNERS = array<vec2f, 6>(vec2f(0, 0), vec2f(0, 1), vec2f(1, 1), vec2f(0, 0), vec2f(1, 1), vec2f(1, 0));

// 카메라를 둘러싼 네모 고리들. 바깥 고리일수록 칸이 두 배씩 커진다
@vertex fn rings(@builtin(vertex_index) i: u32, @builtin(instance_index) k: u32) -> V {
  let level = f32(k) + u.coarse;
  let w = u.cell * exp2(level);
  let m = u.grid;
  let q = i / 6u;
  let cell = vec2f(f32(q % u32(m)), f32(q / u32(m))) - m * 0.5;
  let middle = floor(u.eye.xz / (2.0 * w)) * 2.0;       // 두 칸씩 건너뛰며 따라온다
  if (k > 0u) { // 안쪽 고리가 덮는 자리는 비운다
    let inner = floor(u.eye.xz / w) * w;
    let d = abs((middle + cell + 0.5) * w - inner);
    if (max(d.x, d.y) < m * 0.25 * w) { return V(vec4f(2.0, 2.0, 2.0, 1.0), vec3f(0.0), vec2f(0.0), 0.0, 0.0); }
  }
  var g = middle + cell + CORNERS[i % 6u];
  let away = max(abs(g.x * w - u.eye.x), abs(g.y * w - u.eye.z)) / w;
  let edge = m * 0.5 - 2.0;
  let bend = clamp((away - edge * 0.65) / (edge * 0.35), 0.0, 1.0) * u.morph;
  g -= fract(g * 0.5) * 2.0 * bend;                     // 홀수 번째 점이 짝수 번째로 스르르 합쳐진다
  let p = g * w;
  let at = vec3f(p.x, height(p, level + bend), p.y);
  return V(u.world * vec4f(at, 1.0), at, g, f32(k), bend);
}
// 잘라 낸 땅덩이
@vertex fn slab(@builtin(vertex_index) i: u32) -> V {
  let m = u32(u.block);
  let q = i / 6u;
  let g = vec2f(f32(q % m), f32(q / m)) + CORNERS[i % 6u];
  let p = (g / f32(m) - 0.5) * u.extent;
  let at = vec3f(p.x, height(p, u.coarse), p.y);
  return V(u.world * vec4f(at, 1.0), at, g, 0.0, 0.0);
}
@vertex fn side(@builtin(vertex_index) i: u32) -> V {
  let m = u32(u.block);
  let q = i / 6u;
  let c = CORNERS[i % 6u];
  let t = (f32(q % m) + c.x) / f32(m) - 0.5;
  let p = array<vec2f, 4>(vec2f(t, 0.5), vec2f(0.5, -t), vec2f(-t, -0.5), vec2f(-0.5, t))[q / m] * u.extent;
  let h = height(p, u.coarse);
  let at = vec3f(p.x, select(-u.extent * 0.07, h, c.y > 0.5), p.y);
  return V(u.world * vec4f(at, 1.0), at, vec2f(0.0), 0.0, h);
}

fn sky(d: vec3f) -> vec3f {
  let y = clamp(d.y, 0.0, 1.0);
  let near = max(dot(d, u.sun), 0.0);
  let c = mix(vec3f(0.78, 0.84, 0.9), vec3f(0.2, 0.42, 0.78), pow(y, 0.5));
  return c + vec3f(1.0, 0.72, 0.42) * (pow(near, 6.0) * 0.28 + pow(near, 900.0) * 5.0);
}
fn tone(c: vec3f) -> vec3f { return pow(1.0 - exp(-c * 1.5), vec3f(1.0 / 1.35)); }

fn lit(p: vec3f) -> f32 { // 해 쪽으로 걸어가며 산에 가리는지 본다
  var least = 1.0;
  var t = u.cell * 1.5;
  for (var i = 0; i < 26; i++) {
    let q = p + u.sun * t;
    let lod = log2(max(t / u.cell * 0.06, 1.0));
    let h = textureSampleLevel(shapes, smp, q.xz / u.extent, lod).w * u.rise;
    least = min(least, (q.y - h) / (t * 0.05) + 0.6);
    if (least < 0.0) { return 0.0; }
    t *= 1.23;
  }
  return clamp(least, 0.0, 1.0);
}
/** 바위 그림을 세 방향에서 찍어 섞는다. 법선이 향하는 쪽의 것이 주로 보인다. */
fn stone(p: vec3f, n: vec3f, size: f32) -> vec3f {
  let q = p / size;
  let x = textureSample(rock, smp, q.zy).rgb;
  let y = textureSample(rock, smp, q.xz).rgb;
  let z = textureSample(rock, smp, q.xy).rgb;
  if (u.tri < 0.5) { return y; }
  var w = max(7.0 * (abs(n) - 0.2), vec3f(0.0));
  w /= w.x + w.y + w.z;
  return x * w.x + y * w.y + z * w.z;
}
@fragment fn ground(v: V) -> @location(0) vec4f {
  let s = textureSample(shapes, smp, v.p.xz / u.extent);
  let n = normalize(vec3f(-s.x * u.tall, 1.0, -s.y * u.tall));
  let away = distance(v.p, u.eye);
  let near = stone(v.p, n, 230.0);
  let far = stone(v.p, n, 900.0);
  let grain = mix(near, far, smoothstep(300.0, 2500.0, away) * 0.7);
  let high = v.p.y / (u.rise * __TALL__);
  var c = vec3f(0.62, 0.58, 0.53);
  if (u.paint > 0.5) {
    let rough = grain.r - 0.5;
    c = vec3f(0.42, 0.37, 0.33) * (0.55 + 0.9 * grain);
    let grass = mix(vec3f(0.13, 0.24, 0.07), vec3f(0.3, 0.33, 0.12), smoothstep(0.25, 0.6, high + rough * 0.3)) * (0.7 + 0.6 * grain.g);
    c = mix(c, grass, smoothstep(0.76, 0.86, n.y + rough * 0.12) * smoothstep(0.72, 0.55, high + rough * 0.2));
    let bed = smoothstep(9.5, 11.5, s.z);                // 물이 많이 지나간 자리는 자갈과 모래
    c = mix(c, vec3f(0.5, 0.46, 0.38) * (0.7 + 0.6 * grain), bed * 0.75 * smoothstep(0.7, 0.85, n.y));
    c = mix(c, vec3f(0.93, 0.95, 1.0), smoothstep(0.62, 0.74, n.y + rough * 0.25) * smoothstep(u.snow - 0.06, u.snow + 0.06, high + rough * 0.16));
  } else if (u.paint < -0.5) { c = grain; }
  let sun = max(dot(n, u.sun), 0.0) * select(1.0, lit(v.p + n * u.cell * 0.4), u.shadow > 0.5);
  var light = vec3f(1.0, 0.87, 0.68) * sun * 1.7 + vec3f(0.3, 0.4, 0.56) * (0.4 + 0.35 * n.y);
  c *= light;
  if (u.view > 0.5 && u.view < 1.5) { // 고리와 삼각형
    let hue = array<vec3f, 4>(vec3f(0.95, 0.45, 0.35), vec3f(0.95, 0.8, 0.35), vec3f(0.4, 0.75, 0.5), vec3f(0.4, 0.6, 0.95))[u32(v.level) % 4u];
    c = mix(c, hue * (0.35 + 0.65 * sun), 0.75);
  }
  if (u.view > 0.5) {
    let w = fwidth(v.grid);
    let f = abs(fract(v.grid + 0.5) - 0.5) / w;
    let d = abs(fract(v.grid.x - v.grid.y + 0.5) - 0.5) / fwidth(v.grid.x - v.grid.y);
    let line = 1.0 - smoothstep(0.4, 1.3, min(min(f.x, f.y), d));
    c = mix(c, vec3f(0.05, 0.06, 0.09), line * 0.7 * smoothstep(0.6, 0.15, max(w.x, w.y)));
  }
  if (u.block < 0.5) {
    let d = (v.p - u.eye) / away;
    let thick = 1.0 - exp(-away / 12000.0 * exp(-max(v.p.y, 0.0) / 1600.0) * u.fog * 1.4);
    c = mix(c, sky(vec3f(d.x, max(d.y, 0.02), d.z)), thick);
  }
  return vec4f(tone(c), 1.0);
}
@fragment fn wall(v: V) -> @location(0) vec4f {
  let n = normalize(cross(dpdx(v.p), dpdy(v.p)));
  let bands = sin(v.p.y * 0.016 + sin(v.p.x * 0.0016 + v.p.z * 0.0013) * 2.0) * 0.5 + 0.5;
  var c = mix(vec3f(0.36, 0.27, 0.21), vec3f(0.56, 0.45, 0.35), smoothstep(0.35, 0.65, bands));
  c = mix(c, vec3f(0.24, 0.2, 0.14), smoothstep(45.0, 20.0, v.bend - v.p.y));
  return vec4f(tone(c * (0.55 + 0.4 * abs(n.z))), 1.0);
}

struct F { @builtin(position) pos: vec4f, @location(0) uv: vec2f }
@vertex fn full(@builtin(vertex_index) i: u32) -> F {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0;
  return F(vec4f(p, 1.0, 1.0), p);
}
@fragment fn above(v: F) -> @location(0) vec4f {
  if (u.block > 0.5) { return vec4f(mix(vec3f(0.87, 0.9, 0.93), vec3f(0.66, 0.76, 0.84), v.uv.y * 0.5 + 0.5), 1.0); }
  let d = normalize(u.ahead + u.right * v.uv.x * u.tangent * u.wide + u.up * v.uv.y * u.tangent);
  if (u.view > 0.5 && d.y < -0.06) { return vec4f(1.0, 0.15, 0.75, 1.0); } // 틈이 있으면 분홍이 비친다
  return vec4f(tone(sky(d)), 1.0);
}
