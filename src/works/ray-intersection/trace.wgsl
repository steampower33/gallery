// 광선과 네 가지 도형(구, 평면, 삼각형, 상자)의 교차. 픽셀마다 광선 하나.
// 도형마다 "광선이 맞는가, 맞으면 얼마나 멀리서(t), 그 자리의 법선은" 을 구하는 함수가 하나씩 있다.

struct U {
  camPos: vec3f,   shapes: f32,      // 그릴 도형 수: 0 없음, 1 구, 2 +평면, 3 +삼각형, 4 +상자
  camRight: vec3f, view: f32,        // 화면에 보여 줄 값 (아래 VIEW_*)
  camUp: vec3f,    shadow: f32,      // 그림자 광선을 쏠지 (0 / 1)
  camFwd: vec3f,   tanHalfFov: f32,
  light: vec3f,    bias: f32,        // 빛을 향하는 방향 / 그림자 광선이 무시할 가까운 거리
  res: vec2f,      _pad: vec2f,
}
@group(0) @binding(0) var<uniform> u: U;

const INF = 1e30;

const VIEW_DIR = 0;     // 광선 방향을 색으로
const VIEW_MASK = 1;    // 맞았는지 여부 (도형마다 한 색)
const VIEW_DEPTH = 2;   // 맞은 거리 t
const VIEW_NORMAL = 3;  // 법선
const VIEW_BARY = 4;    // 삼각형의 무게중심 좌표
const VIEW_LIT = 5;     // 조명

const NONE = 0;
const SPHERE = 1;
const PLANE = 2;
const TRI = 3;
const BOX = 4;

// 장면. 도형이 네 개뿐이라 상수로 둔다.
const SPHERE_C = vec3f(-1.7, 1.0, 0.2);
const SPHERE_R = 1.0;
const PLANE_P = vec3f(0.0, 0.0, 0.0);   // 평면 위의 한 점
const PLANE_N = vec3f(0.0, 1.0, 0.0);   // 평면의 법선
const TRI_A = vec3f(0.3, 0.25, -0.6);
const TRI_B = vec3f(2.3, 0.25, -2.2);
const TRI_C = vec3f(1.0, 2.6, -1.6);
const BOX_MIN = vec3f(0.5, 0.0, 0.7);
const BOX_MAX = vec3f(1.7, 1.2, 1.9);

struct Hit {
  t: f32,       // 광선 위의 거리. 빗나갔으면 INF
  n: vec3f,     // 맞은 자리의 법선 (도형 바깥을 향하는 쪽, 길이 1)
  id: i32,      // 맞은 도형
  bary: vec2f,  // 삼각형일 때 무게중심 좌표 (u, v)
}

@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return vec4f(p * 2.0 - 1.0, 0.0, 1.0);
}

// ---- 구 -------------------------------------------------------------------------------------------------
// |ro + t·rd - c|² = r² 을 t 에 대해 풀면 2차 방정식이다. rd 의 길이가 1 이면 a = 1 이다.
// b 대신 그 절반(h)을 쓰면 근의 공식에서 2 와 4 가 사라진다.
fn hitSphere(c: vec3f, r: f32, ro: vec3f, rd: vec3f, tmin: f32, tmax: f32) -> Hit {
  var hit = Hit(INF, vec3f(0.0), NONE, vec2f(0.0));
  let oc = ro - c;
  let h = dot(oc, rd);
  let k = dot(oc, oc) - r * r;
  let disc = h * h - k;             // 판별식. 음수면 광선이 구를 빗나간다
  if (disc < 0.0) { return hit; }
  let s = sqrt(disc);
  var t = -h - s;                   // 가까운 쪽 교차점
  if (t <= tmin) { t = -h + s; }    // 원점이 구 안에 있으면 먼 쪽이 답이다
  if (t <= tmin || t >= tmax) { return hit; }
  hit.t = t;
  hit.n = (ro + t * rd - c) / r;
  hit.id = SPHERE;
  return hit;
}

// ---- 평면 -----------------------------------------------------------------------------------------------
// 평면 위의 점 x 는 dot(x - p0, n) = 0 을 만족한다. x 에 ro + t·rd 를 넣고 t 로 푼다.
fn hitPlane(p0: vec3f, n: vec3f, ro: vec3f, rd: vec3f, tmin: f32, tmax: f32) -> Hit {
  var hit = Hit(INF, vec3f(0.0), NONE, vec2f(0.0));
  let denom = dot(rd, n);
  if (abs(denom) < 1e-8) { return hit; }   // 광선이 평면과 나란하다
  let t = dot(p0 - ro, n) / denom;
  if (t <= tmin || t >= tmax) { return hit; }
  hit.t = t;
  hit.n = n;
  hit.id = PLANE;
  return hit;
}

// ---- 삼각형 (Möller–Trumbore) ----------------------------------------------------------------------------
// ro + t·rd = a + u·(b - a) + v·(c - a) 를 (t, u, v) 에 대한 연립방정식으로 보고 크라메르 공식으로 푼다.
// u, v 는 무게중심 좌표다. 둘 다 0 이상이고 합이 1 이하면 삼각형 안이다.
fn hitTriangle(a: vec3f, b: vec3f, c: vec3f, ro: vec3f, rd: vec3f, tmin: f32, tmax: f32) -> Hit {
  var hit = Hit(INF, vec3f(0.0), NONE, vec2f(0.0));
  let e1 = b - a;
  let e2 = c - a;
  let p = cross(rd, e2);
  let det = dot(e1, p);
  if (abs(det) < 1e-8) { return hit; }     // 광선이 삼각형의 평면과 나란하다
  let inv = 1.0 / det;
  let s = ro - a;
  let bu = inv * dot(s, p);
  if (bu < 0.0 || bu > 1.0) { return hit; }
  let q = cross(s, e1);
  let bv = inv * dot(rd, q);
  if (bv < 0.0 || bu + bv > 1.0) { return hit; }
  let t = inv * dot(e2, q);
  if (t <= tmin || t >= tmax) { return hit; }
  hit.t = t;
  hit.n = normalize(cross(e1, e2));
  hit.id = TRI;
  hit.bary = vec2f(bu, bv);
  return hit;
}

// ---- 상자 (slab 방법) -----------------------------------------------------------------------------------
// 축마다 광선이 두 평면 사이에 있는 t 구간을 구한다. 세 구간이 겹치는 부분이 상자 안에 있는 구간이다.
fn hitBox(mn: vec3f, mx: vec3f, ro: vec3f, rd: vec3f, tmin: f32, tmax: f32) -> Hit {
  var hit = Hit(INF, vec3f(0.0), NONE, vec2f(0.0));
  // 방향 성분이 0 이면 나눌 수 없다. 아주 작은 값으로 바꿔 둔다.
  let eps = vec3f(1e-8);
  let inv = 1.0 / select(rd, select(-eps, eps, rd >= vec3f(0.0)), abs(rd) < eps);
  let t1 = (mn - ro) * inv;
  let t2 = (mx - ro) * inv;
  let lo = min(t1, t2);
  let hi = max(t1, t2);
  let tn = max(max(lo.x, lo.y), lo.z);   // 세 축 모두에 들어온 때
  let tf = min(min(hi.x, hi.y), hi.z);   // 어느 한 축에서 나간 때
  if (tn > tf) { return hit; }           // 구간이 겹치지 않는다
  var t = tn;
  var axisT = lo;
  var side = -sign(rd);                  // 들어올 때는 광선을 마주 보는 면에 맞는다
  if (t <= tmin) {                       // 원점이 상자 안에 있으면 나가는 면이 답이다
    t = tf;
    axisT = hi;
    side = sign(rd);
  }
  if (t <= tmin || t >= tmax) { return hit; }
  hit.t = t;
  // 법선: t 를 결정한 축의 면
  if (axisT.x == t) { hit.n = vec3f(side.x, 0.0, 0.0); }
  else if (axisT.y == t) { hit.n = vec3f(0.0, side.y, 0.0); }
  else { hit.n = vec3f(0.0, 0.0, side.z); }
  hit.id = BOX;
  return hit;
}

// ---- 가장 가까운 교차 -------------------------------------------------------------------------------------
// 도형을 하나씩 검사하면서 지금까지의 최단 거리를 tmax 로 넘긴다. 더 먼 교차는 함수 안에서 버려진다.
fn trace(ro: vec3f, rd: vec3f, tmin: f32) -> Hit {
  var best = Hit(INF, vec3f(0.0), NONE, vec2f(0.0));
  let count = i32(u.shapes + 0.5);
  if (count >= 1) {
    let h = hitSphere(SPHERE_C, SPHERE_R, ro, rd, tmin, best.t);
    if (h.id != NONE) { best = h; }
  }
  if (count >= 2) {
    let h = hitPlane(PLANE_P, PLANE_N, ro, rd, tmin, best.t);
    if (h.id != NONE) { best = h; }
  }
  if (count >= 3) {
    let h = hitTriangle(TRI_A, TRI_B, TRI_C, ro, rd, tmin, best.t);
    if (h.id != NONE) { best = h; }
  }
  if (count >= 4) {
    let h = hitBox(BOX_MIN, BOX_MAX, ro, rd, tmin, best.t);
    if (h.id != NONE) { best = h; }
  }
  return best;
}

fn albedoOf(hit: Hit, p: vec3f) -> vec3f {
  if (hit.id == SPHERE) { return vec3f(0.95, 0.45, 0.35); }
  if (hit.id == TRI) { return vec3f(0.95, 0.8, 0.3); }
  if (hit.id == BOX) { return vec3f(0.35, 0.65, 0.95); }
  let c = floor(p.xz);
  return mix(vec3f(0.32), vec3f(0.44), fract((c.x + c.y) * 0.5) * 2.0);
}

@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  // 픽셀마다 광선 하나: 원점은 카메라, 방향은 이 픽셀을 지나는 쪽.
  let ndc = (pos.xy - 0.5 * u.res) / (0.5 * u.res.y);
  let rd = normalize(u.camFwd + (ndc.x * u.camRight - ndc.y * u.camUp) * u.tanHalfFov);
  let ro = u.camPos;
  let view = i32(u.view + 0.5);

  if (view == VIEW_DIR) {
    return vec4f(rd * 0.5 + 0.5, 1.0);
  }

  let hit = trace(ro, rd, 0.0);
  let sky = mix(vec3f(0.55, 0.65, 0.8), vec3f(0.12, 0.2, 0.42), clamp(rd.y * 1.6 + 0.2, 0.0, 1.0));
  let dark = vec3f(0.05, 0.06, 0.09);

  if (hit.id == NONE) {
    let bg = select(dark, sky, view == VIEW_LIT);
    return vec4f(pow(bg, vec3f(1.0 / 2.2)), 1.0);
  }

  let p = ro + hit.t * rd;
  // 광선을 마주 보는 쪽 법선. 삼각형과 평면은 뒷면에서 맞을 수도 있다.
  var n = hit.n;
  if (dot(n, rd) > 0.0) { n = -n; }

  var col = vec3f(0.0);
  if (view == VIEW_MASK) {
    col = albedoOf(hit, vec3f(0.0));
    if (hit.id == PLANE) { col = vec3f(0.38); }
  } else if (view == VIEW_DEPTH) {
    // 가까울수록 밝게. 18 보다 멀면 검정.
    let g = clamp(1.0 - hit.t / 18.0, 0.0, 1.0);
    col = vec3f(g * g);
  } else if (view == VIEW_NORMAL) {
    return vec4f(n * 0.5 + 0.5, 1.0);
  } else if (view == VIEW_BARY) {
    if (hit.id == TRI) {
      // 세 꼭짓점의 가중치 (1-u-v, u, v) 를 그대로 빨강, 초록, 파랑으로.
      return vec4f(1.0 - hit.bary.x - hit.bary.y, hit.bary.x, hit.bary.y, 1.0);
    }
    col = vec3f(0.1 + 0.12 * max(dot(n, u.light), 0.0));
  } else {
    var lit = max(dot(n, u.light), 0.0);
    if (u.shadow > 0.5 && lit > 0.0) {
      // 그림자 광선: 맞은 자리에서 빛 쪽으로. bias 보다 가까운 교차는 자기 자신으로 보고 무시한다.
      let sh = trace(p, u.light, u.bias);
      if (sh.id != NONE) { lit = 0.0; }
    }
    col = albedoOf(hit, p) * (vec3f(1.0, 0.95, 0.85) * lit + vec3f(0.2, 0.25, 0.35) * (0.6 + 0.4 * n.y));
  }
  return vec4f(pow(clamp(col, vec3f(0.0), vec3f(1.0)), vec3f(1.0 / 2.2)), 1.0);
}
