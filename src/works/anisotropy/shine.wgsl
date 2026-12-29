struct U {
  world: mat4x4f,
  eye: vec3f, method: f32,      // 머리카락: 0 면처럼 1 카지야-케이 2 하이라이트 둘 3 뚫고 온 빛까지
  sun: vec3f, thin: f32,        // 머리카락의 굵기
  size: vec2f, rough: f32, stretch: f32, // 거칠기, 한쪽으로 늘어난 정도
  turn: f32, view: f32, shift: f32, shade: f32, // 결의 방향, 보기, 비늘의 기울기, 머리카락끼리의 그늘
  tint: vec3f, scratch: f32,
}
@group(0) @binding(0) var<uniform> u: U;

// 머리카락 한 가닥이 인스턴스 하나다. 점 열넷을 잇는다. 금속과 머리 모형은 more.x 로 알린다
struct Strand {
  @location(0) p0: vec3f, @location(1) p1: vec3f, @location(2) p2: vec3f, @location(3) p3: vec3f,
  @location(4) p4: vec3f, @location(5) p5: vec3f, @location(6) p6: vec3f, @location(7) p7: vec3f,
  @location(8) p8: vec3f, @location(9) p9: vec3f, @location(10) p10: vec3f, @location(11) p11: vec3f,
  @location(12) p12: vec3f, @location(13) p13: vec3f,
  @location(14) more: vec4f, // 종류, 우연한 수, 겉에서 얼마나 깊은가, 크기
}
struct V {
  @builtin(position) pos: vec4f,
  @location(0) p: vec3f,
  @location(1) normal: vec3f,
  @location(2) tangent: vec3f,
  @location(3) uv: vec2f,
  @location(4) @interpolate(flat) more: vec4f,
}

/** 돌려 깎은 모양의 옆선: (반지름, 높이). */
fn outline(kind: f32, v: f32) -> vec2f {
  if (kind < 1.5) { // 머리 모형
    let y = mix(0.97, -2.5, v);
    let head = sqrt(max(1.0 - y * y / 0.94, 0.0)) * 0.76;
    let neck = 0.33 + 0.95 * smoothstep(-1.15, -1.75, y) * sqrt(max(1.0 - pow((y + 2.6) / 1.5, 2.0), 0.0));
    return vec2f(select(neck, max(head, neck * smoothstep(0.1, -0.6, y)), y > -0.97), y);
  }
  if (kind < 2.5) { // 냄비 뚜껑
    if (v < 0.24) { let a = v / 0.24 * 2.3; return vec2f(sin(a) * 0.2, 0.44 + cos(a) * 0.13); }
    if (v < 0.3) { return vec2f(0.12, mix(0.35, 0.24, (v - 0.24) / 0.06)); }
    if (v < 0.92) { let r = mix(0.12, 1.36, (v - 0.3) / 0.62); return vec2f(r, 0.24 * (1.0 - r * r / 1.9)); }
    let a = (v - 0.92) / 0.08 * 3.0;
    return vec2f(1.36 + 0.05 * sin(a), 0.006 - 0.05 * (1.0 - cos(a)));
  }
  if (kind < 3.5) { let a = v * 3.14159; return vec2f(sin(a), cos(a)); }
  // 통
  if (v < 0.25) { return vec2f(v / 0.25 * 0.66, 0.9); }
  if (v < 0.32) { let a = (v - 0.25) / 0.07 * 1.5708; return vec2f(0.66 + 0.05 * sin(a), 0.85 + 0.05 * cos(a)); }
  return vec2f(0.71, mix(0.85, -0.9, (v - 0.32) / 0.68));
}

@vertex fn vs(s: Strand, @builtin(vertex_index) i: u32) -> V {
  var o: V;
  o.more = s.more;
  let corner = array<vec2u, 6>(vec2u(0, 0), vec2u(1, 0), vec2u(0, 1), vec2u(0, 1), vec2u(1, 0), vec2u(1, 1))[i % 6u];
  if (s.more.x > 0.5) {
    let across = 96u;
    let cell = i / 6u;
    let uv = vec2f(vec2u(cell % across, cell / across) + corner) / vec2f(f32(across), 96.0);
    let a = uv.x * 6.2831853;
    let e = 0.004;
    let q = outline(s.more.x, uv.y);
    let q0 = outline(s.more.x, max(uv.y - e, 0.0));
    let q1 = outline(s.more.x, min(uv.y + e, 1.0));
    let d = normalize(q1 - q0 + vec2f(1e-6, 0.0));
    let flat = select(1.0, mix(1.12, 0.6, smoothstep(-0.9, -1.6, q.y)), s.more.x < 1.5);
    let c = vec3f(cos(a), 0.0, sin(a) * flat);
    var p = vec3f(c.x * q.x, q.y, c.z * q.x);
    var n = normalize(vec3f(-d.y * cos(a), d.x, -d.y * sin(a) / flat));
    var t = vec3f(-sin(a), 0.0, cos(a) * flat);
    // 금속은 p1 의 각만큼 기울여 p0 에 놓는다
    let k = s.p1.x;
    let m = mat3x3f(vec3f(1.0, 0.0, 0.0), vec3f(0.0, cos(k), sin(k)), vec3f(0.0, -sin(k), cos(k)));
    p = m * p * s.more.w + s.p0;
    o.p = p;
    o.normal = m * n;
    o.tangent = m * t;
    o.uv = vec2f(uv.x, uv.y);
    o.pos = u.world * vec4f(p, 1.0);
    return o;
  }
  var q = array<vec3f, 14>(s.p0, s.p1, s.p2, s.p3, s.p4, s.p5, s.p6, s.p7, s.p8, s.p9, s.p10, s.p11, s.p12, s.p13);
  let k = f32(i / 6u + corner.y) * 13.0 / 26.0; // 점 사이를 둘로 나눠 곡선으로 잇는다
  let j = min(u32(k), 12u);
  let f = k - f32(j);
  let a = q[max(j, 1u) - 1u]; let b = q[j]; let c = q[j + 1u]; let d = q[min(j + 2u, 13u)];
  let p = 0.5 * (2.0 * b + (c - a) * f + (2.0 * a - 5.0 * b + 4.0 * c - d) * f * f + (3.0 * b - a - 3.0 * c + d) * f * f * f);
  let t = normalize(0.5 * (c - a + 2.0 * (2.0 * a - 5.0 * b + 4.0 * c - d) * f + 3.0 * (3.0 * b - a - 3.0 * c + d) * f * f));
  let v = normalize(u.eye - p);
  let side = normalize(cross(t, v));
  let at = u.world * vec4f(p, 1.0);
  let pixel = at.w / u.size.y * 0.7;                       // 한 픽셀보다 가늘면 끊겨 보인다
  let w = max(0.0028 * u.thin * (1.0 - 0.7 * k / 13.0), pixel);
  let x = f32(corner.x) * 2.0 - 1.0;
  o.p = p;
  o.normal = normalize(v + side * x);
  o.tangent = t;
  o.uv = vec2f(x, k / 13.0);
  o.pos = u.world * vec4f(p + side * x * w, 1.0);
  return o;
}

// ---- 금속 ----
fn studio(d: vec3f) -> vec3f { // 조명 스튜디오. 어두운 방에 밝은 판 셋
  var c = mix(vec3f(0.05, 0.05, 0.06), vec3f(0.2, 0.22, 0.27), smoothstep(-0.4, 1.0, d.y));
  let a = d.xy / max(abs(d.z), 0.05);
  if (d.z > 0.0) { c += vec3f(1.9, 1.75, 1.5) * smoothstep(0.35, 0.0, max(abs(a.x + 0.95) - 0.22, abs(a.y - 0.75) - 0.6)); }
  c += vec3f(0.35, 0.55, 0.95) * smoothstep(0.35, 0.8, d.x) * smoothstep(0.5, -0.1, abs(d.y - 0.1));
  c += vec3f(1.2) * smoothstep(0.82, 0.95, d.y);
  return c;
}
/** 두 방향의 거칠기가 다른 GGX. t 는 결을 따라가는 쪽, b 는 가로지르는 쪽. */
fn stretched(n: vec3f, t: vec3f, b: vec3f, v: vec3f, l: vec3f, ax: f32, ay: f32) -> f32 {
  let nl = dot(n, l);
  let nv = max(dot(n, v), 0.001);
  if (nl <= 0.0) { return 0.0; }
  let h = normalize(l + v);
  let q = vec3f(dot(h, t) / ax, dot(h, b) / ay, dot(h, n));
  let e = dot(q, q);
  let d = 1.0 / (3.14159 * ax * ay * e * e);
  let gv = nl * length(vec3f(ax * dot(v, t), ay * dot(v, b), nv));
  let gl = nv * length(vec3f(ax * dot(l, t), ay * dot(l, b), nl));
  return d * 0.5 / (gv + gl) * nl;
}
fn hash(x: f32) -> f32 { return fract(sin(x * 127.1) * 43758.5453); }
fn metal(o: V, v: vec3f) -> vec3f {
  let n0 = normalize(o.normal);
  let t0 = normalize(o.tangent - n0 * dot(o.tangent, n0));
  let b0 = cross(n0, t0);
  let t = t0 * cos(u.turn) + b0 * sin(u.turn);
  let b = cross(n0, t);
  if (u.view > 0.5) { // 결의 방향을 줄무늬로
    let along = mix(o.uv.x * 40.0, o.uv.y * 60.0, abs(cos(u.turn)));
    return (t * 0.5 + 0.5) * (0.55 + 0.45 * smoothstep(0.3, 0.5, abs(fract(along) - 0.5)));
  }
  // 디즈니의 약속: 거칠기 하나와 늘어난 정도 하나로 두 방향을 정한다
  let aspect = sqrt(1.0 - 0.9 * u.stretch);
  let across = min(u.rough * u.rough / aspect, 1.0);  // 결을 가로지르는 쪽은 거칠고
  let along = max(u.rough * u.rough * aspect, 0.002); // 따라가는 쪽은 매끄럽다
  // 눈에 보이는 굵은 흠집은 노멀을 조금 흔들어 낸다
  let lane = mix(o.uv.x * 900.0, o.uv.y * 420.0, abs(cos(u.turn)));
  let fine = clamp(1.0 - fwidth(lane) * 0.8, 0.0, 1.0);
  let g = (hash(floor(lane)) - 0.5) * u.scratch * u.stretch * across * fine;
  let n = normalize(n0 + b * g);
  let f = u.tint + (1.0 - u.tint) * pow(1.0 - max(dot(n, v), 0.0), 5.0);
  var c = stretched(n, t, b, v, u.sun, along, across) * vec3f(5.0, 4.7, 4.2);
  c += stretched(n, t, b, v, normalize(vec3f(-0.7, 0.35, 0.5)), along, across) * vec3f(1.2, 1.7, 2.6);
  // 둘레의 빛: 거친 쪽으로 법선을 부채처럼 펴서 여러 번 비춰 본다
  var sum = vec3f(0.0);
  var total = 0.0;
  for (var i = -16; i <= 16; i++) {
    let x = f32(i) / 16.0;
    let w = exp(-x * x * 2.2);
    let m = normalize(n + b * x * across * 1.9 + t * sin(f32(i) * 2.4) * along * 1.5);
    let r = reflect(-v, m);
    sum += studio(r) * w * step(0.0, dot(r, n0));
    total += w;
  }
  return f * (c * 0.55 + sum / total * 0.75);
}

// ---- 머리카락 ----
/** 결이 t 인 가는 실의 반짝임. 법선 대신 결과 이루는 각으로 셈한다. */
fn streak(t: vec3f, h: vec3f, power: f32) -> f32 {
  let c = dot(t, h);
  return smoothstep(-1.0, 0.0, c) * pow(sqrt(max(1.0 - c * c, 0.0)), power);
}
fn hair(o: V, v: vec3f) -> vec3f {
  let t = normalize(o.tangent);
  let l = u.sun;
  let id = o.more.y;
  if (u.view > 0.5) { return t * 0.5 + 0.5; }
  let base = u.tint * (0.75 + 0.5 * hash(id * 91.7)) * mix(0.75, 1.15, o.uv.y);
  // 머리통이 가리는 빛과, 겉의 머리카락이 가리는 빛
  let out = normalize(o.p * vec3f(1.3, 1.0, 1.1) * vec3f(1.0, step(0.0, o.p.y), 1.0) + vec3f(0.0, 0.001, 0.0));
  let round = smoothstep(-0.35, 0.5, dot(out, l));
  let deep = exp(-o.more.z * 3.2);
  let lit = mix(1.0, round * mix(0.35, 1.0, deep), u.shade);
  let sky = mix(0.5, 1.0, 0.5 + 0.5 * out.y) * mix(1.0, mix(0.25, 1.0, deep), u.shade);
  let sun = vec3f(2.6, 2.4, 2.1);
  let blue = vec3f(0.30, 0.34, 0.42);
  if (u.method < 0.5) { // 면처럼: 둥근 막대의 법선으로
    let n = normalize(o.normal);
    let h = normalize(l + v);
    return base * (sun * max(dot(n, l), 0.0) * lit + blue * sky) + sun * 0.12 * pow(max(dot(n, h), 0.0), 50.0) * lit;
  }
  let along = dot(t, l);
  let diffuse = sqrt(max(1.0 - along * along, 0.0)); // 실이 빛과 나란하면 어둡다
  let h = normalize(l + v);
  let side = normalize(v - t * dot(v, t));           // 실에 수직이면서 우리를 보는 쪽
  var c = base * (sun * diffuse * 0.55 * lit + blue * sky);
  if (u.method < 1.5) { return c + sun * 0.22 * streak(t, h, 90.0) * lit; }
  // 비늘이 기울어 있어 반짝임이 어긋난다: 하나는 끝 쪽으로, 하나는 뿌리 쪽으로
  let wild = (hash(id * 37.3) - 0.5) * 0.09;
  c += sun * 0.17 * streak(normalize(t + side * (u.shift + wild)), h, 160.0) * lit;                          // 겉에서 바로 튄 빛: 희다
  c += sun * sqrt(base) * 0.42 * streak(normalize(t + side * (-u.shift * 1.5 + wild * 1.4)), h, 42.0) * lit
     * (0.45 + 0.9 * hash(id * 11.9 + floor(o.uv.y * 9.0)));                                                 // 안에서 한 번 튕긴 빛: 물들고 넓다
  if (u.method > 2.5) { // 뚫고 나온 빛: 해를 마주 볼 때
    let edge = 1.0 - abs(dot(normalize(vec3f(o.p.x, max(o.p.y, 0.0), o.p.z)), v)); // 가장자리일수록 지나올 머리카락이 적다
    let through = pow(max(dot(-v, l), 0.0), 8.0) * edge * edge;
    c += sun * pow(base, vec3f(0.55)) * through * diffuse * 3.2 * mix(1.0, mix(0.12, 1.0, deep), u.shade);
  }
  return c;
}

@fragment fn fs(o: V, @builtin(front_facing) front: bool) -> @location(0) vec4f {
  let v = normalize(u.eye - o.p);
  var q = o;
  if (o.more.x > 0.5 && dot(o.normal, v) < 0.0 && !front) { q.normal = -o.normal; }
  let shiny = metal(q, v);
  var c: vec3f;
  if (o.more.x < 0.5) { c = hair(o, v); }
  else if (o.more.x < 1.5) { // 머리 모형
    let n = normalize(o.normal);
    c = vec3f(0.34, 0.3, 0.29) * (vec3f(1.5, 1.4, 1.25) * max(dot(n, u.sun) * 0.7 + 0.3, 0.0) + vec3f(0.25, 0.28, 0.35)) * 0.55;
  } else { c = shiny; }
  let x = c * 0.9;
  if (u.view < 0.5) { c = clamp(x * (2.51 * x + 0.03) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0.0), vec3f(1.0)); }
  return vec4f(pow(c, vec3f(1.0 / 2.2)), 1.0);
}
