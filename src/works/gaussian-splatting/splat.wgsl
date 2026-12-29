struct Uniforms {
  eye: vec3f, count: f32,
  right: vec3f, shape: f32,   // 0 흐릿한 타원, 1 점, 2 딱딱한 타원
  up: vec3f, size: f32,       // 크기에 곱할 배수
  forward: vec3f, shiny: f32, // 보는 쪽에 따라 색이 달라지는가
  focal: vec2f, screen: vec2f, // 초점 거리(픽셀)와 화면 크기
  opacity: f32, sorted: f32, near: f32, far: f32,
}
struct Splat {
  pos: vec3f, opacity: f32,
  size: vec3f, shine: f32,
  turn: vec4f,
  color: vec3f, pad: f32,
  mirror: vec3f, pad2: f32,
}
@group(0) @binding(0) var<uniform> u: Uniforms;
@group(0) @binding(1) var<storage, read> splats: array<Splat>;
