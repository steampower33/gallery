// 간접 그리기로 불리는 셰이더. 인스턴스 번호로 "보이는 물체 목록" 을 읽고, 거기 적힌 번호로 물체의 값을 읽는다.

struct U {
  viewProj: mat4x4f,
  eye: vec3f,
  tint: f32,   // 1 이면 LOD 단계를 색으로
  fog: f32,    // 안개가 시작하는 거리
}
struct Thing { place: vec4f, paint: vec4f }
struct Draw {
  offset: u32, // 목록에서 이 단계가 시작하는 자리
  level: u32,
}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var<storage, read> things: array<Thing>;
@group(0) @binding(2) var<storage, read> visible: array<u32>;
@group(1) @binding(0) var<uniform> draw: Draw;

struct Out {
  @builtin(position) clip: vec4f,
  @location(0) normal: vec3f,
  @location(1) color: vec3f,
  @location(2) world: vec3f,
}

const LOD_COLORS = array<vec3f, 5>(vec3f(1.0, 0.35, 0.3), vec3f(1.0, 0.8, 0.3), vec3f(0.4, 0.85, 0.5), vec3f(0.4, 0.6, 1.0), vec3f(0.13, 0.14, 0.17));

@vertex fn vs(@location(0) position: vec3f, @location(1) normal: vec3f, @builtin(instance_index) instance: u32) -> Out {
  let thing = things[visible[draw.offset + instance]];
  var out: Out;
  let world = position * thing.place.w + thing.place.xyz;
  out.clip = u.viewProj * vec4f(world, 1.0);
  out.normal = normal;
  out.world = world;
  out.color = select(thing.paint.rgb, LOD_COLORS[draw.level], u.tint > 0.5 || draw.level == 4u);
  return out;
}

@fragment fn fs(in: Out) -> @location(0) vec4f {
  let n = normalize(in.normal);
  let sun = normalize(vec3f(0.45, 0.8, 0.4));
  var color = in.color * (0.22 + 0.85 * max(dot(n, sun), 0.0));
  let bg = vec3f(0.0036, 0.0048, 0.0091);
  color = mix(color, bg, smoothstep(u.fog, u.fog * 2.2, length(in.world - u.eye)));
  return vec4f(pow(color, vec3f(1.0 / 2.2)), 1.0);
}
