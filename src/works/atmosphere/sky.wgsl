struct Uniforms {
  size: vec2f, view: f32, sunUp: f32,      // 보기: 0 공기 한 줄, 1 하늘. 해의 고도(라디안)
  sunAz: f32, height: f32, dust: f32, ozone: f32, // 해의 방위, 눈의 높이(km), 먼지와 오존의 양
  air: f32, mars: f32, exposure: f32, length: f32, // 공기의 양, 화성인가, 노출, 공기 한 줄의 길이
  aim: vec2f, tan: f32, hills: f32,
}
@group(0) @binding(0) var<uniform> u: Uniforms;

const PI = 3.14159265;

// ---- 공기: 길이의 단위는 모두 km ----

struct Air {
  radius: f32, top: f32,
  small: vec3f, smallH: f32,  // 분자가 튕기는 세기 (빨강, 초록, 파랑), 절반쯤 옅어지는 높이의 척도
  big: vec3f, bigH: f32,      // 먼지가 튕기는 세기
  bigLoss: vec3f, g: vec3f,   // 먼지가 막는 세기, 앞으로 튀는 성질
  ozone: vec3f,               // 오존이 먹는 세기
}

fn planet() -> Air {
  if (u.mars > 0.5) {
    // 화성: 공기는 아주 옅고 붉은 먼지가 떠 있다. 먼지의 값은 사진을 보고 눈대중으로 맞췄다.
    return Air(3390.0, 3490.0, vec3f(5.8, 13.6, 33.1) * 1e-3 * 0.01, 11.0,
      vec3f(0.046, 0.039, 0.03) * u.dust, 11.0, vec3f(0.048) * u.dust, vec3f(0.6, 0.7, 0.84), vec3f(0.0));
  }
  return Air(6360.0, 6460.0, vec3f(5.802, 13.558, 33.1) * 1e-3 * u.air, 8.0,
    vec3f(3.996e-3) * u.dust, 1.2, vec3f(4.44e-3) * u.dust, vec3f(0.8), vec3f(0.65, 1.881, 0.085) * 1e-3 * u.ozone);
}

// 이 높이에서 셋이 얼마나 짙은가
fn thickness(a: Air, h: f32) -> vec3f {
  return vec3f(exp(-h / a.smallH), exp(-h / a.bigH), max(0.0, 1.0 - abs(h - 25.0) / 15.0));
}

fn loss(a: Air, sum: vec3f) -> vec3f { // 지나온 두께로 투과율을 구한다
  return exp(-(a.small * sum.x + a.bigLoss * sum.y + a.ozone * sum.z));
}

// 구와 만나는 두 거리. 만나지 않으면 x > y
fn sphere(o: vec3f, d: vec3f, r: f32) -> vec2f {
  let b = dot(o, d);
  let far2 = dot(o - d * b, o - d * b); // 중심에서 광선까지의 거리의 제곱
  if (far2 > r * r) { return vec2f(1.0, -1.0); }
  let s = sqrt(r * r - far2);
  return vec2f(-b - s, -b + s);
}

// p 에서 해까지 가는 동안 살아남는 빛
fn sunlight(a: Air, p: vec3f, sun: vec3f) -> vec3f {
  let ground = sphere(p, sun, a.radius);
  if (ground.x <= ground.y && ground.x > 0.0) { return vec3f(0.0); } // 땅이 해를 가렸다
  let end = sphere(p, sun, a.top).y;
  var sum = vec3f(0.0);
  var t = 0.0;
  const N = 6.0;
  for (var i = 0.0; i < N; i += 1.0) {
    let next = end * pow((i + 1.0) / N, 2.0); // 가까이는 촘촘히
    let q = p + sun * (t + next) * 0.5;
    sum += thickness(a, max(length(q) - a.radius, 0.0)) * (next - t);
    t = next;
  }
  return loss(a, sum);
}

fn phaseSmall(c: f32) -> f32 { return 3.0 / (16.0 * PI) * (1.0 + c * c); }
fn phaseBig(c: f32, g: vec3f) -> vec3f { return (1.0 - g * g) / (4.0 * PI * pow(1.0 + g * g - 2.0 * g * c, vec3f(1.5))); }

struct March { light: vec3f, left: vec3f }

// 눈에서 o + d * far 까지 걸으며, 해에서 와서 눈 쪽으로 튄 빛을 모은다
fn march(a: Air, o: vec3f, d: vec3f, near: f32, far: f32, sun: vec3f) -> March {
  let c = dot(d, sun);
  let small = a.small * phaseSmall(c);
  let big = a.big * phaseBig(c, a.g);
  var light = vec3f(0.0);
  var sum = vec3f(0.0);
  var t = 0.0;
  const N = 20.0;
  for (var i = 0.0; i < N; i += 1.0) {
    let next = (far - near) * pow((i + 1.0) / N, 1.7);
    let dt = next - t;
    let p = o + d * (near + (t + next) * 0.5);
    let here = thickness(a, max(length(p) - a.radius, 0.0));
    let eye = loss(a, sum + here * dt * 0.5);
    light += eye * sunlight(a, p, sun) * (small * here.x + big * here.y) * dt;
    sum += here * dt;
    t = next;
  }
  return March(light, loss(a, sum));
}

// ---- 땅과 산 ----

fn hash(p: vec2f) -> f32 {
  let q = vec2u(vec2i(floor(p)) + 32768);
  var h = q.x * 374761393u + q.y * 668265263u;
  h = (h ^ (h >> 13u)) * 1274126177u;
  return f32((h ^ (h >> 16u)) & 0xffffu) / 65535.0;
}
fn soft(p: vec2f) -> f32 {
  let f = fract(p);
  let w = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(p), hash(p + vec2f(1.0, 0.0)), w.x), mix(hash(p + vec2f(0.0, 1.0)), hash(p + vec2f(1.0)), w.x), w.y);
}
fn rough(p: vec2f) -> f32 {
  var q = p;
  var sum = 0.0;
  var amp = 0.5;
  for (var i = 0; i < 6; i++) { sum += soft(q) * amp; q = q * 2.03 + 17.3; amp *= 0.5; }
  return sum;
}

// 거리마다 산등성이가 한 겹씩 서 있다. 처음 닿는 겹까지의 거리를 돌려준다.
fn hills(az: f32, up: f32) -> f32 {
  if (up > 0.12) { return -1.0; } // 가장 높은 산보다 위
  if (up < -0.08) { return 4.0; } // 발치
  var far = array<f32, 6>(4.0, 11.0, 24.0, 48.0, 85.0, 140.0);
  var tall = array<f32, 6>(0.28, 0.9, 2.2, 4.2, 6.6, 9.6);
  for (var i = 0; i < 6; i++) {
    let r = rough(vec2f(az * (5.0 + f32(i) * 2.2) + f32(i) * 31.0, f32(i) * 7.7));
    let top = (tall[i] * (r * 1.5 - 0.35) - u.height) / far[i];
    if (up < top) { return far[i]; }
  }
  return -1.0;
}

// ---- 공기 한 줄: 흰 빛이 왼쪽에서 들어온다 ----

fn tube(px: vec2f) -> vec3f {
  let x = (px.x / u.size.x - 0.12) / 0.76;
  let y = px.y / u.size.y;
  var color = vec3f(0.05, 0.06, 0.09);
  let deep = vec3f(5.802, 13.558, 33.1) * 1e-3 * 8.0; // 머리 위 공기 한 겹의 두께
  let left = exp(-deep * u.length * clamp(x, 0.0, 1.0));
  if (y > 0.24 && y < 0.5 && x > 0.0 && x < 1.0) {
    // 옆으로 튀어 나온 빛. 걸음마다 잃은 몫이 곧 그 색이다.
    let side = deep * u.length * left;
    color += pow(1.0 - exp(-side * 2.2), vec3f(1.0 / 2.2)) * (0.35 + 0.65 * smoothstep(0.13, 0.02, abs(y - 0.37)));
  }
  if (abs(y - 0.37) < 0.016) { color = pow(left, vec3f(1.0 / 2.2)); }
  // 오른쪽 끝에 닿은 빛의 색
  if (x > 1.0 && abs(y - 0.37) < 0.05) { color = pow(left, vec3f(1.0 / 2.2)); }
  if (y > 0.6 && y < 0.86) {
    let i = i32(floor((y - 0.6) / 0.26 * 3.0));
    let inner = fract((y - 0.6) / 0.26 * 3.0);
    if (inner > 0.2 && inner < 0.8 && x > 0.0 && x < 1.0) {
      var hue = array<vec3f, 3>(vec3f(1.0, 0.45, 0.38), vec3f(0.45, 0.85, 0.5), vec3f(0.4, 0.65, 1.0));
      color = select(vec3f(0.12, 0.14, 0.2), hue[i], x < exp(-deep[i] * u.length));
    }
  }
  return color;
}

@fragment fn fs(@builtin(position) at: vec4f) -> @location(0) vec4f {
  if (u.view < 0.5) { return vec4f(tube(at.xy), 1.0); }
  let a = planet();
  let uv = (at.xy * 2.0 - u.size) * vec2f(1.0, -1.0) / min(u.size.x, u.size.y);
  let o = vec3f(0.0, a.radius + u.height, 0.0);
  let look = vec3f(sin(u.aim.x) * cos(u.aim.y), sin(u.aim.y), cos(u.aim.x) * cos(u.aim.y));
  let right = normalize(vec3f(look.z, 0.0, -look.x));
  let up = cross(look, right);
  let d = normalize(look + (uv.x * right + uv.y * up) * u.tan);
  let sun = vec3f(sin(u.sunAz) * cos(u.sunUp), sin(u.sunUp), cos(u.sunAz) * cos(u.sunUp));

  var color = vec3f(0.0);
  let shell = sphere(o, d, a.top);
  if (shell.x <= shell.y && shell.y > 0.0) {
    let near = max(shell.x, 0.0);
    var far = shell.y;
    let ground = sphere(o, d, a.radius);
    var solid = ground.x <= ground.y && ground.x > 0.0;
    if (solid) { far = ground.x; }
    var hill = -1.0;
    if (u.hills > 0.5) { hill = hills(atan2(d.x, d.z), d.y / length(d.xz)); }
    if (hill > 0.0 && hill < far) { far = hill; solid = true; }

    let m = march(a, o, d, near, far, sun);
    var behind = vec3f(0.0);
    if (solid) {
      let p = o + d * far;
      let n = normalize(p);
      var base = mix(vec3f(0.02, 0.04, 0.015), vec3f(0.07, 0.06, 0.035), rough(p.xz * 0.6));
      if (hill < 0.0) { // 높은 데서 내려다본 땅과 바다
        let land = smoothstep(0.49, 0.53, rough(p.xz * 0.0012 + 3.1));
        base = mix(vec3f(0.01, 0.025, 0.06), mix(vec3f(0.03, 0.06, 0.02), vec3f(0.18, 0.14, 0.08), rough(p.xz * 0.004)), land);
      }
      if (u.mars > 0.5) { base = vec3f(0.2, 0.085, 0.04) * (0.6 + 0.8 * rough(p.xz * 0.6)); }
      let high = p * ((a.radius + 0.05) / length(p));
      let sky = (a.small * a.smallH + a.big * a.bigH) * smoothstep(-0.06, 0.3, sun.y) * 0.9; // 하늘에서 오는 빛의 어림
      behind = base * (sunlight(a, high, sun) * max(dot(n, sun), 0.0) + sky) / PI;
    } else if (dot(d, sun) > cos(radians(0.42))) {
      behind = vec3f(60.0); // 해의 둥근 면. 보기 좋게 실제보다 조금 크다
    }
    color = m.light + behind * m.left;
  } else if (dot(d, sun) > cos(radians(0.42))) { color = vec3f(60.0); }

  let grain = (fract(52.9829189 * fract(dot(floor(at.xy), vec2f(0.06711056, 0.00583715)))) - 0.5) / 255.0; // 띠가 지지 않게
  return vec4f(pow(1.0 - exp(-color * u.exposure), vec3f(1.0 / 2.2)) + grain, 1.0);
}
