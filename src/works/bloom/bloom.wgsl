// 블룸. 밝은 빛이 렌즈와 눈에서 번지는 것을, 그림을 여러 크기로 줄였다 키우며 흉내 낸다.

struct U {
  res: vec2f,       // 화면의 크기
  texel: vec2f,     // 읽는 그림의 픽셀 하나 (0 ~ 1 좌표)
  size: vec2f,      // 그리는 그림의 크기
  dir: vec2f,       // 한 방향 흐리기의 방향
  time: f32,
  threshold: f32,   // 이보다 밝은 것만 번지게 한다. 0 이면 모두
  knee: f32,        // 문턱을 부드럽게 넘는 폭
  intensity: f32,   // 번진 빛의 세기
  radius: f32,      // 키울 때 퍼뜨리는 정도
  exposure: f32,
  ldr: f32,         // 1 이면 번지게 하기 전에 색을 1 에서 자른다
  first: f32,       // 1 이면 첫 줄이기 (반짝이는 점을 누른다)
  view: f32,        // 0 결과, 1 번질 빛, 2 번진 빛만
  mixing: f32,      // 0 더하기, 1 섞기
  sigma: f32,
  levels: f32,
}
@group(0) @binding(0) var<uniform> u: U;

fn luma(c: vec3f) -> f32 { return dot(c, vec3f(0.2126, 0.7152, 0.0722)); }
fn segment(p: vec2f, a: vec2f, b: vec2f) -> f32 {
  let h = clamp(dot(p - a, b - a) / dot(b - a, b - a), 0.0, 1.0);
  return length(p - a - (b - a) * h);
}
fn hash(n: f32) -> f32 { return fract(sin(n * 91.345) * 47453.545); }

// ---- 1. 밤의 장면. 빛나는 것의 값이 1 을 훌쩍 넘는다.
@fragment fn scene(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let unit = min(u.size.x, u.size.y);
  let p = (pos.xy - u.size * 0.5) / unit;       // 짧은 변이 -0.5 ~ 0.5, 아래가 +
  let soft = 1.2 / unit;
  // 벽돌 벽과 바닥
  var wall = vec3f(0.035, 0.03, 0.045);
  let row = floor(p.y * 22.0);
  let b = fract(vec2f(p.x * 9.0 + 0.5 * (abs(row) % 2.0), p.y * 22.0));
  wall *= select(1.0, 0.55, b.x < 0.05 || b.y < 0.1);
  if (p.y > 0.3) { wall = vec3f(0.02, 0.022, 0.03); }
  var light = vec3f(0.0);
  var glow = vec3f(0.0);

  // 네온 고리
  let ringD = abs(length(p - vec2f(-0.2, -0.12)) - 0.14);
  glow += vec3f(9.0, 0.8, 2.6) * smoothstep(0.007 + soft, 0.007, ringD);
  light += vec3f(1.0, 0.1, 0.3) * 0.012 / (ringD * ringD + 0.02);
  // 네온 번개
  let d = min(segment(p, vec2f(0.25, -0.3), vec2f(0.14, -0.1)), min(segment(p, vec2f(0.14, -0.1), vec2f(0.26, -0.13)), segment(p, vec2f(0.26, -0.13), vec2f(0.15, 0.08))));
  glow += vec3f(0.6, 3.5, 9.0) * smoothstep(0.007 + soft, 0.007, d);
  light += vec3f(0.08, 0.4, 1.0) * 0.012 / (d * d + 0.02);
  // 하얀 간판: 밝기는 1 남짓. 빛나는 것이 아니라 밝게 칠한 것이다.
  let sign = max(abs(p.x - 0.02) - 0.13, abs(p.y - 0.2) - 0.035);
  wall = mix(wall, vec3f(0.85), smoothstep(soft, 0.0, sign));
  // 전구 줄
  for (var i = 0; i < 7; i++) {
    let x = -0.42 + f32(i) * 0.14;
    let at = vec2f(x, -0.41 + 0.05 * cos(x * 7.5));
    let on = 0.75 + 0.25 * sin(u.time * 1.3 + f32(i) * 2.0);
    glow += vec3f(14.0, 7.0, 2.2) * on * smoothstep(0.011 + soft, 0.011, length(p - at));
    light += vec3f(1.0, 0.5, 0.15) * 0.0016 / (dot(p - at, p - at) + 0.004);
  }
  // 용접 불꽃 같은 아주 작고 아주 밝은 점. 프레임마다 켜졌다 꺼진다.
  let q = floor(pos.xy / max(1.0, unit / 500.0));
  for (var i = 0; i < 5; i++) {
    let life = floor(u.time * 9.0 + f32(i) * 0.37);
    let spot = vec2f(0.3 + 0.1 * (hash(life + f32(i) * 7.0) - 0.5), 0.24 + 0.1 * (hash(life * 1.7 + f32(i)) - 0.5));
    let target_ = floor((spot * unit + u.size * 0.5) / max(1.0, unit / 500.0));
    if (all(q == target_)) { glow += vec3f(700.0, 520.0, 300.0); }
  }
  // 바닥에 비친 빛
  if (p.y > 0.3) { light *= 1.4; }
  return vec4f(wall * (0.25 + 5.0 * light) + glow, 1.0);
}

// ---- 2. 번지게 할 빛을 고른다.
@fragment fn bright(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  var c = textureSampleLevel(t0, smp, pos.xy / u.size, 0.0).rgb;
  if (u.ldr > 0.5) { c = min(c, vec3f(1.0)); }
  if (u.threshold <= 0.0) { return vec4f(c, 1.0); }
  let v = max(c.r, max(c.g, c.b));
  // 문턱 근처에서는 천천히, 넘어서면 넘은 만큼.
  let k = u.threshold * u.knee + 1e-4;
  let s = clamp(v - u.threshold + k, 0.0, 2.0 * k);
  let keep = max(s * s / (4.0 * k), v - u.threshold) / max(v, 1e-4);
  return vec4f(c * keep, 1.0);
}

// ---- 3. 반으로 줄이기. 이웃 열세 곳을 읽어, 겹치는 네모 다섯의 평균을 낸다.
fn tap(uv: vec2f, x: f32, y: f32) -> vec3f { return textureSampleLevel(t0, smp, uv + vec2f(x, y) * u.texel, 0.0).rgb; }
fn box4(a: vec3f, b: vec3f, c: vec3f, d: vec3f) -> vec4f {
  let m = (a + b + c + d) * 0.25;
  // 아주 밝은 네모일수록 무게를 줄여서, 점 하나가 온 화면을 번쩍이게 하지 않는다.
  let w = select(1.0, 1.0 / (1.0 + luma(m)), u.first > 0.5);
  return vec4f(m * w, w);
}
@fragment fn down(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let uv = pos.xy / u.size;
  let a = tap(uv, -2.0, -2.0); let b = tap(uv, 0.0, -2.0); let c = tap(uv, 2.0, -2.0);
  let d = tap(uv, -1.0, -1.0); let e = tap(uv, 1.0, -1.0);
  let f = tap(uv, -2.0, 0.0);  let g = tap(uv, 0.0, 0.0);  let h = tap(uv, 2.0, 0.0);
  let i = tap(uv, -1.0, 1.0);  let j = tap(uv, 1.0, 1.0);
  let k = tap(uv, -2.0, 2.0);  let l = tap(uv, 0.0, 2.0);  let m = tap(uv, 2.0, 2.0);
  let sum = box4(d, e, i, j) * 0.5
    + (box4(a, b, f, g) + box4(b, c, g, h) + box4(f, g, k, l) + box4(g, h, l, m)) * 0.125;
  return vec4f(sum.rgb / max(sum.w, 1e-5), 1.0);
}

// ---- 4. 두 배로 키우기. 이웃 아홉 곳을 1 2 1 / 2 4 2 / 1 2 1 의 무게로 읽어, 한 단계 큰 그림에 보탠다.
@fragment fn up(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let uv = pos.xy / u.size;
  let r = u.radius;
  var sum = tap(uv, 0.0, 0.0) * 4.0;
  sum += (tap(uv, -r, 0.0) + tap(uv, r, 0.0) + tap(uv, 0.0, -r) + tap(uv, 0.0, r)) * 2.0;
  sum += tap(uv, -r, -r) + tap(uv, r, -r) + tap(uv, -r, r) + tap(uv, r, r);
  return vec4f(sum / 16.0, 1.0);
}

// ---- 견주려고 둔 것: 한 방향 가우시안 흐리기. 가로와 세로로 한 번씩 건다.
@fragment fn gauss(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let uv = pos.xy / u.size;
  let n = i32(ceil(u.sigma * 3.0));
  var sum = vec3f(0.0);
  var total = 0.0;
  for (var i = -n; i <= n; i++) {
    let w = exp(-f32(i * i) / (2.0 * u.sigma * u.sigma));
    sum += w * textureSampleLevel(t0, smp, uv + u.dir * f32(i) * u.texel, 0.0).rgb;
    total += w;
  }
  return vec4f(sum / total, 1.0);
}

// ---- 5. 합치고, 톤 매핑하고, 화면에 내보낸다.
fn aces(x: vec3f) -> vec3f {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0.0), vec3f(1.0));
}
@fragment fn show(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let uv = pos.xy / u.res;
  var base = textureSampleLevel(t0, smp, uv, 0.0).rgb;
  if (u.ldr > 0.5) { base = min(base, vec3f(1.0)); }
  let spread = textureSampleLevel(t1, smp, uv, 0.0).rgb / max(u.levels, 1.0);
  var color = base + spread * u.intensity;
  if (u.mixing > 0.5) { color = mix(base, spread, u.intensity); }
  if (u.view > 1.5) { color = spread * max(u.intensity, 0.5); }
  else if (u.view > 0.5) { color = textureSampleLevel(t2, smp, uv, 0.0).rgb; }
  return vec4f(pow(aces(color * u.exposure), vec3f(1.0 / 2.2)), 1.0);
}
