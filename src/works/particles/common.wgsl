struct Uniforms {
  eye: vec3f, dt: f32,
  right: vec3f, scene: f32,      // 0 불꽃 분수, 1 연기, 2 궤도, 3 흐름
  up: vec3f, count: f32,
  forward: vec3f, time: f32,
  gravity: f32, drag: f32, wind: f32, life: f32,
  size: f32, shape: f32, blend: f32, soft: f32,
  integrator: f32, curl: f32, stretch: f32, sorted: f32,
  scale: vec2f, screen: vec2f,   // 화면에 맞춘 확대율, 캔버스 크기
}
struct Particle { pos: vec3f, age: f32, vel: vec3f, life: f32 } // 32바이트
