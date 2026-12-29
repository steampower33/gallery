// 석상마다, 조각마다 하나씩 따로 묻는다. 이웃에게 물어볼 필요가 없다.
struct Visible { vertices: u32, count: atomic<u32>, a: u32, b: u32, triangles: atomic<u32>, c: u32, d: u32, e: u32, list: array<u32> }
@group(0) @binding(3) var<storage, read_write> visible: Visible;

// 이 공 안에서 생긴 오차가 화면에서 많아야 몇 픽셀인가
fn pixels(error: f32, sphere: vec4f, m: Placed) -> f32 {
  let d = length(toWorld(sphere.xyz, m) - u.lodEye) - sphere.w * m.scale;
  return error * m.scale * u.focal / max(d, 0.02);
}

@compute @workgroup_size(64) fn cull(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= u32(u.clusters)) { return; }
  let c = clusters[id.x];
  let m = placed[id.y];
  if (u.mode < 0.5) {
    if (c.level > 0u) { return; }
  } else {
    var tau = u.tau;
    if (u.mode > 1.5) { tau *= 0.6 + 0.8 * fract(sin(f32(id.x) * 12.9898) * 43758.5); } // 조각마다 제멋대로
    // 내 오차는 눈감을 만하고, 나를 넘겨받을 부모의 오차는 그렇지 않을 때만 내가 나선다
    if (pixels(c.error, c.sphere, m) > tau || pixels(c.parentError, c.parentSphere, m) <= tau) { return; }
  }
  // 화면 밖의 조각을 버린다
  let p = toWorld(c.sphere.xyz, m) - u.lodEye;
  let r = c.sphere.w * m.scale;
  let z = dot(p, u.forward);
  if (z < -r) { return; }
  if (abs(dot(p, u.right)) > z * u.tanX + r * sqrt(1.0 + u.tanX * u.tanX)) { return; }
  if (abs(dot(p, u.up)) > z * u.tanY + r * sqrt(1.0 + u.tanY * u.tanY)) { return; }

  let at = atomicAdd(&visible.count, 1u);
  if (at >= arrayLength(&visible.list)) { return; }
  visible.list[at] = (id.y << 16u) | id.x;
  atomicAdd(&visible.triangles, c.count);
}
