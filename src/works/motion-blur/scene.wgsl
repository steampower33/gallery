// 달리는 차와 도는 바람개비. 광선으로 그리고, 픽셀마다 한 프레임 사이에 얼마나 움직였는지도 낸다.
struct U {
  size: vec4f, // 화면 크기, 배율, 타일의 크기
  time: vec4f, // 시각, 한 프레임의 길이, 셔터가 열린 비율, 표본 수
  opt: vec4f,  // 방법, 보기, 카메라, 물체의 움직임도 셈하는가
  more: vec4f, // 바람개비가 1초에 도는 수, 기준 그림의 표본 수, 차의 속력
}
@group(0) @binding(0) var<uniform> u: U;

const WHEEL = 0.42;
fn hash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
/// 차의 자리. 카메라가 서 있으면 화면을 거듭 지나가고, 따라가면 끝없이 달린다.
fn carAt(t: f32) -> f32 {
  let x = u.more.z * t;
  if (u.opt.z > 0.5) { return x; }
  return x - floor((u.more.z * u.time.x + 8) / 16) * 16;
}
struct Camera { eye: vec3f, f: vec3f, r: vec3f, up: vec3f }
fn camera(t: f32) -> Camera {
  var eye = vec3f(0, 1.75, 7.2);
  var look = vec3f(0, 1.15, 0);
  let wide = max(1.0, u.size.y / u.size.x * 1.25);
  if (u.opt.z > 1.5) { eye = vec3f(carAt(t) - 6.4 * wide, 2.1, 0.9); look = vec3f(carAt(t) + 3, 1.0, -0.35); }
  else {
    if (u.opt.z > 0.5) { eye.x = carAt(t); look.x = eye.x; }
    eye.z *= wide;
  }
  let f = normalize(look - eye);
  let r = normalize(cross(f, vec3f(0, 1, 0)));
  return Camera(eye, f, r, cross(r, f));
}
const TAN = 0.45;
fn project(c: Camera, p: vec3f) -> vec2f {
  let v = p - c.eye;
  let z = max(dot(v, c.f), 0.01);
  return (vec2f(dot(v, c.r), -dot(v, c.up)) / (z * TAN) * vec2f(u.size.y / u.size.x, 1) * 0.5 + 0.5) * u.size.xy;
}

struct Hit { t: f32, n: vec3f, color: vec3f, id: i32 } // id: 0 서 있는 것, 1 차, 2 앞바퀴, 3 뒷바퀴, 4 바람개비, 9 하늘
fn box(ro: vec3f, rd: vec3f, c: vec3f, h: vec3f) -> vec4f { // 거리와 법선. 안 맞으면 거리 -1
  let m = 1 / rd;
  let a = (c - ro) * m;
  let k = abs(m) * h;
  let n = a - k;
  let near = max(n.x, max(n.y, n.z));
  let far = min(a.x + k.x, min(a.y + k.y, a.z + k.z));
  if (near > far || near < 0.01) { return vec4f(-1, 0, 0, 0); }
  return vec4f(near, -sign(rd) * step(vec3f(near), n));
}
const FAN = vec3f(-2.15, 1.75, 1.3);
fn trace(ro: vec3f, rd: vec3f, t: f32) -> Hit {
  var h = Hit(1000, vec3f(0, 0, 1), mix(vec3f(0.95, 0.82, 0.68), vec3f(0.36, 0.58, 0.88), pow(saturate(rd.y * 1.6), 0.6)), 9);
  // 바닥
  if (rd.y < -0.001) {
    let d = -ro.y / rd.y;
    let p = ro + rd * d;
    var c = vec3f(0.3, 0.31, 0.34) * (0.92 + 0.16 * hash(floor(p.xz * 9)));
    if (abs(p.z + 1.7) < 0.07 || abs(p.z - 2.1) < 0.07) { c = vec3f(0.9); }
    if (abs(p.z - 0.95) < 0.06 && fract(p.x / 2.4) < 0.5) { c = vec3f(0.95, 0.78, 0.25); }
    if (p.z < -2.0) { c = vec3f(0.62, 0.58, 0.54) * (1 - 0.25 * step(0.95, fract(p.x))); }
    h = Hit(d, vec3f(0, 1, 0), c, 0);
  }
  // 길 양쪽의 건물 앞면
  for (var s = -1.0; s < 2; s += 2) {
    let z = select(12.0, -4.6, s < 0);
    let d = (z - ro.z) / rd.z;
    if (d > 0.01 && d < h.t) {
      let p = ro + rd * d;
      let cell = floor(p.x / 3.2);
      let k = hash(vec2f(cell, s));
      let top = 2.6 + 4.2 * k;
      if (p.y > 0 && p.y < top) {
        let q = vec2f(fract(p.x / 3.2), p.y);
        var c = 0.35 + 0.5 * cos(6.28 * (k * 3 + vec3f(0.0, 0.3, 0.6)));
        c = mix(vec3f(0.75, 0.62, 0.5), c, 0.55);
        let w = vec2f(fract(q.x * 4) - 0.5, fract(q.y / 0.9) - 0.5);
        if (abs(w.x) < 0.26 && abs(w.y) < 0.3 && q.y > 0.9 && q.y < top - 0.35) { c = mix(vec3f(0.13, 0.18, 0.26), vec3f(0.98, 0.86, 0.5), step(0.72, hash(vec2f(cell * 7 + floor(q.x * 4), floor(q.y / 0.9))))); }
        if (q.x < 0.015 || q.x > 0.985) { c *= 0.5; }
        h = Hit(d, vec3f(0, 0, -s), c, 0);
      }
    }
  }
  // 가로등 기둥
  let first = floor((ro.x + select(0.0, 6.0, rd.x > 0.6)) / 2.6);
  for (var i = -3.0; i < 4; i += 1) {
    let c = vec3f((first + i) * 2.6 + 1.3, 1.5, -2.3);
    let b = box(ro, rd, c, vec3f(0.06, 1.5, 0.06));
    if (b.x > 0 && b.x < h.t) { h = Hit(b.x, b.yzw, vec3f(0.12, 0.16, 0.2), 0); }
    let l = box(ro, rd, c + vec3f(0, 1.5, 0.22), vec3f(0.12, 0.05, 0.3));
    if (l.x > 0 && l.x < h.t) { h = Hit(l.x, l.yzw, vec3f(0.95, 0.9, 0.75), 0); }
  }
  // 차
  let x = carAt(t);
  let body = box(ro, rd, vec3f(x, 0.66, 0), vec3f(1.75, 0.3, 0.72));
  if (body.x > 0 && body.x < h.t) {
    let q = ro + rd * body.x - vec3f(x, 0.66, 0);
    var c = vec3f(0.86, 0.16, 0.13);
    if (abs(q.y + 0.02) < 0.045) { c = vec3f(0.97); }
    if (abs(q.x) > 1.6 && q.y > 0.02 && q.y < 0.2) { c = select(vec3f(0.6, 0.03, 0.03), vec3f(1, 0.95, 0.7), q.x > 0); }
    if (body.w > 0.5 && length(q.xy - vec2f(0.1, 0.02)) < 0.2) { c = select(vec3f(1), vec3f(0.1, 0.15, 0.4), length(q.xy - vec2f(0.1, 0.02)) < 0.12); }
    h = Hit(body.x, body.yzw, c, 1);
  }
  let cabin = box(ro, rd, vec3f(x - 0.2, 1.2, 0), vec3f(0.95, 0.27, 0.62));
  if (cabin.x > 0 && cabin.x < h.t) {
    let q = ro + rd * cabin.x - vec3f(x - 0.2, 1.2, 0);
    let glass = abs(q.y) < 0.18 && abs(abs(q.x) - 0.42) < 0.35;
    h = Hit(cabin.x, cabin.yzw, select(vec3f(0.86, 0.16, 0.13), vec3f(0.16, 0.22, 0.3), glass || (abs(cabin.y) > 0.5 && abs(q.y) < 0.18)), 1);
  }
  for (var i = 0; i < 2; i++) {
    let c = vec3f(x + select(-1.08, 1.08, i == 0), WHEEL, 0.76);
    let d = (c.z - ro.z) / rd.z;
    let q = ro + rd * d - c;
    let r = length(q.xy);
    if (d > 0.01 && d < h.t && r < WHEEL) {
      let a = atan2(q.y, q.x) + u.more.z * t / WHEEL;
      var k = vec3f(0.06, 0.06, 0.07);
      if (r < 0.3) { k = select(vec3f(0.16, 0.17, 0.2), vec3f(0.92, 0.93, 0.95), abs(fract(a / 6.2831853 * 6) - 0.5) < 0.2 || r < 0.08); }
      h = Hit(d, vec3f(0, 0, 1), k, 2 + i);
    }
  }
  // 바람개비
  if (u.opt.z < 0.5) {
    let post = box(ro, rd, vec3f(FAN.x, 0.8, FAN.z - 0.08), vec3f(0.035, 0.95, 0.035));
    if (post.x > 0 && post.x < h.t) { h = Hit(post.x, post.yzw, vec3f(0.75, 0.6, 0.42), 0); }
    let d = (FAN.z - ro.z) / rd.z;
    let q = ro + rd * d - FAN;
    let r = length(q.xy);
    if (d > 0.01 && d < h.t && r < 0.95) {
      let a = fract((atan2(q.y, q.x) - u.more.x * 6.2831853 * t) / 6.2831853) * 5;
      if (fract(a) < 0.52 - 0.32 * r || r < 0.08) {
        let k = i32(a);
        let c = array(vec3f(0.95, 0.35, 0.35), vec3f(1.0, 0.78, 0.25), vec3f(0.35, 0.8, 0.5), vec3f(0.3, 0.6, 0.98), vec3f(0.75, 0.45, 0.95))[min(k, 4)];
        h = Hit(d, vec3f(0, 0, 1), select(c * (0.75 + 0.35 * r), vec3f(0.98), r < 0.08), 4);
      }
    }
  }
  return h;
}
fn shade(ro: vec3f, rd: vec3f, h: Hit, t: f32) -> vec3f {
  if (h.id == 9) { return h.color; }
  let sun = normalize(vec3f(-0.45, 0.9, 0.62));
  var lit = max(dot(h.n, sun), 0.0);
  let p = ro + rd * h.t + h.n * 0.01;
  let x = carAt(t);
  if (h.id == 0 && (box(p, sun, vec3f(x, 0.62, 0), vec3f(1.75, 0.36, 0.72)).x > 0 || box(p, sun, vec3f(x - 0.2, 1.2, 0), vec3f(0.95, 0.27, 0.62)).x > 0)) { lit = 0.0; }
  let c = h.color * h.color * (vec3f(0.5, 0.56, 0.68) + vec3f(1.05, 0.95, 0.8) * lit);
  return mix(c, vec3f(0.72, 0.66, 0.62), 1 - exp(-h.t * 0.012));
}
fn ray(c: Camera, pixel: vec2f) -> vec3f {
  let q = (pixel / u.size.xy * 2 - 1) * vec2f(u.size.x / u.size.y, -1) * TAN;
  return normalize(c.f + c.r * q.x + c.up * q.y);
}

/// 첫 패스: 이 순간의 색과 깊이
@fragment fn fsColor(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let c = camera(u.time.x);
  let rd = ray(c, at.xy);
  let h = trace(c.eye, rd, u.time.x);
  return vec4f(shade(c.eye, rd, h, u.time.x), h.t * dot(rd, c.f));
}
/// 기준: 셔터가 열린 동안의 여러 순간을 정말로 다 그려서 평균 낸다
@fragment fn fsMany(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let n = i32(u.more.y);
  var sum = vec3f(0);
  for (var i = 0; i < n; i++) {
    let t = u.time.x + ((f32(i) + 0.5) / f32(n) - 0.5) * u.time.y * u.time.z;
    let c = camera(t);
    let rd = ray(c, at.xy);
    sum += shade(c.eye, rd, trace(c.eye, rd, t), t);
  }
  return vec4f(sum / f32(n), 1);
}
/// 둘째 패스: 움직임. 이 픽셀에 보이는 점이 한 프레임 전에는 화면의 어디에 있었나
@fragment fn fsMotion(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let t = u.time.x;
  let before = t - u.time.y;
  let c = camera(t);
  let rd = ray(c, at.xy);
  let h = trace(c.eye, rd, t);
  let p = c.eye + rd * h.t;
  var old = p;
  if (u.opt.w > 0.5) {
    if (h.id >= 1 && h.id <= 3) { old.x -= carAt(t) - carAt(before); }        // 차는 옆으로 옮겨 간다
    if (h.id == 2 || h.id == 3) {                                              // 바퀴는 돌기까지 한다
      let hub = vec2f(carAt(t) + select(-1.08, 1.08, h.id == 2), WHEEL);
      old = vec3f(turn(p.xy - hub, u.more.z * u.time.y / WHEEL) + hub - vec2f(carAt(t) - carAt(before), 0), p.z);
    }
    if (h.id == 4) { old = vec3f(turn(p.xy - FAN.xy, -u.more.x * 6.2831853 * u.time.y) + FAN.xy, p.z); }
  }
  var v = (at.xy - project(camera(before), old)) * u.time.z * 0.5;              // 셔터가 열린 동안의 절반
  v *= min(1.0, u.size.w / max(length(v), 1e-4));                              // 타일보다 길게 번지지는 않는다
  return vec4f(v, 0, 1);
}
fn turn(p: vec2f, a: f32) -> vec2f { return vec2f(p.x * cos(a) - p.y * sin(a), p.x * sin(a) + p.y * cos(a)); }
