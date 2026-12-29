struct U {
  world: mat4x4f,
  eye: vec3f, alpha: f32,        // 불투명도에 곱하는 값
  size: vec2f, layers: f32, weigh: f32,
  view: f32, room: f32, lens: f32, pad: f32,
}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var solidDepth: texture_depth_2d; // 불투명한 것들의 깊이

struct V { @builtin(position) pos: vec4f, @location(0) p: vec3f, @location(1) n: vec3f, @location(2) color: vec4f, @location(3) uv: vec2f }
@vertex fn vs(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) color: vec4f, @location(3) uv: vec2f) -> V {
  return V(u.world * vec4f(p, 1.0), p, n, color, uv);
}
const SUN = vec3f(0.45, 0.78, 0.43);

@fragment fn solid(v: V) -> @location(0) vec4f {
  var c = v.color.rgb;
  let n = normalize(v.n) * select(-1.0, 1.0, dot(v.n, u.eye - v.p) > 0.0);
  if (v.color.a < 0.0) { // 바탕의 바둑판
    let q = select(v.p.xz, v.p.xy, abs(v.n.z) > 0.5) * 2.0;
    let k = (i32(floor(q.x)) + i32(floor(q.y))) & 1;
    c = select(vec3f(0.82, 0.79, 0.76), vec3f(0.96, 0.94, 0.9), k == 0);
    let r = length(v.p.xz);
    if (abs(v.n.z) < 0.5) { c *= mix(0.72, 1.0, smoothstep(0.2, 1.9, r)); }
    return vec4f(c * 0.92, 1.0);
  }
  return vec4f(c * (0.45 + 0.65 * max(dot(n, SUN), 0.0)), 1.0);
}

/** 유리 한 겹의 색과 불투명도. */
fn glass(v: V) -> vec4f {
  let eye = normalize(u.eye - v.p);
  var n = normalize(v.n);
  n *= select(-1.0, 1.0, dot(n, eye) > 0.0);
  let graze = pow(1.0 - dot(n, eye), 3.0);
  let h = normalize(SUN + eye);
  let edge = min(min(v.uv.x, 1.0 - v.uv.x) * 6.0, min(v.uv.y, 1.0 - v.uv.y) * 9.0);
  let rim = smoothstep(0.5, 0.0, edge) * 0.25;           // 가장자리는 조금 두껍다
  let shine = 0.45 * pow(max(dot(n, h), 0.0), 90.0);
  let c = v.color.rgb * (0.5 + 0.6 * abs(dot(n, SUN))) * (1.0 - 0.35 * rim * 4.0) + vec3f(shine);
  let a = clamp((v.color.a + 0.35 * graze + rim + shine * 0.5) * u.alpha, 0.0, 1.0);
  return vec4f(min(c, vec3f(1.0)), a);
}
fn hidden(pos: vec4f) -> bool { return pos.z > textureLoad(solidDepth, vec2i(pos.xy), 0); }

// 0. 온 순서대로 덮는다: 색 x 불투명도 + 뒤 x (1 - 불투명도)
@fragment fn over(v: V) -> @location(0) vec4f {
  let g = glass(v);
  return vec4f(g.rgb * g.a, g.a);
}

// 1. 껍질 벗기기: 지난번에 벗긴 것보다 뒤에 있는 것 가운데 가장 앞의 것만 남긴다
@group(1) @binding(0) var peeled: texture_depth_2d;
@fragment fn peel(v: V) -> @location(0) vec4f {
  if (hidden(v.pos) || v.pos.z <= textureLoad(peeled, vec2i(v.pos.xy), 0)) { discard; }
  let g = glass(v);
  return vec4f(g.rgb * g.a, g.a);
}

// 2. 픽셀마다 줄 세우기: 겹마다 쪽지를 남기고, 앞의 쪽지가 어디 있는지 적는다
@group(1) @binding(0) var<storage, read_write> heads: array<atomic<u32>>; // 맨 앞은 쪽지의 수, 그다음부터 픽셀마다의 마지막 쪽지
@group(1) @binding(1) var<storage, read_write> notes: array<u32>;         // 셋씩: 색, 깊이, 앞의 쪽지
@fragment fn write(v: V) {
  if (hidden(v.pos)) { return; }
  let i = atomicAdd(&heads[0], 1u) + 1u;
  if (f32(i) >= u.room) { return; }                       // 자리가 모자라면 버린다
  let pixel = u32(v.pos.y) * u32(u.size.x) + u32(v.pos.x) + 1u;
  let before = atomicExchange(&heads[pixel], i);
  notes[i * 3u] = pack4x8unorm(glass(v));
  notes[i * 3u + 1u] = bitcast<u32>(v.pos.z);
  notes[i * 3u + 2u] = before;
}
@vertex fn full(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0, 0.0, 1.0);
}
const MOST = 24u;
@fragment fn sort(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  var z: array<f32, MOST>;
  var c: array<u32, MOST>;
  var n = 0u;
  var i = atomicLoad(&heads[u32(pos.y) * u32(u.size.x) + u32(pos.x) + 1u]);
  while (i != 0u && n < MOST) { // 쪽지를 따라가며 먼 것부터 끼워 넣는다
    let d = bitcast<f32>(notes[i * 3u + 1u]);
    var k = n;
    while (k > 0u && z[k - 1u] < d) { z[k] = z[k - 1u]; c[k] = c[k - 1u]; k--; }
    z[k] = d;
    c[k] = notes[i * 3u];
    n++;
    i = notes[i * 3u + 2u];
  }
  if (u.view > 0.5 && u.view < 1.5) { // 몇 겹인가
    let t = f32(n) / 10.0;
    let heat = mix(mix(vec3f(0.05, 0.07, 0.18), vec3f(0.75, 0.2, 0.45), smoothstep(0.0, 0.5, t)), vec3f(1.0, 0.9, 0.5), smoothstep(0.45, 1.0, t));
    return vec4f(heat, 1.0);
  }
  var out = vec4f(0.0);
  for (var k = 0u; k < n; k++) {
    let g = unpack4x8unorm(c[k]);
    out = vec4f(g.rgb * g.a, g.a) + out * (1.0 - g.a);
  }
  return out;
}

// 3. 무게를 두고 평균 내기: 순서를 묻지 않는다
struct Two { @location(0) sum: vec4f, @location(1) clear: vec4f }
@fragment fn weigh(v: V) -> Two {
  let g = glass(v);
  let near = 1.0 - v.pos.z;
  let w = select(1.0, g.a * max(1e-2, 3e3 * near * near * near), u.weigh > 0.5);
  return Two(vec4f(g.rgb * g.a, g.a) * w, vec4f(g.a));
}
@group(1) @binding(0) var sums: texture_2d<f32>;
@group(1) @binding(1) var clears: texture_2d<f32>;
@fragment fn blend(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let s = textureLoad(sums, vec2i(pos.xy), 0);
  let r = textureLoad(clears, vec2i(pos.xy), 0).r;       // 모든 겹을 지나 남는 빛
  return vec4f(s.rgb / clamp(s.a, 1e-4, 5e4) * (1.0 - r), 1.0 - r);
}

// 화면으로. 정답과 다른 만큼을 볼 수도 있다
@group(1) @binding(0) var picture: texture_2d<f32>;
@group(1) @binding(1) var truth: texture_2d<f32>;
@fragment fn show(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let p = vec2i(pos.xy / u.lens);
  let c = textureLoad(picture, p, 0).rgb;
  if (u.view > 1.5) {
    let d = abs(c - textureLoad(truth, p, 0).rgb);
    return vec4f(vec3f(0.05, 0.055, 0.08) + d * 3.0, 1.0);
  }
  return vec4f(c, 1.0);
}
