// 벽돌로 묶은 격자를 광선이 걷는다. 빈 벽돌은 한 번에 건너뛴다.
struct U {
  eye: vec4f,     // w: 세로 시야의 절반의 탄젠트
  right: vec4f,   // w: 가로세로 비
  up: vec4f,      // w: 한 변의 칸 수
  forward: vec4f, // w: 건너뛰기 (0, 1)
  view: vec4f,    // 화면 너비, 높이, 보기 (0 색 · 1 걸음 수 · 2 벽돌), 가장 많은 걸음
}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var<storage, read> slots: array<u32>;
@group(0) @binding(2) var<storage, read> pool: array<u32>;

const TILE = 0x80000000u;

struct Hit { what: u32, t: f32, axis: i32, cell: vec3i, steps: f32 }

/** 자리의 값. 첫째는 재료, 둘째는 벽돌이 통째로 비었는가. */
fn look(c: vec3i, side: i32) -> vec2u {
  let b = c >> vec3u(3u);
  let e = slots[u32((b.z * side + b.y) * side + b.x)];
  if (e == 0u) { return vec2u(0u, 1u); }
  if (e >= TILE) { return vec2u(e - TILE, 0u); }
  let i = c & vec3i(7);
  let k = e * 512u + u32((i.z * 8 + i.y) * 8 + i.x);
  return vec2u((pool[k >> 2u] >> ((k & 3u) * 8u)) & 255u, 0u);
}

fn march(o: vec3f, d: vec3f, most: i32) -> Hit {
  let n = i32(u.up.w);
  let side = n / 8;
  var hit = Hit(0u, 0.0, 1, vec3i(0), 0.0);
  // 상자에 들어가는 때
  let inv = 1.0 / select(d, vec3f(1e-7), abs(d) < vec3f(1e-7));
  let a = (vec3f(0.0) - o) * inv;
  let b = (vec3f(f32(n)) - o) * inv;
  let near = min(a, b);
  let far = max(a, b);
  var t = max(0.0, max(near.x, max(near.y, near.z)));
  if (t >= min(far.x, min(far.y, far.z))) { return hit; }
  if (t > 0.0) { hit.axis = select(select(2, 1, near.y >= near.z), 0, near.x >= max(near.y, near.z)); }
  var c = clamp(vec3i(floor(o + d * t)), vec3i(0), vec3i(n - 1));
  for (var i = 0; i < most; i++) {
    hit.steps += 1.0;
    let v = look(c, side);
    if (v.x != 0u) {
      hit.what = v.x;
      hit.t = t;
      hit.cell = c;
      return hit;
    }
    let size = select(1, 8, v.y == 1u && u.forward.w > 0.5);
    let lo = c & vec3i(-size);
    // 지금 든 네모의 세 벽 가운데 먼저 닿는 쪽으로 나간다
    let wall = select(vec3f(lo), vec3f(lo + size), d > vec3f(0.0));
    let when = (wall - o) * inv;
    let axis = select(select(2, 1, when.y <= when.z), 0, when.x <= min(when.y, when.z));
    t = when[axis];
    c = clamp(vec3i(floor(o + d * t)), lo, lo + size - 1);
    c[axis] = select(lo[axis] - 1, lo[axis] + size, d[axis] > 0.0);
    hit.axis = axis;
    if (c[axis] < 0 || c[axis] >= n) { return hit; }
  }
  return hit;
}

fn heat(x: f32) -> vec3f {
  let k = clamp(x, 0.0, 1.0);
  return clamp(vec3f(1.6 * k - 0.35, 1.5 * sin(3.1416 * k) * 0.75, 0.75 - 1.6 * abs(k - 0.28)), vec3f(0.03), vec3f(1.0));
}

@fragment fn fs(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let p = (at.xy / u.view.xy * 2.0 - 1.0) * vec2f(1.0, -1.0) * u.eye.w;
  let d = normalize(u.forward.xyz + u.right.xyz * p.x * u.right.w + u.up.xyz * p.y);
  let n = u.up.w;
  let o = u.eye.xyz * n;
  let hit = march(o, d, 1600);
  if (u.view.z > 0.5 && u.view.z < 1.5) { return vec4f(heat(hit.steps / u.view.w), 1.0); }
  let sky = mix(vec3f(0.09, 0.12, 0.2), vec3f(0.28, 0.4, 0.6), clamp(d.y * 0.5 + 0.5, 0.0, 1.0));
  if (hit.what == 0u) { return vec4f(sky, 1.0); }
  var normal = vec3f(0.0);
  normal[hit.axis] = -sign(d[hit.axis]);
  let sun = normalize(vec3f(0.55, 0.75, 0.3));
  let colors = array<vec3f, 8>(vec3f(0.0), vec3f(0.42, 0.29, 0.19), vec3f(0.36, 0.6, 0.25), vec3f(0.43, 0.43, 0.47), vec3f(0.4, 0.27, 0.15), vec3f(0.2, 0.45, 0.22), vec3f(0.2, 0.45, 0.75), vec3f(0.8, 0.72, 0.48));
  var c = colors[hit.what];
  let g = f32(((hit.cell.x * 73) ^ (hit.cell.y * 179) ^ (hit.cell.z * 283)) & 15) / 15.0;
  c *= 0.9 + 0.2 * g;
  let start = o + d * hit.t + normal * 0.02;
  let face = max(0.0, dot(normal, sun));
  var light = 0.0;
  if (face > 0.0 && march(start, sun, 400).what == 0u) { light = face; }
  // 닿은 자리 둘레가 막혀 있으면 조금 어둡게
  var open = 0.0;
  for (var k = 0; k < 4; k++) {
    var q = hit.cell;
    q[hit.axis] += i32(normal[hit.axis]);
    q[(hit.axis + 1) % 3] += select(-1, 1, k < 2);
    q[(hit.axis + 2) % 3] += select(-1, 1, (k & 1) == 0);
    if (any(q < vec3i(0)) || any(q >= vec3i(i32(n)))) { open += 0.25; continue; }
    open += select(0.0, 0.25, look(q, i32(n) / 8).x == 0u);
  }
  c *= (vec3f(0.34, 0.4, 0.52) * (0.7 + 0.3 * normal.y) * (0.55 + 0.45 * open) + vec3f(1.05, 0.95, 0.8) * light);
  if (u.view.z > 1.5) {
    // 벽돌마다 다른 색, 벽돌의 경계는 어둡게
    let b = hit.cell >> vec3u(3u);
    let e = slots[u32((b.z * i32(n) / 8 + b.y) * i32(n) / 8 + b.x)];
    let h = f32((b.x * 7 + b.y * 13 + b.z * 29) & 7) / 7.0;
    let tint = select(mix(vec3f(0.35, 0.6, 1.0), vec3f(1.0, 0.72, 0.35), h), vec3f(0.9, 0.3, 0.3), e >= TILE);
    c = tint * (0.3 + 0.7 * dot(c, vec3f(0.4, 0.5, 0.3)) * 1.6);
    let w = fract((o + d * hit.t) / 8.0);
    let q = min(w, 1.0 - w) * 8.0;
    var near = 9.0;
    for (var k = 0; k < 3; k++) { if (k != hit.axis) { near = min(near, q[k]); } }
    c *= smoothstep(0.0, 0.35, near) * 0.6 + 0.4;
  }
  return vec4f(pow(c, vec3f(1.0 / 1.6)), 1.0);
}
