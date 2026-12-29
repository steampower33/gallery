// 화면의 점마다 필요한 페이지에 표시한다. 네 픽셀에 하나씩, 프레임마다 자리를 옮겨 가며 본다.
@group(0) @binding(0) var<uniform> scene: Scene;
@group(0) @binding(1) var depthMap: texture_depth_2d;
@group(0) @binding(2) var<storage, read_write> marks: array<atomic<u32>>;

fn need(p: vec3f, level: i32) {
  let l = onLight(scene, p).xy;
  for (var k = level; k < LEVELS; k++) {
    let e = entry(scene, k, vec2i(floor(l / (FINEST * PAGE * exp2(f32(k))))));
    if (e >= 0) { atomicStore(&marks[e], 1); return; }
  }
}
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let n = u32(scene.opt.z);
  let pixel = id.xy * 4 + vec2u(n % 4, (n / 4) % 4);
  if (any(pixel >= vec2u(scene.size.xy))) { return; }
  let d = textureLoad(depthMap, pixel, 0);
  if (d <= 0) { return; } // 하늘
  let p = world(scene, vec2f(pixel) + 0.5, 0.05 / d);
  let level = wanted(scene, p);
  need(p, level);
  need(p, min(level + 3, LEVELS - 1)); // 급할 때 대신 쓸 거친 것
}
