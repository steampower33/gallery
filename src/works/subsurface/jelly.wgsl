struct U {
  size: vec2f, jitter: vec2f,
  eye: vec3f, wide: f32,
  right: vec3f, tan: f32,
  up: vec3f, method: f32,       // 0 겉에서만 1 둘러 감기 2 화면에서 번지기 3 번지기와 두께 4 안을 헤매기
  forward: vec3f, view: f32,
  sun: vec3f, radius: f32,      // 빛이 퍼지는 거리에 곱하는 값
  color: vec3f, wrap: f32,      // 넉넉히 튕기고 나온 빛의 비율
  path: vec3f, edge: f32,       // 부딪히기까지의 평균 거리 (빨강, 초록, 파랑)
  axis: vec2f, count: f32, seed: f32,
}
@group(0) @binding(0) var<uniform> u: U;

// ---- 젤리 곰 ----
fn smin(a: f32, b: f32, k: f32) -> f32 { let h = max(k - abs(a - b), 0.0) / k; return min(a, b) - h * h * k * 0.25; }
fn egg(p: vec3f, r: vec3f) -> f32 { let k = length(p / r); return k * (k - 1.0) / length(p / (r * r)); }
fn limb(p: vec3f, a: vec3f, b: vec3f, r: f32) -> f32 {
  let v = b - a;
  return length(p - a - v * clamp(dot(p - a, v) / dot(v, v), 0.0, 1.0)) - r;
}
fn bear(p: vec3f) -> f32 {
  let near = length(p - vec3f(0.0, 1.05, 0.1)) - 1.35;
  if (near > 0.4) { return near; }
  let q = vec3f(abs(p.x), p.y, p.z);
  var d = egg(p - vec3f(0.0, 0.72, 0.0), vec3f(0.55, 0.66, 0.43));
  d = smin(d, egg(p - vec3f(0.0, 1.55, 0.04), vec3f(0.43, 0.4, 0.38)), 0.12);
  d = smin(d, egg(p - vec3f(0.0, 1.45, 0.38), vec3f(0.19, 0.15, 0.13)), 0.07);
  d = smin(d, egg(q - vec3f(0.34, 1.9, 0.0), vec3f(0.17, 0.17, 0.075)), 0.06);
  d = smin(d, limb(q, vec3f(0.46, 1.02, 0.12), vec3f(0.38, 0.86, 0.5), 0.14), 0.07);
  d = smin(d, limb(q, vec3f(0.32, 0.27, 0.1), vec3f(0.36, 0.23, 0.56), 0.2), 0.07);
  d = max(d, -(length(q - vec3f(0.16, 1.63, 0.42)) - 0.055)); // 눈은 움푹한 자국
  return d;
}
fn normalAt(p: vec3f) -> vec3f {
  let e = vec2f(0.004, -0.004);
  return normalize(e.xyy * bear(p + e.xyy) + e.yyx * bear(p + e.yyx) + e.yxy * bear(p + e.yxy) + e.xxx * bear(p + e.xxx));
}
fn shadow(p: vec3f, l: vec3f) -> f32 {
  var t = 0.02;
  var s = 1.0;
  for (var i = 0; i < 40; i++) {
    let d = bear(p + l * t);
    s = min(s, 10.0 * d / t);
    if (s < 0.005 || t > 4.0) { break; }
    t += clamp(d, 0.02, 0.4);
  }
  return clamp(s, 0.0, 1.0);
}
/** 겉에서 안으로 쏘아 반대편으로 나갈 때까지의 거리. */
fn through(p: vec3f, l: vec3f) -> f32 {
  var t = 0.03;
  for (var i = 0; i < 32; i++) {
    let d = -bear(p + l * t);
    if (d < 0.002 && t > 0.04) { break; }
    t += max(d * 0.9, 0.012);
  }
  return t;
}
const SUN = vec3f(3.3, 3.1, 2.8);
fn skyLight(n: vec3f) -> vec3f { return mix(vec3f(0.22, 0.2, 0.2), vec3f(0.42, 0.48, 0.58), n.y * 0.5 + 0.5); }
/** 겉의 한 점에 드는 빛. */
fn arriving(p: vec3f, n: vec3f) -> vec3f { return SUN * max(dot(n, u.sun), 0.0) * shadow(p + n * 0.01, u.sun) + skyLight(n); }

fn rayAt(pos: vec2f) -> vec3f {
  let q = ((pos + u.jitter) / u.size * 2.0 - 1.0) * vec2f(u.wide, -1.0) * u.tan;
  return normalize(u.forward + u.right * q.x + u.up * q.y);
}
/** 곰까지의 거리. 바닥이면 음수, 아무것도 없으면 0. */
fn hit(d: vec3f) -> f32 {
  var t = 0.0;
  let floor = select(1e9, -u.eye.y / d.y, d.y < 0.0);
  let b = dot(u.eye - vec3f(0.0, 1.05, 0.1), d);
  let c = dot(u.eye - vec3f(0.0, 1.05, 0.1), u.eye - vec3f(0.0, 1.05, 0.1)) - 2.0;
  if (b * b > c) {
    t = max(-b - sqrt(b * b - c), 0.0);
    for (var i = 0; i < 90; i++) {
      let s = bear(u.eye + d * t);
      if (s < 0.0008) { return t; }
      t += s * 0.95;
      if (t > floor || t > 14.0) { break; }
    }
  }
  return select(0.0, -floor, floor < 30.0);
}

// 1. 겉에 드는 빛과 거리
@fragment fn light(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let d = rayAt(pos.xy);
  let t = hit(d);
  if (t <= 0.0) { return vec4f(0.0, 0.0, 0.0, t); }
  let p = u.eye + d * t;
  return vec4f(arriving(p, normalAt(p)), t);
}

// 얼마나 멀리 퍼지는가. 반사율이 높을수록 여러 번 튕겨 멀리 간다
fn spread() -> vec3f {
  let a = u.color;
  let b = abs(a - 0.8);
  return max(u.path * u.radius / (1.85 - a + 7.0 * b * b * b), vec3f(1e-4));
}

// 2. 번지기. 가로로 한 번, 세로로 한 번
@fragment fn blur(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let here = textureLoad(t0, vec2i(pos.xy), 0);
  if (here.a <= 0.0) { return here; }
  let d = spread();
  let far = max(d.x, max(d.y, d.z)) * 6.0;          // 여기까지만 본다
  let pixels = far / (here.a * u.tan * 2.0) * u.size.y; // 멀리 있는 곰은 좁게
  var sum = vec3f(0.0);
  var total = vec3f(0.0);
  for (var i = -14; i <= 14; i++) {
    let s = f32(i) / 14.0;
    let x = s * abs(s);                              // 가운데를 촘촘히
    let r = abs(x) * far;
    var w = (exp(-r / d) + exp(-r / (3.0 * d)) / 3.0) * (abs(s) + 0.04);
    let q = textureLoad(t0, clamp(vec2i(floor(pos.xy + u.axis * x * pixels)), vec2i(0), vec2i(u.size) - 1), 0);
    if (q.a <= 0.0) { continue; }                    // 바닥의 빛은 젤리로 들어오지 않는다
    if (u.edge > 0.5) { w *= exp(-abs(q.a - here.a) * abs(q.a - here.a) / (far * far * 0.12 + 1e-6)); } // 화면에서는 옆이어도 앞뒤로 멀면 덜 섞는다
    sum += q.rgb * w;
    total += w;
  }
  return vec4f(sum / max(total, vec3f(1e-5)), here.a);
}

// ---- 정답: 안을 헤매기 ----
var<private> seed: u32;
fn random() -> f32 {
  seed = seed * 747796405u + 2891336453u;
  var v = ((seed >> ((seed >> 28u) + 4u)) ^ seed) * 277803737u;
  v = (v >> 22u) ^ v;
  return f32(v >> 8u) / 16777216.0;
}
fn anywhere() -> vec3f { let z = random() * 2.0 - 1.0; let a = random() * 6.2831853; let r = sqrt(1.0 - z * z); return vec3f(r * cos(a), r * sin(a), z); }

@fragment fn walk(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let d = rayAt(pos.xy);
  let first = textureLoad(t0, vec2i(pos.xy), 0);
  if (first.a <= 0.0) { return first; }
  seed = u32(pos.x) * 1973u + u32(pos.y) * 926377u + u32(u.seed) * 26699u;
  _ = random(); _ = random();
  let c = u32(random() * 3.0);                       // 빛깔마다 가는 거리가 달라서 한 번에 하나만 좇는다
  let step = max(u.path[c] * u.radius, 1e-4);
  // 원하는 반사율이 나오도록, 한 번 부딪힐 때 살아남을 확률을 거꾸로 구한다
  let a = u.color[c];
  let k = 1.139 + 1.17 * a;
  let s = (k - sqrt(max(k * k - 0.556 * (1.0 - a), 0.0))) / 0.278;
  let live = 1.0 - s * s;
  let start = u.eye + d * first.a;
  var p = start - normalAt(start) * 0.003;
  var v = normalize(-normalAt(start) + anywhere() * 0.999);
  for (var i = 0; i < 160; i++) {
    var left = -log(1.0 - random()) * step;
    // 겉에 닿기 전까지는 마음껏 간다
    for (var j = 0; j < 24; j++) {
      let room = -bear(p);
      if (room < 0.0015) {
        let n = normalAt(p);
        if (dot(n, v) > 0.0) { // 밖으로 나왔다. 그 자리에 드는 빛이 이 픽셀의 빛이다
          var out = vec3f(0.0);
          out[c] = 3.0 * arriving(p, n)[c];
          return vec4f(out, first.a);
        }
        p -= n * 0.003;
        continue;
      }
      let go = min(left, max(room * 0.9, 0.0015));
      p += v * go;
      left -= go;
      if (left <= 0.0) { break; }
    }
    if (random() > live) { break; }                  // 먹혔다
    v = anywhere();
  }
  return vec4f(0.0, 0.0, 0.0, first.a);
}

// ---- 마무리: 색, 두께, 반짝임, 바닥 ----
fn room(d: vec3f) -> vec3f { // 둘레. 반짝임에 비친다
  let up = d.y * 0.5 + 0.5;
  var c = mix(vec3f(0.18, 0.14, 0.16), vec3f(0.5, 0.56, 0.68), smoothstep(0.35, 1.0, up));
  let w = abs(vec2f(d.x + 0.45 * d.y, d.z - 0.2) - vec2f(-0.35, 0.55));
  c += vec3f(2.4) * smoothstep(0.24, 0.2, max(w.x, w.y)) * step(0.0, d.y);
  return c + vec3f(16.0, 14.0, 11.0) * smoothstep(0.992, 0.998, dot(d, u.sun));
}
@fragment fn finish(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let d = rayAt(pos.xy);
  let l = textureLoad(t0, vec2i(pos.xy), 0);
  if (l.a > 0.0) {
    let p = u.eye + d * l.a;
    let n = normalAt(p);
    var c = l.rgb * u.color;
    if (u.method > 3.5) { c = l.rgb; }               // 헤맨 빛에는 색이 이미 들었다
    else if (u.method > 0.5 && u.method < 1.5) {     // 둘러 감기
      let w = vec3f(u.wrap) * clamp(spread() / spread().x, vec3f(0.15), vec3f(1.0));
      let wrapped = max((dot(n, u.sun) + w) / (1.0 + w), vec3f(0.0));
      let shade = shadow(p + n * 0.05, u.sun);
      c = u.color * (SUN * wrapped * mix(shade, 1.0, 0.25) + skyLight(n));
    }
    if ((u.method > 2.5 && u.method < 3.5) || u.view > 1.5) { // 뒤에서 뚫고 온 빛
      let far = through(p - n * 0.01, u.sun);
      let kept = exp(-far / (3.0 * spread()));
      let q = p + u.sun * far;
      let behind = max(dot(normalAt(q), u.sun), 0.0);
      let facing = clamp(0.35 - dot(n, u.sun), 0.0, 1.0); // 해를 등진 쪽에만 보탠다
      c += u.color * SUN * kept * behind * facing * 0.6;
      if (u.view > 1.5) { return vec4f(vec3f(1.0, 0.85, 0.6) * exp(-far * 1.6), 1.0); }
    }
    if (u.view > 0.5) { return vec4f(textureLoad(t0, vec2i(pos.xy), 0).rgb * 0.28, 1.0); }
    let r = reflect(d, n);
    let f = 0.03 + 0.97 * pow(1.0 - max(dot(n, -d), 0.0), 5.0);
    return vec4f(c * (1.0 - f) + room(r) * f * mix(0.45, 1.0, shadow(p + n * 0.02, r)), 1.0);
  }
  var c = mix(vec3f(0.33, 0.3, 0.34), vec3f(0.56, 0.6, 0.68), smoothstep(-0.05, 0.5, d.y));
  if (l.a < 0.0) {
    let p = u.eye - d * l.a;
    var s = vec3f(shadow(p + vec3f(0.0, 0.01, 0.0), u.sun));
    if (u.method > 2.5 && s.x < 0.99) {              // 젤리의 그림자에는 물든 빛이 샌다
      var t = 0.0;
      for (var i = 0; i < 28; i++) { t += step(bear(p + u.sun * (f32(i) + 0.5) * 0.11), 0.0) * 0.11; }
      s = max(s, exp(-t / (3.0 * spread())) * u.color * step(0.05, t));
    }
    let o = clamp(bear(p + vec3f(0.0, 0.18, 0.0)) / 0.18, 0.0, 1.0);
    let floor = vec3f(0.62, 0.6, 0.62) * (SUN * 0.62 * s * u.sun.y + 0.42 * mix(0.45, 1.0, o));
    c = mix(c, floor, exp(-0.02 * l.a * l.a * 0.35));
  }
  if (u.view > 0.5) { c = vec3f(0.02); }
  return vec4f(c, 1.0);
}
@fragment fn average(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let p = vec2i(pos.xy);
  return mix(textureLoad(t1, p, 0), min(textureLoad(t0, p, 0), vec4f(30.0)), 1.0 / u.count);
}
@fragment fn show(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let c = textureSampleLevel(t0, smp, pos.xy / u.size, 0.0).rgb;
  let x = c * 0.75;
  let m = clamp(x * (2.51 * x + 0.03) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0.0), vec3f(1.0));
  return vec4f(pow(m, vec3f(1.0 / 2.2)), 1.0);
}
