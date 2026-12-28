// 다 그린 그림에 거는 안티에일리어싱 두 가지 (FXAA 를 단순하게 만든 것, TAA) 와, 화면에 내보내는 일.

struct P {
  size: vec2f,     // 그림의 크기 (픽셀)
  scale: f32,      // 그림의 픽셀 하나가 화면에서 차지하는 픽셀 수
  over: f32,       // 슈퍼샘플링이면 2: 가로세로 두 배로 그린 그림을 줄인다
  blend: f32,      // TAA: 이번 프레임의 무게
  clampOn: f32,    // TAA: 1 이면 지난 색을 이웃의 범위로 자른다
  follow: f32,     // TAA: 1 이면 움직임을 따라가서 지난 색을 찾는다
  reset: f32,      // 1 이면 지난 그림을 버린다
  edges: f32,      // FXAA: 1 이면 찾은 가장자리를 칠한다
  pad: f32,
  jitter: vec2f,
}
@group(0) @binding(0) var<uniform> p: P;
@group(0) @binding(1) var image: texture_2d<f32>;
@group(0) @binding(2) var history: texture_2d<f32>;
@group(0) @binding(3) var motion: texture_2d<f32>;
@group(0) @binding(4) var linear: sampler;

@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  let q = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return vec4f(q * 2.0 - 1.0, 0.0, 1.0);
}

fn at(c: vec2i) -> vec3f {
  return textureLoad(image, clamp(c, vec2i(0), vec2i(p.size) - 1), 0).rgb;
}
// 눈이 느끼는 밝기에 가까운 값.
fn luma(c: vec3f) -> f32 { return sqrt(dot(c, vec3f(0.2126, 0.7152, 0.0722))); }
fn lumaAt(q: vec2f) -> f32 { return luma(textureSampleLevel(image, linear, q / p.size, 0.0).rgb); }

// ---- FXAA: 밝기가 갑자기 바뀌는 곳을 찾아, 가장자리를 따라 걸으며 얼마나 섞을지 정한다.
@fragment fn fxaa(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let c = vec2i(pos.xy);
  let m = luma(at(c));
  let n = luma(at(c + vec2i(0, -1)));
  let s = luma(at(c + vec2i(0, 1)));
  let w = luma(at(c + vec2i(-1, 0)));
  let e = luma(at(c + vec2i(1, 0)));
  let high = max(m, max(max(n, s), max(w, e)));
  let low = min(m, min(min(n, s), min(w, e)));
  let contrast = high - low;
  if (contrast < max(0.05, high * 0.125)) { return vec4f(at(c), 1.0); } // 1. 밋밋한 곳은 그대로 둔다

  // 2. 가장자리가 가로로 누웠는가 세로로 섰는가. 그리고 어느 쪽 이웃과의 사이에 있는가.
  let flat = abs(n + s - 2.0 * m) >= abs(w + e - 2.0 * m);
  let a = select(w, n, flat);
  let b = select(e, s, flat);
  let toA = abs(a - m) >= abs(b - m);
  let across = select(vec2f(1.0, 0.0), vec2f(0.0, 1.0), flat) * select(1.0, -1.0, toA);
  let along = select(vec2f(0.0, 1.0), vec2f(1.0, 0.0), flat);
  let middle = 0.5 * (m + select(b, a, toA));
  let gradient = max(abs(a - m), abs(b - m)) * 0.25;

  // 3. 두 픽셀의 경계 위를 양쪽으로 걸어, 가장자리가 끝나는 곳을 찾는다.
  let start = pos.xy + across * 0.5;
  var d0 = 12.0;
  var d1 = 12.0;
  var end0 = 0.0;
  var end1 = 0.0;
  for (var i = 1; i <= 12; i++) {
    let v = lumaAt(start - along * f32(i)) - middle;
    if (abs(v) >= gradient) { d0 = f32(i); end0 = v; break; }
  }
  for (var i = 1; i <= 12; i++) {
    let v = lumaAt(start + along * f32(i)) - middle;
    if (abs(v) >= gradient) { d1 = f32(i); end1 = v; break; }
  }
  // 4. 가까운 끝까지의 거리로, 경계가 이 픽셀을 얼마나 지나가는지 어림한다.
  let nearest = select(end1, end0, d0 < d1);
  let good = (nearest < 0.0) != (m - middle < 0.0);
  let shift = select(0.0, 0.5 - min(d0, d1) / (d0 + d1), good);
  if (p.edges > 0.5) { return vec4f(mix(at(c) * 0.25, vec3f(1.0, 0.25, 0.1), 0.35 + 1.3 * shift), 1.0); }
  return vec4f(textureSampleLevel(image, linear, (pos.xy + across * shift) / p.size, 0.0).rgb, 1.0);
}

// ---- TAA: 프레임마다 조금씩 다른 자리를 찍고, 지난 프레임들의 결과와 섞는다.
fn toYcc(c: vec3f) -> vec3f {
  return vec3f(0.25 * c.r + 0.5 * c.g + 0.25 * c.b, 0.5 * c.r - 0.5 * c.b, -0.25 * c.r + 0.5 * c.g - 0.25 * c.b);
}
fn toRgb(c: vec3f) -> vec3f { return vec3f(c.x + c.y - c.z, c.x + c.z, c.x - c.y - c.z); }

@fragment fn taa(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let c = vec2i(pos.xy);
  let now = at(c);
  // 이 자리가 앞 프레임에는 어디에 있었는가.
  var uv = pos.xy / p.size;
  if (p.follow > 0.5) { uv += textureLoad(motion, c, 0).xy; }
  if (p.reset > 0.5 || any(uv < vec2f(0.0)) || any(uv > vec2f(1.0))) { return vec4f(now, 1.0); }
  var past = toYcc(textureSampleLevel(history, linear, uv, 0.0).rgb);

  // 지금 프레임의 이웃 아홉 픽셀에 없는 색이면 지난 색을 믿지 않고 범위 안으로 자른다.
  if (p.clampOn > 0.5) {
    var low = vec3f(1e5);
    var high = vec3f(-1e5);
    for (var y = -1; y <= 1; y++) {
      for (var x = -1; x <= 1; x++) {
        let v = toYcc(at(c + vec2i(x, y)));
        low = min(low, v);
        high = max(high, v);
      }
    }
    past = clamp(past, low, high);
  }
  return vec4f(mix(toRgb(past), now, p.blend), 1.0);
}

// ---- 화면에 내보내기: 그림의 픽셀 하나를 네모 하나로 크게 보여 준다.
@fragment fn show(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let c = vec2i(floor(pos.xy / p.scale));
  var color = vec3f(0.0);
  if (p.over > 1.5) {
    let q = c * 2;
    color = 0.25 * (at(q) + at(q + vec2i(1, 0)) + at(q + vec2i(0, 1)) + at(q + vec2i(1, 1)));
  } else {
    color = at(c);
  }
  return vec4f(pow(max(color, vec3f(0.0)), vec3f(1.0 / 2.2)), 1.0);
}
