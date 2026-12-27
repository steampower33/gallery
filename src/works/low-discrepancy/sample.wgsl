// 표본을 뽑는 여러 방법과, 그 차이가 그림에서 어떻게 드러나는지 보여 준다.
//   view 0  표본 점들을 정사각형 안에 찍어 보여 준다
//   view 1  넓은 조명의 부드러운 그림자를, 픽셀마다 그 표본 점들로 조명 위의 자리를 골라 그린다
//   view 2  픽셀마다의 어긋남으로 쓰는 두 텍스처를 나란히 보여 준다 (왼쪽 백색 잡음, 오른쪽 블루 노이즈)

struct U {
  camPos: vec3f,   view: f32,
  camRight: vec3f, pattern: f32,     // 표본 뽑는 법: 0 무작위, 1 칸마다 하나, 2 Halton, 3 R2
  camUp: vec3f,    count: f32,       // 표본 수
  camFwd: vec3f,   tanHalfFov: f32,
  res: vec2f,      offset: f32,      // 픽셀마다의 어긋남: 0 없음, 1 백색 잡음, 2 블루 노이즈
  lightSize: f32,                    // 조명의 한 변 길이의 절반
}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var blue: texture_2d<f32>;   // 블루 노이즈 (CPU 에서 만든 것). 가로세로 반복해서 쓴다

const INF = 1e30;
const PI = 3.14159265;

@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return vec4f(p * 2.0 - 1.0, 0.0, 1.0);
}

// ---- 해시 (TV Static 장 참고) -------------------------------------------------------------------------------
fn pcg(v: u32) -> u32 {
  let s = v * 747796405u + 2891336453u;
  let w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}
fn toUnit(v: u32) -> f32 { return f32(v >> 8u) / 16777216.0; }   // 0 이상 1 미만
fn hash2(a: u32, b: u32) -> vec2f {
  let h = pcg(a + pcg(b));
  return vec2f(toUnit(h), toUnit(pcg(h)));
}

// ---- 표본 점 만들기 ------------------------------------------------------------------------------------------
// i 번째 표본의 자리를 0..1 정사각형 안의 점으로 돌려준다.

// 수를 b 진법으로 적고 소수점을 기준으로 뒤집는다 (radical inverse). 6 = 110(2) → 0.011(2) = 0.375
fn radicalInverse(index: u32, base: u32) -> f32 {
  var n = index;
  var inv = 1.0 / f32(base);
  var f = inv;
  var r = 0.0;
  while (n > 0u) {
    r += f32(n % base) * f;
    n /= base;
    f *= inv;
  }
  return r;
}

fn samplePoint(i: u32, n: u32) -> vec2f {
  let pattern = i32(u.pattern + 0.5);
  if (pattern == 1) {
    // 칸마다 하나: 정사각형을 격자로 나누고, 칸 안에서는 무작위 자리.
    let nx = u32(ceil(sqrt(f32(n))));
    let ny = (n + nx - 1u) / nx;
    let cell = vec2f(f32(i % nx), f32(i / nx));
    return (cell + hash2(i, 7u)) / vec2f(f32(nx), f32(ny));
  }
  if (pattern == 2) {
    // Halton: x 는 2 진법, y 는 3 진법으로 뒤집는다.
    return vec2f(radicalInverse(i + 1u, 2u), radicalInverse(i + 1u, 3u));
  }
  if (pattern == 3) {
    // R2: 정해진 두 수를 계속 더하고 소수 부분만 남긴다.
    let a = vec2f(0.7548776662466927, 0.5698402909980532);
    return fract(vec2f(0.5) + a * f32(i + 1u));
  }
  return hash2(i, 1u);   // 무작위
}

// 픽셀마다 점 전체를 같은 만큼 밀어 준다 (정사각형 밖으로 나가면 반대쪽으로 들어온다).
fn pixelOffset(pixel: vec2u) -> vec2f {
  let kind = i32(u.offset + 0.5);
  if (kind == 1) { return hash2(pixel.x + pixel.y * 8191u, 3u); }
  if (kind == 2) {
    let size = textureDimensions(blue);
    // 두 번째 값은 같은 텍스처를 멀리 떨어진 자리에서 읽는다.
    let a = textureLoad(blue, pixel % size, 0).r;
    let b = textureLoad(blue, (pixel + vec2u(37u, 17u)) % size, 0).r;
    return vec2f(a, b);
  }
  return vec2f(0.0);
}

// ---- 장면 (광선과 도형의 교차 장과 같은 도형들) -----------------------------------------------------------------
const SPHERE_C = vec3f(-1.3, 1.0, 0.3);
const SPHERE_R = 1.0;
const BOX_MIN = vec3f(0.5, 0.0, -0.9);
const BOX_MAX = vec3f(1.9, 1.6, 0.5);
const LIGHT_C = vec3f(0.3, 4.5, 0.0);   // 조명의 가운데. 아래를 본다

struct Hit { t: f32, n: vec3f, albedo: vec3f }

fn safeInv(rd: vec3f) -> vec3f {
  let eps = vec3f(1e-8);
  return 1.0 / select(rd, select(-eps, eps, rd >= vec3f(0.0)), abs(rd) < eps);
}

fn trace(ro: vec3f, rd: vec3f, tmax: f32) -> Hit {
  var hit = Hit(INF, vec3f(0.0), vec3f(0.0));
  var best = tmax;

  let oc = ro - SPHERE_C;
  let h = dot(oc, rd);
  let disc = h * h - (dot(oc, oc) - SPHERE_R * SPHERE_R);
  if (disc >= 0.0) {
    let t = -h - sqrt(disc);
    if (t > 1e-3 && t < best) {
      best = t;
      hit = Hit(t, (ro + t * rd - SPHERE_C) / SPHERE_R, vec3f(0.9, 0.5, 0.4));
    }
  }

  let inv = safeInv(rd);
  let t1 = (BOX_MIN - ro) * inv;
  let t2 = (BOX_MAX - ro) * inv;
  let lo = min(t1, t2);
  let hi = max(t1, t2);
  let tn = max(max(lo.x, lo.y), lo.z);
  let tf = min(min(hi.x, hi.y), hi.z);
  if (tn <= tf && tn > 1e-3 && tn < best) {
    best = tn;
    var n = vec3f(0.0, 0.0, -sign(rd.z));
    if (lo.x == tn) { n = vec3f(-sign(rd.x), 0.0, 0.0); }
    else if (lo.y == tn) { n = vec3f(0.0, -sign(rd.y), 0.0); }
    hit = Hit(tn, n, vec3f(0.4, 0.6, 0.9));
  }

  if (abs(rd.y) > 1e-6) {
    let t = -ro.y / rd.y;
    if (t > 1e-3 && t < best) {
      hit = Hit(t, vec3f(0.0, 1.0, 0.0), vec3f(0.8));
    }
  }
  return hit;
}

// ---- 화면 ---------------------------------------------------------------------------------------------------
fn showPoints(pos: vec2f) -> vec3f {
  // 화면 가운데에 정사각형을 놓고 그 안에 점을 찍는다.
  let side = min(u.res.x, u.res.y) * 0.86;
  let p = (pos - 0.5 * u.res) / side + 0.5;
  var col = vec3f(0.07, 0.08, 0.11);
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0) { return vec3f(0.03, 0.035, 0.05); }
  let n = u32(u.count + 0.5);
  let radius = clamp(0.22 / sqrt(f32(n)), 0.004, 0.03);
  for (var i = 0u; i < n; i++) {
    let d = distance(p, samplePoint(i, n));
    col = mix(col, vec3f(1.0, 0.85, 0.45), 1.0 - smoothstep(radius * 0.8, radius, d));
  }
  return col;
}

fn showNoise(pos: vec2f) -> vec3f {
  // 텍스처 한 칸을 화면 여러 픽셀로 키워서 보여 준다. 왼쪽 절반은 백색 잡음, 오른쪽 절반은 블루 노이즈.
  let scale = max(1.0, floor(min(u.res.x, u.res.y) / 150.0));
  let texel = vec2u(pos / scale);
  if (abs(pos.x - 0.5 * u.res.x) < 1.0) { return vec3f(1.0, 0.85, 0.45); }
  if (pos.x < 0.5 * u.res.x) { return vec3f(toUnit(pcg(texel.x + pcg(texel.y)))); }
  return vec3f(textureLoad(blue, texel % textureDimensions(blue), 0).r);
}

fn showScene(pos: vec2f) -> vec3f {
  let ndc = (pos - 0.5 * u.res) / (0.5 * u.res.y);
  let rd = normalize(u.camFwd + (ndc.x * u.camRight - ndc.y * u.camUp) * u.tanHalfFov);
  let ro = u.camPos;
  let hit = trace(ro, rd, INF);
  if (hit.t >= INF) { return vec3f(0.05, 0.06, 0.09); }

  let p = ro + hit.t * rd + hit.n * 1e-3;
  let n = u32(u.count + 0.5);
  let shift = pixelOffset(vec2u(pos));
  let area = 4.0 * u.lightSize * u.lightSize;

  // 조명의 넓이에 대한 적분을 표본 n 개로 어림한다.
  var sum = 0.0;
  for (var i = 0u; i < n; i++) {
    let s = fract(samplePoint(i, n) + shift);
    let q = LIGHT_C + vec3f((s.x * 2.0 - 1.0) * u.lightSize, 0.0, (s.y * 2.0 - 1.0) * u.lightSize);
    let toLight = q - p;
    let dist = length(toLight);
    let wi = toLight / dist;
    let cosSurface = dot(hit.n, wi);
    let cosLight = wi.y;   // 조명은 아래를 본다
    if (cosSurface <= 0.0 || cosLight <= 0.0) { continue; }
    if (trace(p, wi, dist).t < INF) { continue; }   // 가려졌다
    sum += cosSurface * cosLight / (dist * dist);
  }
  let emit = 24.0 / area;   // 조명 크기를 바꿔도 빛의 총량은 같게
  let direct = hit.albedo / PI * emit * area * sum / f32(n);
  return direct + hit.albedo * 0.03;
}

@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let view = i32(u.view + 0.5);
  var col: vec3f;
  if (view == 0) { col = showPoints(pos.xy); return vec4f(col, 1.0); }
  if (view == 2) { col = showNoise(pos.xy); return vec4f(col, 1.0); }
  col = showScene(pos.xy);
  return vec4f(pow(clamp(col, vec3f(0.0), vec3f(1.0)), vec3f(1.0 / 2.2)), 1.0);
}
