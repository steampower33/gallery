struct U {
  size: vec2f, jitter: vec2f,   // 이 패스가 그리는 그림의 크기, 표본의 자리 (픽셀)
  time: f32, before: f32, sway: f32, oldSway: f32,
  low: vec2f, high: vec2f,      // 작게 그린 크기와 키운 크기
  sharp: f32, follow: f32, clampOn: f32, fresh: f32,
  screen: vec2f, zoom: f32, split: f32,
  focus: vec2f, blend: f32, method: f32,
  left: f32, wide: f32, lod: f32, count: f32,
}
@group(0) @binding(0) var<uniform> u: U;

// ---- 놀이공원: 관람차, 울타리, 천막 ----
const HUB = vec3f(0.0, 2.55, 0.0);
struct Map { d: f32, mat: f32 }

fn turn(p: vec2f, a: f32) -> vec2f { let c = cos(a); let s = sin(a); return vec2f(c * p.x - s * p.y, s * p.x + c * p.y); }
fn stick(p: vec3f, a: vec3f, b: vec3f, r: f32) -> f32 {
  let v = b - a;
  let w = p - a;
  return length(w - v * clamp(dot(w, v) / dot(v, v), 0.0, 1.0)) - r;
}
fn wheelAngle(t: f32) -> f32 { return t * 0.22; }

fn map(p: vec3f, time: f32) -> Map {
  var m = Map(p.y, 0.0);
  // 관람차: 테 둘, 살 스물네 개, 칸 열두 개
  let q3 = p - HUB;
  let around = length(q3) - 2.75;
  if (around < 0.3) {
    let q = vec3f(turn(q3.xy, wheelAngle(time)), abs(q3.z) - 0.16);
    let r = length(q.xy);
    var d = length(vec2f(r - 1.95, q.z)) - 0.026;
    d = min(d, length(vec2f(r - 1.55, q.z)) - 0.014);
    d = min(d, max(r - 0.16, abs(q3.z) - 0.24));
    let k = 6.2831853 / 24.0;
    let a = (atan2(q.y, q.x) / k - floor(atan2(q.y, q.x) / k + 0.5)) * k;
    let s = vec2f(cos(a), sin(a)) * r;
    d = min(d, max(length(vec2f(s.y, q.z)) - 0.011, r - 1.95));
    if (d < m.d) { m = Map(d, 1.0); }
    // 칸은 돌아도 늘 바로 서 있다
    let j = 6.2831853 / 12.0;
    let n = floor((atan2(q.y, q.x)) / j + 0.5);
    let c = turn(vec2f(cos(n * j), sin(n * j)) * 1.95, -wheelAngle(time));
    let e = q3 - vec3f(c.x, c.y - 0.2, 0.0);
    let cabin = length(max(abs(e) - vec3f(0.11, 0.1, 0.09), vec3f(0.0))) - 0.035;
    if (cabin < m.d) { m = Map(cabin, 2.0 + ((n % 3.0) + 3.0) % 3.0); }
  } else { m.d = min(m.d, around); }
  // 받침 다리
  let g = vec3f(abs(p.x), p.y, abs(p.z) - 0.34);
  let leg = stick(g, vec3f(0.0, 2.55, 0.0), vec3f(0.95, 0.0, 0.12), 0.045);
  if (leg < m.d) { m = Map(leg, 5.0); }
  // 울타리
  let f = vec3f((fract(p.x * 5.0) - 0.5) / 5.0, p.y - 0.22, p.z - 1.75);
  var fence = max(length(f.xz) - 0.012, abs(f.y) - 0.24);
  fence = min(fence, length(vec2f(f.y - 0.17, f.z)) - 0.012);
  fence = min(fence, length(vec2f(f.y + 0.1, f.z)) - 0.01);
  if (fence < m.d) { m = Map(fence * 0.8, 6.0); }
  // 줄무늬 천막 둘
  for (var i = -1.0; i < 2.0; i += 2.0) {
    let c = p - vec3f(i * 2.9, 0.0, -0.9);
    let r = length(c.xz);
    let body = max(r - 0.62, abs(c.y - 0.4) - 0.4);
    let roof = max(dot(vec2f(r, c.y - 1.35), normalize(vec2f(0.62, 0.86))), 0.78 - c.y);
    let t = min(body, roof);
    if (t < m.d) { m = Map(t, 7.0); }
  }
  return m;
}

struct Eye { pos: vec3f, right: vec3f, up: vec3f, forward: vec3f }
fn eyeAt(sway: f32) -> Eye {
  let pos = vec3f(sin(sway) * 6.6, 1.5, cos(sway) * 6.6);
  let f = normalize(vec3f(0.0, 2.05, 0.0) - pos);
  let r = normalize(cross(f, vec3f(0.0, 1.0, 0.0)));
  return Eye(pos, r, cross(r, f), f);
}
const TAN = 0.44;
fn rayOf(e: Eye, uv: vec2f) -> vec3f {
  let p = (uv * 2.0 - 1.0) * vec2f(u.wide, -1.0) * TAN * max(1.0, 1.05 / u.wide);
  return normalize(e.forward + e.right * p.x + e.up * p.y);
}
fn project(e: Eye, p: vec3f) -> vec2f {
  let v = p - e.pos;
  let q = vec2f(dot(v, e.right), dot(v, e.up)) / dot(v, e.forward) / (TAN * max(1.0, 1.05 / u.wide));
  return q * vec2f(0.5 / u.wide, -0.5) + 0.5;
}
fn sky(d: vec3f) -> vec3f {
  let t = clamp(d.y * 1.7, 0.0, 1.0);
  var c = mix(vec3f(0.98, 0.72, 0.5), vec3f(0.25, 0.42, 0.72), sqrt(t));
  let b = d.xz / (d.y + 0.25) * 2.2;
  c += 0.07 * smoothstep(0.2, 1.0, sin(b.x * 1.3 + sin(b.y * 2.1)) * sin(b.y * 1.7 + 0.6 * sin(b.x * 2.7)));
  return c;
}

// 색과 거리. 이 패스의 그림 크기가 바로 드는 값이다
@fragment fn scene(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let e = eyeAt(u.sway);
  let d = rayOf(e, (pos.xy + u.jitter) / u.size);
  var t = 0.0;
  var m = Map(1.0, -1.0);
  for (var i = 0; i < 110; i++) {
    m = map(e.pos + d * t, u.time);
    if (m.d < 0.0006 * t || t > 40.0) { break; }
    t += m.d * 0.92;
  }
  if (t > 40.0 || m.d > 0.004 * t) { return vec4f(sky(d), 60.0); }
  let p = e.pos + d * t;
  let h = vec2f(0.0015, 0.0);
  let n = normalize(vec3f(map(p + h.xyy, u.time).d - map(p - h.xyy, u.time).d, map(p + h.yxy, u.time).d - map(p - h.yxy, u.time).d, map(p + h.yyx, u.time).d - map(p - h.yyx, u.time).d));
  var c = vec3f(0.85);
  if (m.mat < 0.5) { // 바닥 타일. 무늬의 곱기는 키운 화면에 맞춘다 (밉맵을 고르는 것과 같다)
    let w = t * TAN * 2.0 / u.high.y * exp2(u.lod) / max(-d.y, 0.08);
    let g = abs(fract(p.xz * 2.0) - 0.5) / 2.0;
    let line = 1.0 - smoothstep(0.012, 0.012 + w, 0.25 - max(g.x, g.y));
    let k = (i32(floor(p.x * 2.0)) + i32(floor(p.z * 2.0))) & 1;
    c = mix(select(vec3f(0.42, 0.38, 0.36), vec3f(0.56, 0.5, 0.45), k == 0), vec3f(0.22, 0.2, 0.2), line * clamp(0.03 / w, 0.0, 1.0));
  } else if (m.mat < 1.5) { c = vec3f(0.92, 0.9, 0.86); }
  else if (m.mat < 2.5) { c = vec3f(0.9, 0.25, 0.2); }
  else if (m.mat < 3.5) { c = vec3f(0.98, 0.75, 0.2); }
  else if (m.mat < 4.5) { c = vec3f(0.15, 0.55, 0.62); }
  else if (m.mat < 5.5) { c = vec3f(0.85, 0.35, 0.3); }
  else if (m.mat < 6.5) { c = vec3f(0.94, 0.93, 0.9); }
  else {
    let q = p - vec3f(sign(p.x) * 2.9, 0.0, -0.9);
    c = select(vec3f(0.92, 0.88, 0.8), vec3f(0.78, 0.2, 0.22), sin(atan2(q.z, q.x) * 10.0) > 0.0);
  }
  if (m.mat > 1.5 && m.mat < 4.5) { // 칸의 창
    let y = p.y;
    c *= 0.9 + 0.1 * sin(y * 60.0);
  }
  let l = normalize(vec3f(0.55, 0.6, 0.6));
  var sun = max(dot(n, l), 0.0);
  if (sun > 0.0) { // 짧은 그림자
    var s = 0.03;
    for (var i = 0; i < 18; i++) {
      let q = map(p + n * 0.01 + l * s, u.time).d;
      if (q < 0.002) { sun = 0.0; break; }
      s += max(q, 0.03);
      if (s > 5.0) { break; }
    }
  }
  c = c * (vec3f(1.05, 0.9, 0.72) * sun + vec3f(0.34, 0.4, 0.52) * (0.65 + 0.35 * n.y));
  return vec4f(mix(sky(vec3f(d.x, 0.02, d.z)), c, exp(-t * 0.012)), t);
}

// 이 픽셀에 보이는 것이 지난 프레임에는 화면의 어디 있었나
@fragment fn motion(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let e = eyeAt(u.sway);
  let uv = (pos.xy + u.jitter) / u.size;
  let t = textureLoad(t0, vec2i(pos.xy), 0).a;
  let p = e.pos + rayOf(e, uv) * t;
  var q = p;
  if (t < 50.0) {
    let m = map(p, u.time).mat;
    let spin = wheelAngle(u.time) - wheelAngle(u.before);
    if (m > 0.5 && m < 1.5) { q = vec3f(HUB.xy + turn(p.xy - HUB.xy, spin), p.z); }
    else if (m > 1.5 && m < 4.5) { // 칸은 가운데만 돌고 저는 돌지 않는다
      let r = turn(p.xy + vec2f(0.0, 0.2) - HUB.xy, wheelAngle(u.time));
      let j = 6.2831853 / 12.0;
      let n = floor(atan2(r.y, r.x) / j + 0.5) * j;
      let c = vec2f(cos(n), sin(n)) * 1.95;
      q = vec3f(p.xy + turn(c, -wheelAngle(u.before)) - turn(c, -wheelAngle(u.time)), p.z);
    }
  }
  return vec4f(project(eyeAt(u.oldSway), q) - uv, t, 1.0);
}
