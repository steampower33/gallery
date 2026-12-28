// 인스턴싱. 같은 메시를 여러 번 그릴 때, 물체마다 다른 값 (자리, 크기, 색) 은 인스턴스 버퍼에서 읽는다.
// 정점 버퍼는 정점마다 한 칸씩 나아가고, 인스턴스 버퍼는 물체마다 한 칸씩 나아간다.

struct U {
  viewProj: mat4x4f,
  eye: vec3f,
  tint: f32,     // 1 이면 LOD 단계를 색으로 보여 준다
}
@group(0) @binding(0) var<uniform> u: U;

struct In {
  @location(0) position: vec3f,   // 정점마다 (메시)
  @location(1) normal: vec3f,
  @location(2) place: vec4f,      // 물체마다 (인스턴스): 자리 xyz, 크기 w
  @location(3) paint: vec4f,      // 물체마다: 색 rgb, LOD 단계 w
}
struct Out {
  @builtin(position) clip: vec4f,
  @location(0) normal: vec3f,
  @location(1) color: vec3f,
  @location(2) world: vec3f,
}

const LOD_COLORS = array<vec3f, 5>(vec3f(1.0, 0.35, 0.3), vec3f(1.0, 0.8, 0.3), vec3f(0.4, 0.85, 0.5), vec3f(0.4, 0.6, 1.0), vec3f(0.16, 0.17, 0.2));

@vertex fn vs(in: In) -> Out {
  var out: Out;
  let world = in.position * in.place.w + in.place.xyz;
  out.clip = u.viewProj * vec4f(world, 1.0);
  out.normal = in.normal;
  out.world = world;
  let level = i32(in.paint.w);
  out.color = select(in.paint.rgb, LOD_COLORS[level], u.tint > 0.5 || level == 4);
  return out;
}

@fragment fn fs(in: Out) -> @location(0) vec4f {
  let n = normalize(in.normal);
  let sun = normalize(vec3f(0.45, 0.8, 0.4));
  var color = in.color * (0.22 + 0.85 * max(dot(n, sun), 0.0));
  // 멀수록 배경색으로.
  let bg = vec3f(0.0036, 0.0048, 0.0091);
  color = mix(color, bg, smoothstep(120.0, 300.0, length(in.world - u.eye)));
  return vec4f(pow(color, vec3f(1.0 / 2.2)), 1.0);
}
