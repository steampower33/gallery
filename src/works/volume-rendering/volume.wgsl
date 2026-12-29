struct Uniforms {
  size: vec2f, time: f32, view: f32, // 보기: 0 빛줄기 하나, 1 구름, 2 방 안의 안개, 3 불꽃
  density: f32, steps: f32, jitter: f32, albedo: f32,
  shadow: f32, g: f32, multi: f32, exact: f32,
  sun: f32, dpr: f32, aim: vec2f,
}
@group(0) @binding(0) var<uniform> u: Uniforms;
@group(0) @binding(1) var noise: texture_3d<f32>;
@group(0) @binding(2) var wrapped: sampler;

const PI = 3.14159265;

// ---- 매질: 이 자리에 알갱이가 얼마나 있는가 ----

fn cloudAt(p: vec3f) -> f32 {
  // 공 몇 개를 겹친 덩어리에 노이즈로 가장자리를 뜯어낸다. 밑은 판판하게 자른다.
  var d = 0.62 - distance(p, vec3f(0.0, 0.0, 0.0));
  d = max(d, 0.42 - distance(p, vec3f(-0.68, -0.14, 0.1)));
  d = max(d, 0.48 - distance(p, vec3f(0.64, -0.1, -0.1)));
  d = max(d, 0.4 - distance(p, vec3f(0.2, 0.36, 0.15)));
  d = min(d, p.y + 0.42);
  if (d < -0.25) { return 0.0; }
  let n = textureSampleLevel(noise, wrapped, p * 0.45 + 0.1, 0.0).x * 0.7 + textureSampleLevel(noise, wrapped, p * 1.3, 0.0).x * 0.3;
  return clamp((d + (n - 0.62) * 0.9) * 5.0, 0.0, 1.0);
}

fn flameAt(p: vec3f) -> f32 {
  let h = (p.y + 0.9) / 1.8; // 0 바닥, 1 끝
  if (h < 0.0 || h > 1.0) { return 0.0; }
  let n = textureSampleLevel(noise, wrapped, p * vec3f(0.5, 0.3, 0.5) - vec3f(0.0, u.time * 0.28, 0.0), 0.0).y - 0.5;
  let m = textureSampleLevel(noise, wrapped, p * vec3f(1.1, 0.7, 1.1) - vec3f(0.3, u.time * 0.5, 0.0), 0.0).y - 0.5;
  let r = length(p.xz + vec2f(n, m) * h * 0.9);
  return clamp((0.42 * sqrt(h + 0.03) * (1.0 - h) * 1.7 - r + (n + m * 0.6) * h * 0.9) * 5.0, 0.0, 1.0);
}

// ---- 위상 함수: 부딪힌 빛이 어느 쪽으로 튀는가. 4π 를 곱해, 고르게 튀면 1 이 되게 했다. ----

fn phase(c: f32, g: f32) -> f32 {
  return (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * c, 1.5);
}

// 이 자리에서 해까지 가는 동안 쌓이는 두께
fn depthToSun(p: vec3f, sun: vec3f) -> f32 {
  var sum = 0.0;
  var t = 0.04;
  for (var i = 0; i < 7; i++) {
    let dt = 0.04 + 0.03 * f32(i); // 멀수록 성기게
    sum += cloudAt(p + sun * (t + dt * 0.5)) * dt;
    t += dt;
  }
  return sum * u.density;
}

fn boxHit(o: vec3f, d: vec3f, lo: vec3f, hi: vec3f) -> vec2f {
  let a = (lo - o) / d;
  let b = (hi - o) / d;
  let n = min(a, b);
  let f = max(a, b);
  return vec2f(max(max(n.x, n.y), max(n.z, 0.0)), min(f.x, min(f.y, f.z)));
}

fn pixelNoise(p: vec2f) -> f32 { return fract(52.9829189 * fract(dot(floor(p), vec2f(0.06711056, 0.00583715)))); }

struct Fog { light: vec3f, left: f32 } // 모인 빛, 뒤의 것이 살아남는 비율

// 한 걸음 안에서 생긴 빛을 더한다. exact 이면 걸음 안에서도 흐려지는 것까지 친다.
fn add(f: Fog, source: vec3f, sigma: f32, dt: f32) -> Fog {
  let pass_ = exp(-sigma * dt);
  let gained = select(source * sigma * dt, source * (1.0 - pass_), u.exact > 0.5);
  return Fog(f.light + gained * f.left, f.left * pass_);
}

// ---- 구름 ----

const SUN = vec3f(1.0, 0.93, 0.82) * 1.9;
const SKY = vec3f(0.42, 0.56, 0.78) * 0.62;

fn sky(d: vec3f, sun: vec3f) -> vec3f {
  let base = mix(vec3f(0.62, 0.74, 0.87), vec3f(0.18, 0.36, 0.66), clamp(d.y * 1.3 + 0.35, 0.0, 1.0));
  return base + vec3f(1.0, 0.85, 0.6) * pow(max(dot(d, sun), 0.0), 300.0);
}

fn cloud(o: vec3f, d: vec3f, sun: vec3f, start: f32) -> Fog {
  var f = Fog(vec3f(0.0), 1.0);
  let hit = boxHit(o, d, vec3f(-1.35, -0.55, -0.95), vec3f(1.35, 1.0, 0.95));
  if (hit.y <= hit.x) { return f; }
  let dt = (hit.y - hit.x) / u.steps;
  let c = dot(d, sun);
  for (var i = 0.0; i < u.steps; i += 1.0) {
    let p = o + d * (hit.x + (i + start) * dt);
    let amount = cloudAt(p);
    if (amount <= 0.0) { continue; }
    var lit = 0.0;
    var depth = 0.0;
    if (u.shadow > 0.5) { depth = depthToSun(p, sun); }
    // 여러 번 튀는 빛을 흉내 낸다. 거듭할수록 약하지만 더 깊이 스미고, 방향을 덜 가린다.
    var a = 1.0;
    let rounds = select(1, 4, u.multi > 0.5);
    for (var k = 0; k < rounds; k++) {
      lit += a * exp(-depth * a) * phase(c, u.g * a);
      a *= 0.5;
    }
    let ambient = SKY * mix(0.45, 1.0, clamp(p.y + 0.5, 0.0, 1.0));
    f = add(f, u.albedo * (SUN * lit + ambient), amount * u.density, dt);
    if (f.left < 0.01) { f.left = 0.0; break; }
  }
  return f;
}

// ---- 불꽃: 스스로 빛나는 매질 ----

fn flame(o: vec3f, d: vec3f, start: f32) -> Fog {
  var f = Fog(vec3f(0.0), 1.0);
  let hit = boxHit(o, d, vec3f(-0.8, -0.9, -0.8), vec3f(0.8, 0.9, 0.8));
  if (hit.y <= hit.x) { return f; }
  let dt = (hit.y - hit.x) / u.steps;
  for (var i = 0.0; i < u.steps; i += 1.0) {
    let p = o + d * (hit.x + (i + start) * dt);
    let amount = flameAt(p);
    if (amount <= 0.0) { continue; }
    // 짙은 가운데일수록 뜨겁다: 어두운 빨강에서 주황, 노랑으로
    let heat = amount * (1.15 - 0.5 * (p.y + 0.9) / 1.8);
    let glow = vec3f(2.6, 1.5, 0.75) * pow(vec3f(heat), vec3f(0.9, 2.2, 5.0));
    f = add(f, glow, amount * u.density * 0.35, dt);
  }
  return f;
}

// ---- 창으로 볕이 드는 방 ----

const ROOM_LO = vec3f(-3.0, 0.0, -4.0);
const ROOM_HI = vec3f(3.0, 3.2, 4.0);

// 해 쪽으로 가면 왼쪽 벽의 어느 창을 지나는가
fn window(p: vec3f, sun: vec3f) -> f32 {
  let q = p + sun * ((ROOM_LO.x - p.x) / sun.x);
  let z = abs(fract(q.z / 2.0) - 0.5) * 2.0; // 창은 2 마다 하나씩
  let inside = z < 0.45 && q.y > 0.9 && q.y < 2.6 && abs(q.z) < 4.0;
  let bar = min(abs(z), abs(q.y - 1.75)) < 0.045; // 창살
  return select(0.0, 1.0, inside && !bar);
}

fn room(o: vec3f, d: vec3f, sun: vec3f, start: f32) -> vec3f {
  let far = boxHit(o, d, ROOM_LO, ROOM_HI).y;
  let p = o + d * far;
  var n = vec3f(0.0);
  if (p.x < -2.99) { n = vec3f(1.0, 0.0, 0.0); } else if (p.x > 2.99) { n = vec3f(-1.0, 0.0, 0.0); }
  else if (p.y < 0.01) { n = vec3f(0.0, 1.0, 0.0); } else if (p.y > 3.19) { n = vec3f(0.0, -1.0, 0.0); }
  else { n = vec3f(0.0, 0.0, sign(-p.z)); }
  var base = vec3f(0.42, 0.38, 0.35);
  if (n.y > 0.5) { base = mix(vec3f(0.3, 0.2, 0.14), vec3f(0.36, 0.25, 0.18), step(0.5, fract(p.z * 1.5))); }
  var color = base * (0.1 + 0.05 * n.y + 3.0 * max(dot(n, sun), 0.0) * window(p + n * 0.01, sun));
  if (n.x > 0.5 && window(p, sun) > 0.5) { color = vec3f(1.6, 1.7, 1.8); }

  var f = Fog(vec3f(0.0), 1.0);
  let dt = far / u.steps;
  let sigma = u.density * 0.014;
  for (var i = 0.0; i < u.steps; i += 1.0) {
    let q = o + d * (i + start) * dt;
    var seen = 1.0;
    if (u.shadow > 0.5) { seen = window(q, sun); }
    f = add(f, u.albedo * (SUN * 1.6 * seen * phase(dot(d, sun), u.g) + 0.06), sigma, dt);
  }
  return color * f.left + f.light;
}

// ---- 빛줄기 하나가 안개를 지난다 ----

fn beam(px: vec2f) -> vec3f {
  let left = u.size.x * 0.14;
  let wide = u.size.x * 0.72;
  let x = (px.x - left) / wide;
  let y = px.y / u.size.y;
  var color = vec3f(0.05, 0.06, 0.09);
  let slab = 10.0;
  let k = u.density * 0.02; // 칸 하나의 두께에 흡수 세기를 곱한 값
  if (y > 0.26 && y < 0.5) {
    let inside = clamp(x, 0.0, 1.0) * slab;
    if (x > 0.0 && x < 1.0) {
      color = mix(color, vec3f(0.42, 0.46, 0.55), 1.0 - exp(-k * 1.4));
      if (abs(fract(inside + 0.5) - 0.5) * wide / slab < u.dpr * 0.6) { color += 0.08; }
    }
    if (abs(y - 0.38) < 0.035) { color = mix(color, vec3f(1.0, 0.82, 0.4), exp(-k * inside)); }
  }
  // 아래: 칸마다 살아남은 빛의 막대
  if (y > 0.56 && y < 0.88 && x > 0.0 && x < 1.0) {
    let i = floor(x * slab);
    let level = exp(-k * (i + 1.0));
    let h = (0.88 - y) / 0.3;
    let gap = abs(fract(x * slab) - 0.5) < 0.38;
    if (gap && h < level) { color = vec3f(0.4, 0.65, 1.0); }
    if (gap && h >= level && h < exp(-k * i)) { color = vec3f(0.4, 0.2, 0.2); } // 이 칸에서 잃은 몫
  }
  return color;
}

fn toScreen(c: vec3f) -> vec3f { return pow(1.0 - exp(-c * 1.25), vec3f(1.0 / 2.2)); }

@fragment fn fs(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let px = at.xy;
  if (u.view < 0.5) { return vec4f(beam(px), 1.0); }
  let uv = (px * 2.0 - u.size) * vec2f(1.0, -1.0) / min(u.size.x, u.size.y);
  let start = select(0.5, pixelNoise(px), u.jitter > 0.5); // 걸음의 시작을 픽셀마다 어긋나게

  let a = u.aim;
  let back = vec3f(sin(a.x) * cos(a.y), sin(a.y), cos(a.x) * cos(a.y));
  let right = normalize(vec3f(back.z, 0.0, -back.x));
  let up = cross(back, right);

  if (u.view > 1.5 && u.view < 2.5) {
    let d = normalize(uv.x * right * 0.8 + uv.y * up * 0.8 - back);
    return vec4f(toScreen(room(vec3f(2.3, 1.3, 3.5), d, normalize(vec3f(-1.0, 0.75, 0.35)), start)), 1.0);
  }
  let o = back * 4.2 + vec3f(0.0, 0.08, 0.0);
  let zoom = 0.36 * max(1.0, 0.75 * u.size.y / u.size.x);
  let d = normalize((uv.x * right + uv.y * up) * zoom - back);
  if (u.view > 2.5) {
    let f = flame(o, d, start);
    return vec4f(toScreen(vec3f(0.012, 0.014, 0.022) * f.left + f.light), 1.0);
  }
  // 해는 카메라에 맞춰 둔다: 0 은 등 뒤, 180 은 맞은편
  let s = radians(u.sun);
  let sun = normalize(back * cos(s) - right * sin(s) + vec3f(0.0, 0.42, 0.0));
  let f = cloud(o, d, sun, start);
  return vec4f(toScreen(sky(d, sun) * f.left + f.light), 1.0);
}
