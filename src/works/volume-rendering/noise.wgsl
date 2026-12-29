// 구름과 불꽃에 쓸 노이즈를 3차원 텍스처에 한 번만 구워 둔다. 되풀이해 깔아도 이음매가 없게 격자를 감는다.
@group(0) @binding(0) var baked: texture_storage_3d<rgba8unorm, write>;

fn hash3(c: vec3i, wrap: i32) -> vec3f {
  let w = vec3u(((c % wrap) + wrap) % wrap);
  var v = w * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> vec3u(16u);
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return vec3f(v & vec3u(0xffffu)) / 65535.0;
}

// 칸마다 점을 하나씩 뿌리고 가장 가까운 점까지의 거리를 뒤집는다. 뭉게뭉게한 덩어리가 된다.
fn puffy(p: vec3f, wrap: i32) -> f32 {
  let q = p * f32(wrap);
  let cell = vec3i(floor(q));
  var best = 9.0;
  for (var i = 0; i < 27; i++) {
    let c = cell + vec3i(i % 3, (i / 3) % 3, i / 9) - 1;
    best = min(best, distance(q, vec3f(c) + hash3(c, wrap)));
  }
  return 1.0 - min(best, 1.0);
}

fn soft(p: vec3f, wrap: i32) -> f32 {
  let q = p * f32(wrap);
  let c = vec3i(floor(q));
  let f = fract(q);
  let u = f * f * (3.0 - 2.0 * f);
  var sum = 0.0;
  for (var i = 0; i < 8; i++) {
    let o = vec3i(i & 1, (i >> 1) & 1, (i >> 2) & 1);
    let w = mix(1.0 - u, u, vec3f(o));
    sum += hash3(c + o, wrap).x * w.x * w.y * w.z;
  }
  return sum;
}

@compute @workgroup_size(4, 4, 4) fn bake(@builtin(global_invocation_id) id: vec3u) {
  let p = (vec3f(id) + 0.5) / vec3f(textureDimensions(baked));
  let cloud = puffy(p, 4) * 0.6 + puffy(p, 8) * 0.27 + puffy(p, 16) * 0.13;
  let flame = soft(p, 4) * 0.55 + soft(p, 8) * 0.3 + soft(p, 16) * 0.15;
  textureStore(baked, id, vec4f(cloud, flame, 0.0, 1.0));
}
