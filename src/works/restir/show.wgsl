@group(0) @binding(1) var<storage, read> image: array<vec4f>;

fn tone(c: vec3f) -> vec3f {
  let x = c * 1.1;
  return pow(clamp(x * (2.51 * x + 0.03) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0.0), vec3f(1.0)), vec3f(1.0 / 2.2));
}
@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let c = vec2u(clamp(pos.xy / u.screen * u.size, vec2f(0.0), u.size - 1.0));
  let v = image[c.y * u32(u.size.x) + c.x];
  if (u.view > 0.5) { // 이 픽셀이 지금까지 본 셈인 후보의 수
    let t = clamp(log2(max(v.w, 1.0)) / 12.0, 0.0, 1.0);
    return vec4f(mix(mix(vec3f(0.06, 0.08, 0.2), vec3f(0.8, 0.25, 0.4), smoothstep(0.0, 0.6, t)), vec3f(1.0, 0.9, 0.5), smoothstep(0.55, 1.0, t)), 1.0);
  }
  return vec4f(tone(v.rgb), 1.0);
}
