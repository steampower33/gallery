struct Plate { screen: vec2f, size: vec2f, left: vec2f, right: vec2f, outline: f32, count: f32, pad: vec2f }
@group(0) @binding(0) var<uniform> u: Plate;
@group(0) @binding(1) var<storage, read> blobs: array<f32>;
@vertex fn vs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> @builtin(position) vec4f {
  let o = i * 8u;
  let t = f32((v + 1u) / 2u) / 20.0 * 6.2831853;
  let p = vec2f(cos(t) * exp(blobs[o + 2u]), sin(t) * exp(blobs[o + 3u])) * 1.2;
  let c = cos(blobs[o + 4u]);
  let s = sin(blobs[o + 4u]);
  let at = vec2f(blobs[o], blobs[o + 1u]) + vec2f(c * p.x - s * p.y, s * p.x + c * p.y);
  let pixel = u.right + clamp(at / vec2f(96.0, 64.0), vec2f(0.0), vec2f(1.0)) * u.size;
  return vec4f(pixel / u.screen * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0), 0.0, 1.0);
}
@fragment fn fs() -> @location(0) vec4f { return vec4f(0.5, 0.5, 0.5, 0.5); }
