// 멀리서 볼 작은 그림: 넷을 평균 내어 하나로
@group(0) @binding(0) var big: texture_2d_array<f32>;
@group(0) @binding(1) var small: texture_storage_2d_array<rgba16float, write>;
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let p = id.xy * 2u;
  let s = textureLoad(big, p, id.z, 0) + textureLoad(big, p + vec2u(1, 0), id.z, 0) + textureLoad(big, p + vec2u(0, 1), id.z, 0) + textureLoad(big, p + vec2u(1, 1), id.z, 0);
  textureStore(small, id.xy, id.z, s * 0.25);
}
