// 첫 패스: 색은 없다. 픽셀마다 "어느 조각의 몇째 삼각형인가"만 적는다.
@group(0) @binding(3) var<storage, read> visible: array<u32>;
@group(0) @binding(4) var<storage, read> index: array<u32>;
@group(0) @binding(5) var<storage, read> vertices: array<vec4f>;

struct V { @builtin(position) pos: vec4f, @location(0) @interpolate(flat, either) name: u32 }

@vertex fn vs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> V {
  let entry = visible[8u + i];
  let c = clusters[entry & 0xffffu];
  let t = v / 3u;
  if (t >= c.count) { return V(vec4f(2.0, 2.0, 2.0, 1.0), 0u); } // 128개가 안 되는 조각의 남는 자리
  let p = toWorld(vertices[index[c.first + v]].xyz, placed[entry >> 16u]);
  return V(u.camera * vec4f(p, 1.0), ((i + 1u) << 7u) | t);
}
@fragment fn fs(v: V) -> @location(0) u32 { return v.name; }
