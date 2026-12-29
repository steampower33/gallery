// 상자와 바닥과 표시용 막대. color.w: 0 빛을 받는다, 1 그대로 칠한다, 2 바닥, 3 바닥의 그림자
struct U { camera: mat4x4f, eye: vec4f, sun: vec4f }
@group(0) @binding(0) var<uniform> u: U;
struct V { @builtin(position) clip: vec4f, @location(0) at: vec3f, @location(1) n: vec3f, @location(2) color: vec4f, @location(3) uv: vec4f }
@vertex fn vs(@location(0) at: vec3f, @location(1) n: vec3f, @location(2) color: vec4f, @location(3) uv: vec4f) -> V {
  return V(u.camera * vec4f(at, 1), at, n, color, uv);
}
@fragment fn fs(v: V) -> @location(0) vec4f {
  let w = fwidth(v.at.xz);
  let g = abs(fract(v.at.xz + 0.5) - 0.5) / max(w, vec2f(1e-4));
  let far = length(v.at.xz - u.eye.xz);
  if (v.color.w > 0.5 && v.color.w < 1.5) { return vec4f(v.color.rgb, 1); }
  let fog = exp(-far * 0.045);
  if (v.color.w > 1.5) {
    var c = mix(vec3f(0.2, 0.22, 0.29), vec3f(0.29, 0.32, 0.41), saturate(1.2 - min(g.x, g.y)) * 0.7);
    if (v.color.w > 2.5) { c = vec3f(0.115, 0.125, 0.175); }
    return vec4f(mix(vec3f(0.105, 0.115, 0.165), c, fog), 1);
  }
  let n = normalize(v.n);
  let view = normalize(u.eye.xyz - v.at);
  let edge = min((1 - abs(v.uv.x)) * v.uv.z, (1 - abs(v.uv.y)) * v.uv.w);
  let rim = smoothstep(0.0, 0.022, edge);
  let lit = max(dot(n, u.sun.xyz), 0.0);
  let sky = mix(vec3f(0.2, 0.19, 0.22), vec3f(0.42, 0.48, 0.62), n.y * 0.5 + 0.5);
  let low = mix(0.72, 1.0, saturate(v.at.y * 1.6 + 0.2));
  var c = v.color.rgb * v.color.rgb * (sky * low + vec3f(1.35, 1.2, 1.0) * lit) * mix(0.6, 1.0, rim);
  c += vec3f(0.3) * pow(max(dot(n, normalize(view + u.sun.xyz)), 0.0), 40.0) * lit;
  return vec4f(sqrt(c / (1 + c * 0.2)), 1);
}
