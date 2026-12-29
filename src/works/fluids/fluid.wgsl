@group(0) @binding(1) var<storage, read> a: array<vec4f>;
@group(0) @binding(2) var<storage, read> b: array<vec4f>;
@group(0) @binding(3) var<storage, read> c: array<vec4f>;
@group(0) @binding(4) var<storage, read> d: array<vec4f>;
@group(0) @binding(5) var<storage, read_write> out: array<vec4f>;

// ---- 1. 옮기기: a 는 속도, b 는 옮길 것 (잉크이거나 속도 자신) ----

fn between(p: vec2f) -> vec4f { // b 를 칸과 칸 사이에서 읽는다
  let q = clamp(p, vec2f(0.0), u.cells - 1.0);
  let k = vec2i(floor(q));
  let f = q - floor(q);
  return mix(mix(b[at(k)], b[at(k + vec2i(1, 0))], f.x), mix(b[at(k + vec2i(0, 1))], b[at(k + 1)], f.x), f.y);
}

@compute @workgroup_size(8, 8) fn advect(@builtin(global_invocation_id) id: vec3u) {
  let k = vec2i(id.xy);
  if (any(vec2f(k) >= u.cells)) { return; }
  let move_ = a[at(k)].xy * u.dt * u.cells.y; // 한 걸음에 몇 칸 가는가
  if (u.method < 0.5) { // 앞으로 밀기: 양옆의 차이로 다음 값을 어림한다. 곧 터진다
    let dx = (b[at(k + vec2i(1, 0))] - b[at(k - vec2i(1, 0))]) * 0.5;
    let dy = (b[at(k + vec2i(0, 1))] - b[at(k - vec2i(0, 1))]) * 0.5;
    out[at(k)] = clamp(b[at(k)] - move_.x * dx - move_.y * dy, vec4f(-3.0), vec4f(3.0));
    return;
  }
  out[at(k)] = between(vec2f(k) - move_); // 거슬러 올라가 읽어 온다
}

// 거꾸로 한 번 더 옮겨 본다. 제자리로 돌아왔어야 하는데 어긋난 만큼이 잃은 것이다.
@compute @workgroup_size(8, 8) fn back(@builtin(global_invocation_id) id: vec3u) {
  let k = vec2i(id.xy);
  if (any(vec2f(k) >= u.cells)) { return; }
  out[at(k)] = between(vec2f(k) + a[at(k)].xy * u.dt * u.cells.y);
}

// 잃은 것의 절반을 되돌려 준다. b 는 처음 값, c 는 옮긴 것, d 는 되돌려 본 것.
@compute @workgroup_size(8, 8) fn correct(@builtin(global_invocation_id) id: vec3u) {
  let k = vec2i(id.xy);
  if (any(vec2f(k) >= u.cells)) { return; }
  let from_ = vec2i(floor(clamp(vec2f(k) - a[at(k)].xy * u.dt * u.cells.y, vec2f(0.0), u.cells - 1.0)));
  let w = b[at(from_)];
  let x = b[at(from_ + vec2i(1, 0))];
  let y = b[at(from_ + vec2i(0, 1))];
  let z = b[at(from_ + 1)];
  // 읽어 온 네 칸의 범위를 벗어나지 않게 묶는다. 묶지 않으면 터질 수 있다.
  out[at(k)] = clamp(c[at(k)] + 0.5 * (b[at(k)] - d[at(k)]), min(min(w, x), min(y, z)), max(max(w, x), max(y, z)));
}

// ---- 2. 힘 주기: a 는 속도, b 는 잉크 (w 는 온도) ----

fn curl(k: vec2i) -> f32 { // 이 자리가 얼마나 도는가
  return (a[at(k + vec2i(1, 0))].y - a[at(k - vec2i(1, 0))].y - a[at(k + vec2i(0, 1))].x + a[at(k - vec2i(0, 1))].x) * 0.5 * u.cells.y;
}
fn blob(p: vec2f, center: vec2f, r: f32) -> f32 { let v = (p - center) / r; return exp(-dot(v, v)); }
fn stirrer(i: f32, time: f32) -> vec2f { // 저절로 휘젓는 막대
  let wide = u.cells.x / u.cells.y;
  let t = time * 0.7 + i * 2.1;
  return vec2f(wide * (0.5 + 0.34 * sin(t * (1.0 + i * 0.13))), 0.5 + 0.33 * cos(t * (1.31 - i * 0.2) + i));
}

@compute @workgroup_size(8, 8) fn force(@builtin(global_invocation_id) id: vec3u) {
  let k = vec2i(id.xy);
  if (any(vec2f(k) >= u.cells)) { return; }
  let p = place(k);
  var v = a[at(k)].xy;
  v.y += u.buoyancy * b[at(k)].w * u.dt; // 더운 것은 뜬다
  if (u.swirl > 0.0) { // 흐려져 사라진 소용돌이를 되살린다
    let g = vec2f(abs(curl(k + vec2i(1, 0))) - abs(curl(k - vec2i(1, 0))), abs(curl(k + vec2i(0, 1))) - abs(curl(k - vec2i(0, 1))));
    let n = g / (length(g) + 1e-4);
    v += vec2f(n.y, -n.x) * curl(k) * u.swirl * u.dt / u.cells.y * 8.0;
  }
  if (u.scene < 0.5) {
    for (var i = 0.0; i < 3.0; i += 1.0) {
      let s = stirrer(i, u.time);
      v = mix(v, (stirrer(i, u.time + 0.01) - s) / 0.01, blob(p, s, 0.045) * 0.35);
    }
  }
  if (u.down > 0.5) { v = mix(v, u.push, blob(p, u.finger, 0.05) * 0.6); }
  if (u.scene > 1.5 && u.scene < 2.5) {
    if (k.x < 3) { v = vec2f(0.9, 0.0); }
    v.y += 0.6 * blob(p, vec2f(0.6, 0.5), 0.05) * max(0.0, 1.0 - u.time) * u.dt * 20.0; // 처음에 살짝 건드린다
  }
  if (solid(k)) { v = vec2f(0.0); }
  out[at(k)] = vec4f(v, 0.0, 0.0);
}

@compute @workgroup_size(8, 8) fn ink(@builtin(global_invocation_id) id: vec3u) {
  let k = vec2i(id.xy);
  if (any(vec2f(k) >= u.cells)) { return; }
  let p = place(k);
  var q = b[at(k)];
  if (u.scene < 2.5) { q *= 1.0 - u.fade * u.dt; }
  if (u.scene < 0.5) {
    var hue = array<vec3f, 3>(vec3f(1.0, 0.36, 0.12), vec3f(0.12, 0.5, 1.0), vec3f(0.75, 0.9, 0.25));
    for (var i = 0; i < 3; i++) { q = mix(q, vec4f(hue[i] * 1.5, 0.0), blob(p, stirrer(f32(i), u.time), 0.04) * 0.25); }
  } else if (u.scene < 1.5) {
    let spot = blob(p, vec2f(0.5 * u.cells.x / u.cells.y + 0.03 * sin(u.time * 2.3) + 0.02 * sin(u.time * 5.1), 0.07), 0.05);
    q = mix(q, vec4f(1.3, 0.75 + 0.35 * sin(u.time * 1.3), 0.45, 1.0), spot * 0.3);
  } else if (u.scene < 2.5) {
    if (k.x < 3) { // 바람 굴의 입구에서 줄무늬 연기를 흘린다
      let band = step(0.5, fract(p.y * 9.0));
      q = vec4f(mix(vec3f(0.1, 0.35, 0.9), vec3f(1.1, 0.6, 0.2), step(0.5, p.y)) * band, 0.0);
    }
    if (solid(k)) { q = vec4f(0.0); }
  }
  if (u.down > 0.5 && u.scene < 2.5) { q = mix(q, vec4f(0.9, 0.95, 1.1, 0.6), blob(p, u.finger, 0.04) * 0.4); }
  out[at(k)] = q;
}

// ---- 3. 압력: 모인 만큼 밀어내게 한다 ----

// 벽 너머의 속도는 이쪽과 거꾸로라고 친다. 그러면 벽을 뚫는 흐름이 0 이 된다.
fn speed(k: vec2i, n: vec2i) -> f32 {
  let axis = abs(n);
  let mine = dot(a[at(k)].xy, vec2f(axis));
  if (solid(k + n)) { return -mine; }
  return dot(a[at(k + n)].xy, vec2f(axis));
}

@compute @workgroup_size(8, 8) fn divergence(@builtin(global_invocation_id) id: vec3u) {
  let k = vec2i(id.xy);
  if (any(vec2f(k) >= u.cells)) { return; }
  var sum = speed(k, vec2i(1, 0)) - speed(k, vec2i(-1, 0)) + speed(k, vec2i(0, 1)) - speed(k, vec2i(0, -1));
  if (solid(k)) { sum = 0.0; }
  out[at(k)] = vec4f(sum * 0.5 * u.cells.y, 0.0, 0.0, 0.0);
}

fn pressure(k: vec2i, n: vec2i) -> f32 { // b 는 압력. 벽 너머는 이쪽과 같다고 친다
  if (solid(k + n)) { return b[at(k)].x; }
  if (k.x + n.x >= i32(u.cells.x)) { return 0.0; } // 바람 굴의 트인 출구
  return b[at(k + n)].x;
}

@compute @workgroup_size(8, 8) fn relax(@builtin(global_invocation_id) id: vec3u) {
  let k = vec2i(id.xy);
  if (any(vec2f(k) >= u.cells)) { return; }
  let around = pressure(k, vec2i(1, 0)) + pressure(k, vec2i(-1, 0)) + pressure(k, vec2i(0, 1)) + pressure(k, vec2i(0, -1));
  out[at(k)] = vec4f((around - a[at(k)].x / (u.cells.y * u.cells.y)) * 0.25, 0.0, 0.0, 0.0); // a 는 모인 정도
}

@compute @workgroup_size(8, 8) fn project(@builtin(global_invocation_id) id: vec3u) {
  let k = vec2i(id.xy);
  if (any(vec2f(k) >= u.cells)) { return; }
  let slope = vec2f(pressure(k, vec2i(1, 0)) - pressure(k, vec2i(-1, 0)), pressure(k, vec2i(0, 1)) - pressure(k, vec2i(0, -1)));
  var v = a[at(k)].xy - slope * 0.5 * u.cells.y;
  if (solid(k)) { v = vec2f(0.0); }
  out[at(k)] = vec4f(v, 0.0, 0.0);
}
