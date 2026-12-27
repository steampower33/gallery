// 디노이징. 픽셀당 경로 하나로 그린 시끄러운 그림을 시간과 공간에서 평균 내어 볼 만한 그림으로 만든다.
//   fsTrace     픽셀당 경로 하나. 조명값, 길잡이(법선과 거리), 표면의 색을 따로 내보낸다
//   fsTemporal  이전 프레임들의 결과와 섞는다 (카메라가 움직였으면 그 점이 있던 자리를 찾아서)
//   fsAtrous    가장자리를 지키면서 이웃과 평균 낸다. 간격을 두 배씩 넓혀 가며 여러 번 돈다
//   fsPresent   표면의 색을 다시 곱하고 화면에 옮긴다

struct U {
  camPos: vec3f,    frame: f32,
  camRight: vec3f,  stepSize: f32,    // fsAtrous: 이웃까지의 간격 (1, 2, 4, 8, 16)
  camUp: vec3f,     filterMode: f32,  // 0 없음, 1 그냥 흐리기, 2 가장자리 지키기
  camFwd: vec3f,    tanHalfFov: f32,
  prevPos: vec3f,   alpha: f32,       // 새 프레임을 섞는 비율. 1 이면 누적하지 않는다
  prevRight: vec3f, reproject: f32,   // 1 이면 이전 프레임에서의 자리를 찾아간다
  prevUp: vec3f,    demod: f32,       // 1 이면 표면의 색을 떼어 놓고 조명값만 거른다
  prevFwd: vec3f,   view: f32,        // 0 결과, 1 법선, 2 거리, 3 표면의 색, 4 누적된 프레임 수
  res: vec2f,       lightSize: f32,   luma: f32,   // luma: 1 이면 밝기가 다른 이웃도 덜 섞는다
}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var texA: texture_2d<f32>;
@group(0) @binding(2) var texB: texture_2d<f32>;
@group(0) @binding(3) var texC: texture_2d<f32>;
@group(0) @binding(4) var texD: texture_2d<f32>;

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
    // 바닥은 체크무늬. 필터가 무늬를 뭉개는지 보려고 넣었다.
    if (hit.n.y > 0.5) {
      let c = floor(p.x * 2.0) + floor(p.z * 2.0);
      if (c - 2.0 * floor(c * 0.5) > 0.5) { hit.albedo = vec3f(0.3, 0.32, 0.4); }
    }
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

// ---- 경로 하나 (패스 트레이싱, 중요도 샘플링 장 참고) ----------------------------------------------------------
// 첫 표면의 색은 곱하지 않고 따로 돌려준다. 돌려주는 값은 "그 표면에 들어오는 빛"이다.
fn illumination(first: Hit, roIn: vec3f, rdIn: vec3f, rng: ptr<function, u32>) -> vec3f {
  var hit = first;
  var ro = roIn;
  var rd = rdIn;
  var light = vec3f(0.0);
  var throughput = vec3f(1.0);
  let area = 4.0 * u.lightSize * u.lightSize;
  let emit = LIGHT_COLOR * LIGHT_POWER / area;

  for (var bounce = 0; bounce < 4; bounce++) {
    let p = ro + hit.t * rd + hit.n * EPS;
    if (bounce > 0) { throughput *= hit.albedo; }

    // 조명 위의 한 점을 골라 직접 빛을 더한다.
    let q = vec3f((rand(rng) * 2.0 - 1.0) * u.lightSize, ROOM_MAX.y, (rand(rng) * 2.0 - 1.0) * u.lightSize);
    let toLight = q - p;
    let dist = length(toLight);
    let wi = toLight / dist;
    let cosSurface = dot(hit.n, wi);
    if (cosSurface > 0.0 && wi.y > 0.0 && trace(p, wi).t > dist - 1e-2) {
      light += throughput * emit * cosSurface * wi.y * area / (PI * dist * dist);
    }

    // 다음 방향은 코사인 가중으로 고른다. 조명에 직접 닿은 것은 위에서 이미 셌으므로 버린다.
    ro = p;
    rd = toWorld(sampleCosine(rand(rng), rand(rng)), hit.n);
    hit = trace(ro, rd);
    if (hit.t >= INF || hit.emit.x > 0.0) { break; }
  }
  return min(light, vec3f(6.0));   // 유난히 밝은 표본 하나가 주변을 다 물들이지 않게 자른다
}

fn rayDir(pos: vec2f, right: vec3f, up: vec3f, fwd: vec3f) -> vec3f {
  let ndc = (pos - 0.5 * u.res) / (0.5 * min(u.res.x, u.res.y));
  return normalize(fwd + (ndc.x * right - ndc.y * up) * u.tanHalfFov);
}

struct TraceOut {
  @location(0) light: vec4f,    // 조명값 (demod 가 0 이면 표면의 색까지 곱한 값)
  @location(1) guide: vec4f,    // 법선 xyz, 카메라에서의 거리
  @location(2) albedo: vec4f,   // 표면의 색
}

@fragment fn fsTrace(@builtin(position) pos: vec4f) -> TraceOut {
  var rng = seed(vec2u(pos.xy), u32(u.frame));
  let rd = rayDir(pos.xy, u.camRight, u.camUp, u.camFwd);
  let hit = trace(u.camPos, rd);

  var out: TraceOut;
  out.guide = vec4f(hit.n, hit.t);
  if (hit.emit.x > 0.0) {
    // 조명이 직접 보이는 픽셀. 법선을 0 으로 적어 두면 필터가 이 픽셀을 이웃과 섞지 않는다.
    out.guide = vec4f(0.0, 0.0, 0.0, hit.t);
    out.light = vec4f(hit.emit, 1.0);
    out.albedo = vec4f(1.0);
    return out;
  }
  var light = illumination(hit, u.camPos, rd, &rng);
  if (u.demod < 0.5) { light *= hit.albedo; }
  out.light = vec4f(light, 1.0);
  out.albedo = vec4f(hit.albedo, 1.0);
  return out;
}

// ---- 시간적 누적 --------------------------------------------------------------------------------------------
// texA 이번 프레임, texB 이번 길잡이, texC 이전까지의 누적 (a 는 누적된 프레임 수), texD 이전 길잡이
@fragment fn fsTemporal(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let pixel = vec2i(pos.xy);
  let now = textureLoad(texA, pixel, 0).rgb;
  let guide = textureLoad(texB, pixel, 0);

  var source = pixel;      // 이전 프레임에서 이 점이 있던 픽셀
  var valid = true;
  if (u.reproject > 0.5) {
    // 이 픽셀에 보이는 점의 세계 좌표를 구하고, 이전 카메라로 다시 찍어 본다.
    let world = u.camPos + rayDir(pos.xy, u.camRight, u.camUp, u.camFwd) * guide.w;
    let v = world - u.prevPos;
    let depth = dot(v, u.prevFwd);
    let ndc = vec2f(dot(v, u.prevRight), -dot(v, u.prevUp)) / (depth * u.tanHalfFov);
    let prevPixel = ndc * 0.5 * min(u.res.x, u.res.y) + 0.5 * u.res;
    source = vec2i(floor(prevPixel));
    valid = depth > 0.0 && all(source >= vec2i(0)) && all(source < vec2i(u.res));
    if (valid) {
      // 그 자리에 정말 같은 표면이 있었는지 확인한다. 아니면 그때는 가려져 있던 점이다.
      let before = textureLoad(texD, source, 0);
      valid = dot(before.xyz, guide.xyz) > 0.9 && abs(length(v) - before.w) < 0.05 + 0.02 * before.w;
    }
  }

  var history = vec4f(0.0);
  if (valid) { history = textureLoad(texC, source, 0); }
  // 누적이 얼마 안 됐을 때는 그냥 평균을 내고, 충분히 쌓이면 alpha 만큼씩만 새 값을 섞는다.
  let count = min(history.a + 1.0, 64.0);
  let a = max(u.alpha, 1.0 / count);
  return vec4f(mix(history.rgb, now, a), count);
}

// ---- 공간 필터 ----------------------------------------------------------------------------------------------
// texA 걸러 낼 그림, texB 길잡이
fn luminance(c: vec3f) -> f32 { return dot(c, vec3f(0.2126, 0.7152, 0.0722)); }

@fragment fn fsAtrous(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let pixel = vec2i(pos.xy);
  let center = textureLoad(texA, pixel, 0);
  let guide = textureLoad(texB, pixel, 0);
  let world = u.camPos + rayDir(pos.xy, u.camRight, u.camUp, u.camFwd) * guide.w;
  let weights = array<f32, 3>(0.375, 0.25, 0.0625);   // 가운데, 한 칸, 두 칸
  let stride = i32(u.stepSize + 0.5);

  var sum = vec3f(0.0);
  var total = 0.0;
  for (var dy = -2; dy <= 2; dy++) {
    for (var dx = -2; dx <= 2; dx++) {
      let q = pixel + vec2i(dx, dy) * stride;
      if (any(q < vec2i(0)) || any(q >= vec2i(u.res))) { continue; }
      let color = textureLoad(texA, q, 0).rgb;
      var w = weights[abs(dx)] * weights[abs(dy)];

      if (u.filterMode > 1.5 && (dx != 0 || dy != 0)) {
        let g = textureLoad(texB, q, 0);
        // 법선이 다르면 다른 면이다.
        w *= pow(max(0.0, dot(guide.xyz, g.xyz)), 64.0);
        // 같은 평면 위에 있지 않으면 다른 물체다.
        let worldQ = u.camPos + rayDir(vec2f(q) + 0.5, u.camRight, u.camUp, u.camFwd) * g.w;
        w *= exp(-abs(dot(guide.xyz, worldQ - world)) / 0.05);
        // 밝기가 많이 다르면 그림자의 경계일 수 있다.
        if (u.luma > 0.5) { w *= exp(-abs(luminance(color) - luminance(center.rgb)) / 0.25); }
      }
      sum += color * w;
      total += w;
    }
  }
  return vec4f(sum / max(total, 1e-6), center.a);
}

// ---- 화면 ---------------------------------------------------------------------------------------------------
// texA 최종 조명값, texB 길잡이, texC 표면의 색, texD 누적 (a 는 누적된 프레임 수)
@fragment fn fsPresent(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let pixel = vec2i(pos.xy);
  let guide = textureLoad(texB, pixel, 0);
  let albedo = textureLoad(texC, pixel, 0).rgb;
  let view = i32(u.view + 0.5);
  if (view == 1) { return vec4f(guide.xyz * 0.5 + 0.5, 1.0); }
  if (view == 2) { return vec4f(vec3f(1.0 - clamp((guide.w - 5.0) / 10.0, 0.0, 1.0)), 1.0); }
  if (view == 3) { return vec4f(pow(albedo, vec3f(1.0 / 2.2)), 1.0); }
  if (view == 4) {
    // 빨강: 방금 새로 시작한 픽셀. 초록: 오래 쌓인 픽셀.
    let age = clamp(textureLoad(texD, pixel, 0).a / 32.0, 0.0, 1.0);
    return vec4f(mix(vec3f(0.9, 0.2, 0.15), vec3f(0.2, 0.75, 0.35), age), 1.0);
  }
  var col = textureLoad(texA, pixel, 0).rgb;
  if (u.demod > 0.5) { col *= albedo; }
  return vec4f(pow(clamp(col, vec3f(0.0), vec3f(1.0)), vec3f(1.0 / 2.2)), 1.0);
}
