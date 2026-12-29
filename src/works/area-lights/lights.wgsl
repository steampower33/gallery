struct U {
  size: vec2f, jitter: vec2f,
  eye: vec3f, wide: f32,
  right: vec3f, tan: f32,
  up: vec3f, method: f32,       // 0 점 하나 1 대표하는 점 2 다각형으로 정확히 3 정답
  forward: vec3f, view: f32,    // 1 퍼진 빛만 2 반짝임만
  rough: f32, shape: f32, shadow: f32, seed: f32,
  lamps: array<vec4f, 6>,       // 둘씩 한 벌: (자리, 돌린 각) (색, 크기)
  count: f32, frame: f32, fix: f32, pad: f32,
}
@group(0) @binding(0) var<uniform> u: U;

// ---- 빛나는 판 ----
struct Panel { center: vec3f, x: vec3f, y: vec3f, color: vec3f, corners: i32 }
fn panel(i: i32) -> Panel {
  let a = u.lamps[i * 2];
  let b = u.lamps[i * 2 + 1];
  let n = array<i32, 4>(4, 3, 10, 4)[i32(u.shape)];
  return Panel(a.xyz, vec3f(cos(a.w), 0.0, -sin(a.w)), vec3f(0.0, 1.0, 0.0), b.rgb, n);
}
/** 판의 꼭짓점 (판 위의 좌표). 네모, 세모, 별, 가는 띠. */
fn corner(i: i32, k: i32, s: f32) -> vec2f {
  if (u.shape < 0.5) { return array<vec2f, 4>(vec2f(-0.62, -0.95), vec2f(0.62, -0.95), vec2f(0.62, 0.95), vec2f(-0.62, 0.95))[k] * s; }
  if (u.shape < 1.5) { return array<vec2f, 3>(vec2f(-0.95, -0.85), vec2f(0.95, -0.85), vec2f(0.0, 0.95))[k] * s; }
  if (u.shape > 2.5) { return array<vec2f, 4>(vec2f(-0.05, -1.1), vec2f(0.05, -1.1), vec2f(0.05, 1.1), vec2f(-0.05, 1.1))[k] * s; }
  let a = (f32(k) / 10.0 + 0.25) * 6.2831853;
  return vec2f(cos(a), sin(a)) * select(0.42, 1.0, k % 2 == 0) * s;
}
fn inside(p: Panel, i: i32, q: vec2f) -> bool {
  let s = u.lamps[i * 2 + 1].w;
  var odd = false;
  for (var k = 0; k < p.corners; k++) {
    let a = corner(i, k, s);
    let b = corner(i, (k + 1) % p.corners, s);
    if ((a.y > q.y) != (b.y > q.y) && q.x < (b.x - a.x) * (q.y - a.y) / (b.y - a.y) + a.x) { odd = !odd; }
  }
  return odd;
}

// ---- 장면: 바닥과 공 다섯 ----
struct Hit { t: f32, n: vec3f, kind: f32 }
fn ball(i: i32) -> vec4f { return vec4f(f32(i - 2) * 0.88, 0.38, 0.75, 0.38); }
fn trace(o: vec3f, d: vec3f) -> Hit {
  var h = Hit(1e9, vec3f(0.0), -1.0);
  if (d.y < 0.0) { h = Hit(-o.y / d.y, vec3f(0.0, 1.0, 0.0), 0.0); }
  for (var i = 0; i < 5; i++) {
    let s = ball(i);
    let c = o - s.xyz;
    let b = dot(c, d);
    let q = b * b - dot(c, c) + s.w * s.w;
    if (q > 0.0) { let t = -b - sqrt(q); if (t > 0.001 && t < h.t) { h = Hit(t, (c + d * t) / s.w, 1.0 + f32(i)); } }
  }
  for (var i = 0; i < i32(u.count); i++) {
    let p = panel(i);
    let n = cross(p.x, p.y);
    let t = dot(p.center - o, n) / dot(d, n);
    if (t > 0.001 && t < h.t) {
      let r = o + d * t - p.center;
      if (inside(p, i, vec2f(dot(r, p.x), dot(r, p.y)))) { h = Hit(t, n, 10.0 + f32(i)); }
    }
  }
  return h;
}
fn hidden(o: vec3f, l: vec3f) -> bool { // 공만 빛을 가린다
  let v = l - o;
  let far = length(v);
  let d = v / far;
  for (var i = 0; i < 5; i++) {
    let s = ball(i);
    let c = o - s.xyz;
    let b = dot(c, d);
    let q = b * b - dot(c, c) + s.w * s.w;
    if (q > 0.0) { let t = -b - sqrt(q); if (t > 0.0 && t < far) { return true; } }
  }
  return false;
}
struct Skin { diffuse: vec3f, f0: vec3f, rough: f32 }
fn skinOf(kind: f32, p: vec3f) -> Skin {
  if (kind < 0.5) { // 바닥 타일. 칸마다 거칠기가 조금씩 다르다
    let c = floor(p.xz * 0.9);
    let g = abs(fract(p.xz * 0.9) - 0.5);
    let k = fract(sin(dot(c, vec2f(12.99, 78.23))) * 43758.5);
    let seam = step(0.485, max(g.x, g.y));
    return Skin(vec3f(0.13, 0.13, 0.15) * (0.8 + 0.4 * k) * (1.0 - 0.6 * seam), vec3f(0.05), clamp(u.rough + (k - 0.5) * 0.22 + 0.4 * seam, 0.05, 1.0));
  }
  let i = kind - 1.0;
  return Skin(vec3f(0.0), vec3f(0.92, 0.88, 0.82), 0.08 + i * 0.19); // 왼쪽부터 점점 거친 금속
}

// ---- 다각형의 빛 ----
const PI = 3.14159265;
/** 모서리 하나의 몫. 공 위에 비춘 두 꼭짓점 사이의 각과, 그 각이 놓인 면이 위를 보는 정도의 곱이다. */
fn edge(a: vec3f, b: vec3f) -> f32 {
  let c = clamp(dot(a, b), -0.9999, 0.9999);
  let angle = acos(c);
  return cross(a, b).z * angle / max(sin(angle), 1e-4);
}
/** 코사인으로 무게를 준 다각형의 빛. m 으로 비틀면 다른 반사 모양의 빛이 된다. */
fn polygon(p: Panel, i: i32, at: vec3f, frame: mat3x3f, m: mat3x3f) -> f32 {
  let s = u.lamps[i * 2 + 1].w;
  var sum = 0.0;
  var first = vec3f(0.0);
  var last = vec3f(0.0);
  var any = false;
  // 지평선 아래를 잘라 내며 모서리를 따라간다
  for (var k = 0; k < p.corners; k++) {
    let qa = corner(i, k, s);
    let qb = corner(i, (k + 1) % p.corners, s);
    var a = m * ((p.center + p.x * qa.x + p.y * qa.y - at) * frame);
    var b = m * ((p.center + p.x * qb.x + p.y * qb.y - at) * frame);
    if (a.z <= 0.0 && b.z <= 0.0) { continue; }
    if (a.z < 0.0) { a = mix(a, b, a.z / (a.z - b.z)); }
    if (b.z < 0.0) { b = mix(b, a, b.z / (b.z - a.z)); }
    a = normalize(a);
    b = normalize(b);
    if (!any) { first = a; any = true; } else { sum += edge(last, a); } // 잘린 두 끝을 지평선을 따라 잇는다
    sum += edge(a, b);
    last = b;
  }
  if (any) { sum += edge(last, first); }
  return abs(sum) / (2.0 * PI);
}
struct Fit { m: mat3x3f, size: f32, fresnel: f32 }
fn fitOf(rough: f32, nv: f32) -> Fit { // 미리 맞춰 둔 표에서 비틀기를 읽는다
  let n = f32(textureDimensions(t1).x);
  let uv = vec2f(rough, sqrt(1.0 - nv)) * (n - 1.0) / n + 0.5 / n;
  let a = textureSampleLevel(t1, smp, uv, 0.0);
  let b = textureSampleLevel(t2, smp, uv, 0.0);
  return Fit(mat3x3f(vec3f(a.x, 0.0, a.z), vec3f(0.0, 1.0, 0.0), vec3f(a.y, 0.0, a.w)), b.x, b.y);
}

// ---- 미세면 ----
fn ggx(n: vec3f, v: vec3f, l: vec3f, a: f32) -> f32 { // 반사율을 뺀 값에 코사인을 곱한 것
  let nl = dot(n, l);
  let nv = max(dot(n, v), 1e-3);
  if (nl <= 0.0) { return 0.0; }
  let nh = dot(n, normalize(l + v));
  let a2 = a * a;
  let q = nh * nh * (a2 - 1.0) + 1.0;
  return a2 / (PI * q * q) * 0.5 / (nl * sqrt(nv * nv * (1.0 - a2) + a2) + nv * sqrt(nl * nl * (1.0 - a2) + a2)) * nl;
}
fn schlick(f0: vec3f, c: f32) -> vec3f { return f0 + (1.0 - f0) * pow(1.0 - clamp(c, 0.0, 1.0), 5.0); }

var<private> seed: u32;
fn random() -> f32 {
  seed = seed * 747796405u + 2891336453u;
  var v = ((seed >> ((seed >> 28u) + 4u)) ^ seed) * 277803737u;
  v = (v >> 22u) ^ v;
  return f32(v >> 8u) / 16777216.0;
}

struct Light { diffuse: vec3f, shine: vec3f }
fn area(p: Panel, i: i32) -> f32 {
  let s = u.lamps[i * 2 + 1].w;
  var sum = 0.0;
  for (var k = 0; k < p.corners; k++) { let a = corner(i, k, s); let b = corner(i, (k + 1) % p.corners, s); sum += a.x * b.y - a.y * b.x; }
  return abs(sum) * 0.5;
}
fn lit(at: vec3f, n: vec3f, v: vec3f, s: Skin) -> Light {
  var out = Light(vec3f(0.0), vec3f(0.0));
  let nv = clamp(dot(n, v), 0.01, 1.0);
  let x = normalize(v - n * dot(v, n) + vec3f(1e-5, 0.0, 0.0));
  let frame = mat3x3f(x, cross(n, x), n);
  let a = s.rough * s.rough;
  let fit = fitOf(s.rough, nv);
  for (var i = 0; i < i32(u.count); i++) {
    let p = panel(i);
    let big = area(p, i);
    if (u.method > 2.5) { // 정답: 판 위의 아무 자리와 반사 방향을 번갈아 뽑는다
      let box = vec2f(1.25, 2.2) * u.lamps[i * 2 + 1].w;
      let face = cross(p.x, p.y);
      for (var k = 0; k < 4; k++) {
        var l: vec3f;
        var far: f32;
        if (k % 2 == 0) {
          let q = (vec2f(random(), random()) * 2.0 - 1.0) * box * vec2f(0.8, 0.5);
          if (!inside(p, i, q)) { continue; }
          let r = p.center + p.x * q.x + p.y * q.y - at;
          far = length(r);
          l = r / far;
        } else {
          let r0 = random();
          let r = a * sqrt(r0 / (1.0 - r0));
          let g = random() * 2.0 * PI;
          let h = frame * normalize(vec3f(r * cos(g), r * sin(g), 1.0));
          l = reflect(-v, h);
          far = dot(p.center - at, face) / dot(l, face);
          let r1 = at + l * far - p.center;
          if (far <= 0.0 || !inside(p, i, vec2f(dot(r1, p.x), dot(r1, p.y)))) { continue; }
        }
        let nl = dot(n, l);
        if (nl <= 0.0) { continue; }
        if (u.shadow > 0.5 && hidden(at + n * 0.002, at + l * far * 0.999)) { continue; }
        let h = normalize(l + v);
        let nh = dot(n, h);
        let q = nh * nh * (a * a - 1.0) + 1.0;
        let pdf = far * far / (max(abs(dot(l, face)), 1e-4) * box.x * box.y * 1.6) + a * a / (PI * q * q) * nh / (4.0 * max(dot(v, h), 1e-3));
        out.diffuse += p.color * nl / PI / pdf * 0.5;
        out.shine += p.color * schlick(s.f0, dot(v, h)) * ggx(n, v, l, a) / pdf * 0.5;
      }
      continue;
    }
    var diffuse = 0.0;
    var shine = vec3f(0.0);
    let r = p.center - at;
    let d2 = dot(r, r);
    let l = r / sqrt(d2);
    let spread = big * abs(dot(l, cross(p.x, p.y))) / d2; // 가운데에 모아 놓았다고 칠 때의 넓이
    if (u.method < 1.5) {
      diffuse = max(dot(n, l), 0.0) / PI * spread;
      var m = l;
      var soften = 1.0;
      if (u.method > 0.5) { // 반사한 광선에 가장 가까운 판 위의 점을 빛으로 친다
        let d = reflect(-v, n);
        let face = cross(p.x, p.y);
        let t = dot(r, face) / dot(d, face);
        let q = select(at + d * 50.0, at + d * t, t > 0.0) - p.center;
        let half = vec2f(0.62, 0.95) * u.lamps[i * 2 + 1].w * select(1.0, 0.08, u.shape > 2.5);
        let c = clamp(vec2f(dot(q, p.x), dot(q, p.y)), -half, half);
        m = normalize(p.center + p.x * c.x + p.y * c.y - at);
        if (u.fix > 0.5) { // 넓어진 만큼 봉우리를 낮춘다
          let wider = clamp(a + sqrt(big) / (3.0 * sqrt(d2)), 0.0, 1.0);
          soften = (a / wider) * (a / wider);
        }
      }
      shine = schlick(s.f0, dot(v, normalize(m + v))) * ggx(n, v, m, a) * spread * soften;
    } else { // 다각형 그대로
      diffuse = polygon(p, i, at, frame, mat3x3f(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 1.0, 0.0), vec3f(0.0, 0.0, 1.0)));
      shine = (s.f0 * fit.size + (1.0 - s.f0) * fit.fresnel) * polygon(p, i, at, frame, fit.m);
    }
    var open = 1.0;
    var clear = 1.0;
    if (u.shadow > 0.5) { // 판 위의 몇 자리를 골라 얼마나 보이는지 센다
      var seen = 0.0;
      var total = 0.0;
      let box = vec2f(1.0, 1.1) * u.lamps[i * 2 + 1].w;
      for (var k = 0; k < 4; k++) {
        let q = (vec2f(random(), random()) * 2.0 - 1.0) * box;
        if (!inside(p, i, q)) { continue; }
        total += 1.0;
        seen += select(1.0, 0.0, hidden(at + n * 0.002, p.center + p.x * q.x + p.y * q.y));
      }
      open = select(1.0, seen / total, total > 0.0);
      // 반짝임의 그림자는 따로. 반사할 만한 쪽으로 쏘아 판에 닿은 것 가운데 가려지지 않은 비율이다
      seen = 0.0;
      total = 0.0;
      for (var k = 0; k < 6; k++) {
        let r0 = random();
        let w = a * sqrt(r0 / (1.0 - r0));
        let g = random() * 2.0 * PI;
        let m = reflect(-v, frame * normalize(vec3f(w * cos(g), w * sin(g), 1.0)));
        let face = cross(p.x, p.y);
        let far = dot(r, face) / dot(m, face);
        let q = at + m * far - p.center;
        if (far <= 0.0 || dot(m, n) <= 0.0 || !inside(p, i, vec2f(dot(q, p.x), dot(q, p.y)))) { continue; }
        total += 1.0;
        seen += select(1.0, 0.0, hidden(at + n * 0.002, at + m * far * 0.999));
      }
      clear = select(open, seen / total, total > 0.0);
    }
    out.diffuse += p.color * diffuse * open;
    out.shine += p.color * shine * clear;
  }
  return out;
}

@fragment fn scene(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let uv = ((pos.xy + u.jitter) / u.size * 2.0 - 1.0) * vec2f(u.wide, -1.0) * u.tan;
  let d = normalize(u.forward + u.right * uv.x + u.up * uv.y);
  seed = u32(pos.x) * 1973u + u32(pos.y) * 926377u + u32(u.seed) * 26699u;
  _ = random(); _ = random();
  let h = trace(u.eye, d);
  let far = vec3f(0.006, 0.007, 0.011);
  if (h.kind < -0.5) { return vec4f(far, 1.0); }
  if (h.kind > 9.5) { return vec4f(panel(i32(h.kind - 10.0)).color, 1.0); }
  let p = u.eye + d * h.t;
  let s = skinOf(h.kind, p);
  let l = lit(p, h.n, -d, s);
  var c = s.diffuse * l.diffuse * select(1.0, 0.0, u.view > 1.5) + l.shine * select(1.0, 0.0, u.view > 0.5 && u.view < 1.5);
  if (u.view > 0.5 && u.view < 1.5) { c = l.diffuse * 0.5; }
  return vec4f(mix(far, c + s.diffuse * 0.02, exp(-h.t * h.t * 0.003)), 1.0);
}
@fragment fn average(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let p = vec2i(pos.xy);
  return mix(textureLoad(t1, p, 0), min(textureLoad(t0, p, 0), vec4f(40.0)), 1.0 / u.frame);
}
@fragment fn show(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let x = textureSampleLevel(t0, smp, pos.xy / u.size, 0.0).rgb * 0.9;
  let m = clamp(x * (2.51 * x + 0.03) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0.0), vec3f(1.0));
  return vec4f(pow(m, vec3f(1.0 / 2.2)), 1.0);
}
