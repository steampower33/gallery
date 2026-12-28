// Forward+ 와 클러스터드 라이팅. 광원이 많을 때, 픽셀마다 "살펴볼 광원의 목록" 을 줄이는 방법을 본다.
//   타일: 화면을 네모난 칸으로 나누고, 칸마다 그 칸에 닿는 광원만 목록에 넣는다.
//   클러스터: 칸을 깊이 방향으로도 잘라서 3차원의 방으로 만든다.
// 이 예제는 목록을 만들어 두지 않는다. 픽셀마다 "이 광원이 내 칸의 목록에 들어 있는가" 를 그 자리에서 검사한다.
// 결과는 목록을 읽은 것과 같다. 실제로는 컴퓨트 셰이더나 CPU 가 프레임마다 목록을 한 번 만들어 둔다.

struct U {
  res: vec2f,
  time: f32,
  view: f32,     // 0 결과, 1 픽셀마다 살펴보는 광원의 수, 2 위에서 본 그림
  method: f32,   // 0 전부, 1 타일, 2 타일 + 깊이 범위, 3 클러스터
  lights: f32,
  radius: f32,
  tiles: f32,    // 화면 세로를 몇 칸으로 나누는가
  slices: f32,   // 깊이를 몇 층으로 나누는가
  expo: f32,     // 1 이면 층의 두께가 멀수록 두꺼워진다 (지수 간격)
  spin: f32,
  grid: f32,     // 1 이면 칸의 경계를 그린다
}
@group(0) @binding(0) var<uniform> u: U;

const FAR = 1e5;
const EYE = vec3f(0.0, 3.4, 9.0);
const LOOK = vec3f(0.0, 0.6, -1.0);
const OBJECTS = 9;

fn hitSphere(ro: vec3f, rd: vec3f, c: vec3f, r: f32) -> f32 {
  let oc = ro - c;
  let b = dot(oc, rd);
  let h = b * b - (dot(oc, oc) - r * r);
  if (h < 0.0) { return FAR; }
  let t = -b - sqrt(h);
  return select(FAR, t, t > 0.0);
}
fn hitBox(ro: vec3f, rd: vec3f, c: vec3f, half: vec3f) -> f32 {
  let m = 1.0 / rd;
  let n = m * (ro - c);
  let k = abs(m) * half;
  let t1 = -n - k;
  let t2 = -n + k;
  let tn = max(max(t1.x, t1.y), t1.z);
  let tf = min(min(t2.x, t2.y), t2.z);
  if (tn > tf || tf < 0.0) { return FAR; }
  return select(FAR, tn, tn > 0.0);
}

// 물체 i 의 자리와 크기. 0~5 는 기둥, 6~8 은 공.
fn objectAt(i: i32) -> vec4f {
  let f = f32(i);
  if (i < 6) { return vec4f(-5.0 + 2.0 * f, 0.6 + 0.35 * f32(i % 3), -1.0 - 2.2 * f32(i % 2) - 0.8 * f32(i % 3), 0.45); }
  return vec4f(-3.0 + 3.0 * (f - 6.0), 0.7, 1.4, 0.7);
}
fn hitObject(i: i32, ro: vec3f, rd: vec3f) -> f32 {
  let o = objectAt(i);
  if (i < 6) { return hitBox(ro, rd, o.xyz, vec3f(o.w, o.y, o.w)); }
  return hitSphere(ro, rd, o.xyz, o.w);
}
fn objectColor(i: i32) -> vec3f {
  let f = f32(i);
  return 0.55 + 0.35 * cos(vec3f(0.0, 2.1, 4.2) + f * 1.3);
}

// G-버퍼 한 칸에 적히는 것.
struct Texel { albedo: vec3f, normal: vec3f, depth: f32, layers: f32 }

// 이 픽셀의 G-버퍼 값. layers 는 이 픽셀에 겹쳐 그려지는 표면의 수다 (가려져서 안 보이는 것까지).
fn gbuffer(rd: vec3f) -> Texel {
  var g: Texel;
  g.depth = FAR;
  g.layers = 0.0;
  if (rd.y < -1e-5) {
    let t = -EYE.y / rd.y;
    let p = EYE + rd * t;
    let check = (floor(p.x) + floor(p.z)) - 2.0 * floor((floor(p.x) + floor(p.z)) * 0.5);
    g.depth = t;
    g.normal = vec3f(0.0, 1.0, 0.0);
    g.albedo = mix(vec3f(0.5, 0.5, 0.52), vec3f(0.62, 0.62, 0.65), check);
    g.layers = 1.0;
  }
  for (var i = 0; i < OBJECTS; i++) {
    let t = hitObject(i, EYE, rd);
    if (t >= FAR) { continue; }
    g.layers += 1.0;
    if (t < g.depth) {
      let o = objectAt(i);
      let p = EYE + rd * t;
      g.depth = t;
      g.albedo = objectColor(i);
      if (i < 6) {
        let d = (p - o.xyz) / vec3f(o.w, o.y, o.w);
        let a = abs(d);
        g.normal = select(select(vec3f(0.0, 0.0, sign(d.z)), vec3f(0.0, sign(d.y), 0.0), a.y > a.z), vec3f(sign(d.x), 0.0, 0.0), a.x > a.y && a.x > a.z);
      } else { g.normal = normalize(p - o.xyz); }
    }
  }
  return g;
}

// 광원 i 의 자리와 색.
fn lightAt(i: i32) -> vec3f {
  let f = f32(i);
  let t = select(0.0, u.time, u.spin > 0.5);
  return vec3f(5.5 * sin(f * 2.4 + t * (0.11 + 0.02 * f32(i % 5))), 0.5 + 0.45 * sin(f * 1.3) + 0.4, -1.5 + 4.2 * cos(f * 1.7 + t * (0.09 + 0.015 * f32(i % 7))));
}
fn lightColor(i: i32) -> vec3f { return 0.55 + 0.45 * cos(vec3f(0.0, 2.1, 4.2) + f32(i) * 2.0); }

const FOCAL = 1.5;
const NEAR_Z = 2.0;   // 층을 나누기 시작하는 거리
const FAR_Z = 34.0;   // 층이 끝나는 거리

struct Camera { forward: vec3f, right: vec3f, up: vec3f }
fn camera() -> Camera {
  var c: Camera;
  c.forward = normalize(LOOK - EYE);
  c.right = normalize(cross(c.forward, vec3f(0.0, 1.0, 0.0)));
  c.up = cross(c.right, c.forward);
  return c;
}

// 깊이 z 가 몇째 층인가, 그리고 n 째 층이 시작하는 깊이.
fn sliceOf(z: f32) -> f32 {
  let s = select((z - NEAR_Z) / (FAR_Z - NEAR_Z), log(z / NEAR_Z) / log(FAR_Z / NEAR_Z), u.expo > 0.5);
  return clamp(floor(s * u.slices), 0.0, u.slices - 1.0);
}
fn sliceStart(n: f32) -> f32 {
  let s = n / u.slices;
  return select(NEAR_Z + (FAR_Z - NEAR_Z) * s, NEAR_Z * pow(FAR_Z / NEAR_Z, s), u.expo > 0.5);
}

// 광원 i 가 이 칸에 닿는가. 칸은 화면에서의 네모 (lo ~ hi) 와 깊이의 범위 (zmin ~ zmax) 다.
// 광원이 닿는 범위는 공이다. 그 공이 화면에서 덮는 원과 깊이의 구간을 칸과 견준다. 넉넉하게 잡아서 놓치는 일이 없게 한다.
fn reaches(i: i32, lo: vec2f, hi: vec2f, zmin: f32, zmax: f32) -> bool {
  let c = camera();
  let d = lightAt(i) - EYE;
  let v = vec3f(dot(d, c.right), dot(d, c.up), dot(d, c.forward));
  if (v.z + u.radius < zmin || v.z - u.radius > zmax) { return false; }
  if (v.z < 1.5 * u.radius) { return true; }        // 카메라에 너무 가까우면 화면 전체를 덮는다고 본다
  let center = v.xy / v.z * FOCAL;
  let size = 1.3 * u.radius / v.z * FOCAL;
  let nearest = clamp(center, lo, hi);
  return length(nearest - center) <= size;
}

// 타일 하나에 보이는 표면들의 깊이 범위. 타일 안의 16 곳에서 깊이를 읽는다.
fn tileDepth(lo: vec2f, hi: vec2f) -> vec2f {
  let c = camera();
  var zmin = FAR;
  var zmax = 0.0;
  for (var j = 0; j < 4; j++) {
    for (var i = 0; i < 4; i++) {
      let q = mix(lo, hi, (vec2f(f32(i), f32(j)) + 0.5) / 4.0);
      let rd = normalize(c.forward * FOCAL + c.right * q.x + c.up * q.y);
      let g = gbuffer(rd);
      if (g.depth < FAR) {
        let z = g.depth * dot(rd, c.forward);
        zmin = min(zmin, z);
        zmax = max(zmax, z);
      }
    }
  }
  return vec2f(zmin, zmax);
}

fn heat(x: f32) -> vec3f {
  let t = clamp(x, 0.0, 1.0);
  return clamp(vec3f(1.5 - abs(4.0 * t - 3.0), 1.5 - abs(4.0 * t - 2.0), 1.5 - abs(4.0 * t - 1.0)), vec3f(0.0), vec3f(1.0));
}

@fragment fn fs(@builtin(position) frag: vec4f) -> @location(0) vec4f {
  let c = camera();
  let q = (frag.xy - 0.5 * u.res) / u.res.y * vec2f(1.0, -1.0);
  let bg = vec3f(0.0036, 0.0048, 0.0091);
  let size = 1.0 / u.tiles;                 // 타일 한 칸의 크기 (화면 세로가 1)
  let wide = vec2f(-1e5, 1e5);

  if (u.view > 1.5) {
    // ---- 위에서 본 그림: 아래가 카메라, 위가 먼 곳. 높이 0.9 의 평면을 본다. ----
    let world = vec3f(q.x * 15.0, 0.9, EYE.z - (q.y + 0.5) * 19.0);
    let d = world - EYE;
    let z = dot(d, c.forward);
    let sx = dot(d, c.right) / max(z, 1e-3) * FOCAL;
    var color = vec3f(0.02, 0.022, 0.03);
    if (z > NEAR_Z && z < FAR_Z && abs(sx) < 0.5 * u.res.x / u.res.y) {
      let tx = floor(sx / size);
      var zr = vec2f(0.0, 1e5);
      var edge = abs(fract(sx / size) - 0.5) > 0.5 - 0.035;
      if (u.method > 2.5) {
        let n = sliceOf(z);
        zr = vec2f(sliceStart(n), sliceStart(n + 1.0));
        edge = edge || (z - zr.x) < 0.05 || (zr.y - z) < 0.05;
      }
      var count = 0.0;
      for (var i = 0; i < 64; i++) {
        if (f32(i) >= u.lights) { break; }
        if (u.method < 0.5 || reaches(i, vec2f(tx * size, wide.x), vec2f((tx + 1.0) * size, wide.y), zr.x, zr.y)) { count += 1.0; }
      }
      color = select(heat(count / 12.0) * 0.7, vec3f(0.03, 0.035, 0.05), count <= 0.0);
      if (edge && u.method > 0.5) { color = mix(color, vec3f(1.0), 0.35); }
    }
    for (var i = 0; i < OBJECTS; i++) {
      let o = objectAt(i);
      let f = abs(world.xz - o.xz);
      if (select(length(world.xz - o.xz) < o.w, max(f.x, f.y) < o.w, i < 6)) { color = vec3f(0.5, 0.5, 0.55); }
    }
    for (var i = 0; i < 64; i++) {
      if (f32(i) >= u.lights) { break; }
      let r = length(world.xz - lightAt(i).xz);
      if (abs(r - u.radius) < 0.03) { color = mix(color, lightColor(i), 0.6); }
      if (r < 0.11) { color = lightColor(i); }
    }
    if (length(world.xz - EYE.xz) < 0.2) { color = vec3f(1.0, 0.82, 0.4); }
    return vec4f(pow(clamp(color, vec3f(0.0), vec3f(1.0)), vec3f(1.0 / 2.2)), 1.0);
  }

  let rd = normalize(c.forward * FOCAL + c.right * q.x + c.up * q.y);
  let g = gbuffer(rd);
  var color = bg;
  if (g.depth < FAR) {
    let p = EYE + rd * g.depth;
    let z = g.depth * dot(rd, c.forward);
    // 이 픽셀이 속한 칸.
    let lo = floor(q / size) * size;
    let hi = lo + size;
    var zr = vec2f(0.0, 1e5);
    if (u.method > 2.5) { let n = sliceOf(z); zr = vec2f(sliceStart(n), sliceStart(n + 1.0)); }
    else if (u.method > 1.5) { zr = tileDepth(lo, hi); }

    var count = 0.0;
    var sum = g.albedo * vec3f(0.035, 0.04, 0.055);
    for (var i = 0; i < 64; i++) {
      if (f32(i) >= u.lights) { break; }
      if (u.method > 0.5 && !reaches(i, lo, hi, zr.x, zr.y)) { continue; }  // 목록에 없는 광원은 건너뛴다
      count += 1.0;
      let d = lightAt(i) - p;
      let dist = length(d);
      if (dist >= u.radius) { continue; }
      let fade = 1.0 - (dist / u.radius) * (dist / u.radius);
      sum += g.albedo * lightColor(i) * max(dot(g.normal, d / dist), 0.0) * fade * fade * 0.9;
    }
    color = select(sum, heat(count / 12.0), u.view > 0.5);
    if (u.grid > 0.5 && u.method > 0.5) {
      let f = abs(fract(q / size) - 0.5);
      if (max(f.x, f.y) > 0.5 - 0.6 * u.tiles / u.res.y) { color = mix(color, vec3f(1.0), 0.18); }
    }
  }
  if (u.view < 0.5) {
    for (var i = 0; i < 64; i++) {
      if (f32(i) >= u.lights) { break; }
      if (hitSphere(EYE, rd, lightAt(i), 0.06) < g.depth) { color = lightColor(i) * 1.2; }
    }
  }
  return vec4f(pow(clamp(color, vec3f(0.0), vec3f(1.0)), vec3f(1.0 / 2.2)), 1.0);
}
