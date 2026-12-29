struct Uniforms {
  camera: mat4x4f,
  eye: vec3f, tau: f32,        // 눈감을 오차 (픽셀)
  lodEye: vec3f, focal: f32,   // 조각을 고르는 카메라. 멈춰 두면 눈과 따로 논다
  right: vec3f, tanX: f32,
  up: vec3f, tanY: f32,
  forward: vec3f, mode: f32,   // 0 모두 가장 곱게, 1 조각 나무, 2 조각마다 따로 고르기
  lookRight: vec3f, view: f32, // 0 빛, 1 삼각형, 2 조각, 3 단계, 4 삼각형의 크기
  lookUp: vec3f, side: f32,    // 한 줄에 석상이 몇인가
  lookForward: vec3f, clusters: f32,
  screen: vec2f, gap: f32, pad: f32,
}
struct Cluster {
  first: u32, count: u32, level: u32, error: f32,
  sphere: vec4f,
  parentSphere: vec4f,
  parentError: f32, p0: f32, p1: f32, p2: f32,
}
struct Placed { pos: vec3f, scale: f32, turn: vec2f, tint: f32, pad: f32 } // turn 은 (cos, sin)

@group(0) @binding(0) var<uniform> u: Uniforms;
@group(0) @binding(1) var<storage, read> clusters: array<Cluster>;
@group(0) @binding(2) var<storage, read> placed: array<Placed>;

fn toWorld(p: vec3f, m: Placed) -> vec3f {
  let q = p * m.scale;
  return m.pos + vec3f(m.turn.x * q.x + m.turn.y * q.z, q.y, m.turn.x * q.z - m.turn.y * q.x);
}
