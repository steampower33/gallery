// CSM 과 VSM. 멀리까지 이어진 기둥 길에 햇빛을 비춘다.
// CSM: 카메라가 보는 범위를 거리에 따라 몇 구간으로 나누고, 구간마다 섀도 맵을 따로 둔다.
// VSM: 섀도 맵에 깊이와 깊이의 제곱을 적어 두면, 보통의 텍스처처럼 흐리게 걸러서 쓸 수 있다.
// 앞 장처럼 섀도 맵의 텍셀 값은 그 텍셀의 한가운데로 광선을 쏴서 구한다.

struct U {
  res: vec2f,
  time: f32,
  view: f32,      // 0 카메라에서 본 장면, 1 위에서 내려다본 그림
  cascades: f32,  // 구간의 수 (1 ~ 4)
  lambda: f32,    // 나누는 법: 0 같은 간격, 1 가까울수록 촘촘하게 (로그)
  size: f32,      // 섀도 맵 한 장의 해상도
  mode: f32,      // 0 한 칸과 견주기, 1 PCF (이웃 넷), 2 VSM
  light: vec3f,
  blur: f32,      // VSM 에서 흐리는 폭 (텍셀)
  bleed: f32,     // VSM 의 빛 샘을 줄이는 정도
  tint: f32,      // 1 이면 구간마다 색을 입힌다
  snap: f32,      // 1 이면 섀도 맵의 자리를 텍셀 단위로 맞춘다
  camZ: f32,      // 카메라의 자리
}
@group(0) @binding(0) var<uniform> u: U;

const FAR = 1e5;
const NEAR_PLANE = 0.5;
const FAR_PLANE = 60.0;
const LIGHT_AT = 80.0;
const TAN_HALF = vec2f(0.62, 0.47); // 시야각의 절반의 탄젠트 (가로, 세로)

// ---------- 장면: 바닥, 두 줄로 선 기둥, 지붕 하나 ----------

fn hitBox(ro: vec3f, rd: vec3f, c: vec3f, half: vec3f) -> f32 {
  let m = 1.0 / rd;
  let n = m * (ro - c);
  let k = abs(m) * half;
  let t1 = -n - k;
  let t2 = -n + k;
  let tn = max(max(t1.x, t1.y), t1.z);
  let tf = min(min(t2.x, t2.y), t2.z);
  if (tn > tf || tf < 0.0) { return FAR; }
  return select(FAR, tn, tn > 0.0);
}

const PILLAR_HALF = vec3f(0.35, 1.5, 0.35);
const ROOF = vec3f(0.0, 3.3, -4.0);
const ROOF_HALF = vec3f(3.4, 0.12, 1.6);
const BLOCK = vec3f(0.3, 0.5, -4.0);
const BLOCK_HALF = vec3f(0.5, 0.5, 0.5);
const CRATE = vec3f(-1.0, 0.3, -0.6);
const CRATE_HALF = vec3f(0.3, 0.3, 0.3);

fn pillar(i: i32) -> vec3f {
  let side = select(-2.4, 2.4, i % 2 == 1);
  return vec3f(side, 1.5, -4.0 - 5.0 * f32(i / 2));
}

fn trace(ro: vec3f, rd: vec3f) -> f32 {
  var t = FAR;
  if (rd.y < -1e-5) { let tf = -ro.y / rd.y; if (tf > 0.0) { t = tf; } }
  for (var i = 0; i < 12; i++) { t = min(t, hitBox(ro, rd, pillar(i), PILLAR_HALF)); }
  t = min(t, hitBox(ro, rd, ROOF, ROOF_HALF));
  t = min(t, hitBox(ro, rd, BLOCK, BLOCK_HALF));
  t = min(t, hitBox(ro, rd, CRATE, CRATE_HALF));
  return t;
}

fn boxNormal(p: vec3f, c: vec3f, half: vec3f) -> vec3f {
  let d = (p - c) / half;
  let a = abs(d);
  if (a.x > a.y && a.x > a.z) { return vec3f(sign(d.x), 0.0, 0.0); }
  if (a.y > a.z) { return vec3f(0.0, sign(d.y), 0.0); }
  return vec3f(0.0, 0.0, sign(d.z));
}

// 점 p 가 놓인 표면의 법선과 바탕색.
fn surface(p: vec3f) -> array<vec3f, 2> {
  if (p.y < 0.001) {
    let check = (floor(p.x * 0.5) + floor(p.z * 0.5)) - 2.0 * floor((floor(p.x * 0.5) + floor(p.z * 0.5)) * 0.5);
    return array(vec3f(0.0, 1.0, 0.0), mix(vec3f(0.5, 0.52, 0.56), vec3f(0.62, 0.64, 0.68), check));
  }
  let r = (p - ROOF) / ROOF_HALF;
  if (max(abs(r.x), max(abs(r.y), abs(r.z))) < 1.05) { return array(boxNormal(p, ROOF, ROOF_HALF), vec3f(0.4, 0.7, 0.45)); }
  let b = (p - BLOCK) / BLOCK_HALF;
  if (max(abs(b.x), max(abs(b.y), abs(b.z))) < 1.01) { return array(boxNormal(p, BLOCK, BLOCK_HALF), vec3f(0.9, 0.7, 0.25)); }
  let k = (p - CRATE) / CRATE_HALF;
  if (max(abs(k.x), max(abs(k.y), abs(k.z))) < 1.02) { return array(boxNormal(p, CRATE, CRATE_HALF), vec3f(0.35, 0.6, 0.9)); }
  for (var i = 0; i < 12; i++) {
    let c = pillar(i);
    let d = (p - c) / PILLAR_HALF;
    if (max(abs(d.x), max(abs(d.y), abs(d.z))) < 1.01) { return array(boxNormal(p, c, PILLAR_HALF), vec3f(0.8, 0.42, 0.3)); }
  }
  return array(vec3f(0.0, 1.0, 0.0), vec3f(0.5));
}

// ---------- 구간 나누기 ----------

// i 번째 경계까지의 거리. 같은 간격으로 나눈 것과 로그로 나눈 것을 lambda 로 섞는다.
fn splitAt(i: f32) -> f32 {
  let s = i / u.cascades;
  let even = NEAR_PLANE + (FAR_PLANE - NEAR_PLANE) * s;
  let logarithmic = NEAR_PLANE * pow(FAR_PLANE / NEAR_PLANE, s);
  return mix(even, logarithmic, u.lambda);
}

struct Cascade { center: vec3f, radius: f32 }

// 구간 하나(카메라에서 a ~ b 사이의 시야)를 감싸는 공. 섀도 맵은 이 공을 덮도록 놓는다.
fn cascadeOf(index: f32, eye: vec3f, forward: vec3f) -> Cascade {
  let a = splitAt(index);
  let b = splitAt(index + 1.0);
  let k2 = dot(TAN_HALF, TAN_HALF);
  var c: Cascade;
  let mid = min(b, 0.5 * (a + b) * (1.0 + k2));
  c.radius = sqrt((b - mid) * (b - mid) + b * b * k2);
  c.center = eye + forward * mid;
  return c;
}

fn lightAxes(l: vec3f) -> array<vec3f, 2> {
  let x = normalize(cross(vec3f(0.0, 1.0, 0.0), l));
  return array(x, cross(l, x));
}

// 섀도 맵의 가운데를 빛의 화면에서 본 좌표. snap 이면 텍셀 크기의 배수로 맞춘다.
fn mapOrigin(c: Cascade, l: vec3f) -> vec2f {
  let ax = lightAxes(l);
  var o = vec2f(dot(c.center, ax[0]), dot(c.center, ax[1]));
  if (u.snap > 0.5) {
    let texel = 2.0 * c.radius / u.size;
    o = floor(o / texel) * texel;
  }
  return o;
}

// 세계의 점을 그 구간의 섀도 맵 좌표로: xy 는 텍셀 단위, z 는 깊이.
// 깊이는 구간의 가운데를 0 으로 잡고 빛에서 멀어지는 쪽을 양수로 한다. (숫자가 작아야 제곱해도 정밀도가 남는다.)
fn toMap(p: vec3f, c: Cascade, l: vec3f) -> vec3f {
  let ax = lightAxes(l);
  let q = vec2f(dot(p, ax[0]), dot(p, ax[1])) - mapOrigin(c, l);
  return vec3f((q / c.radius * 0.5 + 0.5) * u.size, dot(c.center - p, l));
}

// 섀도 맵의 텍셀 하나에 적힌 깊이.
fn storedDepth(texel: vec2f, c: Cascade, l: vec3f) -> f32 {
  let ax = lightAxes(l);
  let q = ((texel + 0.5) / u.size * 2.0 - 1.0) * c.radius + mapOrigin(c, l);
  let ro = ax[0] * q.x + ax[1] * q.y + l * LIGHT_AT;
  return min(trace(ro, -l) + dot(c.center, l) - LIGHT_AT, c.radius * 3.0);
}

var<private> depthBias: f32;

fn compare(texel: vec2f, depth: f32, c: Cascade, l: vec3f) -> f32 {
  return select(0.0, 1.0, depth - depthBias <= storedDepth(texel, c, l));
}

// PCF: 이웃 넷과 견준 결과를 섞는다.
fn pcf(at: vec2f, depth: f32, c: Cascade, l: vec3f) -> f32 {
  let base = floor(at - 0.5);
  let f = at - 0.5 - base;
  return mix(
    mix(compare(base, depth, c, l), compare(base + vec2f(1.0, 0.0), depth, c, l), f.x),
    mix(compare(base + vec2f(0.0, 1.0), depth, c, l), compare(base + vec2f(1.0, 1.0), depth, c, l), f.x),
    f.y);
}

// VSM: 둘레의 깊이와 깊이의 제곱을 평균한다. (섀도 맵을 흐리게 거른 것을 읽는 것과 같다.)
// 그 두 평균으로 "여기가 빛을 받을 확률의 상한"을 구한다.
fn vsm(at: vec2f, depth: f32, c: Cascade, l: vec3f) -> f32 {
  let n = i32(u.blur);
  let start = at - 0.5 - 0.5 * f32(n - 1);
  let base = floor(start);
  let f = start - base;
  var m1 = 0.0;
  var m2 = 0.0;
  var total = 0.0;
  for (var j = 0; j <= n; j++) {
    for (var i = 0; i <= n; i++) {
      // 가장자리의 텍셀은 걸친 만큼만 센다.
      let wx = select(select(1.0, f.x, i == n), 1.0 - f.x, i == 0);
      let wy = select(select(1.0, f.y, j == n), 1.0 - f.y, j == 0);
      let d = storedDepth(base + vec2f(f32(i), f32(j)), c, l);
      m1 += d * wx * wy;
      m2 += d * d * wx * wy;
      total += wx * wy;
    }
  }
  m1 /= total;
  m2 /= total;
  if (depth <= m1) { return 1.0; }               // 평균보다 가까우면 빛을 받는다
  let variance = max(m2 - m1 * m1, 0.0005);      // 분산: 깊이가 얼마나 흩어져 있는가
  let d = depth - m1;
  let p = variance / (variance + d * d);         // Chebyshev 부등식이 주는 상한
  return clamp((p - u.bleed) / (1.0 - u.bleed), 0.0, 1.0); // 낮은 값을 잘라서 빛 샘을 줄인다
}

const TINTS = array<vec3f, 4>(vec3f(1.0, 0.45, 0.4), vec3f(0.45, 0.9, 0.5), vec3f(0.45, 0.65, 1.0), vec3f(1.0, 0.85, 0.4));

struct Shade { light: f32, cascade: f32, covered: bool }

fn shadowAt(p: vec3f, n: vec3f, l: vec3f, eye: vec3f, forward: vec3f) -> Shade {
  var s: Shade;
  // 카메라에서의 거리로 구간을 고른다.
  let viewDepth = dot(p - eye, forward);
  s.cascade = 0.0;
  for (var i = 1; i < 4; i++) { if (f32(i) < u.cascades && viewDepth > splitAt(f32(i))) { s.cascade = f32(i); } }
  let c = cascadeOf(s.cascade, eye, forward);
  let m = toMap(p, c, l);
  s.covered = viewDepth < FAR_PLANE && m.x > 1.0 && m.y > 1.0 && m.x < u.size - 1.0 && m.y < u.size - 1.0;
  s.light = 1.0;
  if (!s.covered) { return s; }
  let nl = max(dot(n, l), 0.0);
  let texel = 2.0 * c.radius / u.size;
  depthBias = 0.02 + texel * 1.5 * min(sqrt(1.0 - nl * nl) / max(nl, 0.05), 6.0);
  if (u.mode < 0.5) { s.light = compare(floor(m.xy), m.z, c, l); }
  else if (u.mode < 1.5) { s.light = pcf(m.xy, m.z, c, l); }
  else { s.light = vsm(m.xy, m.z, c, l); }
  return s;
}

fn shade(p: vec3f, l: vec3f, eye: vec3f, forward: vec3f) -> vec3f {
  let sf = surface(p);
  let n = sf[0];
  var albedo = sf[1];
  var light = max(dot(n, l), 0.0);
  if (light > 0.0) {
    let s = shadowAt(p, n, l, eye, forward);
    light *= s.light;
    if (u.tint > 0.5 && s.covered) { albedo = mix(albedo, TINTS[i32(s.cascade)], 0.4); }
  }
  return albedo * (0.18 + 0.9 * light);
}

@fragment fn fs(@builtin(position) frag: vec4f) -> @location(0) vec4f {
  let bg = vec3f(0.0036, 0.0048, 0.0091);
  let l = normalize(u.light);
  let eye = vec3f(0.0, 2.4, u.camZ);
  let forward = normalize(vec3f(0.0, -0.22, -1.0));
  var color = bg;

  if (u.view < 0.5) {
    let p2 = (frag.xy - 0.5 * u.res) / u.res.y * vec2f(2.0, -2.0);
    let right = normalize(cross(forward, vec3f(0.0, 1.0, 0.0)));
    let up = cross(right, forward);
    let rd = normalize(forward + right * p2.x * TAN_HALF.y + up * p2.y * TAN_HALF.y);
    let t = trace(eye, rd);
    if (t < FAR) {
      let p = eye + rd * t;
      color = shade(p, l, eye, forward);
      color = mix(color, vec3f(0.45, 0.55, 0.7), smoothstep(40.0, 110.0, t));
    } else { color = vec3f(0.45, 0.55, 0.7); }
  } else {
    // ---- 위에서 내려다본 그림: 아래가 카메라, 위가 먼 곳 ----
    let span = 70.0;
    let q = vec2f((frag.x - 0.5 * u.res.x) / u.res.y * span, (1.0 - frag.y / u.res.y) * span - 5.0);
    let ground = vec3f(q.x, 0.0, eye.z - q.y);
    let t = trace(vec3f(ground.x, 30.0, ground.z), vec3f(0.0, -1.0, 0.0));
    let p = vec3f(ground.x, 30.0 - t, ground.z);
    color = shade(p, l, eye, forward);
    // 카메라의 시야 (쐐기 모양) 와 구간의 경계.
    let ahead = q.y;
    let wedge = abs(q.x) - ahead * TAN_HALF.x;
    let px = span / u.res.y;
    if (ahead > 0.0 && ahead < FAR_PLANE && abs(wedge) < px * 1.2) { color = vec3f(1.0); }
    for (var i = 0; i <= 4; i++) {
      if (f32(i) <= u.cascades && abs(ahead - splitAt(f32(i))) < px * 1.0 && wedge < 0.0) { color = vec3f(1.0); }
    }
    if (length(q) < px * 5.0) { color = vec3f(1.0, 0.82, 0.4); }
    // 각 구간의 섀도 맵이 덮는 네모.
    for (var i = 0; i < 4; i++) {
      if (f32(i) < u.cascades) {
        let c = cascadeOf(f32(i), eye, forward);
        let m = toMap(vec3f(p.x, 0.0, p.z), c, l).xy / u.size;
        let edge = min(min(m.x, 1.0 - m.x), min(m.y, 1.0 - m.y));
        if (edge > 0.0 && edge < 1.5 * px / (2.0 * c.radius)) { color = TINTS[i]; }
      }
    }
  }
  return vec4f(pow(clamp(color, vec3f(0.0), vec3f(1.0)), vec3f(1.0 / 2.2)), 1.0);
}
