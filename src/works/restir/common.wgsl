struct Uniforms {
  eye: vec3f, tan: f32,
  right: vec3f, wide: f32,
  up: vec3f, frame: f32,
  forward: vec3f, lights: f32,
  oldEye: vec3f, tries: f32,     // 후보로 뽑아 볼 등불의 수
  oldRight: vec3f, mode: f32,    // 0 아무거나 하나, 1 골라 뽑기(ReSTIR), 2 모두 더한 정답
  oldUp: vec3f, temporal: f32,
  oldForward: vec3f, spatial: f32,
  size: vec2f, reach: f32, cap: f32, // 이웃을 찾는 반지름(픽셀), 물려받는 표본 수의 한도
  fair: f32, view: f32, boxes: f32, balls: f32,
  screen: vec2f, average: f32, pad: f32,
}
struct Light { pos: vec3f, power: f32, color: vec3f, pad: f32 }
struct Shape { center: vec3f, kind: f32, half: vec3f, paint: f32 }
struct Surface { pos: vec3f, paint: f32, normal: vec3f, far: f32 } // paint 가 음수면 하늘
// 저장소: 지금까지 본 표본 가운데 뽑힌 하나와, 그것이 대표하는 무게, 지금까지 본 수
struct Reservoir { light: u32, weight: f32, seen: f32, sum: f32 }

@group(0) @binding(0) var<uniform> u: Uniforms;
