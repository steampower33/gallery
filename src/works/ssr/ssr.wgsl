// 스크린 공간 반사 (SSR). 반사 광선을 따라 걸어가면서, 화면에 이미 그려진 깊이와 견줘서 닿는 곳을 찾는다.
// 닿은 곳의 색은 화면에 이미 있는 색을 가져다 쓴다. 그래서 화면에 없는 것은 비치지 않는다.
// 이 예제에는 깊이 버퍼와 색 버퍼가 없어서, 어떤 픽셀의 깊이와 색이 필요하면 그 픽셀로 광선을 쏴서 구한다.
// 견줄 기준 (방법 2) 은 반사 광선을 장면에 직접 쏴서 구한 것이다.

struct U {
  res: vec2f,
  time: f32,
  method: f32,    // 0 반사 없음, 1 스크린 공간 반사, 2 광선으로 구한 기준
  steps: f32,     // 걷는 걸음 수
  thickness: f32, // 화면에 보이는 표면의 두께로 치는 값
  refine: f32,    // 1 이면 넘어선 자리를 이분 탐색으로 다듬는다
  jitter: f32,    // 1 이면 픽셀마다 출발 자리를 흩는다
  fallback: f32,  // 1 이면 못 찾은 곳을 하늘 (환경 맵) 로 채운다
  fade: f32,      // 1 이면 화면 가장자리에서 서서히 지운다
  show: f32,      // 1 이면 빠진 반사를 색으로 표시한다
  pitch: f32,     // 카메라를 숙인 각도
  ball: f32,      // 1 이면 공이 거울이 된다
  reach: f32,     // 광선이 걷는 최대 거리
}
@group(0) @binding(0) var<uniform> u: U;

const FAR = 1e5;
const EYE = vec3f(0.0, 2.0, 6.5);
const FOCAL = 1.3;
const SUN = vec3f(0.45, 0.75, 0.48);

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

const CUBE = vec3f(-2.1, 0.75, -1.0);
const CUBE_HALF = vec3f(0.75, 0.75, 0.75);
const BALL = vec3f(0.3, 0.8, 0.4);
const SLAB = vec3f(2.3, 1.5, -0.4);        // 공중에 뜬 판: 밑면은 카메라에서 보이지 않는다
const SLAB_HALF = vec3f(0.8, 0.15, 0.8);
const TOWER = vec3f(-0.4, 4.0, -4.5);      // 화면 위로 벗어나는 높은 기둥
const TOWER_HALF = vec3f(0.45, 4.0, 0.45);

fn trace(ro: vec3f, rd: vec3f) -> f32 {
  var t = FAR;
  if (rd.y < -1e-5) { let a = -ro.y / rd.y; if (a > 0.0) { t = a; } }
  t = min(t, hitBox(ro, rd, CUBE, CUBE_HALF));
  t = min(t, hitSphere(ro, rd, BALL, 0.8));
  t = min(t, hitBox(ro, rd, SLAB, SLAB_HALF));
  t = min(t, hitBox(ro, rd, TOWER, TOWER_HALF));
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

struct Surf { n: vec3f, albedo: vec3f, mirror: f32 }

fn surface(p: vec3f) -> Surf {
  if (abs(length(p - BALL) - 0.8) < 0.004) { return Surf(normalize(p - BALL), vec3f(0.3, 0.5, 0.9), select(0.0, 0.9, u.ball > 0.5)); }
  if (inBox(p, CUBE, CUBE_HALF)) { return Surf(boxNormal(p, CUBE, CUBE_HALF), vec3f(0.9, 0.3, 0.25), 0.0); }
  if (inBox(p, SLAB, SLAB_HALF)) {
    let n = boxNormal(p, SLAB, SLAB_HALF);
    // 밑면만 색이 다르다: 반사에서만 볼 수 있는 면이다.
    return Surf(n, select(vec3f(0.35, 0.8, 0.45), vec3f(1.0, 0.75, 0.15), n.y < -0.5), 0.0);
  }
  if (inBox(p, TOWER, TOWER_HALF)) {
    let band = floor(p.y) - 2.0 * floor(floor(p.y) * 0.5);
    return Surf(boxNormal(p, TOWER, TOWER_HALF), mix(vec3f(0.85, 0.85, 0.88), vec3f(0.75, 0.4, 0.8), band), 0.0);
  }
  let check = (floor(p.x) + floor(p.z)) - 2.0 * floor((floor(p.x) + floor(p.z)) * 0.5);
  return Surf(vec3f(0.0, 1.0, 0.0), mix(vec3f(0.1, 0.11, 0.13), vec3f(0.16, 0.17, 0.2), check), 1.0);
}

fn sky(rd: vec3f) -> vec3f {
  return mix(vec3f(0.55, 0.62, 0.72), vec3f(0.12, 0.25, 0.55), clamp(rd.y * 1.3, 0.0, 1.0));
}

// 반사를 뺀 색: 화면의 색 버퍼에 들어 있을 색이다.
fn direct(p: vec3f) -> vec3f {
  let s = surface(p);
  let lit = select(0.0, 1.0, trace(p + s.n * 0.003, SUN) >= FAR);
  return s.albedo * (vec3f(0.22, 0.25, 0.32) + vec3f(1.0, 0.95, 0.85) * max(dot(s.n, SUN), 0.0) * lit);
}

struct Camera { forward: vec3f, right: vec3f, up: vec3f }
fn camera() -> Camera {
  var c: Camera;
  c.forward = vec3f(0.0, -sin(u.pitch), -cos(u.pitch));
  c.right = vec3f(1.0, 0.0, 0.0);
  c.up = cross(c.right, c.forward);
  return c;
}

// 세계의 점이 화면의 어디에 놓이는가. 반환값이 음수면 화면 밖이고, 아니면 화면 가장자리까지의 거리다.
fn screenEdge(s: vec3f) -> f32 {
  let c = camera();
  let v = s - EYE;
  let z = dot(v, c.forward);
  if (z < 0.05) { return -1.0; }
  let px = dot(v, c.right) / z * FOCAL;
  let py = dot(v, c.up) / z * FOCAL;
  return min(0.5 * u.res.x / u.res.y - abs(px), 0.5 - abs(py));
}

// 깊이 버퍼 노릇: 점 s 가 놓인 픽셀에서, 화면에 보이는 표면까지의 거리.
fn sceneDepth(s: vec3f) -> f32 { return trace(EYE, normalize(s - EYE)); }

fn hash(p: vec2f) -> f32 {
  let q = fract(p * vec2f(0.1031, 0.1030));
  let r = q + dot(q, q.yx + 33.33);
  return fract((r.x + r.y) * r.x);
}

struct Found { hit: bool, color: vec3f, edge: f32 }

// 스크린 공간 반사: p 에서 r 방향으로 걸어가면서 화면의 깊이와 견준다.
fn march(p: vec3f, r: vec3f, frag: vec2f) -> Found {
  var f: Found;
  f.hit = false;
  let stride = u.reach / u.steps;
  var t = stride * select(1.0, 0.1 + 0.9 * hash(frag), u.jitter > 0.5);
  var before = 0.0;
  for (var i = 0; i < 96; i++) {
    if (f32(i) >= u.steps) { break; }
    var s = p + r * t;
    var edge = screenEdge(s);
    if (edge < 0.0) { return f; }              // 화면 밖으로 나갔다: 더는 알 수 없다
    var gap = length(s - EYE) - sceneDepth(s); // 양수면 광선이 화면에 보이는 표면보다 뒤에 있다
    if (gap > 0.01) {
      if (u.refine > 0.5) {
        // 지난 걸음과 이번 걸음 사이를 반씩 좁혀서 넘어선 자리를 찾는다.
        var lo = before;
        var hi = t;
        for (var k = 0; k < 6; k++) {
          let mid = 0.5 * (lo + hi);
          let ms = p + r * mid;
          if (length(ms - EYE) - sceneDepth(ms) > 0.01) { hi = mid; } else { lo = mid; }
        }
        s = p + r * hi;
        edge = screenEdge(s);
        gap = length(s - EYE) - sceneDepth(s);
      }
      // 표면 바로 뒤에 있을 때만 닿은 것으로 친다. 훨씬 뒤라면 그 물체의 뒤를 지나가는 중이다.
      if (gap < u.thickness && edge >= 0.0) {
        f.hit = true;
        f.color = direct(EYE + normalize(s - EYE) * sceneDepth(s)); // 그 픽셀에 이미 그려진 색
        f.edge = edge;
        return f;
      }
    }
    before = t;
    t += stride;
  }
  return f;
}

@fragment fn fs(@builtin(position) frag: vec4f) -> @location(0) vec4f {
  let c = camera();
  let q = (frag.xy - 0.5 * u.res) / u.res.y * vec2f(1.0, -1.0);
  let rd = normalize(c.forward * FOCAL + c.right * q.x + c.up * q.y);
  let t = trace(EYE, rd);
  var color = sky(rd);
  if (t < FAR) {
    let p = EYE + rd * t;
    let s = surface(p);
    color = direct(p);
    if (s.mirror > 0.0 && u.method > 0.5) {
      let r = reflect(rd, s.n);
      let start = p + s.n * 0.004;
      // 실제로 비쳐야 하는 것 (기준).
      let tt = trace(start, r);
      var truth = sky(r);
      if (tt < FAR) { truth = direct(start + r * tt); }
      var mirrored = truth;
      if (u.method < 1.5) {
        let filler = select(vec3f(0.0), sky(r), u.fallback > 0.5);
        let f = march(start, r, frag.xy);
        if (f.hit) {
          let keep = select(1.0, smoothstep(0.0, 0.1, f.edge), u.fade > 0.5);
          mirrored = mix(filler, f.color, keep);
        } else {
          mirrored = filler;
          if (u.show > 0.5 && tt < FAR) {
            // 비쳐야 할 것이 있는데 찾지 못했다. 빨강: 그것이 화면 밖에 있다. 보라: 화면 안이지만 보이지 않는 면이다.
            mirrored = select(vec3f(0.6, 0.15, 0.9), vec3f(1.0, 0.1, 0.1), screenEdge(start + r * tt) < 0.0);
          }
        }
      }
      // 비스듬히 볼수록 더 많이 비친다 (프레넬).
      let fresnel = pow(1.0 - max(dot(-rd, s.n), 0.0), 5.0);
      let amount = s.mirror * mix(0.5, 1.0, fresnel);
      color = mix(color, mirrored, amount);
    }
  }
  return vec4f(pow(clamp(color, vec3f(0.0), vec3f(1.0)), vec3f(1.0 / 2.2)), 1.0);
}
