// 섀도 매핑과 PCF. 빛의 자리에서 본 깊이를 격자에 적어 두고 (섀도 맵), 픽셀마다 그 깊이와 견줘서 그늘을 정한다.
// 이 예제는 섀도 맵을 텍스처에 그리는 대신, 텍셀의 한가운데로 광선을 쏴서 그 텍셀의 값을 구한다.
// 해상도가 N 인 깊이 텍스처를 가장 가까운 텍셀로 읽는 것과 같은 값이다. 장면은 식으로 된 도형 몇 개다.

struct U {
  res: vec2f,
  time: f32,
  view: f32,     // 0 카메라에서 본 장면, 1 빛에서 본 깊이 (섀도 맵)
  shadow: f32,   // 그림자를 켜는가
  size: f32,     // 섀도 맵의 해상도 (한 변의 텍셀 수)
  bias: f32,     // 깊이 편향
  pcf: f32,      // 0 한 번 읽기, 1 이웃 넷을 섞기, 2 3×3, 3 4×4
  light: vec3f,  // 빛이 오는 방향
  texels: f32,   // 1 이면 텍셀의 경계를 장면 위에 그린다
  yaw: f32,      // 카메라가 돈 각도
  slope: f32,    // 1 이면 표면이 빛에 비스듬할수록 편향을 늘린다
}
@group(0) @binding(0) var<uniform> u: U;

const FAR = 1e5;
const EXTENT = 5.0;   // 섀도 맵이 덮는 넓이의 절반
const LIGHT_AT = 20.0; // 빛의 평면까지의 거리

// ---------- 장면: 바닥, 공 둘, 기둥, 떠 있는 판 ----------

fn hitSphere(ro: vec3f, rd: vec3f, c: vec3f, r: f32) -> f32 {
  let oc = ro - c;
  let b = dot(oc, rd);
  let h = b * b - (dot(oc, oc) - r * r);
  if (h < 0.0) { return FAR; }
  let t = -b - sqrt(h);
  return select(FAR, t, t > 0.0);
}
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

const BALL = vec3f(-1.2, 1.0, 0.3);
const SMALL = vec3f(1.9, 0.35, 1.5);
const PILLAR = vec3f(1.1, 1.3, -1.0);
const PILLAR_HALF = vec3f(0.45, 1.3, 0.45);
const SLAB = vec3f(-0.4, 2.6, -1.4);
const SLAB_HALF = vec3f(1.1, 0.08, 0.7);

// 광선이 처음 닿는 거리.
fn trace(ro: vec3f, rd: vec3f) -> f32 {
  var t = FAR;
  if (rd.y < -1e-5) { let tf = -ro.y / rd.y; if (tf > 0.0) { t = tf; } }
  t = min(t, hitSphere(ro, rd, BALL, 1.0));
  t = min(t, hitSphere(ro, rd, SMALL, 0.35));
  t = min(t, hitBox(ro, rd, PILLAR, PILLAR_HALF));
  t = min(t, hitBox(ro, rd, SLAB, SLAB_HALF));
  return t;
}

// 점 p 가 놓인 표면의 법선과 바탕색.
fn surface(p: vec3f) -> array<vec3f, 2> {
  if (abs(length(p - BALL) - 1.0) < 0.002) { return array(normalize(p - BALL), vec3f(0.85, 0.3, 0.22)); }
  if (abs(length(p - SMALL) - 0.35) < 0.002) { return array(normalize(p - SMALL), vec3f(0.95, 0.75, 0.25)); }
  let dp = (p - PILLAR) / PILLAR_HALF;
  if (max(abs(dp.x), max(abs(dp.y), abs(dp.z))) < 1.002) {
    let a = abs(dp);
    let n = select(select(vec3f(0.0, 0.0, sign(dp.z)), vec3f(0.0, sign(dp.y), 0.0), a.y > a.z && a.y > a.x), vec3f(sign(dp.x), 0.0, 0.0), a.x > a.y && a.x > a.z);
    return array(n, vec3f(0.3, 0.55, 0.85));
  }
  let ds = (p - SLAB) / SLAB_HALF;
  if (max(abs(ds.x), max(abs(ds.y), abs(ds.z))) < 1.02) {
    let a = abs(ds);
    let n = select(select(vec3f(0.0, 0.0, sign(ds.z)), vec3f(0.0, sign(ds.y), 0.0), a.y > a.z && a.y > a.x), vec3f(sign(ds.x), 0.0, 0.0), a.x > a.y && a.x > a.z);
    return array(n, vec3f(0.4, 0.75, 0.45));
  }
  let check = (floor(p.x) + floor(p.z)) - 2.0 * floor((floor(p.x) + floor(p.z)) * 0.5);
  return array(vec3f(0.0, 1.0, 0.0), mix(vec3f(0.5, 0.52, 0.56), vec3f(0.62, 0.64, 0.68), check));
}

// ---------- 섀도 맵 ----------

// 빛이 보는 화면의 가로축과 세로축.
fn lightAxes(l: vec3f) -> array<vec3f, 2> {
  let x = normalize(cross(vec3f(0.0, 1.0, 0.0), l));
  return array(x, cross(l, x));
}

// 섀도 맵의 한 텍셀에 적힌 값: 그 텍셀의 한가운데에서 빛의 방향으로 봤을 때 처음 닿는 곳까지의 거리.
// (빛이 평행하므로 직교 투영이다. 텍셀마다 광선이 나란하다.)
fn storedDepth(texel: vec2f, l: vec3f) -> f32 {
  let ax = lightAxes(l);
  let c = ((texel + 0.5) / u.size * 2.0 - 1.0) * EXTENT;
  let ro = vec3f(0.0, 1.0, 0.0) + ax[0] * c.x + ax[1] * c.y + l * LIGHT_AT;
  return trace(ro, -l);
}

// 세계의 점 p 를 섀도 맵의 좌표로: xy 는 텍셀 단위의 자리, z 는 빛에서의 거리.
fn toLight(p: vec3f, l: vec3f) -> vec3f {
  let ax = lightAxes(l);
  let q = p - vec3f(0.0, 1.0, 0.0);
  let uv = vec2f(dot(q, ax[0]), dot(q, ax[1])) / EXTENT * 0.5 + 0.5;
  return vec3f(uv * u.size, LIGHT_AT - dot(q, l));
}

var<private> depthBias: f32; // 이 픽셀에 쓸 편향

// 텍셀 하나와 견준다: 내 거리가 적힌 거리보다 멀면 무언가에 가려진 것이다. 1 이면 빛을 받는다.
fn compare(texel: vec2f, depth: f32, l: vec3f) -> f32 {
  return select(0.0, 1.0, depth - depthBias <= storedDepth(texel, l));
}

// 이웃한 텍셀 넷과 각각 견준 다음, 그 결과(0 또는 1)를 거리에 따라 섞는다. 그래픽 카드가 해 주는 PCF 가 이것이다.
fn compareSmooth(at: vec2f, depth: f32, l: vec3f) -> f32 {
  let base = floor(at - 0.5);
  let f = at - 0.5 - base;
  let a = compare(base, depth, l);
  let b = compare(base + vec2f(1.0, 0.0), depth, l);
  let c = compare(base + vec2f(0.0, 1.0), depth, l);
  let d = compare(base + vec2f(1.0, 1.0), depth, l);
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

// 점 p 가 빛을 받는 정도 (0 그늘 ~ 1 빛). n 은 그 점의 법선.
fn lit(p: vec3f, l: vec3f, n: vec3f) -> f32 {
  let s = toLight(p, l);
  // 텍셀 하나가 덮는 표면이 빛에 비스듬하면, 그 안에서 깊이가 많이 변한다. 그만큼 편향을 늘린다.
  let nl = max(dot(n, l), 0.0);
  let texelSize = 2.0 * EXTENT / u.size;
  let reach = select(1.0, select(2.5, 2.0, u.pcf < 2.5), u.pcf > 1.5); // 넓게 읽을수록 더
  depthBias = u.bias + u.slope * texelSize * reach * min(sqrt(1.0 - nl * nl) / max(nl, 0.05), 6.0);
  if (u.pcf < 0.5) { return compare(floor(s.xy), s.z, l); }
  if (u.pcf < 1.5) { return compareSmooth(s.xy, s.z, l); }
  // 더 넓게: 둘레의 여러 자리에서 견준 결과를 평균한다 (PCF).
  let taps = i32(select(4.0, 3.0, u.pcf < 2.5));
  var sum = 0.0;
  for (var j = 0; j < taps; j++) {
    for (var i = 0; i < taps; i++) {
      let offset = vec2f(f32(i), f32(j)) - 0.5 * f32(taps - 1);
      sum += compareSmooth(s.xy + offset, s.z, l);
    }
  }
  return sum / f32(taps * taps);
}

@fragment fn fs(@builtin(position) frag: vec4f) -> @location(0) vec4f {
  let bg = vec3f(0.05, 0.06, 0.09);
  let l = normalize(u.light);

  if (u.view > 0.5) {
    // ---- 섀도 맵 자체: 빛에서 본 깊이. 가까울수록 밝다 ----
    let side = min(u.res.x, u.res.y) * 0.8;
    let q = (frag.xy - 0.5 * u.res) / side + 0.5;
    if (q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0) { return vec4f(bg, 1.0); }
    let d = storedDepth(floor(vec2f(q.x, 1.0 - q.y) * u.size), l);
    let near = LIGHT_AT - 4.5;
    let v = clamp(1.0 - (d - near) / 7.0, 0.0, 1.0);
    return vec4f(vec3f(pow(v, 1.0 / 2.2)), 1.0);
  }

  // ---- 카메라에서 본 장면 ----
  let p2 = (frag.xy - 0.5 * u.res) / u.res.y * vec2f(1.0, -1.0);
  let ro = vec3f(sin(u.yaw) * 8.5, 4.2, cos(u.yaw) * 8.5);
  let forward = normalize(vec3f(0.0, 0.9, 0.0) - ro);
  let right = normalize(cross(forward, vec3f(0.0, 1.0, 0.0)));
  let up = cross(right, forward);
  let rd = normalize(forward * 1.7 + right * p2.x + up * p2.y);
  let t = trace(ro, rd);
  if (t >= FAR || t > 60.0) { return vec4f(bg, 1.0); }
  let p = ro + rd * t;
  let s = surface(p);
  let n = s[0];
  var albedo = s[1];

  var light = max(dot(n, l), 0.0);
  if (u.shadow > 0.5 && light > 0.0) { light *= lit(p, l, n); }

  if (u.texels > 0.5) {
    // 섀도 맵의 텍셀 경계를 표면에 비춰 본다.
    let at = toLight(p, l).xy;
    let edge = min(fract(at.x), fract(at.y));
    let inside = at.x >= 0.0 && at.y >= 0.0 && at.x <= u.size && at.y <= u.size;
    if (inside && (edge < 0.06 || edge > 0.94)) { albedo = mix(albedo, vec3f(1.0, 0.8, 0.3), 0.55); }
    if (!inside) { albedo *= 0.5; }
  }

  var color = albedo * (0.16 + 0.95 * light);
  color = mix(color, vec3f(0.0036, 0.0048, 0.0091), smoothstep(14.0, 40.0, t));
  return vec4f(pow(clamp(color, vec3f(0.0), vec3f(1.0)), vec3f(1.0 / 2.2)), 1.0);
}
