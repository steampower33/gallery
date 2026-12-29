struct Uniforms { camera: mat4x4f, eye: vec3f, _p: f32 }
@group(0) @binding(0) var<uniform> u: Uniforms;
struct V { @builtin(position) pos: vec4f, @location(0) world: vec3f, @location(1) normal: vec3f, @location(2) color: vec4f }

@vertex fn vs(@location(0) pos: vec3f, @location(1) normal: vec3f, @location(2) color: vec4f) -> V {
  return V(u.camera * vec4f(pos, 1.0), pos, normal, color);
}

@fragment fn fs(v: V) -> @location(0) vec4f {
  if (v.color.a < 0.5) { return vec4f(v.color.rgb, 1.0); } // 빛을 받지 않는 것 (바닥, 그림자, 이음)
  let eye = normalize(u.eye - v.world);
  var n = normalize(v.normal);
  if (dot(n, eye) < 0.0) { n = -n; } // 천은 양면이 다 보인다
  let sun = normalize(vec3f(0.45, 0.9, 0.55));
  let light = max(dot(n, sun), 0.0) * 0.85 + 0.28 + 0.14 * n.y;
  let sheen = pow(1.0 - max(dot(n, eye), 0.0), 3.0) * 0.18; // 비스듬한 곳의 보풀 빛
  return vec4f(pow(v.color.rgb * light + sheen, vec3f(1.0 / 2.2)), 1.0);
}
