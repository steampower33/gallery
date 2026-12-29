// 원본과 압축한 그림을 나란히 보여 준다. 도형 목록으로 블록 그림도 그린다.
struct View {
  size: vec4f,   // 화면 크기, 배율, 보기
  frame: vec4f,  // 그림의 왼쪽 위 자리, 텍셀 하나의 픽셀 수, 나눔선
  opt: vec4f,    // 그림의 종류, 형식, 도형 수, 오차 보기
  more: vec4f,   // 격자, 시간, 고른 블록
}
struct Shape { at: vec4f, color: vec4f } // color.w > 0 굵기가 w 인 선, 0 네모, < 0 반지름이 -w 인 원
@group(0) @binding(0) var<uniform> view: View;
@group(0) @binding(1) var original: texture_2d<f32>;
@group(0) @binding(2) var packed: texture_2d<f32>;
@group(0) @binding(3) var<storage, read> shapes: array<Shape>;

const BACK = vec3f(0.05, 0.06, 0.09);

/// 법선 맵은 빛을 비춰 본다. 형식이 BC5 면 가로와 세로만 있으므로 셋째를 셈해 낸다.
fn relight(c: vec4f, uv: vec2f, two: bool) -> vec3f {
  var n = c.xyz * 2 - 1;
  if (two) { n = vec3f(n.xy, sqrt(max(0.0, 1 - dot(n.xy, n.xy)))); }
  n = normalize(n);
  let p = vec3f(uv.x * 2 - 1, 1 - uv.y * 2, 0);
  let lamp = vec3f(0.75 * cos(view.more.y * 0.7), 0.75 * sin(view.more.y * 0.9), 0.55);
  let l = normalize(lamp - p);
  let h = normalize(l + vec3f(0, 0, 1));
  let fall = 1.0 / (0.5 + dot(lamp - p, lamp - p));
  return (vec3f(0.2, 0.24, 0.32) + vec3f(0.75, 0.66, 0.5) * max(dot(n, l), 0.0) * fall * 1.6) * 0.6 + vec3f(1.0, 0.93, 0.8) * pow(max(dot(n, h), 0.0), 60.0) * fall * 1.3;
}
fn show(c: vec4f, uv: vec2f, two: bool, texel: vec2i) -> vec3f {
  let kind = i32(view.opt.x);
  if (kind == 2) { return relight(c, uv, two); }
  if (kind == 3) {
    let check = select(0.16, 0.25, ((texel.x / 16 + texel.y / 16) & 1) == 1);
    return mix(vec3f(check, check, check * 1.15), c.rgb, c.a);
  }
  return c.rgb;
}
@fragment fn fs(@builtin(position) at: vec4f) -> @location(0) vec4f {
  var color = BACK;
  if (view.size.w < 0.5) {
    let q = (at.xy - view.frame.xy) / view.frame.z;
    let texel = vec2i(floor(q));
    let side = vec2i(textureDimensions(original));
    if (all(q >= vec2f(0)) && all(texel < side)) {
      let a = textureLoad(original, texel, 0);
      let b = textureLoad(packed, texel, 0);
      let two = i32(view.opt.y) == 3;
      let uv = q / vec2f(side);
      let left = show(a, uv, false, texel);
      let right = show(b, uv, two, texel);
      color = select(right, left, at.x < view.frame.w);
      if (view.opt.w > 0.5 && at.x >= view.frame.w) { color = min(vec3f(1), abs(left - right) * 8); }
      if (view.more.x > 0.5 && view.frame.z > 2) {
        let g = fract(q / 4) * 4 * view.frame.z;
        if (g.x < view.size.z || g.y < view.size.z) { color = mix(color, vec3f(1), 0.3); }
      }
    }
    if (abs(at.x - view.frame.w) < view.size.z) { color = vec3f(1, 0.82, 0.4); }
  }
  for (var i = 0; i < i32(view.opt.z); i++) {
    let s = shapes[i];
    var a = 0.0;
    if (s.color.w == 0) { a = select(0.0, 1.0, all(at.xy >= s.at.xy) && all(at.xy < s.at.zw)); }
    else if (s.color.w < 0) { a = saturate(-s.color.w + 0.5 - distance(at.xy, s.at.xy)); }
    else {
      let d = s.at.zw - s.at.xy;
      let t = saturate(dot(at.xy - s.at.xy, d) / max(dot(d, d), 1e-6));
      a = saturate(s.color.w * 0.5 + 0.5 - length(at.xy - s.at.xy - d * t));
    }
    color = mix(color, s.color.rgb, a);
  }
  return vec4f(color, 1);
}
