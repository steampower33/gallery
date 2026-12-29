// 정렬할 열쇠를 적는다. 먼 것이 앞에 오도록 거리를 뒤집어 20비트 정수로 만든다.
@group(0) @binding(2) var<storage, read_write> keys: array<u32>;
@group(0) @binding(3) var<storage, read_write> order: array<u32>;

@compute @workgroup_size(64) fn depth(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= u32(u.count)) { return; }
  let z = dot(splats[id.x].pos - u.eye, u.forward);
  let t = clamp((z - u.near) / (u.far - u.near), 0.0, 1.0);
  keys[id.x] = u32((1.0 - t) * 1048575.0);
  order[id.x] = id.x;
}
