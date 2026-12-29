// 알갱이를 공으로 그려 깊이를 얻고, 매끈하게 다듬고, 물처럼 칠한다.
struct View {
  eye: vec4f,     // w 는 시야 절반의 탄젠트
  f: vec4f,       // w 는 보기
  r: vec4f,       // w 는 가로세로 비
  up: vec4f,      // w 는 공의 반지름
  size: vec4f,    // 화면 크기, 다듬는 넓이(미터), 색칠하는 법
  tank: vec4f,    // 수조의 크기, 왼쪽 벽
  ball: vec4f,
  misc: vec4f,    // 닿는 거리 h, 두께의 배율, 시각, 다듬는 방향
}
@group(0) @binding(0) var<uniform> view: View;
@group(0) @binding(1) var<storage, read> place: array<vec4f>;
@group(0) @binding(2) var<storage, read> speed: array<vec4f>;

struct Ball { @builtin(position) clip: vec4f, @location(0) q: vec2f, @location(1) @interpolate(flat) mid: vec3f, @location(2) @interpolate(flat) color: vec3f }
fn hue(t: f32) -> vec3f { return 0.55 + 0.42 * cos(6.2831853 * (t + vec3f(0.0, 0.33, 0.67))); }
@vertex fn vsBall(@builtin(vertex_index) i: u32, @builtin(instance_index) id: u32) -> Ball {
  let q = array(vec2f(-1, -1), vec2f(1, -1), vec2f(-1, 1), vec2f(-1, 1), vec2f(1, -1), vec2f(1, 1))[i] * 1.08;
  let p = place[id];
  let v = p.xyz - view.eye.xyz;
  let mid = vec3f(dot(v, view.r.xyz), dot(v, view.up.xyz), dot(v, view.f.xyz)); // 카메라에서 본 자리
  let at = mid + vec3f(q * view.up.w, 0);
  var o: Ball;
  o.clip = vec4f(at.x / (view.eye.w * view.r.w), at.y / view.eye.w, 0.5 * at.z, at.z);
  if (mid.z < 0.1) { o.clip = vec4f(2, 2, 2, 1); }
  o.q = q;
  o.mid = mid;
  let how = i32(view.size.w);
  if (how == 0) { o.color = mix(vec3f(0.12, 0.36, 0.85), vec3f(0.92, 0.97, 1.0), saturate(length(speed[id].xyz) / 2.6)); }
  else if (how == 1) { // 밀도: 모자라면 파랑, 맞으면 흰색, 넘치면 빨강
    let e = p.w - 1;
    o.color = select(mix(vec3f(0.95), vec3f(1.0, 0.18, 0.1), saturate(e * 4)), mix(vec3f(0.95), vec3f(0.15, 0.35, 0.95), saturate(-e * 1.6)), e < 0);
  } else { // 칸
    let c = floor(p.xyz / view.misc.x);
    o.color = hue(fract(sin(dot(c, vec3f(12.99, 78.23, 37.72))) * 43758.55));
  }
  return o;
}
struct Ink { @location(0) far: f32, @location(1) color: vec4f, @builtin(frag_depth) z: f32 }
@fragment fn fsBall(v: Ball) -> Ink {
  let r2 = dot(v.q, v.q);
  if (r2 > 1) { discard; }
  let z = v.mid.z - sqrt(1 - r2) * view.up.w; // 공의 앞면
  return Ink(z, vec4f(v.color, 1), z / 20);
}
/// 두께: 뒤에 가린 공까지 모두 더한다
@fragment fn fsThick(v: Ball) -> @location(0) vec4f {
  let r2 = dot(v.q, v.q);
  if (r2 > 1) { discard; }
  let c = 2 * sqrt(1 - r2) * view.up.w * view.misc.y;
  return vec4f(c, c * v.color.r, 0, 0);
}

@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f { return vec4f(vec2f(f32((i << 1) & 2), f32(i & 2)) * 2 - 1, 0, 1); }

@group(1) @binding(0) var farMap: texture_2d<f32>;
@group(1) @binding(1) var colorMap: texture_2d<f32>;
@group(1) @binding(2) var thickMap: texture_2d<f32>;

/// 깊이를 다듬는다. 물체가 바뀌는 곳은 넘지 않도록, 깊이가 많이 다른 이웃은 뺀다.
@fragment fn fsSmooth(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let px = vec2i(at.xy);
  let here = textureLoad(farMap, px, 0).r;
  if (here > 90) { return vec4f(here); }
  let side = vec2i(view.size.xy);
  let wide = view.size.z / (here * view.eye.w) * view.size.y * 0.5; // 미터를 픽셀로
  let n = i32(clamp(wide, 1.0, 26.0));
  let step_ = max(1.0, wide / 26);
  let way = select(vec2f(0, 1), vec2f(1, 0), view.misc.w < 0.5);
  var sum = here;
  var weight = 1.0;
  for (var i = 1; i <= n; i++) {
    let t = f32(i) / f32(n);
    let w = exp(-t * t * 3);
    for (var s = -1; s <= 1; s += 2) {
      let q = px + vec2i(way * f32(i * s) * step_);
      if (any(q < vec2i(0)) || any(q >= side)) { continue; }
      var d = textureLoad(farMap, q, 0).r;
      if (d > here + view.up.w * 2.5) { d = here; continue; }      // 훨씬 뒤: 다른 물줄기나 빈 곳
      d = max(d, here - view.up.w * 2.5);                        // 훨씬 앞: 당겨지는 정도를 묶는다
      sum += d * w;
      weight += w;
    }
  }
  return vec4f(sum / weight);
}

// ---- 둘레의 세상 ----
fn sky(d: vec3f) -> vec3f {
  let up = saturate(d.y);
  var c = mix(vec3f(0.62, 0.66, 0.74), vec3f(0.16, 0.3, 0.58), pow(up, 0.55));
  let lamp = max(abs(d.x / max(d.y, 0.01) - 0.4) - 0.5, abs(d.z / max(d.y, 0.01) - 0.3) - 0.28); // 천장의 네모난 등
  c += vec3f(1.5, 1.42, 1.25) * smoothstep(0.05, -0.05, lamp) * step(0.05, d.y);
  return c;
}
struct Hit { t: f32, color: vec3f }
fn world(ro: vec3f, rd: vec3f, sunk: bool) -> Hit { // sunk: 물속에서 본다. 수조 밖도 타일로 본다

  var h = Hit(1000, sky(rd));
  if (rd.y < 0) {
    let t = -ro.y / rd.y;
    let p = ro + rd * t;
    let inside = p.x > 0 && p.z > 0 && p.x < view.tank.x && p.z < view.tank.z;
    let tiled = inside || sunk;
    let g = fract(p.xz / 0.2);
    let line = step(0.04, min(g.x, g.y));
    let k = (i32(floor(p.x / 0.2)) + i32(floor(p.z / 0.2))) & 1;
    var c = mix(vec3f(0.05, 0.055, 0.075), vec3f(0.13, 0.14, 0.18), exp(-length(p.xz - view.tank.xz * 0.5) * 0.5));
    if (tiled) { c = select(vec3f(0.78, 0.8, 0.78), vec3f(0.5, 0.62, 0.68), k == 1) * mix(0.7, 1.0, line); }
    let v = p - view.ball.xyz; // 공의 그늘
    if (tiled && view.ball.w > 0) { c *= 1 - 0.45 * smoothstep(view.ball.w * 1.3, view.ball.w * 0.6, length(v.xz)); }
    h = Hit(t, c);
  }
  // 왼쪽에서 미는 판
  if (view.tank.w > 0.001) {
    let t = (view.tank.w - ro.x) / rd.x;
    let p = ro + rd * t;
    if (t > 0 && t < h.t && p.y > 0 && p.y < view.tank.y * 0.75 && p.z > 0 && p.z < view.tank.z) { h = Hit(t, vec3f(0.75, 0.5, 0.28)); }
  }
  let o = ro - view.ball.xyz;
  let b = dot(o, rd);
  let e = b * b - dot(o, o) + view.ball.w * view.ball.w;
  if (e > 0 && view.ball.w > 0) {
    let t = -b - sqrt(e);
    if (t > 0 && t < h.t) {
      let n = normalize(o + rd * t);
      let c = select(vec3f(0.95, 0.94, 0.9), vec3f(0.92, 0.25, 0.18), abs(n.y) < 0.35 || n.y > 0.85);
      h = Hit(t, c * (0.35 + 0.75 * saturate(dot(n, normalize(vec3f(0.4, 1, 0.5))))) + 0.4 * pow(saturate(dot(reflect(rd, n), normalize(vec3f(0.4, 1, 0.5)))), 40.0));
    }
  }
  return h;
}
/// 수조의 유리 테두리
fn glass(ro: vec3f, rd: vec3f, stop: f32) -> f32 {
  let half = view.tank.xyz * 0.5;
  let m = 1 / rd;
  let a = (half - ro) * m;
  let k = abs(m) * half;
  let t0 = max(max(a.x - k.x, a.y - k.y), a.z - k.z);
  let t1 = min(min(a.x + k.x, a.y + k.y), a.z + k.z);
  if (t0 > t1) { return 0.0; }
  var s = 0.0;
  for (var i = 0; i < 2; i++) {
    let t = select(t1, t0, i == 0);
    if (t < 0 || t > stop) { continue; }
    let e = half - abs(ro + rd * t - half);
    let mid = e.x + e.y + e.z - max(e.x, max(e.y, e.z)) - min(e.x, min(e.y, e.z));
    s = max(s, smoothstep(0.013, 0.005, mid) * 0.75 + 0.02);
  }
  return s;
}

fn back(px: vec2i, z: f32) -> vec3f { // 깊이에서 자리로
  let q = ((vec2f(px) + 0.5) / view.size.xy * 2 - 1) * vec2f(view.r.w, -1) * view.eye.w;
  return view.eye.xyz + (view.f.xyz + view.r.xyz * q.x + view.up.xyz * q.y) * z;
}
fn far(px: vec2i) -> f32 { return textureLoad(farMap, clamp(px, vec2i(0), vec2i(view.size.xy) - 1), 0).r; }
/// 옆 픽셀과의 차이로 면의 방향을 얻는다. 두 쪽 가운데 차이가 작은 쪽을 믿는다.
fn normalAt(px: vec2i, z: f32) -> vec3f {
  let p = back(px, z);
  let i = vec2i(1, 0);
  let j = vec2i(0, 1);
  let x1 = back(px + i, far(px + i)) - p;
  let x0 = p - back(px - i, far(px - i));
  let y1 = back(px + j, far(px + j)) - p;
  let y0 = p - back(px - j, far(px - j));
  let x = select(x1, x0, dot(x0, x0) < dot(x1, x1));
  let y = select(y1, y0, dot(y0, y0) < dot(y1, y1));
  return normalize(cross(y, x));
}
fn tone(c: vec3f) -> vec3f { return pow(c / (1 + c * 0.35), vec3f(1 / 2.0)); }

@fragment fn fsShow(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let px = vec2i(at.xy);
  let q = (at.xy / view.size.xy * 2 - 1) * vec2f(view.r.w, -1) * view.eye.w;
  let rd = normalize(view.f.xyz + view.r.xyz * q.x + view.up.xyz * q.y);
  let ro = view.eye.xyz;
  let scene = world(ro, rd, false);
  let z = far(px);
  let t = z / dot(rd, view.f.xyz);
  let show = i32(view.f.w);
  let wet = z < 90 && t < scene.t;
  if (show >= 2 && show <= 5) {
    if (!wet) { return vec4f(0.05, 0.06, 0.09, 1); }
    if (show <= 3) { return vec4f(vec3f(saturate(1 - (z - 2.4) / 3.4)), 1); }
    if (show == 4) { return vec4f(normalAt(px, z) * 0.5 + 0.5, 1); }
    let c = textureLoad(thickMap, px / 2, 0).r;
    return vec4f(mix(vec3f(0.05, 0.08, 0.2), vec3f(0.6, 0.95, 1.0), 1 - exp(-c * 1.6)), 1);
  }
  let rim = glass(ro, rd, select(scene.t, t, wet));
  if (!wet) { return vec4f(tone(mix(scene.color, vec3f(0.85, 0.92, 1), rim)), 1); }
  let n = normalAt(px, z);
  let lamp = normalize(vec3f(0.4, 1, 0.5));
  if (show == 1) {
    let c = textureLoad(colorMap, px, 0).rgb;
    return vec4f(mix(c * c * (0.3 + 0.95 * saturate(dot(n, lamp) * 0.6 + 0.4)), vec3f(0.85, 0.92, 1), rim), 1);
  }
  // 물: 비치는 빛과 꺾여 들어온 빛
  let p = ro + rd * t;
  let thick = textureLoad(thickMap, px / 2, 0).rg;
  let bent = refract(rd, n, 1 / 1.33);
  let below = world(p, bent, true).color;
  let keep_ = exp(-thick.r * vec3f(2.6, 0.75, 0.42));                    // 빨강부터 사라진다
  var c = below * keep_ + vec3f(0.02, 0.16, 0.2) * (1 - keep_);
  let foam = saturate((thick.g / max(thick.r, 1e-3) - 0.7) * 2.6) * 0.8; // 빠른 곳은 거품
  c = mix(c, vec3f(1.05, 1.1, 1.12), foam);
  let f = 0.02 + 0.98 * pow(1 - saturate(dot(n, -rd)), 5.0);
  c = mix(c, sky(reflect(rd, n) * vec3f(1, sign(reflect(rd, n).y + 0.001), 1)), f);
  c += vec3f(1.2) * pow(saturate(dot(reflect(rd, n), lamp)), 180.0);
  return vec4f(tone(mix(c, vec3f(0.85, 0.92, 1), rim)), 1);
}
