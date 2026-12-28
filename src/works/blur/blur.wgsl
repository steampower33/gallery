// 흐리기 여러 가지. 이웃을 모두 읽는 것부터, 가로세로로 나누고, 덜 읽고, 작게 줄여서 하는 것까지.

struct U {
  size: vec2f,     // 그리는 그림의 크기
  texel: vec2f,    // 읽는 그림의 픽셀 하나 (0 ~ 1 좌표)
  dir: vec2f,      // 한 방향으로 흐릴 때의 방향
  sigma: f32,      // 가우시안의 넓이 (표준편차, 픽셀)
  radius: f32,     // 상자의 반지름 (픽셀)
  scene: f32,      // 0 풍경, 1 점, 2 색 띠, 3 잡음 낀 풍경
  keep: f32,       // 양방향 필터: 색이 이만큼 다르면 남으로 친다
  gamma: f32,      // 1 이면 화면에 맞춘 값(감마)에서 흐린다
  time: f32,
  res: vec2f,      // 화면의 크기
  pad: vec2f,
}
@group(0) @binding(0) var<uniform> u: U;

fn at(p: vec2f) -> vec3f { return textureSampleLevel(t0, smp, p * u.texel, 0.0).rgb; }
fn bell(d2: f32) -> f32 { return exp(-d2 / (2.0 * u.sigma * u.sigma)); }
fn hash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }

// ---- 이웃을 모두 읽기. 가로세로 (2r + 1) 칸이면 그 제곱만큼 읽는다.
@fragment fn box2d(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let r = i32(u.radius);
  var sum = vec3f(0.0);
  for (var y = -r; y <= r; y++) {
    for (var x = -r; x <= r; x++) { sum += at(pos.xy + vec2f(f32(x), f32(y))); }
  }
  return vec4f(sum / f32((2 * r + 1) * (2 * r + 1)), 1.0);
}
@fragment fn gauss2d(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let r = i32(ceil(3.0 * u.sigma));
  var sum = vec3f(0.0);
  var total = 0.0;
  for (var y = -r; y <= r; y++) {
    for (var x = -r; x <= r; x++) {
      let w = bell(f32(x * x + y * y));
      sum += w * at(pos.xy + vec2f(f32(x), f32(y)));
      total += w;
    }
  }
  return vec4f(sum / total, 1.0);
}

// ---- 한 방향으로만 흐리기. 가로로 한 번, 그 결과를 세로로 한 번 부른다.
@fragment fn box1d(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let r = i32(u.radius);
  var sum = vec3f(0.0);
  for (var i = -r; i <= r; i++) { sum += at(pos.xy + u.dir * f32(i)); }
  return vec4f(sum / f32(2 * r + 1), 1.0);
}
@fragment fn gauss1d(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let r = i32(ceil(3.0 * u.sigma));
  var sum = vec3f(0.0);
  var total = 0.0;
  for (var i = -r; i <= r; i++) {
    let w = bell(f32(i * i));
    sum += w * at(pos.xy + u.dir * f32(i));
    total += w;
  }
  return vec4f(sum / total, 1.0);
}

// ---- 두 픽셀을 한 번에 읽기. 두 픽셀 사이의 알맞은 자리를 읽으면 표본기가 무게대로 섞어서 준다.
@fragment fn pairs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let r = i32(ceil(3.0 * u.sigma));
  var sum = at(pos.xy);
  var total = 1.0;
  for (var i = 1; i <= r; i += 2) {
    let a = bell(f32(i * i));
    let b = bell(f32((i + 1) * (i + 1)));
    let w = a + b;
    let o = u.dir * (f32(i) + b / w);
    sum += w * (at(pos.xy + o) + at(pos.xy - o));
    total += 2.0 * w;
  }
  return vec4f(sum / total, 1.0);
}

// ---- 줄였다 키우기. 반으로 줄이며 다섯 곳, 두 배로 키우며 여덟 곳을 읽는다.
@fragment fn shrink(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let uv = pos.xy / u.size;
  let t = u.texel;
  var sum = textureSampleLevel(t0, smp, uv, 0.0).rgb * 4.0;
  sum += textureSampleLevel(t0, smp, uv + vec2f(-t.x, -t.y), 0.0).rgb + textureSampleLevel(t0, smp, uv + vec2f(t.x, -t.y), 0.0).rgb;
  sum += textureSampleLevel(t0, smp, uv + vec2f(-t.x, t.y), 0.0).rgb + textureSampleLevel(t0, smp, uv + vec2f(t.x, t.y), 0.0).rgb;
  return vec4f(sum / 8.0, 1.0);
}
@fragment fn grow(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let uv = pos.xy / u.size;
  let t = u.texel * 0.5;
  var sum = vec3f(0.0);
  for (var i = 0; i < 4; i++) {
    let far = array<vec2f, 4>(vec2f(-2.0, 0.0), vec2f(2.0, 0.0), vec2f(0.0, -2.0), vec2f(0.0, 2.0))[i];
    let near = array<vec2f, 4>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0), vec2f(1.0, 1.0))[i];
    sum += textureSampleLevel(t0, smp, uv + far * t, 0.0).rgb + textureSampleLevel(t0, smp, uv + near * t, 0.0).rgb * 2.0;
  }
  return vec4f(sum / 12.0, 1.0);
}

// ---- 양방향 필터: 가까울수록, 그리고 색이 비슷할수록 무겁게. 모서리를 넘어 섞이지 않는다.
@fragment fn bilateral(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let r = i32(ceil(2.5 * u.sigma));
  let own = at(pos.xy);
  var sum = vec3f(0.0);
  var total = 0.0;
  for (var y = -r; y <= r; y++) {
    for (var x = -r; x <= r; x++) {
      let c = at(pos.xy + vec2f(f32(x), f32(y)));
      let d = sqrt(max(c, vec3f(0.0))) - sqrt(max(own, vec3f(0.0)));
      let w = bell(f32(x * x + y * y)) * exp(-dot(d, d) / (2.0 * u.keep * u.keep));
      sum += w * c;
      total += w;
    }
  }
  return vec4f(sum / total, 1.0);
}

// ---- 흐릴 그림.
fn landscape(p: vec2f) -> vec3f {
  var c = mix(vec3f(0.95, 0.42, 0.18), vec3f(0.1, 0.16, 0.42), clamp(0.55 - p.y * 1.3, 0.0, 1.0)); // 노을
  c = mix(c, vec3f(1.0, 0.85, 0.5), step(length(p - vec2f(0.2, -0.02)), 0.09)); // 해
  if (p.y > 0.1 + 0.07 * sin(p.x * 7.0) + 0.03 * sin(p.x * 17.0)) { c = vec3f(0.12, 0.1, 0.22); }
  if (p.y > 0.24 + 0.03 * sin(p.x * 11.0 + 2.0)) { c = vec3f(0.03, 0.06, 0.07); }
  // 집과 창문
  let q = p - vec2f(-0.22, 0.13);
  if (abs(q.x) < 0.13 && abs(q.y) < 0.13) {
    c = vec3f(0.5, 0.16, 0.12);
    let w = abs(fract(q / 0.087 + 0.5) - 0.5);
    if (max(w.x, w.y) < 0.3) { c = vec3f(1.0, 0.8, 0.35); }
  }
  if (q.y < -0.13 && q.y > -0.24 && abs(q.x) < (q.y + 0.24) * 1.45) { c = vec3f(0.2, 0.05, 0.06); }
  // 전깃줄
  if (abs(p.y + 0.27 - 0.12 * p.x * p.x) < 0.003 || abs(p.y + 0.31 - 0.1 * p.x * p.x) < 0.003) { c = vec3f(0.01); }
  return c;
}
@fragment fn scene(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let p = (pos.xy - u.size * 0.5) / min(u.size.x, u.size.y);
  var c = vec3f(0.0);
  if (u.scene == 1.0) {
    let centre = floor(u.size * vec2f(0.5, 0.42));
    c = vec3f(select(0.0, 1000.0, all(floor(pos.xy) == centre)));
  } else if (u.scene == 2.0) {
    let k = i32(floor((p.x + 2.0) * 7.0)) % 2;
    if (p.y < 0.0) { c = select(vec3f(0.0, 0.8, 0.05), vec3f(0.9, 0.02, 0.02), k == 0); }
    else { c = select(vec3f(0.0), vec3f(1.0), k == 0); }
  } else {
    c = landscape(p);
    if (u.scene == 3.0) { c = max(c + (hash(pos.xy) + hash(pos.yx + 7.0) - 1.0) * 0.22 * (0.15 + c), vec3f(0.0)); }
  }
  if (u.gamma > 0.5) { c = pow(c, vec3f(1.0 / 2.2)); }
  return vec4f(c, 1.0);
}

// ---- 내보내기. 점을 흐린 그림이면 가장 밝은 값을 1 로 맞추고, 가운데를 가로지른 단면을 아래에 그린다.
@fragment fn show(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let q = pos.xy / u.res;
  var c = textureLoad(t0, vec2i(q * u.size), 0).rgb;
  if (u.scene == 1.0) {
    let centre = vec2i(floor(u.size * vec2f(0.5, 0.42)));
    let peak = max(textureLoad(t0, centre, 0).r, 1e-6);
    c = vec3f(c.r / peak) * vec3f(1.0, 0.85, 0.55);
    let base = 0.95;
    let tall = 0.2;
    let v = textureLoad(t0, vec2i(i32(q.x * u.size.x), centre.y), 0).r / peak;
    if (q.y > base - tall - 0.02) {
      c = vec3f(0.006, 0.008, 0.016);
      if (q.y < base && q.y > base - v * tall) { c = vec3f(0.13, 0.32, 1.0); }
      if (abs(q.y - base) * u.res.y < 1.0) { c = vec3f(0.2); }
    }
  }
  if (u.gamma > 0.5) { return vec4f(c, 1.0); }
  return vec4f(pow(clamp(c, vec3f(0.0), vec3f(1.0)), vec3f(1.0 / 2.2)), 1.0);
}
