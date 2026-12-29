// 글자 그리기. 그림, 거리장, 세 채널 거리장, 곡선을 바로 풀기의 네 가지를 한 셰이더에서 견준다.
struct Scene {
  size: vec4f,    // 화면 크기, 화면 배율, 장면
  glyph: vec4f,   // 글자 번호, 텍스처 한 변의 텍셀 수, 거리 범위, 시간
  opt: vec4f,     // 방법, 가장자리의 폭, 굵은 픽셀의 크기, 등고선
  fx: vec4f,      // 테두리, 빛무리, 그림자, 굵기
  frame: vec4f,   // 글자 칸의 왼쪽 아래 자리와 크기 (픽셀)
  probe: vec4f,   // 재 보는 점, 만난 곳의 수
  cam: vec4f,     // 벽을 보는 자리와 기울기
  ranges: array<vec4f, 3>, // 글자마다 곡선의 시작과 수
  hits: array<vec4f, 8>,
}
@group(0) @binding(0) var<uniform> scene: Scene;
@group(0) @binding(1) var smooth_: sampler;
@group(0) @binding(2) var field: texture_2d_array<f32>;
@group(0) @binding(3) var bitmap: texture_2d_array<f32>;
@group(0) @binding(4) var lines: texture_2d<f32>;
@group(0) @binding(5) var<storage, read> curves: array<vec2f>; // 점 셋씩

fn median(c: vec3f) -> f32 { return max(min(c.r, c.g), min(max(c.r, c.g), c.b)); }

/// 곡선을 바로 풀기: 픽셀에서 광선을 가로로 쏘아, 윤곽을 드나든 횟수를 픽셀 안의 비율까지 헤아려 센다.
fn sweep(p: vec2f, perEm: f32, which: u32, flip: bool) -> f32 {
  let range = scene.ranges[which];
  var sum = 0.0;
  for (var i = u32(range.x); i < u32(range.x + range.y); i++) {
    var a = curves[i * 3] - p;
    var b = curves[i * 3 + 1] - p;
    var c = curves[i * 3 + 2] - p;
    if (flip) { a = vec2f(a.y, -a.x); b = vec2f(b.y, -b.x); c = vec2f(c.y, -c.x); }
    if (max(max(a.x, b.x), c.x) * perEm < -0.5) { continue; } // 모두 왼쪽에 있으면 볼 것 없다
    // 세 점이 광선의 위인지 아래인지만으로, 어느 근을 셀지가 정해진다
    let code = (0x2E74u >> (select(0u, 2u, a.y > 0) + select(0u, 4u, b.y > 0) + select(0u, 8u, c.y > 0))) & 3u;
    if (code == 0u) { continue; }
    let q = a - 2 * b + c;
    let r = a - b;
    let s = sqrt(max(r.y * r.y - q.y * a.y, 0.0));
    var t = vec2f(r.y - s, r.y + s) / q.y;
    if (abs(q.y) < 1e-6) { t = vec2f(a.y / (2 * r.y)); }
    let x = (q.x * t - 2 * r.x) * t + a.x;
    if ((code & 1u) != 0) { sum += saturate(x.x * perEm + 0.5); }
    if ((code & 2u) != 0) { sum -= saturate(x.y * perEm + 0.5); }
  }
  return sum;
}
fn exact(p: vec2f, perEm: f32, which: u32) -> f32 {
  return saturate((abs(sweep(p, perEm, which, false)) + abs(sweep(p, perEm, which, true))) * 0.5);
}

/// 글자 칸의 자리 p 에서 덮인 정도. perEm 은 글자 하나가 차지하는 픽셀 수.
fn cover(p: vec2f, perEm: f32, which: u32) -> f32 {
  let kind = scene.opt.x;
  if (kind > 2.5) { return exact(p, perEm, which); }
  let uv = vec2f(p.x, p.y + 0.14);
  if (any(uv < vec2f(0)) || any(uv > vec2f(1))) { return 0; }
  if (kind < 0.5) { return textureSampleLevel(bitmap, smooth_, uv, which, 0).r; }
  let s = textureSampleLevel(field, smooth_, uv, which, 0);
  let d = select(s.a, median(s.rgb), kind > 1.5) - 0.5;       // 0 이 윤곽
  let pixels = scene.glyph.z * perEm;                          // 0..1 이 화면에서 몇 픽셀인가
  if (scene.opt.y <= 0) { return step(0.0, d); }
  return saturate(d * max(pixels, 1.0) / scene.opt.y + 0.5);   // 윤곽 둘레 한 픽셀만 섞는다
}

fn over(under: vec3f, color: vec3f, a: f32) -> vec3f { return mix(under, color, saturate(a)); }
fn stroke(p: vec2f, a: vec2f, b: vec2f, width: f32) -> f32 {
  let d = b - a;
  let t = saturate(dot(p - a, d) / max(dot(d, d), 1e-9));
  return saturate(width * 0.5 + 0.5 - length(p - a - d * t));
}
fn disc(p: vec2f, c: vec2f, r: f32) -> f32 { return saturate(r + 0.5 - length(p - c)); }

const INK = vec3f(0.93, 0.94, 0.97);
const PAPER = vec3f(0.055, 0.063, 0.09);

/// 비스듬한 벽에 걸린 글줄. 거리장 하나로 글자와 테두리와 빛무리를 낸다.
fn wall(px: vec2f) -> vec3f {
  let s = (px - scene.size.xy * vec2f(0.5, 0.52)) / scene.size.y * vec2f(1, -1);
  let near = scene.cam.z;
  let yaw = scene.cam.w;
  let ray = normalize(vec3f(s.x * cos(yaw) + sin(yaw), s.y, cos(yaw) - s.x * sin(yaw)));
  let t = near / max(ray.z, 0.02);
  let hit = vec2f(scene.cam.x - tan(yaw) * near, scene.cam.y) + ray.xy * t;
  let grad = max(fwidth(hit.x), fwidth(hit.y));
  // 벽돌
  let brick = hit * vec2f(5, 10) + vec2f(select(0.0, 0.5, (i32(floor(hit.y * 10)) & 1) == 1), 0);
  let q = abs(fract(brick) - 0.5);
  let joint = max(smoothstep(0.46, 0.49, q.x), smoothstep(0.42, 0.48, q.y));
  let tone = fract(sin(dot(floor(brick), vec2f(12.99, 78.2))) * 43758.5);
  var color = mix(vec3f(0.12, 0.085, 0.085) * (0.75 + tone * 0.5), vec3f(0.045), joint * 0.7);
  let uv = vec2f(hit.x * 0.5 + 0.5, 0.5 - hit.y);
  let in = all(uv > vec2f(0)) && all(uv < vec2f(1));
  let s0 = textureSampleLevel(lines, smooth_, uv, 0);
  if (!in) { return color * (1 - smoothstep(0.0, 6.0, t)); }
  let big = uv.y < 0.56;
  let neon = select(vec3f(0.25, 0.85, 1.0), vec3f(1.0, 0.36, 0.55), big);
  if (scene.opt.x < 0.5) { return over(color, INK, s0.r); }
  let d = (s0.a - 0.5) * scene.glyph.z;    // 벽에서의 거리
  let shadow = (textureSampleLevel(lines, smooth_, uv - vec2f(0.004, 0.012), 0).a - 0.5) * scene.glyph.z;
  color *= 1 - 0.6 * smoothstep(-0.02, 0.01, shadow);
  let flicker = 0.93 + 0.07 * sin(scene.glyph.w * 9) * step(0.985, fract(scene.glyph.w * 0.21));
  let fade = smoothstep(-0.5, -0.05, d / scene.glyph.z); // 적어 둔 거리가 끝나는 곳에서 0 이 되게 한다
  color += neon * (0.55 * exp(min(d, 0.0) * 42) + 0.22 * exp(min(d, 0.0) * 14)) * fade * flicker;
  let w = max(grad, 1e-5);
  let tube = saturate(d / w + 0.5);
  color = over(color, neon * 0.75 + 0.12, tube);
  return over(color, mix(neon, vec3f(1), 0.82), saturate((d - 0.009) / w + 0.5));
}

@fragment fn fs(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let view = i32(scene.size.w);
  let dpr = scene.size.z;
  let which = u32(scene.glyph.x);
  let perEm = scene.frame.z;
  let wallColor = wall(at.xy); // 미분을 쓰므로 갈라지기 전에 부른다
  if (view == 0) { return vec4f(pow(wallColor, vec3f(1 / 1.6)), 1); }

  if (view == 2) { // 크기를 바꿔 가며 늘어놓기
    var y = at.y - scene.size.y * 0.25;
    var size = 9.0 * dpr;
    for (var i = 0; i < 9; i++) {
      if (y < size * 1.15) {
        let x = at.x - scene.size.x * 0.06;
        let cell = floor(x / size);
        if (y < 0 || x < 0 || at.x > scene.size.x * 0.94) { return vec4f(PAPER, 1); }
        let p = vec2f(x / size - cell, 0.86 - y / size);
        return vec4f(over(PAPER, INK, cover(p, size, u32(cell) % 3)), 1);
      }
      y -= size * 1.15;
      size = floor(size * 1.45);
    }
    return vec4f(PAPER, 1);
  }

  // 글자 하나를 크게
  let cell = scene.opt.z;
  var px = at.xy;
  if (cell > 0) { px = (floor(px / cell) + 0.5) * cell; } // 화면의 픽셀을 굵게 보여 준다
  let p = vec2f(px.x - scene.frame.x, scene.frame.y - px.y) / perEm;
  let here = vec2f(at.x - scene.frame.x, scene.frame.y - at.y) / perEm;
  var color = PAPER;
  let box = here + vec2f(0, 0.14);
  let shown = all(box > vec2f(0)) && all(box < vec2f(1));
  if (shown && (view == 1 || view == 4)) { color = vec3f(0.075, 0.085, 0.12); }

  if (view == 1) {
    let per = select(perEm, perEm / cell, cell > 0);
    if (scene.opt.w > 0.5 && shown) {
      // 거리장 자체를 본다: 안은 붉게, 밖은 푸르게
      let s = textureSampleLevel(field, smooth_, box, which, 0);
      if (scene.opt.x > 1.5) { return vec4f(s.rgb, 1); }
      let d = (s.a - 0.5) * scene.glyph.z;
      let bands = 0.75 + 0.25 * cos(d * 6.2831853 / 0.025);
      color = select(vec3f(0.2, 0.45, 0.95), vec3f(1.0, 0.5, 0.25), d > 0) * (1 - exp(-abs(d) * 26) * 0.8) * bands;
      return vec4f(over(color, vec3f(1), 1 - smoothstep(0.0, 2.2 * dpr / perEm, abs(d))), 1);
    }
    let s = textureSampleLevel(field, smooth_, box, which, 0);
    let d = (s.a - 0.5) * scene.glyph.z;
    if (scene.fx.z > 0 && shown) {
      let t = textureSampleLevel(field, smooth_, box + vec2f(-0.03, 0.03) * scene.fx.z, which, 0);
      color *= 1 - 0.85 * smoothstep(-0.03, 0.02, (t.a - 0.5) * scene.glyph.z);
    }
    if (scene.fx.y > 0 && shown) { color += vec3f(0.2, 0.75, 1.0) * scene.fx.y * smoothstep(-0.12, 0.0, d) * exp(min(d, 0.0) * 28); }
    if (scene.fx.x > 0 && shown) { color = over(color, vec3f(1.0, 0.42, 0.3), (d + scene.fx.x) * perEm + 0.5); }
    if (scene.fx.w != 0 && shown) { return vec4f(over(color, INK, (d + scene.fx.w) * perEm + 0.5), 1); }
    return vec4f(over(color, INK, cover(p, per, which)), 1);
  }

  // 윤곽과 점, 안팎 가리기
  color = over(color, vec3f(0.25, 0.31, 0.45), exact(here, perEm, which));
  let range = scene.ranges[which];
  var line = 0.0;
  var handle = 0.0;
  var on = 0.0;
  var off = 0.0;
  let q = here * perEm;
  for (var i = u32(range.x); i < u32(range.x + range.y); i++) {
    let a = curves[i * 3] * perEm;
    let b = curves[i * 3 + 1] * perEm;
    let c = curves[i * 3 + 2] * perEm;
    let bend = length(a - 2 * b + c) > 0.01 * perEm;
    if (!bend) { line = max(line, stroke(q, a, c, 2 * dpr)); }
    else {
      var before = a;
      for (var k = 1; k <= 12; k++) {
        let t = f32(k) / 12;
        let next = mix(mix(a, b, t), mix(b, c, t), t);
        line = max(line, stroke(q, before, next, 2 * dpr));
        before = next;
      }
      handle = max(handle, max(stroke(q, a, b, dpr), stroke(q, b, c, dpr)));
      off = max(off, disc(q, b, 5.5 * dpr) - disc(q, b, 3 * dpr));
    }
    on = max(on, disc(q, a, 5 * dpr));
  }
  color = over(color, vec3f(0.62, 0.68, 0.85), line);
  if (view == 3) {
    color = over(color, vec3f(0.75, 0.55, 0.3), handle * 0.8);
    color = over(color, vec3f(0.4, 0.75, 1.0), on);
    color = over(color, vec3f(1.0, 0.7, 0.3), off);
  } else {
    let e = scene.probe.xy * perEm;
    color = over(color, vec3f(1.0, 0.82, 0.4), stroke(q, e, vec2f(1.02 * perEm, e.y), 2 * dpr));
    for (var i = 0; i < i32(scene.probe.z); i++) {
      let h = scene.hits[i];
      color = over(color, select(vec3f(1.0, 0.42, 0.38), vec3f(0.45, 0.85, 0.5), h.y > 0), disc(q, vec2f(h.x * perEm, e.y), 7 * dpr));
    }
    color = over(color, vec3f(1), disc(q, e, 8 * dpr));
    color = over(color, select(vec3f(0.95, 0.35, 0.3), vec3f(0.3, 0.75, 0.4), scene.probe.w > 0.5), disc(q, e, 6 * dpr));
  }
  return vec4f(color, 1);
}
