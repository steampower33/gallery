// 밝은 곳을 번지게 하고, 색을 다듬어 화면에 낸다.
struct P { bloom: f32, punch: f32, gray: f32, time: f32, center: vec2f, dim: f32, pad: f32 }
@group(0) @binding(0) var smp: sampler;
@group(0) @binding(1) var a: texture_2d<f32>;
@group(0) @binding(2) var b: texture_2d<f32>;
@group(0) @binding(3) var<uniform> p: P;
struct V { @builtin(position) pos: vec4f, @location(0) uv: vec2f }
@vertex fn full(@builtin(vertex_index) i: u32) -> V {
  let q = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return V(vec4f(q * 2.0 - 1.0, 0.0, 1.0), vec2f(q.x, 1.0 - q.y));
}
fn four(uv: vec2f, r: f32) -> vec3f {
  let e = r / vec2f(textureDimensions(a));
  return (textureSampleLevel(a, smp, uv + e * vec2f(-1, -1), 0.0).rgb + textureSampleLevel(a, smp, uv + e * vec2f(1, -1), 0.0).rgb
    + textureSampleLevel(a, smp, uv + e * vec2f(-1, 1), 0.0).rgb + textureSampleLevel(a, smp, uv + e * vec2f(1, 1), 0.0).rgb) * 0.25;
}
@fragment fn bright(v: V) -> @location(0) vec4f {
  let c = min(four(v.uv, 1.0), vec3f(6.0));
  let m = max(c.r, max(c.g, c.b));
  return vec4f(c * smoothstep(0.55, 1.3, m), 1.0);
}
@fragment fn down(v: V) -> @location(0) vec4f { return vec4f(four(v.uv, 1.0) * 0.5 + textureSampleLevel(a, smp, v.uv, 0.0).rgb * 0.5, 1.0); }
@fragment fn rise(v: V) -> @location(0) vec4f { return vec4f(four(v.uv, 0.8) * 0.8, 1.0); }
@fragment fn show(v: V) -> @location(0) vec4f {
  let d = v.uv - p.center;
  let shift = d * p.punch * 0.008;
  var c = vec3f(textureSampleLevel(a, smp, v.uv - shift, 0.0).r, textureSampleLevel(a, smp, v.uv, 0.0).g, textureSampleLevel(a, smp, v.uv + shift, 0.0).b);
  if (p.bloom > 0.0) { c += textureSampleLevel(b, smp, v.uv, 0.0).rgb * p.bloom; }
  c = mix(c, vec3f(dot(c, vec3f(0.3, 0.55, 0.15))) * vec3f(1.0, 0.85, 0.9), p.gray);
  let e = v.uv - 0.5;
  c *= (1.0 - dot(e, e) * 0.7) * p.dim;
  c = 1.0 - exp(-c * 1.5);
  let grain = fract(sin(dot(v.pos.xy, vec2f(12.9898, 78.233))) * 43758.5453) - 0.5;
  return vec4f(pow(c, vec3f(1.0 / 1.6)) + grain / 200.0, 1.0);
}
