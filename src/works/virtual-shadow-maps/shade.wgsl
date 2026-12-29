// 칠하기. 가상의 텍셀 번호에서 페이지 표를 거쳐 저장소의 텍셀을 찾는다.
@group(0) @binding(0) var<uniform> scene: Scene;
@group(0) @binding(1) var colorMap: texture_2d<f32>;
@group(0) @binding(2) var normalMap: texture_2d<f32>;
@group(0) @binding(3) var depthMap: texture_depth_2d;
@group(0) @binding(4) var<storage, read> pages: array<u32>;
@group(0) @binding(5) var pool: texture_depth_2d;
@group(0) @binding(6) var plain: texture_depth_2d;

/// 페이지 표를 읽는다. 0 이면 아직 없는 페이지다.
fn find(level: i32, page: vec2i) -> u32 {
  let e = entry(scene, level, page);
  if (e < 0) { return 0; }
  return pages[e];
}
fn slotAt(value: u32) -> vec2i {
  let slot = i32(value & 0xffffu) - 1;
  let n = i32(scene.pool.x);
  return vec2i(slot % n, slot / n) * PAGE;
}
/// 가상의 텍셀 하나가 빛을 받는가.
fn lit(level: i32, texel: vec2i, z: f32) -> f32 {
  let value = find(level, texel >> vec2u(7)); // 128 로 나눈 몫이 페이지, 나머지가 그 안의 자리
  if (value == 0) { return 1; }
  let q = texel & vec2i(PAGE - 1);
  return step(z, textureLoad(pool, slotAt(value) + vec2i(q.x, PAGE - 1 - q.y), 0));
}
struct Hit { shade: f32, level: i32, want: i32, page: vec2i, value: u32 }
fn virtualShadow(p: vec3f, n: vec3f) -> Hit {
  var h = Hit(1, -1, wanted(scene, p), vec2i(0), 0);
  for (var k = h.want; k < LEVELS; k++) {
    let width = FINEST * exp2(f32(k));
    let l = onLight(scene, p + n * width * 2.5);
    let page = vec2i(floor(l.xy / (width * PAGE)));
    let value = find(k, page);
    if (value == 0) { continue; } // 없으면 한 단계 거친 것을 찾는다
    let t = l.xy / width - 0.5;
    let i = vec2i(floor(t));
    let f = fract(t);
    let z = l.z - (width * 2.0) / DEPTH;
    // 이웃한 텍셀 아홉을 부드럽게 섞는다. 텍셀마다 표를 거치므로 페이지의 경계도 문제없다.
    var sum = 0.0;
    for (var y = -1; y <= 2; y++) {
      for (var x = -1; x <= 2; x++) {
        let w = vec2f(select(1.0, select(1 - f.x, f.x, x == 2), x == -1 || x == 2), select(1.0, select(1 - f.y, f.y, y == 2), y == -1 || y == 2));
        sum += w.x * w.y * lit(k, i + vec2i(x, y), z);
      }
    }
    h.shade = sum / 9;
    h.level = k;
    h.page = page;
    h.value = value;
    return h;
  }
  return h;
}
/// 보통의 그림자 맵 한 장.
fn plainShadow(p: vec3f, n: vec3f) -> f32 {
  let side = i32(scene.pool.y);
  let width = scene.opt.w / f32(side);
  let l = onLight(scene, p + n * width * 1.5);
  let c = onLight(scene, scene.eye.xyz + vec3f(0, 0, scene.opt.w * 0.36)).xy;
  let t = (l.xy - c) / width + f32(side) * 0.5 - 0.5;
  let i = vec2i(floor(t));
  let f = fract(t);
  if (any(i < vec2i(1)) || any(i >= vec2i(side - 2))) { return 1; }
  var sum = 0.0;
  for (var y = -1; y <= 2; y++) {
    for (var x = -1; x <= 2; x++) {
      let w = vec2f(select(1.0, select(1 - f.x, f.x, x == 2), x == -1 || x == 2), select(1.0, select(1 - f.y, f.y, y == 2), y == -1 || y == 2));
      let q = i + vec2i(x, y);
      sum += w.x * w.y * step(l.z - width * 1.5 / DEPTH, textureLoad(plain, vec2i(q.x, side - 1 - q.y), 0));
    }
  }
  return sum / 9;
}

fn hue(k: i32) -> vec3f {
  return array(vec3f(1.0, 0.35, 0.35), vec3f(1.0, 0.62, 0.25), vec3f(0.95, 0.88, 0.3), vec3f(0.4, 0.85, 0.4), vec3f(0.3, 0.8, 0.85), vec3f(0.35, 0.55, 1.0), vec3f(0.65, 0.45, 1.0), vec3f(0.95, 0.5, 0.85))[clamp(k, 0, 7)];
}
fn sky(d: vec3f) -> vec3f {
  let up = saturate(d.y);
  let s = max(dot(d, scene.sun.xyz), 0.0);
  return mix(vec3f(0.78, 0.8, 0.82), vec3f(0.28, 0.46, 0.75), pow(up, 0.55)) + vec3f(1.0, 0.8, 0.5) * (pow(s, 6.0) * 0.18 + pow(s, 900.0) * 4);
}
/// 페이지 표를 펼친 그림: 단계마다 32 x 32 칸.
fn sheet(px: vec2f) -> vec3f {
  let wide = scene.size.x > scene.size.y * 1.1;
  let grid = select(vec2f(2, 4), vec2f(4, 2), wide);
  let area = scene.size.xy * vec2f(0.96, select(0.86, 0.84, wide));
  let cell = min(area.x / grid.x, area.y / grid.y);
  let q = (px - vec2f((scene.size.x - cell * grid.x) * 0.5, scene.size.y * 0.15)) / cell;
  if (any(q < vec2f(0)) || any(q >= grid)) { return vec3f(0.05, 0.06, 0.09); }
  let k = i32(floor(q.x) + floor(q.y) * grid.x);
  let f = (fract(q) - 0.04) / 0.92;
  if (any(f < vec2f(0)) || any(f >= vec2f(1))) { return vec3f(0.05, 0.06, 0.09); }
  let g = vec2i(vec2f(f.x, 1 - f.y) * f32(SIDE));
  let value = find(k, scene.origins[k].xy + g);
  let line = any(fract(f * f32(SIDE)) < vec2f(0.12));
  if (value == 0) { return select(vec3f(0.09, 0.1, 0.15), vec3f(0.05, 0.06, 0.09), line); }
  let age = f32(value >> 16);
  return mix(hue(k), vec3f(1), exp(-age * 0.12)) * select(1.0, 0.65, line);
}
/// 저장소를 펼친 그림.
fn store(px: vec2f) -> vec3f {
  let side = min(scene.size.x * 0.94, scene.size.y * 0.8);
  let q = (px - vec2f((scene.size.x - side) * 0.5, scene.size.y * 0.15)) / side;
  if (any(q < vec2f(0)) || any(q >= vec2f(1))) { return vec3f(0.05, 0.06, 0.09); }
  let n = ceil(sqrt(scene.pool.z)); // 칸을 네모꼴로 늘어놓아 보여 준다
  let slot = i32(floor(q.y * n) * n + floor(q.x * n));
  if (f32(slot) >= scene.pool.z) { return vec3f(0.03, 0.035, 0.05); }
  let f = fract(q * n);
  if (any(f < vec2f(0.03)) || any(f > vec2f(0.97))) { return vec3f(0.05, 0.06, 0.09); }
  for (var e = 0; e < LEVELS * SIDE * SIDE; e++) {
    if (i32(pages[e] & 0xffffu) == slot + 1) {
      let k = e / (SIDE * SIDE);
      let d = textureLoad(pool, slotAt(u32(slot + 1)) + vec2i(f * PAGE), 0);
      let shade = saturate((0.52 - d) * DEPTH / 22);
      return hue(k) * (0.22 + 0.9 * shade);
    }
  }
  return vec3f(0.08, 0.09, 0.13);
}

@fragment fn fs(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let view = i32(scene.opt.y);
  if (view == 4) { return vec4f(sheet(at.xy), 1); }
  if (view == 5) { return vec4f(store(at.xy), 1); }
  let px = vec2i(at.xy);
  let d = textureLoad(depthMap, px, 0);
  let ray = normalize(world(scene, at.xy, 1) - scene.eye.xyz);
  if (d <= 0) { return vec4f(pow(sky(ray), vec3f(1 / 1.8)), 1); }
  let p = world(scene, at.xy, 0.05 / d);
  let n = normalize(textureLoad(normalMap, px, 0).xyz * 2 - 1);
  let base = textureLoad(colorMap, px, 0).rgb;
  let albedo = base * base;
  let facing = saturate(dot(n, scene.sun.xyz));
  var h = Hit(1, -1, 0, vec2i(0), 0);
  if (facing > 0 || view > 0) {
    if (scene.opt.x > 0.5) { h = virtualShadow(p, n); } else { h.shade = plainShadow(p, n); }
  }
  let ambient = mix(vec3f(0.2, 0.19, 0.17), vec3f(0.34, 0.42, 0.56), n.y * 0.5 + 0.5);
  var color = albedo * (ambient + vec3f(1.4, 1.22, 0.95) * facing * h.shade);
  color = mix(color, vec3f(0.7, 0.76, 0.83), 1 - exp(-distance(p, scene.eye.xyz) * 0.0045));
  color = pow(color, vec3f(1 / 1.8));
  if (view > 0 && scene.opt.x > 0.5) {
    let gray = vec3f(dot(color, vec3f(0.3, 0.6, 0.1)));
    if (h.level < 0) { return vec4f(gray, 1); } // 가장 거친 창보다도 먼 곳
    if (view == 1) { color = gray * mix(vec3f(1), hue(h.level), 0.75) * 1.15; }
    if (view == 2) { // 페이지마다 다른 색
      let r = fract(sin(dot(vec2f(h.page) + f32(h.level) * 7, vec2f(12.99, 78.2))) * 43758.5);
      color = gray * (0.6 + 0.6 * cos(6.2831853 * (r + vec3f(0, 0.33, 0.67))) + 0.35);
    }
    if (view == 3) { color = mix(gray * 0.75, vec3f(1.0, 0.25, 0.15), 0.75 * exp(-f32(h.value >> 16) * 0.35)); }
  }
  return vec4f(color, 1);
}
