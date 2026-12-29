// 배우는 그림: 왼쪽 목표, 오른쪽 지금. 그 위에 타원의 테두리.
struct Plate { screen: vec2f, size: vec2f, left: vec2f, right: vec2f, outline: f32, count: f32, pad: vec2f }
@group(0) @binding(0) var<uniform> u: Plate;
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var goal: texture_2d<f32>;
@group(0) @binding(3) var now: texture_2d<f32>;

@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let a = (pos.xy - u.left) / u.size;
  let b = (pos.xy - u.right) / u.size;
  let ga = textureSampleLevel(goal, smp, a, 0.0).rgb;
  let nb = textureSampleLevel(now, smp, b, 0.0).rgb;
  if (all(a >= vec2f(0.0)) && all(a <= vec2f(1.0))) { return vec4f(ga, 1.0); }
  if (all(b >= vec2f(0.0)) && all(b <= vec2f(1.0))) { return vec4f(nb, 1.0); }
  return vec4f(0.05, 0.06, 0.09, 1.0);
}
