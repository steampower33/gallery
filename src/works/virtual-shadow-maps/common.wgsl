// 그리기, 표시하기, 칠하기가 함께 쓰는 것.
struct Scene {
  camera: mat4x4f,
  eye: vec4f,      // w 는 시간
  forward: vec4f,  // w 는 시야 절반의 탄젠트
  right: vec4f,
  up: vec4f,
  lx: vec4f,       // 빛에서 본 가로축
  ly: vec4f,       // 빛에서 본 세로축
  sun: vec4f,      // 빛으로 가는 방향
  size: vec4f,     // 화면 크기, 픽셀 하나의 각, 단계 치우침
  opt: vec4f,      // 방법, 보기, 프레임, 보통 그림자 맵이 덮는 폭
  pool: vec4f,     // 저장소 한 변의 페이지 수, 보통 그림자 맵의 텍셀 수, 쓰는 칸 수, 화면 배율
  origins: array<vec4i, 8>,
}
const SIDE = 32;
const PAGE = 128;
const LEVELS = 8;
const FINEST = 0.002;
const DEPTH = 420.0; // 빛 방향으로 다루는 깊이 (미터)

fn onLight(s: Scene, p: vec3f) -> vec3f {
  return vec3f(dot(p, s.lx.xyz), dot(p, s.ly.xyz), 0.5 - dot(p, s.sun.xyz) / DEPTH);
}
/// 화면의 픽셀 하나가 덮는 폭과 텍셀 하나의 폭이 비슷해지는 단계.
fn wanted(s: Scene, p: vec3f) -> i32 {
  let width = distance(p, s.eye.xyz) * s.size.z;
  return clamp(i32(floor(log2(width / FINEST) + s.size.w + 0.5)), 0, LEVELS - 1);
}
/// 페이지 표에서의 자리. 창 밖이면 -1.
fn entry(s: Scene, level: i32, page: vec2i) -> i32 {
  let inside = page - s.origins[level].xy;
  if (any(inside < vec2i(0)) || any(inside >= vec2i(SIDE))) { return -1; }
  let at = page & vec2i(SIDE - 1);
  return level * SIDE * SIDE + at.y * SIDE + at.x;
}
fn world(s: Scene, pixel: vec2f, depth: f32) -> vec3f { // depth 는 카메라 앞쪽으로의 거리
  let q = (pixel / s.size.xy * 2 - 1) * vec2f(s.size.x / s.size.y, -1) * s.forward.w;
  return s.eye.xyz + (s.forward.xyz + s.right.xyz * q.x + s.up.xyz * q.y) * depth;
}
