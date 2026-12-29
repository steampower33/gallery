@group(0) @binding(0) var<uniform> u: Uniforms;
@group(0) @binding(1) var<storage, read_write> particles: array<Particle>;
@group(0) @binding(2) var<storage, read_write> order: array<u32>;

fn scramble(x: u32) -> u32 {
  var v = x * 747796405u + 2891336453u;
  v = ((v >> ((v >> 28u) + 4u)) ^ v) * 277803737u;
  return (v >> 22u) ^ v;
}
fn random(state: ptr<function, u32>) -> f32 {
  *state = scramble(*state);
  return f32(*state >> 8u) / 16777216.0;
}

// ---- 매끄러운 언덕 (3차원 값 노이즈) ----

fn corner(c: vec3i) -> f32 {
  return f32(scramble(scramble(scramble(u32(c.x)) + u32(c.y)) + u32(c.z)) >> 16u) / 65535.0;
}
fn hill(p: vec3f) -> f32 {
  let c = vec3i(floor(p));
  let f = fract(p);
  let w = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  var sum = 0.0;
  for (var i = 0; i < 8; i++) {
    let o = vec3i(i & 1, (i >> 1) & 1, (i >> 2) & 1);
    let k = mix(1.0 - w, w, vec3f(o));
    sum += corner(c + o) * k.x * k.y * k.z;
  }
  return sum;
}
// 언덕의 기울기를 재서 흐름을 만든다. curl 이면 비탈을 따라 옆으로, 아니면 비탈 아래로.
fn flow(p: vec3f, curl: bool) -> vec2f {
  let e = 0.02;
  let slope = vec2f(hill(p + vec3f(e, 0.0, 0.0)) - hill(p - vec3f(e, 0.0, 0.0)), hill(p + vec3f(0.0, e, 0.0)) - hill(p - vec3f(0.0, e, 0.0))) / (2.0 * e);
  return select(-slope, vec2f(slope.y, -slope.x), curl);
}

// ---- 태어나기 ----

fn born(i: u32, old: Particle) -> Particle {
  var s = scramble(i * 7919u + bitcast<u32>(old.life));
  let a = random(&s);
  let b = random(&s);
  let c = random(&s);
  let life = u.life * (0.5 + random(&s) * 0.5);
  let turn = a * 6.2831853;
  if (u.scene < 0.5) { // 위로 뿜는다. 조금씩 다른 쪽으로, 조금씩 다른 빠르기로
    let lean = sqrt(b) * 0.36;
    let dir = normalize(vec3f(cos(turn) * lean, 1.0, sin(turn) * lean));
    return Particle(vec3f(0.0, 0.05, 0.0), 0.0, dir * (3.6 + c * 1.6), life);
  }
  if (u.scene < 1.5) { // 두 군데에서 피어오르는 연기
    let side = select(-0.55, 0.55, (i & 1u) == 1u);
    return Particle(vec3f(side + cos(turn) * 0.2 * b, 0.08, side * 0.8 + sin(turn) * 0.2 * b), 0.0, vec3f(-side * 1.1, 0.35 + c * 0.3, -side * 0.5), life);
  }
  return Particle(vec3f((a - 0.5) * 4.4, (b - 0.5) * 3.0, (c - 0.5) * 0.2), 0.0, vec3f(0.0), life);
}

fn force(p: Particle) -> vec3f {
  if (u.scene > 1.5) { return -p.pos * 1.6 / pow(dot(p.pos, p.pos) + 0.001, 1.5); } // 가운데가 끌어당긴다
  if (u.scene > 0.5) {
    let q = p.pos * 1.7 + vec3f(0.0, -u.time * 0.4, 0.0);
    let swirl = vec3f(flow(q, true), flow(q.zyx + 9.0, true).x);
    return vec3f(u.wind, 0.0, 0.0) + swirl * 0.9 - u.drag * p.vel - vec3f(0.0, u.gravity, 0.0);
  }
  return vec3f(u.wind, -u.gravity, 0.0) - u.drag * p.vel;
}

@compute @workgroup_size(64) fn step(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= u32(u.count)) { return; }
  var p = particles[i];
  p.age += u.dt;
  if (p.age < 0.0) { particles[i] = p; return; } // 아직 태어나지 않았다
  if (p.age < u.dt || p.age > p.life) { // 처음이거나 수명을 다했다: 그 자리를 새 알갱이가 쓴다
    if (u.scene < 1.5 || u.scene > 2.5) { particles[i] = born(i, p); return; }
  }
  if (u.scene > 2.5) { // 흐름에 그대로 떠내려간다
    p.vel = vec3f(flow(vec3f(p.pos.xy * 1.3, u.time * 0.12), u.curl > 0.5) * 0.45, 0.0);
    p.pos += p.vel * u.dt;
  } else if (u.integrator < 0.5) { // 옛 속도로 먼저 옮긴다
    let a = force(p);
    p.pos += p.vel * u.dt;
    p.vel += a * u.dt;
  } else { // 속도를 먼저 고치고 그 속도로 옮긴다
    p.vel += force(p) * u.dt;
    p.pos += p.vel * u.dt;
  }
  if (u.scene < 0.5 && p.pos.y < 0.0) { // 바닥에 튄다
    p.pos.y = -p.pos.y * 0.4;
    p.vel = vec3f(p.vel.x * 0.6, abs(p.vel.y) * 0.4, p.vel.z * 0.6);
  }
  if (u.scene > 0.5 && u.scene < 1.5) { p.pos.y = max(p.pos.y, 0.03); } // 연기는 바닥에 깔린다
  particles[i] = p;
}

// 먼 것부터 그리도록 순서를 매긴다. 나보다 먼 것이 몇인지 세면 그것이 내 차례다.
@compute @workgroup_size(64) fn sort(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  let n = u32(u.count);
  if (i >= n) { return; }
  if (u.sorted < 0.5) { order[i] = i; return; }
  let mine = dot(particles[i].pos, u.forward);
  var rank = 0u;
  for (var j = 0u; j < n; j++) {
    let d = dot(particles[j].pos, u.forward);
    if (d > mine || (d == mine && j < i)) { rank++; }
  }
  order[rank] = i;
}
