// 포워드와 디퍼드 렌더링. 광원이 많은 장면에서 "조명 계산을 몇 번 하는가" 를 본다.
// 디퍼드 렌더링은 먼저 픽셀마다 표면의 정보 (바탕색, 법선, 깊이) 를 G-버퍼에 적고, 그다음에 그 정보만으로 조명을 계산한다.
// 이 예제에는 실제 G-버퍼가 없다. 픽셀마다 광선을 쏴서 같은 정보를 구한다 (gbuffer 함수).
// 조명 계산 (lighting 함수) 은 그 정보만 받는다. 장면의 도형은 모른다. 디퍼드의 조명 패스와 같은 처지다.

struct U {
  res: vec2f,
  time: f32,
  view: f32,    // 0 결과, 1 바탕색, 2 법선, 3 깊이, 4 조명 계산 횟수
  lights: f32,  // 광원의 수
  radius: f32,  // 광원 하나가 닿는 거리
  mode: f32,    // 횟수를 세는 방식: 0 포워드, 1 디퍼드 (화면 전체), 2 디퍼드 (광원의 범위만)
  glass: f32,   // 유리판: 0 없음, 1 조명 뒤에 따로 그려 섞음, 2 G-버퍼에 적음
  spin: f32,    // 1 이면 광원이 움직인다
}
@group(0) @binding(0) var<uniform> u: U;

const FAR = 1e5;
const EYE = vec3f(0.0, 3.4, 9.0);
const LOOK = vec3f(0.0, 0.6, -1.0);
const OBJECTS = 9;
const GLASS = vec3f(0.6, 1.0, 2.6);
const GLASS_HALF = vec3f(1.5, 1.0, 0.04);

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

// 물체 i 의 자리와 크기. 0~5 는 기둥, 6~8 은 공.
fn objectAt(i: i32) -> vec4f {
  let f = f32(i);
  if (i < 6) { return vec4f(-5.0 + 2.0 * f, 0.6 + 0.35 * f32(i % 3), -1.0 - 2.2 * f32(i % 2) - 0.8 * f32(i % 3), 0.45); }
  return vec4f(-3.0 + 3.0 * (f - 6.0), 0.7, 1.4, 0.7);
}
fn hitObject(i: i32, ro: vec3f, rd: vec3f) -> f32 {
  let o = objectAt(i);
  if (i < 6) { return hitBox(ro, rd, o.xyz, vec3f(o.w, o.y, o.w)); }
  return hitSphere(ro, rd, o.xyz, o.w);
}
fn objectColor(i: i32) -> vec3f {
  let f = f32(i);
  return 0.55 + 0.35 * cos(vec3f(0.0, 2.1, 4.2) + f * 1.3);
}

// G-버퍼 한 칸에 적히는 것.
struct Texel { albedo: vec3f, normal: vec3f, depth: f32, layers: f32 }

// 이 픽셀의 G-버퍼 값. layers 는 이 픽셀에 겹쳐 그려지는 표면의 수다 (가려져서 안 보이는 것까지).
fn gbuffer(rd: vec3f, withGlass: bool) -> Texel {
  var g: Texel;
  g.depth = FAR;
  g.layers = 0.0;
  if (rd.y < -1e-5) {
    let t = -EYE.y / rd.y;
    let p = EYE + rd * t;
    let check = (floor(p.x) + floor(p.z)) - 2.0 * floor((floor(p.x) + floor(p.z)) * 0.5);
    g.depth = t;
    g.normal = vec3f(0.0, 1.0, 0.0);
    g.albedo = mix(vec3f(0.5, 0.5, 0.52), vec3f(0.62, 0.62, 0.65), check);
    g.layers = 1.0;
  }
  for (var i = 0; i < OBJECTS; i++) {
    let t = hitObject(i, EYE, rd);
    if (t >= FAR) { continue; }
    g.layers += 1.0;
    if (t < g.depth) {
      let o = objectAt(i);
      let p = EYE + rd * t;
      g.depth = t;
      g.albedo = objectColor(i);
      if (i < 6) {
        let d = (p - o.xyz) / vec3f(o.w, o.y, o.w);
        let a = abs(d);
        g.normal = select(select(vec3f(0.0, 0.0, sign(d.z)), vec3f(0.0, sign(d.y), 0.0), a.y > a.z), vec3f(sign(d.x), 0.0, 0.0), a.x > a.y && a.x > a.z);
      } else { g.normal = normalize(p - o.xyz); }
    }
  }
  if (withGlass) {
    let t = hitBox(EYE, rd, GLASS, GLASS_HALF);
    if (t < g.depth) {
      // 유리를 G-버퍼에 적으면 그 뒤에 있던 표면의 정보는 덮여서 사라진다.
      g.depth = t;
      g.albedo = vec3f(0.55, 0.8, 0.95);
      g.normal = vec3f(0.0, 0.0, 1.0);
    }
  }
  return g;
}

// 광원 i 의 자리 (w 는 쓰지 않는다) 와 색.
fn lightAt(i: i32) -> vec3f {
  let f = f32(i);
  let t = select(0.0, u.time, u.spin > 0.5);
  return vec3f(5.5 * sin(f * 2.4 + t * (0.11 + 0.02 * f32(i % 5))), 0.5 + 0.45 * sin(f * 1.3) + 0.4, -1.5 + 4.2 * cos(f * 1.7 + t * (0.09 + 0.015 * f32(i % 7))));
}
fn lightColor(i: i32) -> vec3f { return 0.55 + 0.45 * cos(vec3f(0.0, 2.1, 4.2) + f32(i) * 2.0); }

// 조명 패스: G-버퍼의 값과 픽셀의 자리만으로 모든 광원의 빛을 더한다.
fn lighting(g: Texel, p: vec3f) -> vec3f {
  var sum = g.albedo * vec3f(0.035, 0.04, 0.055);
  for (var i = 0; i < 64; i++) {
    if (f32(i) >= u.lights) { break; }
    let d = lightAt(i) - p;
    let dist = length(d);
    if (dist >= u.radius) { continue; }                    // 닿지 않는 광원
    let fade = 1.0 - (dist / u.radius) * (dist / u.radius);   // 범위의 끝에서 0 이 되게 한다
    sum += g.albedo * lightColor(i) * max(dot(g.normal, d / dist), 0.0) * fade * fade * 1.6;
  }
  return sum;
}

// 횟수를 색으로: 파랑 (적다) → 초록 → 노랑 → 빨강 (많다).
fn heat(x: f32) -> vec3f {
  let t = clamp(x, 0.0, 1.0);
  return clamp(vec3f(1.5 - abs(4.0 * t - 3.0), 1.5 - abs(4.0 * t - 2.0), 1.5 - abs(4.0 * t - 1.0)), vec3f(0.0), vec3f(1.0));
}

@fragment fn fs(@builtin(position) frag: vec4f) -> @location(0) vec4f {
  let q = (frag.xy - 0.5 * u.res) / u.res.y * vec2f(1.0, -1.0);
  let forward = normalize(LOOK - EYE);
  let right = normalize(cross(forward, vec3f(0.0, 1.0, 0.0)));
  let up = cross(right, forward);
  let rd = normalize(forward * 1.5 + right * q.x + up * q.y);

  let g = gbuffer(rd, u.glass > 1.5);
  let bg = vec3f(0.0036, 0.0048, 0.0091);
  var color = bg;
  let p = EYE + rd * g.depth;

  if (u.view > 3.5) {
    // 이 픽셀에서 "표면 하나에 광원 하나의 빛을 계산하는 일" 을 몇 번 하는가.
    var count = 0.0;
    if (u.mode < 0.5) { count = g.layers * u.lights; }                    // 포워드: 겹친 표면마다 모든 광원
    else if (u.mode < 1.5) { count = select(u.lights, 0.0, g.depth >= FAR); } // 디퍼드: 보이는 표면 하나에 모든 광원
    else {
      // 디퍼드 + 광원의 범위: 화면에서 이 픽셀을 덮는 광원만 계산한다.
      for (var i = 0; i < 64; i++) {
        if (f32(i) >= u.lights) { break; }
        let c = lightAt(i);
        if (g.depth < FAR && (hitSphere(EYE, rd, c, u.radius) < FAR || length(EYE - c) < u.radius)) { count += 1.0; }
      }
    }
    color = select(heat(count / (u.lights * 3.0)), bg, count <= 0.0);
    return vec4f(pow(color, vec3f(1.0 / 2.2)), 1.0);
  }

  if (g.depth < FAR) {
    if (u.view < 0.5) { color = lighting(g, p); }
    else if (u.view < 1.5) { color = g.albedo; }
    else if (u.view < 2.5) { color = g.normal * 0.5 + 0.5; }
    else { color = vec3f(pow(clamp(1.0 - (g.depth - 6.0) / 14.0, 0.0, 1.0), 2.2)); }
  }
  // 광원의 자리에 작은 점을 찍는다.
  if (u.view < 0.5) {
    for (var i = 0; i < 64; i++) {
      if (f32(i) >= u.lights) { break; }
      let t = hitSphere(EYE, rd, lightAt(i), 0.06);
      if (t < g.depth) { color = lightColor(i) * 1.2; }
    }
    // 유리판을 조명이 끝난 뒤에 따로 그려서 섞는다 (포워드 방식).
    if (u.glass > 0.5 && u.glass < 1.5) {
      let t = hitBox(EYE, rd, GLASS, GLASS_HALF);
      if (t < g.depth) {
        var pane: Texel;
        pane.albedo = vec3f(0.55, 0.8, 0.95);
        pane.normal = vec3f(0.0, 0.0, 1.0);
        color = mix(color, lighting(pane, EYE + rd * t), 0.35);
      }
    }
  }
  return vec4f(pow(clamp(color, vec3f(0.0), vec3f(1.0)), vec3f(1.0 / 2.2)), 1.0);
}
