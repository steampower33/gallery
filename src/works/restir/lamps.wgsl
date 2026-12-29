// 등불 자체를 작은 빛 번짐으로 덧그린다.
@group(0) @binding(1) var<storage, read> lights: array<Light>;
@group(0) @binding(2) var<storage, read> surfaces: array<Surface>;
struct V { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) color: vec3f, @location(2) far: f32 }
@vertex fn vs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> V {
  let l = lights[i];
  let r = l.pos - u.eye;
  let z = dot(r, u.forward);
  var corners = array<vec2f, 4>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0), vec2f(1.0, 1.0));
  let uv = corners[v];
  let size = clamp(26.0 / sqrt(u.lights) * 0.045, 0.012, 0.09);
  let p = vec2f(dot(r, u.right) + uv.x * size, dot(r, u.up) + uv.y * size);
  var out: V;
  out.pos = vec4f(p.x / (u.tan * u.wide), p.y / u.tan, z * 0.5, z);
  if (z < 0.05) { out.pos = vec4f(2.0, 2.0, 2.0, 1.0); }
  out.uv = uv;
  out.color = l.color;
  out.far = length(r);
  return out;
}
@fragment fn fs(in: V) -> @location(0) vec4f {
  let c = vec2u(clamp(in.pos.xy / u.screen * u.size, vec2f(0.0), u.size - 1.0));
  let hidden = surfaces[c.y * u32(u.size.x) + c.x].far < in.far - 0.05;
  let r = dot(in.uv, in.uv);
  if (hidden || r > 1.0 || u.view > 0.5) { discard; }
  let core = smoothstep(0.25, 0.12, r);
  return vec4f(in.color * (1.0 - r) * (1.0 - r) * 0.6 + core * (0.4 + 0.6 * in.color), core);
}
