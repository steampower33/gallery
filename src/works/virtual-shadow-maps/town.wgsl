// 상자를 그린다. 카메라에서 한 번, 그림자 페이지마다 한 번씩.
struct Box { at: vec4f, half: vec4f, q: vec4f, color: vec4f }
struct View { rect: vec4f } // 빛에서 본 네모의 왼쪽 아래와 폭
@group(0) @binding(0) var<uniform> scene: Scene;
@group(0) @binding(1) var<storage, read> boxes: array<Box>;
@group(0) @binding(2) var<storage, read> picked: array<u32>;
@group(1) @binding(0) var<uniform> view: View;

fn spin(q: vec4f, v: vec3f) -> vec3f { let t = 2 * cross(q.xyz, v); return v + q.w * t + cross(q.xyz, t); }
fn corner(i: u32) -> vec3f { // 상자의 꼭짓점 36개
  let face = i / 6;
  let q = array(vec2f(-1, -1), vec2f(1, -1), vec2f(-1, 1), vec2f(-1, 1), vec2f(1, -1), vec2f(1, 1))[i % 6];
  let s = select(-1.0, 1.0, (face & 1) == 1);
  switch face / 2 {
    case 0 { return vec3f(s, q.x * s, q.y); }
    case 1 { return vec3f(q.y, s, q.x * s); }
    default { return vec3f(q.x * s, q.y, s); }
  }
}
fn normalOf(i: u32) -> vec3f {
  let face = i / 6;
  let s = select(-1.0, 1.0, (face & 1) == 1);
  return vec3f(select(0.0, s, face / 2 == 0), select(0.0, s, face / 2 == 1), select(0.0, s, face / 2 == 2));
}
struct Out { @builtin(position) clip: vec4f, @location(0) at: vec3f, @location(1) n: vec3f, @location(2) @interpolate(flat) color: vec4f }
@vertex fn vsCamera(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> Out {
  let b = boxes[i];
  var o: Out;
  o.at = b.at.xyz + spin(b.q, corner(v) * b.half.xyz);
  o.n = spin(b.q, normalOf(v));
  o.color = vec4f(b.color.rgb, select(0.0, 1.0, i == 0));
  o.clip = scene.camera * vec4f(o.at, 1);
  return o;
}
struct Target { @location(0) color: vec4f, @location(1) normal: vec4f }
@fragment fn fsCamera(v: Out) -> Target {
  var color = v.color.rgb;
  if (v.color.w > 0.5) { // 땅: 가운데는 돌길, 바깥은 풀밭
    let road = smoothstep(2.35, 2.3, abs(v.at.x));
    let row = floor(v.at.z * 1.6);
    let s = vec2f(v.at.x * 1.1 + 0.5 * f32(i32(row) & 1), v.at.z * 1.6);
    let tone = fract(sin(dot(floor(s), vec2f(12.99, 78.2))) * 43758.5);
    let f = abs(fract(s) - 0.5);
    let far = saturate(distance(v.at, scene.eye.xyz) / 25);
    let joint = max(smoothstep(0.45, 0.49, f.x), smoothstep(0.44, 0.49, f.y)) * (1 - far);
    let stone = vec3f(0.5, 0.47, 0.43) * (0.86 + 0.22 * mix(tone, 0.5, far)) * (1 - 0.35 * joint);
    let g = fract(sin(dot(floor(v.at.xz * 3), vec2f(41.3, 17.7))) * 9583.1);
    color = mix(vec3f(0.27, 0.4, 0.19) * (0.9 + 0.2 * mix(g, 0.5, far)), stone, road);
  }
  var o: Target;
  o.color = vec4f(sqrt(color), 1);
  o.normal = vec4f(normalize(v.n) * 0.5 + 0.5, 1);
  return o;
}
@vertex fn vsPage(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> @builtin(position) vec4f {
  let b = boxes[picked[i]];
  let l = onLight(scene, b.at.xyz + spin(b.q, corner(v) * b.half.xyz));
  return vec4f((l.xy - view.rect.xy) / view.rect.zw * 2 - 1, l.z, 1);
}
/// 저장소의 칸 하나를 먼 깊이로 지운다.
@vertex fn vsClear(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(f32((i << 1) & 2) * 2 - 1, f32(i & 2) * 2 - 1, 1, 1);
}
