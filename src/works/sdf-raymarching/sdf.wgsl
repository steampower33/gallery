// 부호 있는 거리 함수(SDF)와 레이 마칭. 도형을 삼각형 대신 "가장 가까운 표면까지의 거리" 로 적는다.

struct U {
  res: vec2f,
  time: f32,
  view: f32,      // 0 거리의 지도, 1 광선 하나의 걸음, 2 입체
  op: f32,        // 0 합치기, 1 겹친 곳만, 2 빼기, 3 부드럽게 합치기
  k: f32,         // 부드럽게 합치는 폭
  repeats: f32,   // 1 이면 공간을 접어 되풀이한다
  twist: f32,     // 비틀기
  stride: f32,    // 걸음에 곱하는 수
  limit: f32,     // 걸음의 상한
  heat: f32,      // 1 이면 걸음 수를 색으로
  shadow: f32,    // 0 없음, 그 밖에는 그림자의 또렷함
  occlusion: f32, // 1 이면 구석을 어둡게
  dpr: f32,
  aim: vec2f,     // 1 보기: 광선이 향하는 곳. 2 보기: 카메라의 각도
}
@group(0) @binding(0) var<uniform> u: U;

// ---- 도형. 점 p 에서 표면까지의 거리. 안쪽이면 음수.
fn circle2(p: vec2f, r: f32) -> f32 { return length(p) - r; }
fn box2(p: vec2f, ext: vec2f) -> f32 {
  let d = abs(p) - ext;
  return length(max(d, vec2f(0.0))) + min(max(d.x, d.y), 0.0);
}
fn ball(p: vec3f, r: f32) -> f32 { return length(p) - r; }
fn box3(p: vec3f, ext: vec3f, round: f32) -> f32 {
  let d = abs(p) - ext + round;
  return length(max(d, vec3f(0.0))) + min(max(d.x, max(d.y, d.z)), 0.0) - round;
}
fn ring(p: vec3f, r: f32, thick: f32) -> f32 { return length(vec2f(length(p.xz) - r, p.y)) - thick; }

// ---- 짝짓기.
fn blend(a: f32, b: f32, k: f32) -> f32 {
  // 두 거리가 비슷한 곳에서만 조금 더 깎아 내려 이음매를 메운다.
  let h = max(k - abs(a - b), 0.0) / max(k, 1e-4);
  return min(a, b) - h * h * k * 0.25;
}
fn combine(a: f32, b: f32) -> f32 {
  if (u.op < 0.5) { return min(a, b); }
  if (u.op < 1.5) { return max(a, b); }
  if (u.op < 2.5) { return max(a, -b); }
  return blend(a, b, u.k);
}

// ==== 평면 보기
fn flat2(p: vec2f) -> f32 {
  if (u.view > 0.5) {
    // 광선 보기의 장면: 원 둘, 상자 둘.
    var d = circle2(p - vec2f(0.05, -0.2), 0.13);
    d = min(d, box2(p - vec2f(0.3, 0.17), vec2f(0.12, 0.09)));
    d = min(d, circle2(p - vec2f(0.52, -0.12), 0.1));
    return min(d, box2(p - vec2f(-0.12, 0.28), vec2f(0.09, 0.06)));
  }
  let s = 0.1 * sin(u.time * 0.7);
  return combine(box2(p - vec2f(-0.08, 0.04), vec2f(0.19, 0.15)), circle2(p - vec2f(0.12 + s, -0.1), 0.17));
}
fn ramp(d: f32, px: f32) -> vec3f {
  var c = select(vec3f(0.55, 0.16, 0.05), vec3f(0.05, 0.16, 0.42), d > 0.0);
  c *= 1.0 - 0.75 * exp(-7.0 * abs(d));
  let w = abs(fract(d * 20.0 + 0.5) - 0.5) / 20.0 / px;
  c = mix(c * 1.9, c, smoothstep(0.4, 1.4, w));
  return mix(vec3f(1.0), c, smoothstep(1.0, 2.2, abs(d) / px));
}
fn plane(pos: vec2f) -> vec3f {
  let unit = min(u.res.x, u.res.y);
  let p = (pos - u.res * 0.5) / unit;
  let px = u.dpr / unit;
  let d = flat2(p);
  if (u.view < 0.5) { return ramp(d, px); }
  var c = select(vec3f(0.3, 0.13, 0.05), vec3f(0.012, 0.016, 0.03), d > 0.0);
  c = mix(vec3f(0.9, 0.5, 0.2), c, smoothstep(0.8, 2.0, abs(d) / px));
  // 광선 하나를 걸으며 원을 그린다. 원의 반지름이 그 자리의 거리이고, 곧 다음 걸음의 길이다.
  let ro = vec2f(-0.45, 0.02);
  let rd = normalize(u.aim - ro);
  var t = 0.0;
  for (var i = 0; i < i32(u.limit); i++) {
    let at = ro + rd * t;
    let r = flat2(at);
    if (r < 0.0015 || t > 1.4) { break; }
    let e = abs(length(p - at) - r) / px;
    c += vec3f(0.05, 0.12, 0.35) * smoothstep(1.4, 0.5, e);
    c += vec3f(0.006, 0.012, 0.03) * step(length(p - at), r);
    c = mix(c, vec3f(1.0, 0.75, 0.2), smoothstep(3.2, 2.2, length(p - at) / px));
    t += r * u.stride;
  }
  let h = clamp(dot(p - ro, rd), 0.0, t);
  c = mix(c, vec3f(1.0, 0.75, 0.2), smoothstep(1.3, 0.5, length(p - ro - rd * h) / px));
  c = mix(c, vec3f(1.0, 0.1, 0.05), smoothstep(5.0, 4.0, length(p - ro - rd * t) / px));
  return mix(c, vec3f(0.95), smoothstep(6.5, 5.5, length(p - ro) / px));
}

// ==== 입체 보기
fn one(q: vec3f) -> f32 {
  var p = q;
  let a = u.twist * p.y;
  p = vec3f(p.x * cos(a) - p.z * sin(a), p.y, p.x * sin(a) + p.z * cos(a));
  let lift = 0.85 + 0.35 * sin(u.time * 0.8);
  return combine(box3(p - vec3f(0.0, 0.5, 0.0), vec3f(0.62, 0.5, 0.62), 0.06), ball(p - vec3f(0.42, lift, 0.42), 0.55));
}
fn shape(p: vec3f) -> f32 {
  if (u.repeats < 0.5) { return one(p); }
  // 공간을 칸으로 접는다. 도형은 하나인데 끝없이 늘어선 것처럼 보인다.
  // 옆 칸의 도형이 더 가까울 수 있으므로, 가까운 쪽 이웃까지 네 칸을 본다.
  let cell = round(p.xz / 3.4);
  let q = p.xz - 3.4 * cell;
  let side = select(vec2f(-1.0), vec2f(1.0), q > vec2f(0.0));
  var d = 1e3;
  for (var i = 0; i < 4; i++) {
    let r = q - 3.4 * side * vec2f(f32(i & 1), f32(i >> 1));
    d = min(d, one(vec3f(r.x, p.y, r.y)));
  }
  return d;
}
fn map(p: vec3f) -> vec2f {
  let ground = p.y;
  let s = shape(p);
  let r = select(ring(p - vec3f(-1.5, 0.16, 0.9), 0.42, 0.16), 1e3, u.repeats > 0.5);
  var hit = vec2f(ground, 0.0);
  if (s < hit.x) { hit = vec2f(s, 1.0); }
  if (r < hit.x) { hit = vec2f(r, 2.0); }
  return hit;
}
fn normal(p: vec3f) -> vec3f {
  // 거리가 가장 빨리 커지는 방향이 곧 법선이다. 네 곳에서 재서 구한다.
  let e = vec2f(1.0, -1.0) * 0.0008;
  return normalize(e.xyy * map(p + e.xyy).x + e.yyx * map(p + e.yyx).x + e.yxy * map(p + e.yxy).x + e.xxx * map(p + e.xxx).x);
}
struct March { t: f32, steps: f32, id: f32 }
fn march(ro: vec3f, rd: vec3f) -> March {
  var t = 0.0;
  var n = 0.0;
  for (var i = 0; i < i32(u.limit); i++) {
    let h = map(ro + rd * t);
    if (h.x < 0.0006 * (1.0 + t)) { return March(t, n, h.y); }
    t += h.x * u.stride;
    n += 1.0;
    if (t > 40.0) { break; }
  }
  return March(-1.0, n, -1.0);
}
// 해를 향해 걸으며, 물체를 얼마나 아슬아슬하게 비켜 갔는지를 기억한다.
fn sunlight(ro: vec3f, rd: vec3f) -> f32 {
  var lit = 1.0;
  var t = 0.02;
  for (var i = 0; i < 48; i++) {
    let h = map(ro + rd * t).x;
    if (h < 0.0005) { return 0.0; }
    lit = min(lit, u.shadow * h / t);
    t += clamp(h * u.stride, 0.01, 0.4);
    if (t > 9.0) { break; }
  }
  return smoothstep(0.0, 1.0, lit);
}
// 법선 쪽으로 다섯 걸음 나가서, 거리가 나간 만큼 늘지 않으면 무언가에 막힌 구석이다.
fn corner(p: vec3f, n: vec3f) -> f32 {
  var hidden = 0.0;
  var weight = 1.0;
  for (var i = 1; i <= 5; i++) {
    let h = 0.09 * f32(i);
    hidden += (h - map(p + n * h).x) * weight;
    weight *= 0.75;
  }
  return clamp(1.0 - 1.5 * hidden, 0.0, 1.0);
}

fn solid(pos: vec2f) -> vec3f {
  let unit = min(u.res.x, u.res.y);
  let q = (pos - u.res * 0.5) / unit;
  let a = u.aim.x;
  let far = select(5.2, 7.5, u.repeats > 0.5);
  let ro = vec3f(sin(a) * cos(u.aim.y), sin(u.aim.y), cos(a) * cos(u.aim.y)) * far + vec3f(0.0, 0.6, 0.0);
  let f = normalize(vec3f(0.0, 0.6, 0.0) - ro);
  let r = normalize(cross(f, vec3f(0.0, 1.0, 0.0)));
  let rd = normalize(f * 1.5 + r * q.x - cross(r, f) * q.y);
  let m = march(ro, rd);
  if (u.heat > 0.5) {
    let x = m.steps / 80.0;
    return clamp(vec3f(1.6 * x, 1.4 * x * x, 0.35 * smoothstep(0.0, 0.25, x) * (1.0 - x)) + vec3f(max(x - 0.9, 0.0) * 4.0), vec3f(0.0), vec3f(1.0));
  }
  let sky = mix(vec3f(0.3, 0.42, 0.6), vec3f(0.07, 0.14, 0.32), clamp(rd.y * 1.5 + 0.2, 0.0, 1.0));
  if (m.t < 0.0) { return sky; }
  let p = ro + rd * m.t;
  let n = normal(p);
  let sun = normalize(vec3f(0.65, 0.75, 0.2));
  var base = vec3f(0.85, 0.32, 0.16);
  if (m.id < 0.5) {
    let c = floor(p.xz * 1.0);
    base = mix(vec3f(0.2), vec3f(0.34), abs(c.x + c.y) % 2.0);
  } else if (m.id > 1.5) { base = vec3f(0.2, 0.45, 0.8); }
  var lit = 1.0;
  if (u.shadow > 0.0) { lit = sunlight(p + n * 0.003, sun); }
  var open = 1.0;
  if (u.occlusion > 0.5) { open = corner(p, n); }
  let color = base * (vec3f(1.5, 1.4, 1.2) * max(dot(n, sun), 0.0) * lit + vec3f(0.22, 0.28, 0.38) * (0.6 + 0.4 * n.y) * open);
  return mix(color, sky, smoothstep(9.0, 32.0, m.t));
}

@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  var c = vec3f(0.0);
  if (u.view < 1.5) { c = plane(pos.xy); } else { c = solid(pos.xy); }
  return vec4f(pow(clamp(c, vec3f(0.0), vec3f(1.0)), vec3f(1.0 / 2.2)), 1.0);
}
