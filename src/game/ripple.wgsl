// 오리의 자취와 충격파가 만드는 잔물결. 높이가 이웃의 평균으로 돌아가려는 힘만으로 퍼진다.
struct R { half: vec2f, center: vec2f, dt: f32, count: f32, pad: vec2f, drops: array<vec4f, 24> } // 자리 둘, 반지름, 세기
@group(0) @binding(0) var<uniform> r: R;
@group(0) @binding(1) var old: texture_2d<f32>;
@group(0) @binding(2) var next: texture_storage_2d<rgba16float, write>;
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let size = vec2i(textureDimensions(old));
  let p = vec2i(id.xy);
  let hi = size - 1;
  let c = textureLoad(old, p, 0);
  let l = textureLoad(old, clamp(p - vec2i(1, 0), vec2i(0), hi), 0).x;
  let e = textureLoad(old, clamp(p + vec2i(1, 0), vec2i(0), hi), 0).x;
  let d = textureLoad(old, clamp(p - vec2i(0, 1), vec2i(0), hi), 0).x;
  let f = textureLoad(old, clamp(p + vec2i(0, 1), vec2i(0), hi), 0).x;
  let cell = 2.0 * r.half / vec2f(size);
  let lap = (l + e - 2.0 * c.x) / (cell.x * cell.x) + (d + f - 2.0 * c.x) / (cell.y * cell.y);
  var v = c.y + lap * 20.0 * r.dt;
  let at = (vec2f(p) + 0.5) / vec2f(size) * 2.0 * r.half - r.half + r.center;
  for (var i = 0; i < i32(r.count); i++) {
    let q = r.drops[i];
    let k = dot(at - q.xy, at - q.xy) / (q.z * q.z);
    if (k < 9.0) { v += q.w * (1.0 - k) * exp(-k); }
  }
  let side = min(min(p.x, p.y), min(hi.x - p.x, hi.y - p.y));
  v *= exp(-r.dt * (1.5 + 14.0 * smoothstep(14.0, 0.0, f32(side))));
  let h = clamp((c.x + v * r.dt) * exp(-r.dt * 0.9), -1.2, 1.2);
  textureStore(next, p, vec4f(h, clamp(v, -30.0, 30.0), (e - l) / (2.0 * cell.x), (f - d) / (2.0 * cell.y)));
}
