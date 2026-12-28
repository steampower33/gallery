// 노이즈 네 가지와, 그것을 겹치고 비틀어 만드는 무늬.

struct U {
  res: vec2f,
  time: f32,
  kind: f32,       // 0 하얀 잡음, 1 값, 2 펄린, 3 심플렉스, 4 워리
  scale: f32,      // 화면 짧은 변에 들어가는 칸의 수
  octaves: f32,    // 겹치는 횟수
  gain: f32,       // 한 겹마다 세기를 줄이는 비율
  lacunarity: f32, // 한 겹마다 촘촘해지는 배수
  fold: f32,       // 0 그대로, 1 접어서 능선
  warp: f32,       // 자리를 비트는 세기
  look: f32,       // 0 밝기, 1 땅의 높이, 2 대리석, 3 구름, 4 돌담
  grid: f32,       // 1 이면 격자와 기울기 화살표
  smoothing: f32,  // 0 곧게, 1 3차, 2 5차
  dpr: f32,
  offset: vec2f,
}
@group(0) @binding(0) var<uniform> u: U;

// ---- 자리마다 늘 같은 값이 나오는 마구잡이 수.
fn hash(p: vec2f) -> f32 {
  var q = fract(vec3f(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
fn hash2(p: vec2f) -> vec2f { return vec2f(hash(p), hash(p + vec2f(57.3, 113.7))); }
fn direction(p: vec2f) -> vec2f {
  let a = 6.2831853 * hash(p) + u.time;
  return vec2f(cos(a), sin(a));
}

fn ease(t: vec2f) -> vec2f {
  if (u.smoothing < 0.5) { return t; }
  if (u.smoothing < 1.5) { return t * t * (3.0 - 2.0 * t); }
  return t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
}

// ---- 값 노이즈: 격자점마다 마구잡이 값을 두고 그 사이를 잇는다.
fn valueNoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = ease(p - i);
  let a = hash(i);
  let b = hash(i + vec2f(1.0, 0.0));
  let c = hash(i + vec2f(0.0, 1.0));
  let d = hash(i + vec2f(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y) * 2.0 - 1.0;
}

// ---- 펄린 노이즈: 격자점마다 마구잡이 방향을 두고, 그 방향으로 얼마나 갔는지를 잇는다.
fn perlin(p: vec2f) -> f32 {
  let i = floor(p);
  let f = p - i;
  let a = dot(direction(i), f);
  let b = dot(direction(i + vec2f(1.0, 0.0)), f - vec2f(1.0, 0.0));
  let c = dot(direction(i + vec2f(0.0, 1.0)), f - vec2f(0.0, 1.0));
  let d = dot(direction(i + vec2f(1.0, 1.0)), f - vec2f(1.0, 1.0));
  let e = ease(f);
  return mix(mix(a, b, e.x), mix(c, d, e.x), e.y) * 1.414;
}

// ---- 심플렉스 노이즈: 네모 대신 정삼각형으로 나눈다. 꼭짓점 셋만 보면 된다.
fn simplex(p: vec2f) -> f32 {
  let skew = 0.36602540;   // (sqrt(3) - 1) / 2
  let unskew = 0.21132487; // (3 - sqrt(3)) / 6
  let i = floor(p + (p.x + p.y) * skew);
  let a = p - i + (i.x + i.y) * unskew;
  let step1 = select(vec2f(0.0, 1.0), vec2f(1.0, 0.0), a.x > a.y);
  let b = a - step1 + unskew;
  let c = a - 1.0 + 2.0 * unskew;
  // 꼭짓점마다의 몫은 멀어지면 0 이 된다. 사이를 잇는 계산이 따로 없다.
  let w = max(vec3f(0.5) - vec3f(dot(a, a), dot(b, b), dot(c, c)), vec3f(0.0));
  let g = vec3f(dot(direction(i), a), dot(direction(i + step1), b), dot(direction(i + 1.0), c));
  return dot(w * w * w * w, g) * 99.0;
}

// ---- 워리 노이즈: 흩어 놓은 점들 가운데 가장 가까운 것과 둘째로 가까운 것까지의 거리.
fn worley(p: vec2f) -> vec2f {
  let i = floor(p);
  var best = vec2f(9.0);
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      let cell = i + vec2f(f32(x), f32(y));
      let at = cell + 0.5 + 0.45 * sin(u.time + 6.2831853 * hash2(cell));
      let d = distance(p, at);
      if (d < best.x) { best = vec2f(d, best.x); } else if (d < best.y) { best.y = d; }
    }
  }
  return best;
}

fn noise(p: vec2f) -> f32 {
  if (u.kind < 0.5) { return hash(floor(p * 24.0)) * 2.0 - 1.0; }
  if (u.kind < 1.5) { return valueNoise(p); }
  if (u.kind < 2.5) { return perlin(p); }
  if (u.kind < 3.5) { return simplex(p); }
  return worley(p).x * 1.7 - 1.0;
}

// ---- 겹치기: 점점 촘촘하고 점점 약하게 더한다.
fn layered(p: vec2f) -> f32 {
  var sum = 0.0;
  var total = 0.0;
  var size = 1.0;
  var q = p;
  for (var i = 0; i < i32(u.octaves); i++) {
    var n = noise(q);
    if (u.fold > 0.5) { n = 1.0 - 2.0 * abs(n); } // 0 을 지나는 곳이 뾰족한 능선이 된다
    sum += n * size;
    total += size;
    size *= u.gain;
    q = mat2x2f(0.8, 0.6, -0.6, 0.8) * q * u.lacunarity + 17.3; // 돌려서 겹치면 격자가 덜 드러난다
  }
  return sum / total;
}
fn pattern(p: vec2f) -> f32 {
  if (u.warp <= 0.0) { return layered(p); }
  // 비틀기: 노이즈로 자리를 옮긴 뒤에 노이즈를 읽는다.
  let a = vec2f(layered(p), layered(p + vec2f(5.2, 1.3)));
  let b = vec2f(layered(p + u.warp * a + vec2f(1.7, 9.2)), layered(p + u.warp * a + vec2f(8.3, 2.8)));
  return layered(p + u.warp * b);
}

fn terrain(h: f32) -> vec3f {
  var c = mix(vec3f(0.01, 0.03, 0.12), vec3f(0.03, 0.2, 0.38), smoothstep(-0.7, -0.05, h));
  c = mix(c, vec3f(0.6, 0.5, 0.28), smoothstep(-0.05, -0.02, h));
  c = mix(c, vec3f(0.08, 0.26, 0.06), smoothstep(0.02, 0.08, h));
  c = mix(c, vec3f(0.2, 0.17, 0.14), smoothstep(0.22, 0.34, h));
  return mix(c, vec3f(0.9), smoothstep(0.42, 0.5, h));
}

@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let unit = min(u.res.x, u.res.y);
  let q = (pos.xy - u.res * 0.5) / unit;
  let p = q * u.scale + u.offset + 40.0;
  var color = vec3f(0.0);

  if (u.look < 0.5) {
    let v = 0.5 + 0.5 * pattern(p);
    color = vec3f(pow(clamp(v, 0.0, 1.0), 2.2));
  } else if (u.look < 1.5) {
    // 땅: 높이로 색을 정하고, 기울기로 빛을 준다.
    let e = 0.004 * u.scale;
    let drop = 0.42 * u.fold; // 접으면 전체가 높아지므로 내린다
    let h = pattern(p) * 1.35 - drop;
    let sx = pattern(p + vec2f(e, 0.0)) * 1.35 - drop - h;
    let sy = pattern(p + vec2f(0.0, e)) * 1.35 - drop - h;
    var n = normalize(vec3f(-sx, -sy, e * 1.6));
    if (h < -0.03) { n = vec3f(0.0, 0.0, 1.0); }
    color = terrain(h) * (0.25 + 1.1 * max(dot(n, normalize(vec3f(-0.6, -0.6, 0.7))), 0.0));
  } else if (u.look < 2.5) {
    // 대리석: 곧은 줄무늬를 노이즈로 흔든다.
    let v = 0.5 + 0.5 * sin(p.x * 3.0 + p.y * 1.5 + 6.0 * pattern(p));
    color = mix(vec3f(0.12, 0.13, 0.16), vec3f(0.85, 0.83, 0.78), pow(v, 0.45));
  } else if (u.look < 3.5) {
    let v = smoothstep(-0.05, 0.55, pattern(p));
    color = mix(mix(vec3f(0.08, 0.22, 0.6), vec3f(0.3, 0.5, 0.85), pos.y / u.res.y), vec3f(0.95), v);
  } else {
    // 돌담: 두 점까지의 거리 차가 작은 곳이 돌 사이의 틈이다.
    let d = worley(p);
    let gap = smoothstep(0.04, 0.14, d.y - d.x);
    color = mix(vec3f(0.02), vec3f(0.36, 0.31, 0.26) * (0.6 + 0.6 * (1.0 - d.x)), gap);
  }

  if (u.grid > 0.5) {
    let cell = unit / u.scale; // 한 칸의 픽셀 수
    let f = fract(p);
    let line = min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)) * cell;
    if ((u.kind > 0.5 && u.kind < 2.5) || u.kind > 3.5) { color = mix(color, vec3f(0.1, 0.25, 0.8), smoothstep(1.2 * u.dpr, 0.4 * u.dpr, line) * 0.7); }
    if (u.kind > 1.5 && u.kind < 2.5) {
      // 격자점마다의 방향을 화살표로.
      for (var k = 0; k < 9; k++) {
        let node = round(p) + vec2f(f32(k % 3 - 1), f32(k / 3 - 1));
        let d = direction(node) * 0.36;
        let r = p - node;
        let t = clamp(dot(r, d) / dot(d, d), 0.0, 1.0);
        let w = mix(1.6, 1.2, t) + 5.0 * smoothstep(0.72, 0.74, t) * (1.0 - t) * 3.6;
        color = mix(color, vec3f(1.0, 0.45, 0.05), smoothstep(w + 0.6, w - 0.4, length(r - d * t) * cell / u.dpr));
      }
    }
    if (u.kind > 0.5 && u.kind < 1.5) {
      let node = round(p);
      let r = length(p - node) * cell / u.dpr;
      color = mix(color, vec3f(1.0, 0.45, 0.05), smoothstep(9.0, 8.0, r));
      color = mix(color, vec3f(pow(hash(node), 2.2)), smoothstep(7.0, 6.0, r));
    }
    if (u.kind > 3.5) {
      let i = floor(p);
      for (var k = 0; k < 9; k++) {
        let c = i + vec2f(f32(k % 3 - 1), f32(k / 3 - 1));
        let at = c + 0.5 + 0.45 * sin(u.time + 6.2831853 * hash2(c));
        color = mix(color, vec3f(1.0, 0.45, 0.05), smoothstep(5.0, 4.0, distance(p, at) * cell / u.dpr));
      }
    }
  }
  return vec4f(pow(color, vec3f(1.0 / 2.2)), 1.0);
}
