// 깎은 땅을 그림으로 옮긴다: 높이, 그리고 기울기와 물길
const N = __N__i;
@group(0) @binding(0) var<storage, read> land: array<vec4f>;
@group(0) @binding(1) var heights: texture_storage_2d<r32float, write>;
@group(0) @binding(2) var shapes: texture_storage_2d<rgba16float, write>;
fn at(p: vec2i) -> vec4f { let q = (p + N) % N; return land[q.y * N + q.x]; }
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let p = vec2i(id.xy);
  let me = at(p);
  textureStore(heights, p, vec4f(me.x, 0.0, 0.0, 0.0));
  let slope = vec2f(at(p + vec2i(1, 0)).x - at(p - vec2i(1, 0)).x, at(p + vec2i(0, 1)).x - at(p - vec2i(0, 1)).x) * 0.5;
  textureStore(shapes, p, vec4f(slope, log2(max(me.y, 1.0)), me.x));
}
