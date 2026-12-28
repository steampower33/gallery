// 샘플링과 에일리어싱. 파동 하나를 띄엄띄엄 재는 그림과, 큰 픽셀로 그림을 찍는 그림을 그린다.
// 큰 픽셀 하나의 색은 그 안팎에 찍은 샘플들을 필터의 무게로 평균한 것이다.

struct U {
  res: vec2f,
  time: f32,
  view: f32,     // 0 파동, 1 그림
  freq: f32,     // 화면 너비 안에서 파동이 진동하는 횟수
  rate: f32,     // 화면 너비 안의 샘플 수
  pix: f32,      // 큰 픽셀 한 변의 길이 (실제 픽셀)
  n: f32,        // 픽셀 한 변에 찍는 샘플 수
  pattern: f32,  // 0 격자, 1 칸마다 흩뜨림
  kernel: f32,   // 0 상자, 1 텐트, 2 가우시안
  scene: f32,    // 0 동심원, 1 모서리와 가는 선, 2 체크무늬 바닥
  show: f32,     // 1 이면 샘플이 말하는 파동을 그린다
  phase: f32,
  dots: f32,     // 1 이면 샘플의 자리를 점으로 찍는다
  dpr: f32,
  pad: f32,
}
@group(0) @binding(0) var<uniform> u: U;

const TAU = 6.2831853;
const BG = vec3f(0.0036, 0.0048, 0.0091);

fn hash2(p: vec2f, k: f32) -> vec2f {
  let q = vec3f(p, k);
  let a = fract(sin(dot(q, vec3f(127.1, 311.7, 74.7))) * 43758.5453);
  let b = fract(sin(dot(q, vec3f(269.5, 183.3, 246.1))) * 43758.5453);
  return vec2f(a, b);
}

// 점 p 가 a 에서 b 로 가는 선의 어느 쪽에 있는가.
fn side(p: vec2f, a: vec2f, b: vec2f) -> f32 {
  return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
}

// ---- 찍을 그림. 자리 p (실제 픽셀) 에서의 색. 얼마든지 세밀하게 물어볼 수 있는 "원래 신호" 다.
fn picture(p: vec2f) -> vec3f {
  let c = p - u.res * 0.5;
  let unit = min(u.res.x, u.res.y);
  if (u.scene < 0.5) {
    // 동심원: 가운데서 멀어질수록 줄무늬가 촘촘해진다.
    let v = 0.5 + 0.5 * cos(TAU * 0.5 * dot(c, c) / (unit * 1.8));
    return vec3f(v);
  }
  if (u.scene < 1.5) {
    // 천천히 흔들리는 삼각형과, 한 점에서 부채꼴로 퍼지는 가는 선들.
    let a = sin(u.time * 0.3) * 0.12;
    let q = mat2x2f(cos(a), sin(a), -sin(a), cos(a)) * c / unit;
    var v = 0.03;
    if (side(q, vec2f(-0.42, -0.06), vec2f(0.4, -0.4)) > 0.0 && side(q, vec2f(0.4, -0.4), vec2f(0.3, -0.03)) > 0.0
      && side(q, vec2f(0.3, -0.03), vec2f(-0.42, -0.06)) > 0.0) { v = 0.9; }
    for (var i = 0; i < 5; i++) {
      // 선의 굵기가 큰 픽셀 하나보다 가늘다.
      let slope = -0.04 - f32(i) * 0.09;
      let d = abs((q.y - 0.42) - slope * (q.x + 0.42)) / sqrt(1.0 + slope * slope);
      if (abs(q.x) < 0.42 && d * unit < u.pix * 0.25) { v = 0.9; }
    }
    return vec3f(v, v, v * 0.95);
  }
  // 지평선까지 뻗은 체크무늬 바닥.
  let uv = c / u.res.y;
  let horizon = -0.12;
  if (uv.y < horizon) { return vec3f(0.05, 0.08, 0.16); }
  let z = 0.45 / (uv.y - horizon);
  let x = uv.x * z;
  let cell = floor(vec2f(x * 2.0, z * 2.0 - u.time * 0.6));
  let on = abs(cell.x + cell.y) % 2.0;
  return mix(vec3f(0.03), vec3f(0.85, 0.82, 0.75), on);
}

// ---- 필터. 픽셀 가운데서 d (픽셀 단위) 만큼 떨어진 샘플의 무게.
fn weight(d: vec2f) -> f32 {
  if (u.kernel < 0.5) { return 1.0; }                                            // 상자: 픽셀 안은 모두 같은 무게
  if (u.kernel < 1.5) { return max(1.0 - abs(d.x), 0.0) * max(1.0 - abs(d.y), 0.0); } // 텐트: 가운데가 무겁다
  return exp(-2.0 * dot(d, d));                                                  // 가우시안 (표준편차 반 픽셀)
}
fn reach() -> f32 {
  if (u.kernel < 0.5) { return 0.5; }
  if (u.kernel < 1.5) { return 1.0; }
  return 1.5;
}

// 큰 픽셀의 한 칸 (i, j) 안에서 샘플이 놓이는 자리 (0 ~ 1).
fn spot(cell: vec2f, i: i32, j: i32, m: i32) -> vec2f {
  var inner = vec2f(0.5);
  if (u.pattern > 0.5) { inner = hash2(cell, f32(i + j * 64)); }
  return (vec2f(f32(i), f32(j)) + inner) / f32(m);
}

fn photo(frag: vec2f) -> vec3f {
  let pix = max(u.pix, 1.0);
  let cell = floor(frag / pix);
  let centre = (cell + 0.5) * pix;
  let r = reach();
  let m = i32(ceil(u.n * 2.0 * r));
  var sum = vec3f(0.0);
  var total = 0.0;
  for (var j = 0; j < m; j++) {
    for (var i = 0; i < m; i++) {
      let d = (spot(cell, i, j, m) * 2.0 - 1.0) * r;
      let w = weight(d);
      sum += w * picture(centre + d * pix);
      total += w;
    }
  }
  var color = sum / max(total, 1e-5);

  // 샘플의 자리를 점으로. 픽셀이 충분히 크고 상자 필터일 때만.
  if (u.dots > 0.5 && pix >= 14.0 && u.kernel < 0.5) {
    let local = fract(frag / pix);
    let n = i32(u.n);
    let idx = vec2i(floor(local * u.n));
    let at = spot(cell, idx.x, idx.y, n);
    let d = length((local - at) * pix);
    color = mix(color, vec3f(1.0, 0.25, 0.2), smoothstep(2.6 * u.dpr, 1.6 * u.dpr, d));
    let edge = min(min(local.x, 1.0 - local.x), min(local.y, 1.0 - local.y)) * pix;
    color = mix(color, vec3f(0.2, 0.25, 0.4), smoothstep(1.0, 0.0, edge) * 0.6);
  }
  return color;
}

// ---- 파동 그림.
fn curve(frag: vec2f, f: f32, left: f32, span: f32, mid: f32, amp: f32) -> f32 {
  let x = (frag.x - left) / span;
  let y = mid - amp * sin(TAU * f * x + u.phase);
  let slope = amp * TAU * f * cos(TAU * f * x + u.phase) / span;
  return abs(frag.y - y) / sqrt(1.0 + slope * slope);
}

fn wave(frag: vec2f) -> vec3f {
  let left = u.res.x * 0.05;
  let span = u.res.x * 0.9;
  let mid = u.res.y * 0.52;
  let amp = u.res.y * 0.26;
  let t = u.dpr;
  var color = BG;
  color = mix(color, vec3f(0.05, 0.06, 0.1), smoothstep(1.2 * t, 0.4 * t, abs(frag.y - mid)));
  let x = (frag.x - left) / span;
  if (x < 0.0 || x > 1.0) { return color; }

  // 원래 파동.
  color = mix(color, vec3f(0.13, 0.32, 1.0), smoothstep(2.4 * t, 1.0 * t, curve(frag, u.freq, left, span, mid, amp)) * 0.85);
  // 샘플들이 말하는 파동: 같은 샘플을 지나는 가장 느린 파동.
  let slow = u.freq - round(u.freq / u.rate) * u.rate;
  if (u.show > 0.5) {
    color = mix(color, vec3f(1.0, 0.65, 0.1), smoothstep(2.8 * t, 1.2 * t, curve(frag, slow, left, span, mid, amp)));
  }
  // 샘플.
  let k = clamp(round(x * u.rate), 0.0, u.rate);
  let sx = k / u.rate;
  let at = vec2f(left + sx * span, mid - amp * sin(TAU * u.freq * sx + u.phase));
  let between = (frag.y - mid) * (frag.y - at.y) < 0.0;
  if (between) { color = mix(color, vec3f(0.25, 0.27, 0.35), smoothstep(1.2 * t, 0.5 * t, abs(frag.x - at.x))); }
  color = mix(color, vec3f(0.9), smoothstep(5.0 * t, 3.6 * t, length(frag - at)));
  return color;
}

@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  var color = vec3f(0.0);
  if (u.view < 0.5) { color = wave(pos.xy); } else { color = photo(pos.xy); }
  return vec4f(pow(color, vec3f(1.0 / 2.2)), 1.0);
}
