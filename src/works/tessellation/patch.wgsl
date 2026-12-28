// 테셀레이션을 정점 셰이더로 흉내 낸다. 조각마다 가로세로 factor 칸으로 나눈 격자를 만들고 높이만큼 밀어 올린다.
// 정점 버퍼에는 조각의 자리와 나누는 수만 들어 있다. 격자의 꼭짓점은 번호에서 계산해 낸다.

struct U {
  view: mat4x4f,
  eye: vec3f,
  scene: f32,   // 0 돌기 난 공, 1 땅
  amount: f32,  // 밀어 올리는 양
  shade: f32,   // 0 바탕의 법선, 1 높이에서 구한 법선, 2 삼각형의 법선
  wire: f32,
  tint: f32,    // 1 이면 나눈 수를 색으로
  patches: f32, // 공: 면마다 한 줄의 조각 수
  stitch: f32,  // 1 이면 이웃과 변을 맞춘다
  fog: f32,
  pad: f32,
}
@group(0) @binding(0) var<uniform> u: U;

struct Patch {
  @location(0) at: vec3f,      // 조각의 자리 x, y 와 공의 면 번호
  @location(1) factor: f32,    // 이 조각을 나누는 수
  @location(2) edges: vec4f,   // 왼쪽, 오른쪽, 아래, 위 이웃의 나누는 수
}
struct V {
  @builtin(position) pos: vec4f,
  @location(0) world: vec3f,
  @location(1) uv: vec2f,
  @location(2) @interpolate(flat) face: f32,
  @location(3) bary: vec3f,
  @location(4) @interpolate(flat) factor: f32,
}

// ---- 땅의 높이
fn hash(p: vec2f) -> f32 {
  var q = fract(vec3f(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
fn noise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = p - i;
  let e = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(hash(i), hash(i + vec2f(1.0, 0.0)), e.x), mix(hash(i + vec2f(0.0, 1.0)), hash(i + 1.0), e.x), e.y);
}
fn ground(p: vec2f) -> f32 {
  var q = p * 0.22 + 100.0;
  var h = 0.0;
  var s = 1.0;
  for (var i = 0; i < 6; i++) {
    h += s * (1.0 - abs(noise(q) * 2.0 - 1.0));
    q = mat2x2f(0.8, 0.6, -0.6, 0.8) * q * 2.03;
    s *= 0.45;
  }
  return h * 1.9 - 2.2;
}

// ---- 공: 정육면체의 면을 부풀린 것. 면마다 둥근 돌기를 놓는다.
fn sphere(uv: vec2f, face: f32) -> vec3f {
  let a = tan((uv * 2.0 - 1.0) * 0.785398); // 칸의 넓이를 고르게
  var d = vec3f(a.x, a.y, 1.0);
  let i = i32(face + 0.5);
  if (i == 1) { d = vec3f(-a.x, a.y, -1.0); }
  if (i == 2) { d = vec3f(1.0, a.y, -a.x); }
  if (i == 3) { d = vec3f(-1.0, a.y, a.x); }
  if (i == 4) { d = vec3f(a.x, 1.0, -a.y); }
  if (i == 5) { d = vec3f(a.x, -1.0, a.y); }
  return normalize(d);
}
fn studs(uv: vec2f) -> f32 {
  let c = fract(uv * 3.0) - 0.5;
  return 0.16 * smoothstep(0.36, 0.2, length(c));
}

fn surface(uv: vec2f, face: f32, amount: f32) -> vec3f {
  if (u.scene < 0.5) { return sphere(uv, face) * (1.0 + amount * studs(uv)); }
  return vec3f(uv.x, amount * ground(uv), uv.y);
}

@vertex fn vs(@builtin(vertex_index) index: u32, p: Patch) -> V {
  let n = u32(p.factor);
  let cell = index / 6u;
  let k = index % 6u;
  // 칸 하나는 삼각형 둘
  let corner = array(vec2u(0, 0), vec2u(1, 0), vec2u(1, 1), vec2u(0, 0), vec2u(1, 1), vec2u(0, 1))[k];
  var g = vec2f(vec2u(cell % n, cell / n) + corner);
  if (u.stitch > 0.5) {
    // 이웃이 더 성기면, 맞닿은 변의 꼭짓점을 이웃에게도 있는 자리로 옮긴다.
    if (g.x == 0.0) { let s = max(p.factor / p.edges.x, 1.0); g.y = floor(g.y / s) * s; }
    if (g.x == p.factor) { let s = max(p.factor / p.edges.y, 1.0); g.y = floor(g.y / s) * s; }
    if (g.y == 0.0) { let s = max(p.factor / p.edges.z, 1.0); g.x = floor(g.x / s) * s; }
    if (g.y == p.factor) { let s = max(p.factor / p.edges.w, 1.0); g.x = floor(g.x / s) * s; }
  }
  var uv = p.at.xy + g / p.factor;
  if (u.scene < 0.5) { uv /= u.patches; }
  let world = surface(uv, p.at.z, u.amount);
  let b = vec3f(f32(k % 3u == 0u), f32(k % 3u == 1u), f32(k % 3u == 2u));
  return V(u.view * vec4f(world, 1.0), world, uv, p.at.z, b, p.factor);
}

fn heightNormal(uv: vec2f, face: f32, amount: f32, e: f32) -> vec3f {
  let a = surface(uv + vec2f(e, 0.0), face, amount) - surface(uv - vec2f(e, 0.0), face, amount);
  let b = surface(uv + vec2f(0.0, e), face, amount) - surface(uv - vec2f(0.0, e), face, amount);
  return normalize(cross(a, b));
}

@fragment fn fs(v: V) -> @location(0) vec4f {
  let away = distance(u.eye, v.world);
  let flatN = cross(dpdx(v.world), dpdy(v.world));
  let w = max(fwidth(v.bary), vec3f(1e-6));
  let toEye = normalize(u.eye - v.world);
  var n = normalize(flatN);
  if (u.shade < 1.5) {
    // 법선은 삼각형이 아니라 높이의 함수에서 픽셀마다 구한다 (법선 맵에 해당한다).
    let e = select(0.002, max(0.01, away * 0.0015), u.scene > 0.5);
    n = heightNormal(v.uv, v.face, u.shade, e);
  }
  if (u.scene > 0.5) { if (n.y < 0.0) { n = -n; } } else if (dot(n, v.world) < 0.0) { n = -n; }

  var base = vec3f(0.5, 0.2, 0.09);
  if (u.scene < 0.5) {
    base = mix(vec3f(0.12, 0.2, 0.36), vec3f(0.75, 0.42, 0.12), smoothstep(0.02, 0.12, studs(v.uv)));
  } else {
    let h = ground(v.uv);
    base = mix(vec3f(0.1, 0.22, 0.06), vec3f(0.26, 0.21, 0.17), smoothstep(0.88, 0.74, n.y));
    base = mix(base, vec3f(0.8), smoothstep(0.75, 1.15, h) * smoothstep(0.55, 0.75, n.y));
  }
  if (u.tint > 0.5) {
    let t = log2(v.factor) / 5.0;
    base = clamp(vec3f(1.6 * t - 0.2, 0.9 - abs(t - 0.5) * 1.6, 0.9 - 1.5 * t), vec3f(0.04), vec3f(0.9)) * 0.7;
  }
  let l = normalize(vec3f(0.55, 0.65, 0.4));
  var c = base * (vec3f(0.2, 0.25, 0.34) * (0.7 + 0.3 * n.y) + vec3f(1.5, 1.4, 1.2) * max(dot(n, l), 0.0));
  if (u.scene < 0.5) { c += 0.35 * pow(max(dot(n, normalize(l + toEye)), 0.0), 50.0); }
  let edge = min(min(v.bary.x / w.x, v.bary.y / w.y), v.bary.z / w.z);
  c = mix(c, vec3f(0.01, 0.015, 0.03), u.wire * (1.0 - smoothstep(0.5, 1.4, edge)) * 0.8);
  c = mix(c, vec3f(0.32, 0.45, 0.65), u.fog * smoothstep(7.0, 15.0, away));
  return vec4f(pow(c, vec3f(1.0 / 2.2)), 1.0);
}
