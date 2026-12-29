// 배울 거리: 사진을 찍을 진짜 장면. 거리 함수로 만들었다.
const GROUND = vec3f(0.09, 0.1, 0.14); // 아무것도 없는 곳의 색
struct Ray { o: vec3f, d: vec3f, near: f32, far: f32 }
fn clip(o: vec3f, d: vec3f) -> Ray { // 배울 공간은 가로세로 높이 2 인 상자 안
  let m = 1 / d;
  let a = -o * m;
  let k = abs(m);
  let near = max(max(a.x - k.x, a.y - k.y), a.z - k.z);
  let far = min(min(a.x + k.x, a.y + k.y), a.z + k.z);
  return Ray(o, d, max(near, 0), max(far, max(near, 0)));
}
fn ball(p: vec3f, c: vec3f, r: f32) -> f32 { return length(p - c) - r; }
fn brick(p: vec3f, h: vec3f, r: f32) -> f32 { let q = abs(p) - h + r; return length(max(q, vec3f(0))) + min(max(q.x, max(q.y, q.z)), 0.0) - r; }
fn shapes(p: vec3f) -> vec2f { // 거리와 재질
  var h = vec2f(max(length(p.xz) - 0.88, abs(p.y + 0.66) - 0.06), 0);
  let a = ball(p, vec3f(-0.36, -0.22, 0.3), 0.38);
  if (a < h.x) { h = vec2f(a, 1); }
  let q = p - vec3f(0.42, -0.12, -0.3);
  let b = brick(vec3f(q.x * 0.82 + q.z * 0.57, q.y, q.z * 0.82 - q.x * 0.57), vec3f(0.2, 0.48, 0.2), 0.03);
  if (b < h.x) { h = vec2f(b, 2); }
  let t = p - vec3f(-0.35, 0.0, -0.42);
  let c = length(vec2f(length(t.xy) - 0.36, t.z)) - 0.09;
  if (c < h.x) { h = vec2f(c, 3); }
  let e = ball(p, vec3f(0.42, -0.42, 0.42), 0.18);
  if (e < h.x) { h = vec2f(e, 4); }
  return h;
}
fn truth(ray: Ray) -> vec4f {
  var t = ray.near;
  var h = vec2f(1, 0);
  for (var i = 0; i < 90 && t < ray.far; i++) {
    h = shapes(ray.o + ray.d * t);
    if (h.x < 0.0015) { break; }
    t += h.x;
  }
  if (h.x > 0.01 || t >= ray.far) { return vec4f(GROUND, 9); }
  let p = ray.o + ray.d * t;
  let e = vec2f(0.002, -0.002);
  let n = normalize(e.xyy * shapes(p + e.xyy).x + e.yyx * shapes(p + e.yyx).x + e.yxy * shapes(p + e.yxy).x + e.xxx * shapes(p + e.xxx).x);
  let l = normalize(vec3f(0.5, 0.9, 0.35));
  var c = vec3f(0.8);
  var gloss = 0.1;
  if (h.y == 0) { c = select(vec3f(0.82, 0.8, 0.74), vec3f(0.24, 0.28, 0.36), ((i32(floor(p.x / 0.22)) + i32(floor(p.z / 0.22))) & 1) == 0); }
  else if (h.y == 1) { c = select(vec3f(0.95, 0.93, 0.88), vec3f(0.88, 0.2, 0.16), fract(atan2(p.z - 0.3, p.x + 0.36) * 0.955 + p.y * 0.8) < 0.5); }
  else if (h.y == 2) { c = select(vec3f(0.98, 0.76, 0.2), vec3f(0.35, 0.22, 0.5), fract(p.y / 0.16) < 0.3); }
  else if (h.y == 3) { c = vec3f(0.16, 0.6, 0.62); }
  else { c = vec3f(0.1, 0.12, 0.2); gloss = 1.6; }
  var s = 1.0;
  var k = 0.03;
  for (var i = 0; i < 24; i++) { let d = shapes(p + n * 0.01 + l * k).x; s = min(s, 9 * d / k); k += clamp(d, 0.02, 0.1); if (s < 0 || k > 1.6) { break; } }
  let shine = pow(saturate(dot(reflect(ray.d, n), l)), 24.0) * gloss;
  let edge = select(0.0, 0.7 * pow(1 - saturate(dot(n, -ray.d)), 2.0), h.y == 4);
  return vec4f(saturate(c * (0.34 + 0.72 * saturate(dot(n, l)) * saturate(s)) + shine * saturate(s) + edge * vec3f(0.5, 0.7, 1)), t);
}
