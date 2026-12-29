@group(0) @binding(1) var<storage, read> velocity: array<vec4f>;
@group(0) @binding(2) var<storage, read> ink: array<vec4f>;
@group(0) @binding(3) var<storage, read> pressure: array<vec4f>;
@group(0) @binding(4) var<storage, read> gathered: array<vec4f>;

fn weights(p: vec2f) -> vec4f { let f = p - floor(p); return vec4f((1.0 - f.x) * (1.0 - f.y), f.x * (1.0 - f.y), (1.0 - f.x) * f.y, f.x * f.y); }

fn segment(p: vec2f, a: vec2f, b: vec2f) -> f32 {
  let v = b - a;
  return distance(p, a + v * clamp(dot(p - a, v) / max(dot(v, v), 1e-6), 0.0, 1.0));
}
fn twoWay(v: f32) -> vec3f { // 파랑은 음수, 주황은 양수
  return vec3f(0.05, 0.06, 0.09) + select(vec3f(0.15, 0.5, 1.0) * -v, vec3f(1.0, 0.5, 0.12) * v, v > 0.0);
}

@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let p = vec2f(pos.x, u.size.y - pos.y) / u.size * u.cells - 0.5;
  let k = vec2i(floor(p));
  let w = weights(p);
  let i0 = at(k); let i1 = at(k + vec2i(1, 0)); let i2 = at(k + vec2i(0, 1)); let i3 = at(k + 1);
  let q = ink[i0] * w.x + ink[i1] * w.y + ink[i2] * w.z + ink[i3] * w.w;
  var color = vec3f(0.05, 0.06, 0.09) + pow(1.0 - exp(-max(q.rgb, vec3f(0.0)) * 1.3), vec3f(0.8));
  if (u.scene > 2.5) { color = clamp(q.rgb, vec3f(0.0), vec3f(1.0)); }
  if (u.view > 0.5 && u.view < 1.5) {
    let v = pressure[i0].x * w.x + pressure[i1].x * w.y + pressure[i2].x * w.z + pressure[i3].x * w.w;
    color = twoWay(clamp(v * 1600.0, -1.0, 1.0));
  } else if (u.view > 1.5 && u.view < 2.5) {
    color = twoWay(clamp(gathered[i0].x * 0.35, -1.0, 1.0));
  } else if (u.view > 2.5) {
    let turn = (velocity[at(k + vec2i(1, 0))].y - velocity[at(k - vec2i(1, 0))].y - velocity[at(k + vec2i(0, 1))].x + velocity[at(k - vec2i(0, 1))].x) * 0.5 * u.cells.y;
    color = twoWay(clamp(turn * 0.06, -1.0, 1.0));
  }
  if (solid(vec2i(round(p)))) { color = vec3f(0.55, 0.58, 0.66); }
  if (u.arrows > 0.5) {
    color *= 0.45;
    let gap = 26.0 * u.dpr;
    let cell = (floor(pos.xy / gap) + 0.5) * gap;
    var v = velocity[at(vec2i(vec2f(cell.x, u.size.y - cell.y) / u.size * u.cells))].xy * vec2f(1.0, -1.0);
    let speed = length(v);
    v = v / max(speed, 1e-5) * gap * 0.46 * min(1.0, speed * 1.8);
    let tip = cell + v;
    let side = vec2f(-v.y, v.x) * 0.35;
    let d = min(segment(pos.xy, cell - v, tip), min(segment(pos.xy, tip, tip - v * 0.6 + side), segment(pos.xy, tip, tip - v * 0.6 - side)));
    color = mix(color, vec3f(0.95, 0.93, 0.85), smoothstep(1.3, 0.5, d / u.dpr));
  }
  return vec4f(color, 1.0);
}
