// 패스 트레이서. 한 번 그릴 때마다 픽셀당 경로 하나를 따라가고, 지금까지의 평균에 섞어 넣는다.
//   fsTrace    경로 하나를 추적해 누적 텍스처에 쓴다 (이전 누적 텍스처를 읽어 평균을 갱신)
//   fsPresent  누적 텍스처를 화면에 옮긴다

struct U {
  camPos: vec3f,   frame: f32,       // 지금까지 누적한 샘플 수 (이번이 frame + 1 번째)
  camRight: vec3f, bounces: f32,     // 표면에서 튕기는 최대 횟수
  camUp: vec3f,    sampling: f32,    // 다음 방향 고르는 법: 0 고르게, 1 코사인 가중
  camFwd: vec3f,   tanHalfFov: f32,
  res: vec2f,      lightSize: f32,   // 천장 조명의 한 변 길이의 절반
  _pad: f32,
}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var prev: texture_2d<f32>;

const INF = 1e30;
const PI = 3.14159265;
const EPS = 1e-3;   // 다음 광선을 표면에서 띄우는 거리 (자기 교차 방지)

// 장면: 방 하나, 구 하나, 상자 하나. 조명은 천장 가운데의 네모난 면이다.
const ROOM_MIN = vec3f(-2.5, 0.0, -2.5);
const ROOM_MAX = vec3f(2.5, 5.0, 2.5);
const SPHERE_C = vec3f(-1.0, 1.0, 0.5);
const SPHERE_R = 1.0;
const BOX_MIN = vec3f(0.3, 0.0, -1.6);
const BOX_MAX = vec3f(1.7, 2.8, -0.2);
const WHITE = vec3f(0.73);
const RED = vec3f(0.63, 0.065, 0.05);
const GREEN = vec3f(0.14, 0.45, 0.091);
const LIGHT_COLOR = vec3f(1.0, 0.86, 0.62);
const LIGHT_POWER = 12.0;   // 조명 크기를 바꿔도 내는 빛의 총량은 같게 한다 (밝기 = LIGHT_POWER / 넓이)

struct Hit {
  t: f32,
  n: vec3f,        // 광선을 마주 보는 법선
  albedo: vec3f,   // 반사율 (색)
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
  var hit = Hit(INF, vec3f(0.0), vec3f(0.0), vec3f(0.0));
  let inv = safeInv(rd);

  let ts = hitSphere(ro, rd, hit.t);
  if (ts < hit.t) {
    hit.t = ts;
    hit.n = (ro + ts * rd - SPHERE_C) / SPHERE_R;
    hit.albedo = WHITE;
  }

  let tb = slab(BOX_MIN, BOX_MAX, ro, inv);
  if (tb.x <= tb.y && tb.x > 0.0 && tb.x < hit.t) {
    hit.t = tb.x;
    hit.n = axisNormal(ro + tb.x * rd, BOX_MIN, BOX_MAX, -sign(rd));
    hit.albedo = WHITE;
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

// 반구에서 고르게. 확률 밀도는 어느 방향이나 1 / 2π.
fn sampleUniform(r1: f32, r2: f32) -> vec3f {
  let z = r1;
  let r = sqrt(max(0.0, 1.0 - z * z));
  return vec3f(r * cos(2.0 * PI * r2), r * sin(2.0 * PI * r2), z);
}

// 법선에 가까운 방향을 더 자주. 확률 밀도는 cosθ / π.
fn sampleCosine(r1: f32, r2: f32) -> vec3f {
  let r = sqrt(r1);
  return vec3f(r * cos(2.0 * PI * r2), r * sin(2.0 * PI * r2), sqrt(max(0.0, 1.0 - r1)));
}

// ---- 경로 하나 ---------------------------------------------------------------------------------------------
fn radiance(roIn: vec3f, rdIn: vec3f, rng: ptr<function, u32>) -> vec3f {
  var ro = roIn;
  var rd = rdIn;
  var light = vec3f(0.0);        // 이 경로가 카메라로 가져오는 빛
  var throughput = vec3f(1.0);   // 지금까지 튕긴 표면들이 빛을 얼마나 통과시키는가
  let maxBounces = i32(u.bounces + 0.5);

  for (var bounce = 0; bounce <= maxBounces; bounce++) {
    let hit = trace(ro, rd);
    if (hit.t >= INF) { break; }

    // 조명에 닿았다. 여기서 경로가 끝난다.
    if (hit.emit.x > 0.0) {
      light += throughput * hit.emit;
      break;
    }
    if (bounce == maxBounces) { break; }

    // 다음 방향을 무작위로 고르고, 그 선택에 맞는 가중치를 곱한다.
    //   가중치 = BRDF · cosθ / 확률밀도,  난반사 BRDF = 반사율 / π
    let r1 = rand(rng);
    let r2 = rand(rng);
    var local: vec3f;
    if (u.sampling < 0.5) {
      local = sampleUniform(r1, r2);
      throughput *= hit.albedo * 2.0 * local.z;   // (반사율/π) · cosθ / (1/2π)
    } else {
      local = sampleCosine(r1, r2);
      throughput *= hit.albedo;                   // (반사율/π) · cosθ / (cosθ/π)
    }
    ro = ro + hit.t * rd + hit.n * EPS;
    rd = toWorld(local, hit.n);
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
