// 데칼을 G-버퍼에 붙이고 빛을 셈한다.
struct Scene {
  camera: mat4x4f,
  light: mat4x4f,
  eye: vec4f,
  sun: vec4f,
  size: vec4f,    // 화면 크기, 타일 가로 수, 배율
  a: vec4f,       // 보기, 데칼 수, 각의 한계(코사인), 법선 섞는 법
  b: vec4f,       // 바꾸는 것, 밉 고르는 법, 움직이는 것 가리기, 타일 쓰기
  forward: vec4f, // w 는 시야 절반의 탄젠트
  right: vec4f,
  up: vec4f,
}
struct Decal { at: vec4f, x: vec4f, y: vec4f, z: vec4f, tint: vec4f } // 축의 w 에 절반 크기, at.w 에 그림 번호
@group(0) @binding(0) var<uniform> scene: Scene;
@group(0) @binding(1) var colorMap: texture_2d<f32>;
@group(0) @binding(2) var bumpMap: texture_2d<f32>;
@group(0) @binding(3) var flatMap: texture_2d<f32>;
@group(0) @binding(4) var depthMap: texture_depth_2d;
@group(0) @binding(5) var shadowMap: texture_depth_2d;
@group(0) @binding(6) var stickerColor: texture_2d_array<f32>;
@group(0) @binding(7) var stickerBump: texture_2d_array<f32>;
@group(0) @binding(8) var smooth_: sampler;
@group(0) @binding(9) var<storage, read> decals: array<Decal>;
@group(0) @binding(10) var<storage, read> tiles: array<vec2u>;

struct Surface { color: vec3f, bumped: vec3f, rough: f32 }

/// 바탕의 울퉁불퉁함 위에 데칼의 울퉁불퉁함을 얹는다. 둘 다 면을 기준으로 적은 법선이다.
fn combine(base: vec3f, detail: vec3f, how: i32) -> vec3f {
  if (how == 0) { return detail; }                               // 갈아 끼우기
  if (how == 1) { return normalize(base + detail); }             // 그냥 섞기
  let t = base + vec3f(0, 0, 1);                                 // 바탕을 새 '위쪽' 으로 삼아 돌리기
  let u = detail * vec3f(-1, -1, 1);
  return normalize(t * dot(t, u) / t.z - u);
}

/// 점 p 에 데칼 하나를 붙인다. dx, dy 는 옆 픽셀과 아래 픽셀에서 p 가 옮겨 가는 만큼.
fn apply(s: Surface, d: Decal, p: vec3f, n: vec3f, dx: vec3f, dy: vec3f) -> Surface {
  let axes = mat3x3f(d.x.xyz, d.y.xyz, d.z.xyz);
  let half = vec3f(d.x.w, d.y.w, d.z.w);
  let q = ((p - d.at.xyz) * axes) / half;                        // 데칼 상자 안에서의 자리. -1 에서 1
  if (any(abs(q) > vec3f(1))) { return s; }                      // 상자 밖
  if (dot(n, d.z.xyz) < scene.a.z) { return s; }                 // 너무 기운 면
  let flip = vec2f(0.5, -0.5);
  let uv = q.xy * flip + 0.5;
  let gx = ((dx * axes) / half).xy * flip;
  let gy = ((dy * axes) / half).xy * flip;
  let layer = i32(d.at.w);
  let c = textureSampleGrad(stickerColor, smooth_, uv, layer, gx, gy);
  let b = textureSampleGrad(stickerBump, smooth_, uv, layer, gx, gy);
  let a = c.a * smoothstep(1.0, 0.7, abs(q.z));                  // 상자의 앞뒤 끝에서는 옅게
  var o = s;
  let what = i32(scene.b.x);
  o.color = mix(s.color, c.rgb * c.rgb * d.tint.rgb, a);
  if (what >= 1) {
    let frame = mat3x3f(normalize(d.x.xyz - n * dot(d.x.xyz, n)), normalize(d.y.xyz - n * dot(d.y.xyz, n)), n);
    let detail = normalize(b.xyz * 2 - 1.0039);
    let how = select(i32(scene.a.w), 0, layer == 5);             // 웅덩이는 언제나 평평하다
    o.bumped = normalize(mix(s.bumped, frame * combine(s.bumped * frame, detail, how), a));
  }
  if (what >= 2) { o.rough = mix(s.rough, b.a, a); }
  return o;
}

fn world(pixel: vec2f, depth: f32) -> vec3f {
  let q = (pixel / scene.size.xy * 2 - 1) * vec2f(scene.size.x / scene.size.y, -1) * scene.forward.w;
  return scene.eye.xyz + (scene.forward.xyz + scene.right.xyz * q.x + scene.up.xyz * q.y) * depth;
}
fn place(px: vec2i) -> vec3f { return world(vec2f(px) + 0.5, 0.05 / max(textureLoad(depthMap, px, 0), 1e-6)); }
fn shadow(p: vec3f, n: vec3f) -> f32 {
  let l = scene.light * vec4f(p + n * 0.012, 1);
  let side = f32(textureDimensions(shadowMap).x);
  let t = (l.xy * vec2f(0.5, -0.5) + 0.5) * side - 0.5;
  let i = vec2i(floor(t));
  let f = fract(t);
  var sum = 0.0;
  for (var y = -1; y <= 2; y++) {
    for (var x = -1; x <= 2; x++) {
      let w = vec2f(select(1.0, select(1 - f.x, f.x, x == 2), x == -1 || x == 2), select(1.0, select(1 - f.y, f.y, y == 2), y == -1 || y == 2));
      sum += w.x * w.y * step(l.z - 0.0015, textureLoad(shadowMap, i + vec2i(x, y), 0));
    }
  }
  return sum / 9;
}
fn sky(d: vec3f) -> vec3f { return mix(vec3f(0.5, 0.46, 0.42), vec3f(0.42, 0.6, 0.86), saturate(d.y * 1.4 + 0.2)); }
/// 매끈한 것에 비치는 둘레. 벽 쪽으로 튕기면 벽돌색, 위로 튕기면 하늘색이다.
fn around(d: vec3f) -> vec3f { return mix(vec3f(0.6, 0.34, 0.26), vec3f(0.62, 0.76, 0.95), smoothstep(0.25, 0.6, d.y + max(d.z, 0.0))); }

@fragment fn fs(@builtin(position) at: vec4f) -> @location(0) vec4f {
  // 돋보기: 한 곳을 키워 픽셀이 보이게 한다
  let spot = vec2f(scene.right.w, scene.up.w);
  let at2 = select(at.xy, floor(spot + (at.xy - scene.size.xy * 0.5) / max(scene.eye.w, 1.0)) + 0.5, scene.eye.w > 1);
  let px = clamp(vec2i(at2), vec2i(0), vec2i(scene.size.xy) - 1);
  let depth = textureLoad(depthMap, px, 0);
  let base = textureLoad(colorMap, px, 0);
  let bumpAt = textureLoad(bumpMap, px, 0);
  let n = normalize(textureLoad(flatMap, px, 0).xyz * 2 - 1);
  let dist = 0.05 / max(depth, 1e-6);
  let p = world(at2, dist);
  // 옆 픽셀에서의 자리. 첫째는 이웃 픽셀의 값을 그대로 빼므로, 물체의 가장자리에서 뒤쪽 벽까지 건너뛴다.
  // (GPU 는 픽셀을 가로세로 둘씩 묶어 다루며, 묶음 안에서 빼서 기울기를 얻는다. 그 셈을 그대로 적었다.)
  let q0 = px & vec2i(-2);
  var dx = place(vec2i(q0.x + 1, px.y)) - place(vec2i(q0.x, px.y));
  var dy = place(vec2i(px.x, q0.y + 1)) - place(vec2i(px.x, q0.y));
  if (scene.b.y > 0.5) { // 둘째는 이 면이 옆 픽셀까지 이어진다고 보고 셈한다
    let e = scene.eye.xyz;
    let k = dot(n, p - e);
    let rx = world(at2 + vec2f(1, 0), 1) - e;
    let ry = world(at2 + vec2f(0, 1), 1) - e;
    dx = e + rx * k / dot(n, rx) - p;
    dy = e + ry * k / dot(n, ry) - p;
  }
  if (depth <= 0) { return vec4f(pow(sky(normalize(world(at2, 1) - scene.eye.xyz)) * 0.8, vec3f(1 / 2.0)), 1); }

  var s = Surface(base.rgb * base.rgb, normalize(bumpAt.xyz * 2 - 1.0039), bumpAt.a);
  let view = i32(scene.a.x);
  var tested = 0.0;
  var inside = vec3f(-1);
  if (scene.b.z < 0.5 || base.a > 0.5) {
    let tile = px / 32;
    let mask = tiles[tile.y * i32(scene.size.z) + tile.x];
    for (var i = 0u; i < u32(scene.a.y); i++) {
      if (scene.b.w > 0.5 && (mask[i / 32] & (1u << (i % 32))) == 0) { continue; } // 이 타일에 걸치지 않는다
      tested += 1;
      s = apply(s, decals[i], p, n, dx, dy);
      let d = decals[i];
      let q = ((p - d.at.xyz) * mat3x3f(d.x.xyz, d.y.xyz, d.z.xyz)) / vec3f(d.x.w, d.y.w, d.z.w);
      if (all(abs(q) <= vec3f(1))) { inside = q; }
    }
  }

  let v = normalize(scene.eye.xyz - p);
  let l = scene.sun.xyz;
  let h = normalize(v + l);
  let lit = shadow(p, n) * saturate(dot(s.bumped, l));
  let a2 = max(s.rough * s.rough, 0.004) * max(s.rough * s.rough, 0.004);
  let nh = saturate(dot(s.bumped, h));
  let g = nh * nh * (a2 - 1) + 1;
  let fresnel = 0.04 + 0.96 * pow(1 - saturate(dot(s.bumped, v)), 5.0);
  let spec = a2 / (12.566 * g * g) * 0.25 / max(0.1, saturate(dot(s.bumped, l)));
  let gloss = (1 - s.rough) * (1 - s.rough);
  var color = s.color * (vec3f(2.3, 2.05, 1.7) * lit + mix(vec3f(0.3, 0.27, 0.24), vec3f(0.42, 0.5, 0.62), s.bumped.y * 0.5 + 0.5));
  color += min(spec, 8.0) * lit * vec3f(1.0, 0.92, 0.78) + around(reflect(-v, s.bumped)) * (fresnel * gloss * 1.6);
  color = pow(color / (1 + color * 0.35), vec3f(1 / 2.0));

  let gray = vec3f(dot(color, vec3f(0.3, 0.6, 0.1)));
  if (view == 1) { return vec4f(sqrt(s.color), 1); }
  if (view == 2) { return vec4f(s.bumped * 0.5 + 0.5, 1); }
  if (view == 3) { return vec4f(vec3f(s.rough), 1); }
  if (view == 4) { // 상자 안의 자리를 색으로
    if (inside.x < -1.5 || all(inside == vec3f(-1))) { return vec4f(gray * 0.45, 1); }
    return vec4f(inside * 0.5 + 0.5, 1);
  }
  if (view == 5) {
    let k = tested / 26;
    return vec4f(gray * 0.4 + saturate(vec3f(k * 2, 1 - abs(k * 2 - 0.7), 0.9 - k * 2.5)) * step(0.5, tested) * 0.75, 1);
  }
  return vec4f(color, 1);
}

// ---- 데칼 상자의 테두리 ----
struct Edge { @builtin(position) clip: vec4f, @location(0) tone: f32 }
@vertex fn vsBox(@builtin(vertex_index) i: u32, @builtin(instance_index) k: u32) -> Edge {
  let d = decals[k];
  let axis = i / 2 / 4;
  let c = (i / 2) % 4;
  let ends = select(-1.0, 1.0, (i & 1) == 1);
  let q = vec2f(select(-1.0, 1.0, (c & 1) == 1), select(-1.0, 1.0, (c & 2) == 2));
  var v = vec3f(ends, q);
  if (axis == 1) { v = vec3f(q.x, ends, q.y); }
  if (axis == 2) { v = vec3f(q, ends); }
  var o: Edge;
  o.clip = scene.camera * vec4f(d.at.xyz + d.x.xyz * d.x.w * v.x + d.y.xyz * d.y.w * v.y + d.z.xyz * d.z.w * v.z, 1);
  o.tone = f32(axis);
  return o;
}
@fragment fn fsBox(v: Edge) -> @location(0) vec4f { return vec4f(select(vec3f(1.0, 0.82, 0.4), vec3f(0.45, 0.9, 1.0), v.tone > 1.5), 1); }
