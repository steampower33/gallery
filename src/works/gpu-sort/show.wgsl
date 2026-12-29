// 열쇠 하나를 점 하나로. 왼쪽 위부터 줄을 따라 차례로 놓는다.
struct Uniforms { size: vec2f, count: f32, across: f32 }
@group(0) @binding(0) var<uniform> u: Uniforms;
@group(0) @binding(1) var<storage, read> keys: array<u32>;

@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let down = ceil(u.count / u.across);
  let cell = vec2u(pos.xy / u.size * vec2f(u.across, down));
  let i = cell.y * u32(u.across) + cell.x;
  if (i >= u32(u.count)) { return vec4f(0.05, 0.06, 0.09, 1.0); }
  let t = f32(keys[i] >> 8u) / 16777216.0;
  let c = 0.52 + 0.46 * cos(6.2832 * (vec3f(0.95, 0.62, 0.3) + t * 0.85));
  return vec4f(c * (0.35 + 0.65 * t), 1.0);
}
