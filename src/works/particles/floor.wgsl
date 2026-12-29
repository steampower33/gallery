@group(0) @binding(0) var<uniform> u: Uniforms;
@fragment fn fs(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let bg = vec3f(0.035, 0.042, 0.065);
  if (u.scene > 1.5) { return vec4f(bg, 1.0); }
  let ndc = (at.xy / u.screen * 2.0 - 1.0) * vec2f(1.0, -1.0);
  let d = normalize(u.forward + u.right * ndc.x / u.scale.x + u.up * ndc.y / u.scale.y);
  let t = u.eye.y / max(-d.y, 0.001);
  let p = u.eye + d * t;
  let w = fwidth(p.xz) * 1.2;
  if (d.y >= -0.001) { return vec4f(bg, 1.0); }
  let g = abs(fract(p.xz * 2.0 - 0.5) - 0.5) * 0.5;
  let line = max(1.0 - smoothstep(0.0, w.x, g.x), 1.0 - smoothstep(0.0, w.y, g.y));
  return vec4f(mix(bg, vec3f(0.11, 0.12, 0.16) + line * 0.07, exp(-t * 0.16)), 1.0);
}
