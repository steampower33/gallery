struct Screen {
  size: vec4f,  // w h dpr 시각
  box: vec4f,   // 그림의 자리, 크기, 보기
  opt: vec4f,   // 가른 자리, 거르기, 꺾은선의 수, 되풀이
  turn: vec4f,
}
@group(0) @binding(0) var<uniform> put: Screen;
@group(0) @binding(1) var<storage, read> weights: array<mat4x4f>;
@group(0) @binding(2) var<storage, read> table: array<vec4f>;
@group(0) @binding(3) var<storage, read> truth: array<vec4f>;
@group(0) @binding(4) var<uniform> ask: Ask;
@group(0) @binding(5) var<storage, read> curve: array<vec4f>; // 뒤쪽에는 맞출 곡선의 표본

fn real(uv: vec2f) -> Out { let p = vec2u(fract(uv) * 256); let i = (p.y * 256 + p.x) * 2; return Out(truth[i], truth[i + 1]); }
fn dice(p: vec2f, k: f32) -> f32 { return fract(52.9829189 * fract(dot(p + k * vec2f(5.588, 3.113), vec2f(0.06711056, 0.00583715)))); }

/// 재질로 빛을 셈한다
fn shade(m: Out, n0: vec3f, t: vec3f, b: vec3f, v: vec3f) -> vec3f {
  let n = normalize(n0 + t * m.b.x * 0.9 + b * m.b.y * 0.9);
  let base = saturate(m.a.rgb) * saturate(m.a.rgb);
  let r = clamp(m.a.w, 0.12, 1.0);
  let metal = saturate(m.b.z);
  let f0 = mix(vec3f(0.04), base, metal);
  var c = vec3f(0);
  for (var i = 0; i < 2; i++) {
    let l = select(normalize(vec3f(-0.8, 0.35, 0.4)), normalize(vec3f(0.55, 0.75, 0.7)), i == 0);
    let light = select(vec3f(0.35, 0.5, 0.8), vec3f(3.0, 2.8, 2.5), i == 0);
    let h = normalize(l + v);
    let nl = saturate(dot(n, l));
    let nh = saturate(dot(n, h));
    let a2 = r * r * r * r;
    let d = nh * nh * (a2 - 1) + 1;
    let k = (r + 1) * (r + 1) / 8;
    let nv = saturate(dot(n, v)) + 0.02;
    let f = f0 + (1 - f0) * pow(1 - saturate(dot(h, v)), 5.0);
    c += light * nl * (base * (1 - metal) / 3.14 + f * a2 / (3.14 * d * d) / (4 * (nl * (1 - k) + k) * (nv * (1 - k) + k)));
  }
  let up = reflect(-v, n).y * 0.5 + 0.5;
  c += (base * (1 - metal) * mix(vec3f(0.1), vec3f(0.3, 0.34, 0.42), n.y * 0.5 + 0.5) + f0 * mix(vec3f(0.08), vec3f(0.5, 0.56, 0.68), up * up) * (1 - r * 0.6)) * saturate(m.b.w);
  c = c / (1 + c * 0.4);
  return pow(c, vec3f(1 / 2.2));
}
fn bg(p: vec2f) -> vec3f { return mix(vec3f(0.06, 0.068, 0.1), vec3f(0.11, 0.125, 0.18), saturate(1 - length(p) * 0.7)); }

fn channel(m: Out, k: i32) -> vec3f {
  if (k == 0) { return saturate(m.a.rgb); }
  if (k == 1) { return vec3f(m.b.xy * 0.5 + 0.5, 1); }
  if (k == 2) { return vec3f(saturate(m.a.w)); }
  if (k == 3) { return vec3f(saturate(m.b.z)); }
  return vec3f(saturate(m.b.w));
}

@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let view = i32(put.box.w);
  let q = (pos.xy - put.box.xy) / put.box.z;
  let split = pos.x < put.opt.x * put.size.x;
  let line = abs(pos.x - put.opt.x * put.size.x) < 1.2 * put.size.z;
  if (view == 0) { // 공
    let p = (q * 2 - 1) * vec2f(1, -1) * 1.04;
    let r2 = dot(p, p);
    if (line) { return vec4f(1, 1, 1, 1); }
    if (r2 > 1) { return vec4f(bg(p), 1); }
    let n = vec3f(p, sqrt(1 - r2));
    let a = put.turn.x;
    let tilt = put.turn.y;
    let m = vec3f(n.x, n.y * cos(tilt) + n.z * sin(tilt), n.z * cos(tilt) - n.y * sin(tilt));
    let uv = vec2f((atan2(m.x, m.z) + a) / 6.2831853 * 3, (0.5 - asin(clamp(m.y, -1.0, 1.0)) / 3.14159265) * 1.5);
    let t = normalize(vec3f(m.z, 0, -m.x) + vec3f(1e-5, 0, 0));
    let tw = vec3f(t.x, t.y * cos(tilt) - t.z * sin(tilt), t.z * cos(tilt) + t.y * sin(tilt));
    var o: Out;
    if (split) { o = real(uv); } else { o = think(uv); }
    return vec4f(shade(o, n, tw, -cross(n, tw), vec3f(0, 0, 1)), 1);
  }
  if (view == 1) { // 갈래마다: 위는 원본, 아래는 배운 것
    let i = vec2i(floor(q));
    let uv = (fract(q) - 0.5) * 1.05 + 0.5;
    if (any(q < vec2f(0)) || i.x > 4 || i.y > 1 || any(uv < vec2f(0)) || any(uv > vec2f(1))) { return vec4f(0.051, 0.059, 0.09, 1); }
    var o: Out;
    if (i.y == 0) { o = real(uv); } else { o = think(uv); }
    return vec4f(channel(o, i.x), 1);
  }
  if (view == 2) { // 한 장을 펼쳐서
    if (any(q < vec2f(0)) || any(q > vec2f(1))) { return vec4f(0.051, 0.059, 0.09, 1); }
    if (line) { return vec4f(1); }
    let uv = 0.5 + (q - 0.5) / put.opt.w;
    var o: Out;
    if (split) { o = real(uv); } else { o = think(uv); }
    return vec4f(saturate(o.a.rgb), 1);
  }
  if (view == 3) { // 멀어지는 바닥
    let p = vec2f((pos.x / put.size.x * 2 - 1) * put.size.x / put.size.y, 1 - pos.y / put.size.y * 2);
    let d = normalize(vec3f(p.x, p.y - 0.42, -1.5));
    if (d.y > -0.02) { return vec4f(bg(p), 1); }
    let t = 1.1 / -d.y;
    let uv = vec2f(d.x * t, d.z * t - put.turn.x) * 0.5;
    // 옆 픽셀까지의 거리. 이만큼의 넓이를 한 픽셀이 대표한다
    let dx = vec2f(t / 1.5, 0) * 2 / put.size.y * 0.5;
    let dy = vec2f(0, t * t / 1.1) * 2 / put.size.y * 0.5 / 1.5;
    let n = select(select(16, 1, put.opt.y == 1), 1, put.opt.y == 0);
    var c = vec3f(0);
    for (var i = 0; i < n; i++) {
      var at = uv;
      if (put.opt.y > 0) {
        let k = f32(i) + put.turn.w;
        at += dx * (dice(pos.xy, k) - 0.5) + dy * (dice(pos.yx + 37, k) - 0.5);
      }
      c += shade(think(at), vec3f(0, 1, 0), vec3f(1, 0, 0), vec3f(0, 0, 1), -d);
    }
    return vec4f(mix(bg(p), c / f32(n), exp(-max(t - 3, 0) * 0.07)), 1);
  }
  // 곡선 맞추기
  let x = (q.x * 2 - 1);
  let y = (0.5 - (pos.y - put.box.y) / put.turn.z) * 2.6;
  if (abs(x) > 1 || abs(y) > 1.3) { return vec4f(0.051, 0.059, 0.09, 1); }
  var c = vec3f(0.075, 0.085, 0.13);
  let py = 2.6 / put.turn.z;
  let px = 2 / put.box.z;
  if (abs(y) < py * 0.7) { c = vec3f(0.2, 0.22, 0.3); }
  let many = u32(put.opt.z);
  var sum = curve[32].x;
  var steep = 0.0;
  for (var i = 0u; i < many; i++) {
    let u = curve[i];
    let z = u.x * x + u.y;
    var a: f32;
    var g: f32;
    if (ask.model == 1) { a = u.z * sin(z * 6); g = u.z * u.x * 6 * cos(z * 6); } else { a = u.z * max(z, 0.0); g = select(0.0, u.z * u.x, z > 0); }
    sum += a;
    steep += g;
    let near = abs(y - a) / (py * sqrt(1 + pow(g * px / py, 2.0)));
    if (many <= 32) { c = mix(c, 0.5 + 0.45 * cos(6.28 * (f32(i) * 0.618 + vec3f(0, 0.33, 0.67))), 0.6 * smoothstep(1.6, 0.6, near / put.size.z) * step(1e-4, abs(a))); }
  }
  let k = (x * 0.5 + 0.5) * 255;
  let i = u32(clamp(k, 0.0, 254.0));
  let t0 = curve[64 + i].x;
  let t1 = curve[65 + i].x;
  let goal = mix(t0, t1, k - f32(i));
  let gs = (t1 - t0) * 127.5;
  c = mix(c, vec3f(0.75, 0.8, 0.9), smoothstep(3.2, 2.0, abs(y - goal) / (py * sqrt(1 + pow(gs * px / py, 2.0))) / put.size.z) * 0.75);
  c = mix(c, vec3f(1, 0.82, 0.3), smoothstep(2.2, 1.0, abs(y - sum) / (py * sqrt(1 + pow(steep * px / py, 2.0))) / put.size.z));
  return vec4f(c, 1);
}
