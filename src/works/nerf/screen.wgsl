struct Screen { size: vec4f, a: vec4f, b: vec4f, more: vec4f, mark: vec4f, eye: vec4f, f: vec4f, r: vec4f, up: vec4f }
@group(0) @binding(0) var<uniform> put: Screen; // a, b: 두 그림의 자리(왼쪽 위 x y, 크기), more: 보기, 사진 수, 그래프의 위, 높이
@group(0) @binding(1) var<storage, read> picture: array<vec4f>;
@group(0) @binding(2) var<storage, read> album: array<u32>;
const N = 144;
fn at(p: vec2i) -> vec4f { let q = clamp(p, vec2i(0), vec2i(N - 1)); return picture[q.y * N + q.x]; }
fn soft(uv: vec2f) -> vec4f { let p = uv * f32(N) - 0.5; let i = vec2i(floor(p)); let t = fract(p); return mix(mix(at(i), at(i + vec2i(1, 0)), t.x), mix(at(i + vec2i(0, 1)), at(i + vec2i(1, 1)), t.x), t.y); }
fn inside(uv: vec2f) -> bool { return all(uv >= vec2f(0)) && all(uv < vec2f(1)); }
@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  var c = vec3f(0.051, 0.059, 0.09);
  let view = i32(put.more.x);
  if (view == 1) { // 사진첩
    let n = i32(put.more.y);
    let cols = i32(put.a.w);
    let q = (pos.xy - put.a.xy) / put.a.z;
    let i = vec2i(floor(q));
    let k = i.y * cols + i.x;
    let uv = (fract(q) - 0.5) * 1.06 + 0.5;
    if (all(q >= vec2f(0)) && i.x < cols && k < n && inside(uv)) {
      let e = vec2i(uv * 96);
      c = unpack4x8unorm(album[(k * 96 + e.y) * 96 + e.x]).rgb;
    }
    return vec4f(c, 1);
  }
  let ua = (pos.xy - put.a.xy) / put.a.z;
  let ub = (pos.xy - put.b.xy) / put.b.z;
  if (inside(ua) && put.a.z > 0) {
    let f = Ray(put.eye.xyz, vec3f(0), 0, 0);
    let ray = clip(f.o, normalize(put.f.xyz + ((ua.x * 2 - 1) * put.r.xyz + (1 - ua.y * 2) * put.up.xyz) * put.eye.w));
    c = truth(ray).rgb;
  }
  if (inside(ub)) {
    let p = soft(ub);
    c = p.rgb;
    if (view == 4) { c = mix(vec3f(1.0, 0.93, 0.7), vec3f(0.1, 0.12, 0.3), saturate((p.w - 2.4) / 1.9)); }
    if (view == 2) {
      let d = abs(pos.xy - put.b.xy - put.mark.xy * put.b.z);
      let e = 1.2 * put.size.z;
      if ((d.x < e && d.y < 13 * e && d.y > 3 * e) || (d.y < e && d.x < 13 * e && d.x > 3 * e)) { c = vec3f(1); }
    }
  }
  if (view == 2) { // 광선 하나의 그래프
    let g = vec2f((pos.x - put.more.z) / (put.size.x - 2 * put.more.z), (put.size.y - 34 * put.size.z - pos.y) / put.more.w);
    if (g.x >= 0 && g.x < 1 && g.y > -0.12 && g.y < 1) {
      c = vec3f(0.075, 0.085, 0.13);
      let k = clamp(g.x * 128 - 0.5, 0.0, 126.99);
      let i = u32(k);
      let a = mix(picture[N * N + i], picture[N * N + i + 1], fract(k));
      let tint_ = picture[N * N + 128 + i].rgb;
      if (g.y < 0) { c = select(c, tint_ * saturate(a.x * 0.1), g.y > -0.1); return vec4f(c, 1); }
      let e = 1.6 * put.size.z / put.more.w;
      if (g.y < 1 - exp(-a.x * 0.06)) { c = vec3f(0.16, 0.24, 0.42); }
      if (g.y < min(a.z * 3, 0.98)) { c = mix(tint_, vec3f(1), 0.15); }
      let b = mix(picture[N * N + i], picture[N * N + i + 1], fract(k)).y * 0.96;
      let slope = abs(picture[N * N + i + 1].y - picture[N * N + i].y) * 0.96;
      if (abs(g.y - b) < e + slope * 0.2) { c = vec3f(1.0, 0.85, 0.4); }
    }
  }
  return vec4f(c, 1);
}
