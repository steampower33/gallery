@group(0) @binding(0) var bigHeight: texture_2d<f32>;
@group(0) @binding(1) var bigShape: texture_2d<f32>;
@group(0) @binding(2) var height: texture_storage_2d<r32float, write>;
@group(0) @binding(3) var shape: texture_storage_2d<rgba16float, write>;
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let p = id.xy * 2u;
  var h = vec4f(0.0);
  var s = vec4f(0.0);
  for (var i = 0u; i < 4u; i++) {
    let q = p + vec2u(i & 1u, i >> 1u);
    h += textureLoad(bigHeight, q, 0) * 0.25;
    s += textureLoad(bigShape, q, 0) * 0.25;
  }
  textureStore(height, id.xy, h);
  textureStore(shape, id.xy, s);
}
