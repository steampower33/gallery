// 원본 재질을 만드는 셈과 화면. net.wgsl 뒤에 이어 붙인다 (그릴 때는 표와 가중치를 읽기만 한다).
fn n2(p: vec2f, wrap: f32) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3 - 2 * f);
  let a = i - wrap * floor(i / wrap);
  let b = (i + 1) - wrap * floor((i + 1) / wrap);
  let h = vec4f(rnd(a), rnd(vec2f(b.x, a.y)), rnd(vec2f(a.x, b.y)), rnd(b));
  return mix(mix(h.x, h.y, u.x), mix(h.z, h.w, u.x), u.y);
}
fn rnd(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn rough_(p: vec2f) -> f32 { return n2(p * 8, 8) * 0.5 + n2(p * 16 + 5, 16) * 0.3 + n2(p * 32 + 9, 32) * 0.2; }
/// 높이: 철판 조각들, 테두리, 나사
fn plate(uv: vec2f) -> vec4f { // 높이, 녹, 틈, 조각마다의 수
  let row = floor(uv.y * 4);
  let q = vec2f(uv.x * 3 + 0.5 * (row % 2), uv.y * 4);
  let c = floor(q);
  let f = fract(q) - 0.5;
  let id = rnd(vec2f(c.x % 3, c.y));
  let e = 0.5 - max(abs(f.x) * 1.0, abs(f.y));
  let gap = smoothstep(0.015, 0.05, e);
  let s = abs(f) - vec2f(0.38);
  let bolt = smoothstep(0.075, 0.04, length(s * vec2f(1.3, 1)));
  let rust = smoothstep(0.5, 0.68, rough_(uv) + 0.14 * (1 - smoothstep(0.0, 0.2, e)) + 0.1 * (id - 0.5));
  return vec4f(gap * 0.6 + bolt * 0.35 - rust * 0.1 + rough_(uv * 2) * 0.05 + 0.1 * smoothstep(0.02, 0.0, abs(e - 0.13)), rust, gap, id);
}
@compute @workgroup_size(8, 8) fn paint(@builtin(global_invocation_id) id: vec3u) {
  let uv = (vec2f(id.xy) + 0.5) / 256;
  let h = plate(uv);
  let e = 1.0 / 256;
  let n = vec2f(plate(uv - vec2f(e, 0)).x - plate(uv + vec2f(e, 0)).x, plate(uv - vec2f(0, e)).x - plate(uv + vec2f(0, e)).x) * 3;
  let tone = mix(vec3f(0.16, 0.4, 0.5), vec3f(0.75, 0.72, 0.62), step(0.6, h.w));
  var c = mix(tone, mix(vec3f(0.32, 0.14, 0.07), vec3f(0.62, 0.32, 0.13), rough_(uv * 2 + 0.3)), h.y);
  let bare = smoothstep(0.42, 0.36, rough_(uv + 0.37)); // 칠이 벗겨진 곳
  c = mix(c, vec3f(0.72, 0.73, 0.75), bare * (1 - h.y));
  c *= mix(0.25, 1.0, h.z);
  let at = (id.y * 256 + id.x) * 2;
  truth[at] = vec4f(c, mix(mix(0.38, 0.2, bare), 0.85, h.y));
  truth[at + 1] = vec4f(clamp(n, vec2f(-0.9), vec2f(0.9)), bare * (1 - h.y), mix(0.3, 1.0, h.z));
}
