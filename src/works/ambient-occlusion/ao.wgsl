// 앰비언트 오클루전. 한 점에서 둘러봤을 때 하늘이 얼마나 가려져 있는가를 구해서, 주변광을 그만큼 줄인다.
// 방법 0, 1 은 화면 공간 방식 (SSAO): 둘레에 점을 찍고, 그 점이 "화면에 보이는 표면보다 뒤에 있는가"만 본다.
// 방법 2 는 견줄 기준: 실제로 광선을 쏴서 막히는지 본다.
// 이 예제에는 깊이 버퍼가 없어서, 어떤 픽셀의 깊이가 필요하면 그 픽셀로 광선을 쏴서 구한다 (sceneDepth).

struct U {
  res: vec2f,
  time: f32,
  show: f32,     // 0 결과, 1 가려진 정도만 (흰색 = 트임)
  method: f32,   // 0 SSAO: 공 안에 점 찍기, 1 SSAO: 법선 쪽 반구에 점 찍기, 2 광선으로 구한 기준
  ao: f32,       // 1 이면 주변광에 곱한다
  radius: f32,   // 둘러보는 반지름
  samples: f32,  // 찍는 점의 수
  noise: f32,    // 1 이면 픽셀마다 점들을 돌려 놓는다
  blur: f32,     // 1 이면 4 × 4 로 흐린다
  range: f32,    // 1 이면 너무 멀리 떨어진 것은 가린 것으로 치지 않는다
  direct: f32,   // 1 이면 직접 조명도 더한다
}
@group(0) @binding(0) var<uniform> u: U;

const FAR = 1e5;
const PI = 3.14159265;
const EYE = vec3f(3.1, 2.9, 6.2);
const LOOK = vec3f(-0.6, 0.8, -0.6);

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

const BOX = vec3f(-1.6, 0.7, -1.3);
const BOX_HALF = vec3f(0.9, 0.7, 0.9);
const BALL = vec3f(0.35, 0.6, -0.5);
const TOP = vec3f(-1.9, 1.75, -1.5);
const POST = vec3f(1.5, 1.2, -2.2);
const POST_HALF = vec3f(0.25, 1.2, 0.25);
const STEP1 = vec3f(1.2, 0.15, 1.0);
const STEP1_HALF = vec3f(0.8, 0.15, 0.5);

// 장면: 바닥, 뒷벽, 왼쪽 벽, 상자, 공 둘, 기둥, 낮은 단.
fn trace(ro: vec3f, rd: vec3f) -> f32 {
  var t = FAR;
  if (rd.y < -1e-5) { let a = -ro.y / rd.y; if (a > 0.0) { t = min(t, a); } }
  if (rd.z < -1e-5) { let a = (-3.0 - ro.z) / rd.z; if (a > 0.0) { t = min(t, a); } }
  if (rd.x < -1e-5) { let a = (-3.6 - ro.x) / rd.x; if (a > 0.0) { t = min(t, a); } }
  t = min(t, hitBox(ro, rd, BOX, BOX_HALF));
  t = min(t, hitSphere(ro, rd, BALL, 0.6));
  t = min(t, hitSphere(ro, rd, TOP, 0.35));
  t = min(t, hitBox(ro, rd, POST, POST_HALF));
  t = min(t, hitBox(ro, rd, STEP1, STEP1_HALF));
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
  return max(d.x, max(d.y, d.z)) < 1.01;
}

fn surface(p: vec3f) -> array<vec3f, 2> {
  if (abs(length(p - BALL) - 0.6) < 0.003) { return array(normalize(p - BALL), vec3f(0.85, 0.35, 0.25)); }
  if (abs(length(p - TOP) - 0.35) < 0.003) { return array(normalize(p - TOP), vec3f(0.95, 0.8, 0.3)); }
  if (inBox(p, BOX, BOX_HALF)) { return array(boxNormal(p, BOX, BOX_HALF), vec3f(0.75, 0.75, 0.78)); }
  if (inBox(p, POST, POST_HALF)) { return array(boxNormal(p, POST, POST_HALF), vec3f(0.4, 0.6, 0.85)); }
  if (inBox(p, STEP1, STEP1_HALF)) { return array(boxNormal(p, STEP1, STEP1_HALF), vec3f(0.5, 0.75, 0.55)); }
  if (p.z < -2.995) { return array(vec3f(0.0, 0.0, 1.0), vec3f(0.8, 0.8, 0.82)); }
  if (p.x < -3.595) { return array(vec3f(1.0, 0.0, 0.0), vec3f(0.8, 0.78, 0.74)); }
  return array(vec3f(0.0, 1.0, 0.0), vec3f(0.78, 0.78, 0.8));
}

// 화면의 한 픽셀로 가는 광선.
fn cameraRay(frag: vec2f) -> vec3f {
  let p = (frag - 0.5 * u.res) / u.res.y * vec2f(1.0, -1.0);
  let forward = normalize(LOOK - EYE);
  let right = normalize(cross(forward, vec3f(0.0, 1.0, 0.0)));
  let up = cross(right, forward);
  return normalize(forward * 1.6 + right * p.x + up * p.y);
}

// 깊이 버퍼 노릇: 세계의 점 s 가 놓인 픽셀에서, 화면에 보이는 표면까지의 거리.
fn sceneDepth(s: vec3f) -> f32 {
  return trace(EYE, normalize(s - EYE));
}

fn hash(p: vec2f) -> f32 {
  let q = fract(p * vec2f(0.1031, 0.1030));
  let r = q + dot(q, q.yx + 33.33);
  return fract((r.x + r.y) * r.x);
}

// i 번째 방향: 구 위에 고르게 퍼진 점 (피보나치 격자). hemi 가 참이면 +z 쪽 반구만.
fn kernelDir(i: f32, n: f32, hemi: bool, spin: f32) -> vec3f {
  let z = select(1.0 - 2.0 * (i + 0.5) / n, 1.0 - (i + 0.5) / n, hemi);
  let r = sqrt(max(0.0, 1.0 - z * z));
  let phi = i * 2.39996323 + spin;
  return vec3f(r * cos(phi), r * sin(phi), z);
}

// 화면의 한 픽셀이 "트여 있는 정도" (1 완전히 트임 ~ 0 완전히 막힘).
fn openness(frag: vec2f) -> f32 {
  let rd = cameraRay(frag);
  let t = trace(EYE, rd);
  if (t >= FAR) { return 1.0; }
  let p = EYE + rd * t;
  let n = surface(p)[0];
  // 법선을 z 축으로 하는 좌표계.
  let helper = select(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 1.0, 0.0), abs(n.y) < 0.9);
  let tx = normalize(cross(helper, n));
  let ty = cross(n, tx);
  // 픽셀마다 점들을 다른 각도로 돌려 놓는다. 4 × 4 픽셀마다 같은 무늬가 되풀이된다.
  let tile = floor(frag) - 4.0 * floor(floor(frag) / 4.0);
  let spin = select(0.0, hash(tile + 7.0) * 2.0 * PI, u.noise > 0.5);
  let count = u.samples;
  var blocked = 0.0;

  for (var i = 0; i < 48; i++) {
    if (f32(i) >= count) { break; }
    if (u.method > 1.5) {
      // 기준: 반구 방향으로 광선을 쏴서, 반지름 안에서 무언가에 닿으면 막힌 것이다.
      // 방향을 코사인에 비례하게 뽑아서, 법선 쪽이 더 무겁게 쳐지도록 한다.
      let k = kernelDir(f32(i), count, true, spin);
      let flat = vec2f(k.x, k.y) / max(length(k.xy), 1e-5) * sqrt(1.0 - k.z);
      let dir = normalize(tx * flat.x + ty * flat.y + n * sqrt(k.z));
      let hit = trace(p + n * 0.002, dir);
      if (hit < u.radius) { blocked += 1.0; }
      continue;
    }
    // SSAO: 둘레에 점 하나를 찍는다. 가까운 곳에 더 많이 찍히도록 안쪽으로 당긴다.
    let hemi = u.method > 0.5;
    let k = kernelDir(f32(i), count, hemi, spin);
    let reach = mix(0.15, 1.0, pow((f32(i) + 0.5) / count, 2.0)) * u.radius;
    var s = p + (tx * k.x + ty * k.y + n * k.z) * reach;
    if (hemi) { s += n * 0.01; }
    // 그 점이 화면에 보이는 표면보다 뒤에 있으면 "무언가에 묻혀 있다" 고 본다.
    let mine = length(s - EYE);
    let seen = sceneDepth(s);
    if (seen < mine - 0.02) {
      // 화면에 보이는 그 표면이 아주 가까이 있는 것일 때만 가린 것으로 친다.
      let near = select(1.0, smoothstep(0.0, 1.0, u.radius / max(mine - seen, 1e-4)), u.range > 0.5);
      blocked += near;
    }
  }
  return 1.0 - blocked / count;
}

@fragment fn fs(@builtin(position) frag: vec4f) -> @location(0) vec4f {
  let bg = vec3f(0.0036, 0.0048, 0.0091);
  let rd = cameraRay(frag.xy);
  let t = trace(EYE, rd);
  if (t >= FAR) { return vec4f(pow(bg, vec3f(1.0 / 2.2)), 1.0); }
  let p = EYE + rd * t;
  let sf = surface(p);
  let n = sf[0];

  var open = 1.0;
  if (u.blur > 0.5) {
    // 돌려 놓은 무늬가 4 × 4 로 되풀이되므로, 4 × 4 로 평균하면 그 무늬가 지워진다.
    var sum = 0.0;
    for (var j = -2; j < 2; j++) { for (var i = -2; i < 2; i++) { sum += openness(frag.xy + vec2f(f32(i), f32(j))); } }
    open = sum / 16.0;
  } else {
    open = openness(frag.xy);
  }
  if (u.show > 0.5) { return vec4f(vec3f(pow(open, 1.0 / 2.2)), 1.0); }

  // 주변광: 하늘에서 고르게 오는 빛. 가려진 만큼 줄인다.
  var color = sf[1] * vec3f(0.5, 0.55, 0.65) * mix(1.0, open, u.ao);
  if (u.direct > 0.5) {
    // 직접 조명에는 곱하지 않는다. 직접 조명의 가림은 그림자가 맡는다.
    let l = normalize(vec3f(0.55, 0.8, 0.6));
    let lit = select(0.0, 1.0, trace(p + n * 0.002, l) >= FAR);
    color += sf[1] * vec3f(1.0, 0.95, 0.85) * max(dot(n, l), 0.0) * lit * 0.9;
  }
  return vec4f(pow(clamp(color, vec3f(0.0), vec3f(1.0)), vec3f(1.0 / 2.2)), 1.0);
}
