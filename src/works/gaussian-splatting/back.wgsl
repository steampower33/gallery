@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let p = pos.xy / u.screen;
  return vec4f(mix(vec3f(0.13, 0.15, 0.2), vec3f(0.05, 0.055, 0.08), p.y) + 0.05 * exp(-6.0 * dot(p - 0.45, p - 0.45)), 1.0);
}
