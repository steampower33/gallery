// 조명 샘플링과 다중 중요도 샘플링(MIS)을 넣은 패스 트레이서. 뼈대는 패스 트레이싱 장의 것과 같다.
// 표면마다 빛을 가져오는 방법이 둘이다:
//   BSDF 샘플링  표면의 반사 특성에 맞춰 방향을 뽑고, 그 광선이 우연히 조명에 닿으면 빛을 가져온다
//   조명 샘플링  조명 위의 점을 하나 뽑아 그쪽으로 그림자 광선을 쏜다
// method 가 0 이면 앞의 것만, 1 이면 뒤의 것만, 2 면 둘 다 쓰고 MIS 가중치로 섞는다.

struct U {
  camPos: vec3f,   frame: f32,       // 지금까지 누적한 샘플 수 (이번이 frame + 1 번째)
  camRight: vec3f, bounces: f32,     // 표면에서 튕기는 최대 횟수
  camUp: vec3f,    method: f32,      // 0 BSDF 샘플링만, 1 조명 샘플링만, 2 둘을 MIS 로 섞기
  camFwd: vec3f,   tanHalfFov: f32,
  res: vec2f,      lightSize: f32,   // 천장 조명의 한 변 길이의 절반
  gloss: f32,                        // 판의 광택. 퐁 지수 = 2^gloss
  view: f32,                         // 0 보통, 1 어느 쪽 샘플링이 빛을 가져왔는지 색으로
}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var prev: texture_2d<f32>;

const INF = 1e30;
const PI = 3.14159265;
const EPS = 1e-3;   // 다음 광선을 표면에서 띄우는 거리 (자기 교차 방지)

// 장면: 방 하나, 구 하나, 비스듬히 누운 반짝이는 판 하나. 조명은 천장 가운데의 네모난 면이다.
// 판은 카메라에서 보면 조명이 비쳐 보이는 각도로 놓았다.
const ROOM_MIN = vec3f(-2.5, 0.0, -2.5);
const ROOM_MAX = vec3f(2.5, 5.0, 2.5);
const SPHERE_C = vec3f(-1.4, 1.0, 0.9);
const SPHERE_R = 1.0;
const PLATE_C = vec3f(0.5, 1.0, -0.5);            // 판의 가운데
const PLATE_N = vec3f(0.0, 0.70710678, 0.70710678);   // 판의 법선 (45도로 누웠다)
const PLATE_U = vec3f(1.0, 0.0, 0.0);             // 판의 가로 방향
const PLATE_V = vec3f(0.0, 0.70710678, -0.70710678);  // 판의 세로 방향
const PLATE_HALF = vec2f(1.2, 1.2);               // 가로, 세로 길이의 절반
const PLATE_COLOR = vec3f(0.85);
const WHITE = vec3f(0.73);
const RED = vec3f(0.63, 0.065, 0.05);
const GREEN = vec3f(0.14, 0.45, 0.091);
const LIGHT_COLOR = vec3f(1.0, 0.86, 0.62);
const LIGHT_POWER = 12.0;   // 조명 크기를 바꿔도 내는 빛의 총량은 같게 한다 (밝기 = LIGHT_POWER / 넓이)

struct Hit {
  t: f32,
  n: vec3f,        // 광선을 마주 보는 법선
  albedo: vec3f,   // 반사율 (색)
  glossy: bool,    // 반짝이는 표면인가 (이 장면에서는 판)
  emit: vec3f,     // 스스로 내는 빛. 조명이 아니면 0
}

@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return vec4f(p * 2.0 - 1.0, 0.0, 1.0);
}

// ---- 난수 ------------------------------------------------------------------------------------------------
// PCG 해시. 상태를 한 번 굴릴 때마다 0 이상 1 미만의 수 하나가 나온다.
fn rand(state: ptr<function, u32>) -> f32 {
  *state = *state * 747796405u + 2891336453u;
  let s = *state;
  let w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return f32(((w >> 22u) ^ w) >> 8u) / 16777216.0;
}

// 픽셀과 샘플 번호마다 다른 난수열이 나오게 시작 상태를 섞는다.
fn seed(pixel: vec2u, frame: u32) -> u32 {
  var s = pixel.x * 1973u + pixel.y * 9277u + frame * 26699u + 1u;
  s = (s ^ (s >> 16u)) * 2246822519u;
  s = (s ^ (s >> 13u)) * 3266489917u;
  return s ^ (s >> 16u);
}

// ---- 교차 (광선과 도형의 교차 장 참고) ----------------------------------------------------------------------
fn safeInv(rd: vec3f) -> vec3f {
  let eps = vec3f(1e-8);
  return 1.0 / select(rd, select(-eps, eps, rd >= vec3f(0.0)), abs(rd) < eps);
}

fn hitSphere(ro: vec3f, rd: vec3f, tmax: f32) -> f32 {
  let oc = ro - SPHERE_C;
  let h = dot(oc, rd);
  let disc = h * h - (dot(oc, oc) - SPHERE_R * SPHERE_R);
  if (disc < 0.0) { return INF; }
  let t = -h - sqrt(disc);
  if (t > 0.0 && t < tmax) { return t; }
  return INF;
}

// 들어가는 거리와 나가는 거리. 빗나가면 x > y.
fn slab(mn: vec3f, mx: vec3f, ro: vec3f, inv: vec3f) -> vec2f {
  let t1 = (mn - ro) * inv;
  let t2 = (mx - ro) * inv;
  let lo = min(t1, t2);
  let hi = max(t1, t2);
  return vec2f(max(max(lo.x, lo.y), lo.z), min(min(hi.x, hi.y), hi.z));
}

// t 를 결정한 축의 법선. dir 은 그 축에서 법선이 향할 쪽의 부호.
fn axisNormal(p: vec3f, mn: vec3f, mx: vec3f, dir: vec3f) -> vec3f {
  let d = min(abs(p - mn), abs(p - mx));   // 각 축에서 가까운 면까지의 거리
  if (d.x < d.y && d.x < d.z) { return vec3f(dir.x, 0.0, 0.0); }
  if (d.y < d.z) { return vec3f(0.0, dir.y, 0.0); }
  return vec3f(0.0, 0.0, dir.z);
}

fn trace(ro: vec3f, rd: vec3f) -> Hit {
  var hit = Hit(INF, vec3f(0.0), vec3f(0.0), false, vec3f(0.0));
  let inv = safeInv(rd);

  let ts = hitSphere(ro, rd, hit.t);
  if (ts < hit.t) {
    hit.t = ts;
    hit.n = (ro + ts * rd - SPHERE_C) / SPHERE_R;
    hit.albedo = WHITE;
  }

  // 판: 평면에 맞은 뒤 네모 안쪽인지 본다. 앞뒤 어느 쪽에서 맞아도 광선을 마주 보는 법선을 준다.
  let denom = dot(rd, PLATE_N);
  if (abs(denom) > 1e-6) {
    let tp = dot(PLATE_C - ro, PLATE_N) / denom;
    if (tp > 0.0 && tp < hit.t) {
      let local = ro + tp * rd - PLATE_C;
      if (abs(dot(local, PLATE_U)) < PLATE_HALF.x && abs(dot(local, PLATE_V)) < PLATE_HALF.y) {
        hit.t = tp;
        hit.n = select(PLATE_N, -PLATE_N, denom > 0.0);
        hit.albedo = PLATE_COLOR;
        hit.glossy = true;
      }
    }
  }

  // 방은 안쪽 면만 있다. 광선이 방을 나가는 자리가 벽이다 (그래서 방 밖의 카메라는 벽을 뚫고 안을 본다).
  let tr = slab(ROOM_MIN, ROOM_MAX, ro, inv);
  if (tr.x <= tr.y && tr.y > 0.0 && tr.y < hit.t) {
    hit.t = tr.y;
    let p = ro + tr.y * rd;
    hit.n = axisNormal(p, ROOM_MIN, ROOM_MAX, -sign(rd));
    hit.albedo = WHITE;
    if (hit.n.x > 0.5) { hit.albedo = RED; }
    if (hit.n.x < -0.5) { hit.albedo = GREEN; }
    hit.glossy = false;
    // 천장 가운데의 네모가 조명이다.
    if (hit.n.y < -0.5 && abs(p.x) < u.lightSize && abs(p.z) < u.lightSize) {
      hit.emit = LIGHT_COLOR * LIGHT_POWER / (4.0 * u.lightSize * u.lightSize);
    }
  }
  return hit;
}

// ---- 방향 고르기 -------------------------------------------------------------------------------------------
// 법선 n 을 z 축으로 하는 좌표계에서 만든 방향 v 를 세계 좌표로 옮긴다.
fn toWorld(v: vec3f, n: vec3f) -> vec3f {
  let a = select(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 1.0, 0.0), abs(n.x) > 0.9);
  let t = normalize(cross(a, n));
  let b = cross(n, t);
  return v.x * t + v.y * b + v.z * n;
}

// 법선에 가까운 방향을 더 자주. 확률 밀도는 cosθ / π.
fn sampleCosine(r1: f32, r2: f32) -> vec3f {
  let r = sqrt(r1);
  return vec3f(r * cos(2.0 * PI * r2), r * sin(2.0 * PI * r2), sqrt(max(0.0, 1.0 - r1)));
}

// 퐁 로브: 축(거울 반사 방향)과의 각 α 에 대해 cos^n α 에 비례하게 뽑는다. 확률 밀도는 (n+1)/2π · cos^n α.
fn samplePhong(r1: f32, r2: f32, n: f32) -> vec3f {
  let z = pow(r1, 1.0 / (n + 1.0));
  let r = sqrt(max(0.0, 1.0 - z * z));
  return vec3f(r * cos(2.0 * PI * r2), r * sin(2.0 * PI * r2), z);
}

// ---- 표면의 반사 (BSDF) -------------------------------------------------------------------------------------
// wo 는 빛이 나가는 방향(카메라 쪽), wi 는 빛이 들어오는 방향. 둘 다 표면에서 멀어지는 쪽을 향한다.

fn phongExponent() -> f32 { return pow(2.0, u.gloss); }

// BSDF 의 값
fn bsdf(hit: Hit, wo: vec3f, wi: vec3f) -> vec3f {
  if (!hit.glossy) { return hit.albedo / PI; }
  let n = phongExponent();
  let c = max(dot(reflect(-wo, hit.n), wi), 0.0);
  return hit.albedo * (n + 2.0) / (2.0 * PI) * pow(c, n);
}

// BSDF 샘플링이 방향 wi 를 뽑을 확률 밀도
fn bsdfPdf(hit: Hit, wo: vec3f, wi: vec3f) -> f32 {
  if (!hit.glossy) { return max(dot(hit.n, wi), 0.0) / PI; }
  let n = phongExponent();
  let c = max(dot(reflect(-wo, hit.n), wi), 0.0);
  return (n + 1.0) / (2.0 * PI) * pow(c, n);
}

// ---- 조명 ---------------------------------------------------------------------------------------------------
const LIGHT_Y = 5.0;                      // 조명은 천장(y = 5)에 있고 아래를 본다
fn lightArea() -> f32 { return 4.0 * u.lightSize * u.lightSize; }
fn lightEmit() -> vec3f { return LIGHT_COLOR * LIGHT_POWER / lightArea(); }

// 조명 샘플링이 점 p 에서 방향 wi 를 뽑을 확률 밀도. 조명 위의 점을 넓이에 고르게 뽑으므로 넓이 기준으로는 1/넓이인데,
// 방향 기준으로 바꾸면 거리² / (조명 쪽 cos · 넓이) 가 된다. wi 가 조명을 향하지 않으면 0.
fn lightPdf(p: vec3f, wi: vec3f) -> f32 {
  if (wi.y <= 1e-6) { return 0.0; }
  let t = (LIGHT_Y - p.y) / wi.y;
  let q = p + t * wi;
  if (abs(q.x) >= u.lightSize || abs(q.z) >= u.lightSize) { return 0.0; }
  return t * t / (wi.y * lightArea());
}

// 두 방법 중 a 쪽의 MIS 가중치 (파워 휴리스틱). 두 방법의 가중치를 더하면 1 이다.
fn misWeight(a: f32, b: f32) -> f32 {
  return a * a / (a * a + b * b);
}

// view 가 1 이면 빛을 가져온 방법에 따라 색을 입힌다: BSDF 샘플링은 빨강, 조명 샘플링은 초록.
fn tint(c: vec3f, fromLight: bool) -> vec3f {
  if (u.view < 0.5) { return c; }
  let l = dot(c, vec3f(0.3, 0.6, 0.1));
  return select(vec3f(l, 0.0, 0.0), vec3f(0.0, l, 0.0), fromLight);
}

// ---- 경로 하나 ---------------------------------------------------------------------------------------------
fn radiance(roIn: vec3f, rdIn: vec3f, rng: ptr<function, u32>) -> vec3f {
  var ro = roIn;
  var rd = rdIn;
  var light = vec3f(0.0);
  var throughput = vec3f(1.0);
  var prevPdf = 0.0;             // 지금 광선의 방향을 BSDF 샘플링이 뽑은 확률 밀도
  let maxBounces = i32(u.bounces + 0.5);
  let method = i32(u.method + 0.5);

  for (var bounce = 0; bounce <= maxBounces; bounce++) {
    let hit = trace(ro, rd);
    if (hit.t >= INF) { break; }

    // BSDF 샘플링으로 뽑은 광선이 조명에 닿았다.
    if (hit.emit.x > 0.0) {
      if (bounce == 0) {
        light += throughput * hit.emit;            // 카메라에서 조명이 직접 보인다
      } else if (method == 0) {
        light += tint(throughput * hit.emit, false);
      } else if (method == 2) {
        // 같은 방향을 조명 샘플링으로도 뽑을 수 있었다. 그 확률과 견주어 가중치를 준다.
        let w = misWeight(prevPdf, lightPdf(ro, rd));
        light += tint(throughput * hit.emit * w, false);
      }
      // method 1 은 여기서 더하지 않는다. 이 빛은 조명 샘플링이 이미 셌다 (두 번 세면 안 된다).
      break;
    }
    if (bounce == maxBounces) { break; }

    let p = ro + hit.t * rd + hit.n * EPS;
    let wo = -rd;

    // 조명 샘플링: 조명 위의 점을 고르게 하나 뽑아 그쪽으로 그림자 광선을 쏜다.
    if (method >= 1) {
      let q = vec3f((rand(rng) * 2.0 - 1.0) * u.lightSize, LIGHT_Y, (rand(rng) * 2.0 - 1.0) * u.lightSize);
      let wi = normalize(q - p);
      let cosSurface = dot(hit.n, wi);
      let pdfL = lightPdf(p, wi);
      if (cosSurface > 0.0 && pdfL > 0.0) {
        let shadow = trace(p, wi);
        if (shadow.emit.x > 0.0) {                 // 가리는 것 없이 조명에 닿았다
          var w = 1.0;
          if (method == 2) { w = misWeight(pdfL, bsdfPdf(hit, wo, wi)); }
          light += tint(throughput * bsdf(hit, wo, wi) * cosSurface * lightEmit() / pdfL * w, true);
        }
      }
    }

    // BSDF 샘플링: 다음 방향을 뽑아 경로를 이어 간다.
    let r1 = rand(rng);
    let r2 = rand(rng);
    var wi: vec3f;
    if (hit.glossy) {
      wi = toWorld(samplePhong(r1, r2, phongExponent()), reflect(rd, hit.n));
    } else {
      wi = toWorld(sampleCosine(r1, r2), hit.n);
    }
    let cosSurface = dot(hit.n, wi);
    if (cosSurface <= 0.0) { break; }              // 표면 아래로 뽑혔다
    prevPdf = bsdfPdf(hit, wo, wi);
    if (prevPdf <= 0.0) { break; }
    throughput *= bsdf(hit, wo, wi) * cosSurface / prevPdf;
    ro = p;
    rd = wi;
  }
  return light;
}

@fragment fn fsTrace(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let pixel = vec2u(pos.xy);
  var rng = seed(pixel, u32(u.frame));

  // 픽셀 안의 무작위 위치를 지나는 광선. 샘플마다 위치가 달라서 누적하면 계단 현상이 사라진다.
  let jitter = vec2f(rand(&rng), rand(&rng)) - 0.5;
  // 화면이 세로로 길어도 방 전체가 보이도록 짧은 변에 맞춘다.
  let ndc = (pos.xy + jitter - 0.5 * u.res) / (0.5 * min(u.res.x, u.res.y));
  let rd = normalize(u.camFwd + (ndc.x * u.camRight - ndc.y * u.camUp) * u.tanHalfFov);

  let sample = radiance(u.camPos, rd, &rng);

  // 지금까지의 평균에 새 샘플을 섞는다: 평균 += (샘플 - 평균) / 개수
  let old = textureLoad(prev, pixel, 0).rgb;
  return vec4f(old + (sample - old) / (u.frame + 1.0), 1.0);
}

@fragment fn fsPresent(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let col = textureLoad(prev, vec2u(pos.xy), 0).rgb;
  // 표시용: 1 을 넘는 값은 자르고 감마를 적용한다.
  return vec4f(pow(clamp(col, vec3f(0.0), vec3f(1.0)), vec3f(1.0 / 2.2)), 1.0);
}
