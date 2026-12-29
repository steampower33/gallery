struct Uniforms {
  cells: vec2f, dt: f32, time: f32,        // 칸의 수, 한 걸음의 시간
  scene: f32, view: f32, method: f32, iterations: f32, // 장면: 0 젓기, 1 연기, 2 바람 굴, 3 돌리기만
  swirl: f32, buoyancy: f32, fade: f32, down: f32,
  finger: vec2f, push: vec2f,              // 손가락의 자리와 빠르기
  size: vec2f, dpr: f32, arrows: f32,
}
@group(0) @binding(0) var<uniform> u: Uniforms;

fn at(c: vec2i) -> u32 { // 칸의 번호. 바깥은 가장자리 칸으로 친다
  let k = clamp(c, vec2i(0), vec2i(u.cells) - 1);
  return u32(k.y * i32(u.cells.x) + k.x);
}
// 칸의 가운데 자리. 세로를 1 로 치고 y 는 위로 간다
fn place(c: vec2i) -> vec2f { return (vec2f(c) + 0.5) / u.cells.y; }

fn solid(c: vec2i) -> bool {
  if (c.y < 0 || c.y >= i32(u.cells.y)) { return true; }
  if (c.x < 0 || c.x >= i32(u.cells.x)) { return u.scene < 1.5 || u.scene > 2.5; }
  return u.scene > 1.5 && u.scene < 2.5 && distance(place(c), vec2f(0.42, 0.503)) < 0.085; // 기둥
}
