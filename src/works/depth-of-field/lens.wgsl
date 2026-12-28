// 피사계 심도와 모션 블러. 기준은 렌즈와 시간에 광선을 흩뿌려 구하고,
// 싼 방법은 또렷한 그림 한 장과 픽셀마다의 "번지는 크기" 만으로 흐린다.

struct U {
  size: vec2f,     // 그림의 크기
  mode: f32,       // 0 피사계 심도, 1 모션 블러
  time: f32,
  focus: f32,      // 초점을 맞춘 거리
  aperture: f32,   // 렌즈 구멍의 지름 (장면의 길이 단위)
  blades: f32,     // 0 둥근 구멍, 5 ~ 8 각진 구멍
  rays: f32,       // 기준을 구할 때 픽셀 하나에 쏘는 광선의 수
  exposure: f32,   // 셔터가 열려 있는 시간 (초)
  pan: f32,        // 1 이면 카메라가 돈다
  careful: f32,    // 1 이면 앞뒤를 따져서 흐린다
  view: f32,       // 0 결과, 1 번지는 크기, 2 움직임
  res: vec2f,
  reach: f32,      // 번짐의 상한 (픽셀)
  pad: f32,
}
@group(0) @binding(0) var<uniform> u: U;

const TAU = 6.2831853;
const GOLDEN = 2.3999632;
const TILE = 32;
const EYE = vec3f(0.0, 1.05, 0.0);
const TAN = 0.42; // 짧은 변의 시야각 절반의 탄젠트

// ---- 장면: 바닥, 뒷벽, 공 여섯, 전구들. 앞으로 갈수록 z 가 커진다.
const BALLS = 6;
fn ball(i: i32, t: f32) -> vec4f {
  switch i {
    case 0: { return vec4f(-0.42, 0.62, 1.7, 0.2); }
    case 1: { return vec4f(-0.75, 0.5, 4.0, 0.5); }
    case 2: { return vec4f(0.85, 0.5, 5.6, 0.5); }
    case 3: { return vec4f(-0.9, 0.5, 8.0, 0.5); }
    case 4: { return vec4f(1.5, 0.5, 12.0, 0.5); }
    default: {
      // 모션 블러에서만 오가는 공.
      if (u.mode < 0.5) { return vec4f(0.0, -9.0, 4.0, 0.3); }
      return vec4f(abs(fract(t * 1.9) * 2.0 - 1.0) * 3.2 - 1.6, 1.15, 3.6, 0.32); // 초속 12미터쯤
    }
  }
}
fn bulb(i: i32) -> vec4f {
  let k = f32(i);
  return vec4f(-5.4 + k * 1.2, 3.3 + 0.55 * cos(k * 1.7), 17.0 + 1.5 * sin(k * 2.3), 0.11);
}
fn yaw(t: f32) -> f32 { return u.pan * 0.14 * sin(t * 16.0); }
fn turn(v: vec3f, a: f32) -> vec3f { return vec3f(v.x * cos(a) + v.z * sin(a), v.y, -v.x * sin(a) + v.z * cos(a)); }

struct Hit { t: f32, id: i32, n: vec3f }
fn sphere(ro: vec3f, rd: vec3f, s: vec4f) -> f32 {
  let oc = ro - s.xyz;
  let b = dot(oc, rd);
  let d = b * b - dot(oc, oc) + s.w * s.w;
  if (d < 0.0) { return -1.0; }
  return -b - sqrt(d);
}
fn trace(ro: vec3f, rd: vec3f, time: f32) -> Hit {
  var h = Hit(1e4, -1, vec3f(0.0, 0.0, -1.0));
  if (rd.y < 0.0) { h = Hit(-ro.y / rd.y, 100, vec3f(0.0, 1.0, 0.0)); }
  let wall = (22.0 - ro.z) / rd.z;
  if (rd.z > 0.0 && wall < h.t) { h = Hit(wall, 101, vec3f(0.0, 0.0, -1.0)); }
  for (var i = 0; i < BALLS; i++) {
    let b = ball(i, time);
    let t = sphere(ro, rd, b);
    if (t > 0.0 && t < h.t) { h = Hit(t, i, normalize(ro + rd * t - b.xyz)); }
  }
  for (var i = 0; i < 10; i++) {
    let t = sphere(ro, rd, bulb(i));
    if (t > 0.0 && t < h.t) { h = Hit(t, 50 + i, vec3f(0.0)); }
  }
  return h;
}
fn shade(ro: vec3f, rd: vec3f, h: Hit, time: f32) -> vec3f {
  let p = ro + rd * h.t;
  if (h.id >= 50 && h.id < 100) {
    return mix(vec3f(26.0, 15.0, 5.0), vec3f(8.0, 16.0, 26.0), f32(h.id % 3) * 0.5);
  }
  var base = vec3f(0.5);
  if (h.id == 100) {
    let c = floor(p.xz * 1.6);
    base = mix(vec3f(0.12, 0.13, 0.17), vec3f(0.5, 0.5, 0.54), abs(c.x + c.y) % 2.0);
    for (var i = 0; i < BALLS; i++) {
      let b = ball(i, time);
      base *= 1.0 - 0.6 * smoothstep(b.w * 1.5, b.w * 0.3, length(p.xz - b.xz)) * smoothstep(1.4, 0.4, b.y);
    }
  } else if (h.id == 101) {
    let c = fract(vec2f(p.x * 0.35, p.y * 0.7));
    base = vec3f(0.07, 0.08, 0.13) * select(1.0, 0.5, c.x < 0.06 || c.y < 0.1);
  } else {
    let colors = array<vec3f, 6>(vec3f(0.9, 0.6, 0.15), vec3f(0.85, 0.2, 0.18), vec3f(0.2, 0.65, 0.35), vec3f(0.25, 0.4, 0.9), vec3f(0.7, 0.35, 0.8), vec3f(0.95, 0.5, 0.15));
    let stripe = step(0.0, sin(select(h.n.y, h.n.x, h.id == 5) * 16.0));
    base = mix(colors[h.id], vec3f(0.9), stripe * 0.6);
  }
  let sun = normalize(vec3f(-0.5, 0.8, -0.55));
  return base * (0.28 + 0.9 * max(dot(h.n, sun), 0.0));
}

// 화면 자리(픽셀) 에서 나가는 방향. z 성분이 1 이다.
fn pixels() -> f32 { return min(u.size.x, u.size.y) * 0.5 / TAN; }
fn forward(pos: vec2f) -> vec3f {
  let q = (pos - u.size * 0.5) / pixels();
  return vec3f(q.x, -q.y - 0.06, 1.0);
}
fn project(p: vec3f, time: f32) -> vec2f {
  let v = turn(p - EYE, -yaw(time));
  return vec2f(v.x / v.z, -(v.y / v.z) - 0.06) * pixels() + u.size * 0.5;
}

fn noise(p: vec2f) -> f32 { return fract(52.9829189 * fract(dot(p, vec2f(0.06711056, 0.00583715)))); }
// 렌즈 구멍 안의 자리: k 번째 점 (n 개가 고르게 퍼진다). 구멍이 각지면 원을 다각형으로 눌러 준다.
fn onLens(k: f32, n: f32, spin: f32) -> vec2f {
  let r = sqrt((k + 0.5) / n);
  let a = k * GOLDEN + spin * TAU;
  var edge = 1.0;
  if (u.blades > 2.5) {
    let w = TAU / u.blades;
    edge = cos(w * 0.5) / cos(a - w * floor(a / w) - w * 0.5);
  }
  return vec2f(cos(a), sin(a)) * r * edge;
}

// ---- 1. 또렷한 그림. 색과 함께 깊이를 적어 둔다.
@fragment fn sharp(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let d = forward(pos.xy);
  let rd = normalize(turn(d, yaw(u.time)));
  let h = trace(EYE, rd, u.time);
  return vec4f(shade(EYE, rd, h, u.time), h.t / length(d));
}

// ---- 2. 픽셀마다 얼마나 번지는가. 심도는 원의 반지름(가까운 쪽이 음수), 움직임은 화면에서의 이동.
@fragment fn spread(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let z = textureLoad(t0, vec2i(pos.xy), 0).a;
  if (u.mode < 0.5) {
    let coc = 0.5 * u.aperture * (z - u.focus) / z * pixels() / u.focus;
    return vec4f(clamp(coc, -u.reach, u.reach), 0.0, z, 1.0);
  }
  // 이 자리의 점이 셔터가 열릴 때와 닫힐 때 화면의 어디에 있는가.
  let d = forward(pos.xy);
  let rd = normalize(turn(d, yaw(u.time)));
  let h = trace(EYE, rd, u.time);
  let p = EYE + rd * h.t;
  let a = u.time - u.exposure * 0.5;
  let b = u.time + u.exposure * 0.5;
  var pa = p;
  var pb = p;
  if (h.id == 5) { pa += ball(5, a).xyz - ball(5, u.time).xyz; pb += ball(5, b).xyz - ball(5, u.time).xyz; }
  let v = project(pb, b) - project(pa, a);
  return vec4f(v * min(1.0, 2.0 * u.reach / max(length(v), 1e-3)), z, 1.0);
}
fn extent(s: vec4f) -> f32 { return select(length(s.xy) * 0.5, abs(s.x), u.mode < 0.5); }

// 이웃에게 덮일 만큼 번지는가. 심도에서는 초점보다 가까운 것만 앞을 덮는다.
fn spill(s: vec4f) -> f32 { return select(extent(s), max(-s.x, 0.0), u.mode < 0.5); }

// ---- 3. 둘레에서 가장 크게 번지는 것을 찾아 둔다. 타일마다 하나, 그리고 이웃 타일까지.
@fragment fn tile(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let start = vec2i(pos.xy) * TILE;
  let last = vec2i(textureDimensions(t1)) - 1;
  var best = vec4f(0.0);
  for (var y = 0; y < TILE; y += 4) {
    for (var x = 0; x < TILE; x += 4) {
      let s = textureLoad(t1, min(start + vec2i(x, y), last), 0);
      if (spill(s) > spill(best)) { best = s; }
    }
  }
  return best;
}
@fragment fn neighbour(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let last = vec2i(textureDimensions(t2)) - 1;
  var best = vec4f(0.0);
  for (var y = -2; y <= 2; y++) {
    for (var x = -2; x <= 2; x++) {
      let s = textureLoad(t2, clamp(vec2i(pos.xy) + vec2i(x, y), vec2i(0), last), 0);
      if (spill(s) > spill(best)) { best = s; }
    }
  }
  return best;
}

// ---- 4. 모으기. 둘레의 색을 읽어 섞는다.
@fragment fn gather(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let c = vec2i(pos.xy);
  let last = vec2i(u.size) - 1;
  let own = textureLoad(t0, c, 0);
  let me = textureLoad(t1, c, 0);
  let mine = extent(me);
  let blur = u.mode < 0.5;
  let n = select(24.0, 56.0, blur);
  let spin = noise(pos.xy);

  if (u.careful < 0.5) {
    // 단순하게: 내가 번지는 만큼 둘레를 읽어 그냥 평균을 낸다.
    if (mine < 0.5) { return vec4f(own.rgb, 1.0); }
    var sum = vec3f(0.0);
    for (var k = 0.0; k < n; k += 1.0) {
      var o = me.xy * ((k + spin) / n - 0.5);
      if (blur) { o = onLens(k, n, spin) * mine; }
      sum += textureLoad(t0, clamp(vec2i(pos.xy + o), vec2i(0), last), 0).rgb;
    }
    return vec4f(sum / n, 1.0);
  }

  // 앞뒤를 따져서. 먼저 내가 번지는 만큼 둘레를 읽는다. 나란한 것은 섞고, 뒤의 것은 내가 비쳐 보이는 만큼 드러난다.
  var color = own.rgb;
  if (mine >= 0.5) {
    var level = vec4f(own.rgb, 1.0) / n;
    var back = vec4f(0.0);
    for (var k = 0.0; k < n; k += 1.0) {
      var o = me.xy * ((k + spin) / n - 0.5);
      if (blur) { o = onLens(k, n, spin) * mine; }
      let q = clamp(vec2i(pos.xy + o), vec2i(0), last);
      let s = textureLoad(t1, q, 0);
      let c = vec4f(textureLoad(t0, q, 0).rgb, 1.0);
      if (s.z > me.z * 1.04) { back += c; }
      else if ((s.z > me.z * 0.96 || (blur && s.x > 0.0)) && extent(s) + 0.5 >= length(o)) { level += c / n; }
    }
    color = level.rgb / level.a;
    if (back.a > 0.5) { color = mix(back.rgb / back.a, color, min(level.a, 1.0)); }
  }

  // 그 위에, 앞의 것이 나에게까지 번져 온 몫을 덮는다. 넓게 퍼진 것일수록 옅다.
  let most = textureLoad(t2, c / TILE, 0);
  let far = spill(most);
  if (far < 0.5) { return vec4f(color, 1.0); }
  var over = vec4f(0.0);
  for (var k = 0.0; k < n; k += 1.0) {
    var o = most.xy * ((k + spin) / n - 0.5);
    if (blur) { o = onLens(k, n, spin) * far; }
    let q = clamp(vec2i(pos.xy + o), vec2i(0), last);
    let s = textureLoad(t1, q, 0);
    let size = spill(s);
    if (s.z < me.z * 0.96 && size >= 0.5 && size + 0.5 >= length(o)) {
      let ratio = far / size;
      let a = select(ratio, ratio * ratio, blur) / n;
      over += vec4f(textureLoad(t0, q, 0).rgb * a, a);
    }
  }
  if (over.a < 1e-4) { return vec4f(color, 1.0); }
  return vec4f(mix(color, over.rgb / over.a, min(over.a, 1.0)), 1.0);
}

// ---- 기준: 렌즈의 여러 자리, 여러 순간에서 광선을 쏘아 평균을 낸다.
@fragment fn truth(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  var sum = vec3f(0.0);
  let spin = noise(pos.xy);
  let d = forward(pos.xy);
  for (var k = 0.0; k < u.rays; k += 1.0) {
    var ro = EYE;
    var dir = d;
    var time = u.time;
    if (u.mode < 0.5) {
      // 렌즈의 어디를 지나든, 초점을 맞춘 거리에서는 같은 점에 모인다.
      let l = onLens(k, u.rays, spin) * u.aperture * 0.5;
      ro += vec3f(l, 0.0);
      dir = d * u.focus - vec3f(l, 0.0);
    } else {
      time += ((k + spin) / u.rays - 0.5) * u.exposure;
    }
    let rd = normalize(turn(dir, yaw(time)));
    sum += shade(ro, rd, trace(ro, rd, time), time);
  }
  return vec4f(sum / u.rays, 1.0);
}

// ---- 5. 내보내기.
@fragment fn show(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let uv = pos.xy / u.res;
  var color = textureSampleLevel(t0, smp, uv, 0.0).rgb;
  if (u.view > 0.5) {
    let s = textureLoad(t1, vec2i(uv * u.size), 0);
    let grey = dot(min(color, vec3f(1.0)), vec3f(0.33)) * 0.35;
    if (u.view < 1.5) {
      let k = clamp(abs(s.x) / u.reach, 0.0, 1.0);
      color = mix(vec3f(grey), select(vec3f(0.1, 0.35, 1.0), vec3f(1.0, 0.25, 0.08), s.x < 0.0), sqrt(k));
    } else {
      let v = s.xy / (2.0 * u.reach);
      color = vec3f(grey) + vec3f(max(v.x, 0.0), abs(v.y), max(-v.x, 0.0)) * 1.4;
    }
  }
  let x = color * 1.1;
  let mapped = clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0.0), vec3f(1.0));
  return vec4f(pow(mapped, vec3f(1.0 / 2.2)), 1.0);
}
