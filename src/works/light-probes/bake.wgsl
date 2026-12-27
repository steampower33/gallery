// 라이트맵과 라이트 프로브. 벽에 한 번 튕겨 온 빛 (간접 조명) 을 미리 계산해 두는 두 가지 그릇을 본다.
//   라이트맵: 움직이지 않는 표면 위에 격자 (루멜) 를 깔고, 칸마다 받는 빛을 적어 둔다.
//   라이트 프로브: 공간의 여러 점에서 "사방에서 오는 빛" 을 적어 두고, 움직이는 물체는 가까운 점들의 값을 섞어 쓴다.
// 이 예제는 텍스처에 굽지 않는다. 루멜이나 프로브의 값이 필요하면 그 자리에서 바로 계산한다.
// 구워 둔 텍스처를 읽은 것과 같은 값이고, 비용만 훨씬 크다.

struct U {
  res: vec2f,
  time: f32,
  mode: f32,     // 0 직접 조명만, 1 기준 (픽셀마다 간접 조명 계산), 2 구운 조명
  lumel: f32,    // 라이트맵의 촘촘함: 1 미터에 루멜 몇 개
  blend: f32,    // 1 이면 루멜 넷을 섞는다 (선형 필터)
  show: f32,     // 1 이면 바탕색을 빼고 조명만 본다
  ball: f32,     // 공의 간접 조명: 0 없음, 1 프로브, 2 기준
  spacing: f32,  // 프로브 사이의 간격 (미터)
  probes: f32,   // 1 이면 프로브를 작은 공으로 그린다
  ballx: f32,    // 공의 자리
}
@group(0) @binding(0) var<uniform> u: U;

const FAR = 1e5;
const EYE = vec3f(0.0, 4.4, 8.6);
const LOOK = vec3f(0.0, 0.7, -0.6);
const SUN_DIR = vec3f(0.5108, 0.6966, 0.3715); // normalize(0.55, 0.75, 0.4)
const SUN = vec3f(0.98, 0.93, 0.82);
const FLAT_AMBIENT = vec3f(0.07, 0.08, 0.1);    // 간접 조명을 모를 때 대신 쓰는 상수
const RAYS = 20;        // 한 점에서 간접 조명을 구할 때 쏘는 광선의 수
const PROBE_RAYS = 24;  // 프로브 하나가 둘러보는 방향의 수

const WALL = vec3f(1.2, 1.1, -1.6);        // 칸막이
const WALL_HALF = vec3f(0.12, 1.1, 1.4);
const BLOCK = vec3f(2.7, 0.45, 0.6);
const BLOCK_HALF = vec3f(0.6, 0.45, 0.6);
const BALL_R = 0.45;
const WALL_TOP = 3.0;

var<private> ballOn: bool; // 광선이 공을 보는가. 구운 조명은 공을 모른다.
var<private> spin: f32;    // 광선 다발을 돌려 놓는 각도. 기준 그림에서만 픽셀마다 다르게 준다.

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

fn ballAt() -> vec3f { return vec3f(u.ballx, BALL_R, -0.9); }

// 방: 바닥, 뒷벽, 빨간 왼쪽 벽, 초록 오른쪽 벽. 천장은 없다. 안에 칸막이와 상자.
fn trace(ro: vec3f, rd: vec3f) -> f32 {
  var t = FAR;
  if (rd.y < -1e-5) { let a = -ro.y / rd.y; if (a > 0.0) { t = min(t, a); } }
  // 벽의 높이는 3 미터다. 그 위로는 하늘이 열려 있다.
  if (rd.z < -1e-5) { let a = (-3.0 - ro.z) / rd.z; if (a > 0.0 && ro.y + rd.y * a < WALL_TOP) { t = min(t, a); } }
  if (rd.x < -1e-5) { let a = (-4.0 - ro.x) / rd.x; if (a > 0.0 && ro.y + rd.y * a < WALL_TOP) { t = min(t, a); } }
  if (rd.x > 1e-5) { let a = (4.0 - ro.x) / rd.x; if (a > 0.0 && ro.y + rd.y * a < WALL_TOP) { t = min(t, a); } }
  t = min(t, hitBox(ro, rd, WALL, WALL_HALF));
  t = min(t, hitBox(ro, rd, BLOCK, BLOCK_HALF));
  if (ballOn) { t = min(t, hitSphere(ro, rd, ballAt(), BALL_R)); }
  return t;
}

fn boxNormal(p: vec3f, c: vec3f, half: vec3f) -> vec3f {
  let d = (p - c) / half;
  let a = abs(d);
  if (a.x > a.y && a.x > a.z) { return vec3f(sign(d.x), 0.0, 0.0); }
  if (a.y > a.z) { return vec3f(0.0, sign(d.y), 0.0); }
  return vec3f(0.0, 0.0, sign(d.z));
}
fn inBox(p: vec3f, c: vec3f, half: vec3f) -> bool {
  let d = abs(p - c) / half;
  return max(d.x, max(d.y, d.z)) < 1.02;
}

struct Surf { n: vec3f, albedo: vec3f }

fn surface(p: vec3f) -> Surf {
  if (ballOn && abs(length(p - ballAt()) - BALL_R) < 0.004) { return Surf(normalize(p - ballAt()), vec3f(0.85)); }
  if (inBox(p, WALL, WALL_HALF)) { return Surf(boxNormal(p, WALL, WALL_HALF), vec3f(0.8, 0.8, 0.82)); }
  if (inBox(p, BLOCK, BLOCK_HALF)) { return Surf(boxNormal(p, BLOCK, BLOCK_HALF), vec3f(0.85, 0.78, 0.55)); }
  if (p.x < -3.995) { return Surf(vec3f(1.0, 0.0, 0.0), vec3f(0.85, 0.14, 0.1)); }
  if (p.x > 3.995) { return Surf(vec3f(-1.0, 0.0, 0.0), vec3f(0.15, 0.7, 0.22)); }
  if (p.z < -2.995) { return Surf(vec3f(0.0, 0.0, 1.0), vec3f(0.8, 0.8, 0.82)); }
  return Surf(vec3f(0.0, 1.0, 0.0), vec3f(0.74, 0.74, 0.76));
}

fn sky(d: vec3f) -> vec3f { return vec3f(0.2, 0.27, 0.4) * (0.35 + 0.65 * max(d.y, 0.0)); }

// 햇빛이 직접 닿는 양.
fn sunlight(p: vec3f, n: vec3f) -> vec3f {
  let facing = max(dot(n, SUN_DIR), 0.0);
  if (facing <= 0.0) { return vec3f(0.0); }
  return SUN * facing * select(0.0, 1.0, trace(p + n * 0.004, SUN_DIR) >= FAR);
}

// 한 방향에서 들어오는 빛: 하늘이거나, 그 방향의 표면이 햇빛을 받아 되비추는 빛이다 (한 번 튕긴 빛까지만).
fn incoming(ro: vec3f, d: vec3f) -> vec3f {
  let t = trace(ro, d);
  if (t >= FAR) { return sky(d); }
  let h = ro + d * t;
  let s = surface(h);
  return s.albedo * (sunlight(h, s.n) + FLAT_AMBIENT);
}

// 법선을 z 축으로 하는 좌표계.
fn basis(n: vec3f) -> array<vec3f, 2> {
  let helper = select(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 1.0, 0.0), abs(n.y) < 0.9);
  let tx = normalize(cross(helper, n));
  return array(tx, cross(n, tx));
}

// 표면의 한 점이 받는 빛: 직접 조명 + 반구에서 들어오는 간접 조명. (난반사 표면이 내는 빛 = 바탕색 × 이 값)
fn gather(p: vec3f, n: vec3f) -> vec3f {
  let b = basis(n);
  let start = p + n * 0.004;
  var sum = vec3f(0.0);
  for (var i = 0; i < RAYS; i++) {
    // 코사인에 비례하게 고른 방향들: 그냥 평균만 내면 된다.
    let r = sqrt((f32(i) + 0.5) / f32(RAYS));
    let phi = f32(i) * 2.39996323 + spin;
    let d = b[0] * (r * cos(phi)) + b[1] * (r * sin(phi)) + n * sqrt(1.0 - r * r);
    sum += incoming(start, d);
  }
  return sunlight(p, n) + sum / f32(RAYS);
}

// ---------- 라이트맵 ----------

// 표면 위의 2차원 좌표 (라이트맵의 UV 노릇). 이 방의 면은 모두 축에 나란해서 좌표 둘을 고르기만 하면 된다.
fn lumelUV(p: vec3f, n: vec3f) -> vec2f {
  if (abs(n.y) > 0.5) { return p.xz; }
  if (abs(n.x) > 0.5) { return p.zy; }
  return p.xy;
}
fn fromUV(p: vec3f, n: vec3f, uv: vec2f) -> vec3f {
  if (abs(n.y) > 0.5) { return vec3f(uv.x, p.y, uv.y); }
  if (abs(n.x) > 0.5) { return vec3f(p.x, uv.y, uv.x); }
  return vec3f(uv.x, uv.y, p.z);
}

// 루멜 하나에 구워진 값: 그 루멜의 한가운데에서 받는 빛.
fn lumelValue(p: vec3f, n: vec3f, cell: vec2f) -> vec3f {
  return gather(fromUV(p, n, (cell + 0.5) / u.lumel), n);
}

fn lightmap(p: vec3f, n: vec3f) -> vec3f {
  let g = lumelUV(p, n) * u.lumel;
  if (u.blend < 0.5) { return lumelValue(p, n, floor(g)); }
  let base = floor(g - 0.5);
  let f = g - 0.5 - base;
  return mix(
    mix(lumelValue(p, n, base), lumelValue(p, n, base + vec2f(1.0, 0.0)), f.x),
    mix(lumelValue(p, n, base + vec2f(0.0, 1.0)), lumelValue(p, n, base + vec2f(1.0, 1.0)), f.x),
    f.y);
}

// ---------- 라이트 프로브 ----------

const GRID_ORIGIN = vec3f(-3.4, 0.5, -2.6);
const GRID_EXTENT = vec3f(6.8, 2.5, 4.6);

fn gridCount() -> vec3f { return floor(GRID_EXTENT / u.spacing) + 1.0; }
fn probeAt(index: vec3f) -> vec3f { return GRID_ORIGIN + index * u.spacing; }

// 프로브 하나가 법선 n 인 표면에 주는 빛.
// 프로브는 사방에서 들어오는 빛을 구면 조화 함수 아홉 개의 계수로 적어 둔다 (IBL 장).
// 아홉 계수로 줄였다가 법선 방향으로 다시 펼치는 것은, 들어오는 빛에 아래의 kernel 을 곱해 더하는 것과 같다.
// (구면 조화 함수의 덧셈 정리. 1, 2/3, 1/4 는 코사인을 구면 조화로 펼친 계수다.)
fn probeLight(center: vec3f, n: vec3f) -> vec3f {
  var sum = vec3f(0.0);
  for (var i = 0; i < PROBE_RAYS; i++) {
    let z = 1.0 - 2.0 * (f32(i) + 0.5) / f32(PROBE_RAYS);
    let r = sqrt(max(0.0, 1.0 - z * z));
    let phi = f32(i) * 2.39996323;
    let d = vec3f(r * cos(phi), z, r * sin(phi));
    let c = dot(n, d);
    let kernel = 1.0 + 2.0 * c + 1.25 * (1.5 * c * c - 0.5);
    sum += incoming(center, d) * kernel;
  }
  return max(sum / f32(PROBE_RAYS), vec3f(0.0));
}

// 점 p 를 둘러싼 프로브 여덟 개의 값을 거리에 따라 섞는다.
fn probes(p: vec3f, n: vec3f) -> vec3f {
  let count = gridCount();
  let g = (p - GRID_ORIGIN) / u.spacing;
  let cell = clamp(floor(g), vec3f(0.0), max(count - 2.0, vec3f(0.0)));
  let f = clamp(g - cell, vec3f(0.0), vec3f(1.0));
  var sum = vec3f(0.0);
  for (var i = 0; i < 8; i++) {
    let o = vec3f(f32(i & 1), f32((i >> 1) & 1), f32((i >> 2) & 1));
    let w = mix(1.0 - f, f, o);
    let weight = w.x * w.y * w.z;
    if (weight > 0.001) { sum += probeLight(probeAt(min(cell + o, count - 1.0)), n) * weight; }
  }
  return sum;
}

@fragment fn fs(@builtin(position) frag: vec4f) -> @location(0) vec4f {
  let q = (frag.xy - 0.5 * u.res) / u.res.y * vec2f(1.0, -1.0);
  let forward = normalize(LOOK - EYE);
  let right = normalize(cross(forward, vec3f(0.0, 1.0, 0.0)));
  let up = cross(right, forward);
  let rd = normalize(forward * 1.5 + right * q.x + up * q.y);

  ballOn = true;
  // 기준 그림은 픽셀마다 광선 다발을 돌려서 줄무늬를 알갱이로 바꾼다.
  let h2 = fract(frag.xy * vec2f(0.1031, 0.1030));
  let h3 = h2 + dot(h2, h2.yx + 33.33);
  spin = select(0.0, fract((h3.x + h3.y) * h3.x) * 6.2831853, u.mode > 0.5 && u.mode < 1.5);
  let t = trace(EYE, rd);
  var color = sky(rd);
  var depth = t;
  if (t < FAR) {
    let p = EYE + rd * t;
    let s = surface(p);
    let isBall = abs(length(p - ballAt()) - BALL_R) < 0.004;
    let albedo = select(s.albedo, vec3f(0.8), u.show > 0.5);
    var light = vec3f(0.0);
    if (u.mode < 0.5) {
      light = sunlight(p, s.n) + FLAT_AMBIENT;                 // 직접 조명과 상수 주변광
    } else if (u.mode < 1.5) {
      light = gather(p, s.n);                                  // 기준: 픽셀마다 다 계산한다
    } else if (isBall) {
      // 움직이는 물체: 직접 조명은 그때그때 계산하고, 간접 조명은 프로브에서 얻는다.
      light = sunlight(p, s.n);
      ballOn = false;
      if (u.ball < 0.5) { light += FLAT_AMBIENT; }
      else if (u.ball < 1.5) { light += probes(ballAt(), s.n); }
      else { light += gather(p, s.n) - sunlight(p, s.n); }
    } else {
      ballOn = false;                                          // 구운 조명은 공을 모른다
      light = lightmap(p, s.n);
    }
    color = albedo * light;
  }

  // 프로브를 작은 공으로 그린다. 공의 색이 그 프로브가 각 방향의 표면에 주는 빛이다.
  if (u.probes > 0.5 && u.mode > 1.5) {
    ballOn = false;
    let count = gridCount();
    var nearest = depth;
    var hitAt = vec3f(0.0);
    for (var k = 0.0; k < count.z; k += 1.0) {
      for (var j = 0.0; j < count.y; j += 1.0) {
        for (var i = 0.0; i < count.x; i += 1.0) {
          let c = probeAt(vec3f(i, j, k));
          let h = hitSphere(EYE, rd, c, 0.11);
          if (h < nearest) { nearest = h; hitAt = c; }
        }
      }
    }
    if (nearest < depth) { color = probeLight(hitAt, normalize(EYE + rd * nearest - hitAt)) * 0.9 + 0.02; }
  }
  return vec4f(pow(clamp(color, vec3f(0.0), vec3f(1.0)), vec3f(1.0 / 2.2)), 1.0);
}
