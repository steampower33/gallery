struct Uniforms {
  camera: mat4x4f,
  eye: vec3f, method: f32,            // 0 행렬을 섞기, 1 이중 사원수를 섞기
  paint: f32, scroll: f32, pad: vec2f, // 1 이면 가중치를 색으로
  joints: array<vec4f, 32>,           // 뼈마다 회전 (사원수) 과 이동
}
@group(0) @binding(0) var<uniform> u: Uniforms;

struct V {
  @builtin(position) pos: vec4f,
  @location(0) world: vec3f,
  @location(1) normal: vec3f,
  @location(2) color: vec4f,
}

fn turn(q: vec4f, v: vec3f) -> vec3f {
  let t = 2.0 * cross(q.xyz, v);
  return v + q.w * t + cross(q.xyz, t);
}
fn times(a: vec4f, b: vec4f) -> vec4f {
  return vec4f(a.w * b.xyz + b.w * a.xyz + cross(a.xyz, b.xyz), a.w * b.w - dot(a.xyz, b.xyz));
}
fn hue(i: f32) -> vec3f { return 0.55 + 0.42 * cos(6.2832 * (i * 0.381966 + vec3f(0.0, 0.33, 0.67))); }

struct Skinned { pos: vec3f, normal: vec3f }

// 뼈마다 "그 뼈에 붙어 있었다면 어디로 갔을까"를 구해 가중치로 섞는다.
fn linear(p: vec3f, n: vec3f, joints: vec4f, weights: vec4f) -> Skinned {
  var out = Skinned(vec3f(0.0), vec3f(0.0));
  for (var k = 0; k < 4; k++) {
    let j = u32(joints[k]) * 2u;
    out.pos += weights[k] * (turn(u.joints[j], p) + u.joints[j + 1u].xyz);
    out.normal += weights[k] * turn(u.joints[j], n);
  }
  return out;
}

// 자리가 아니라 움직임을 섞는다. 회전과 이동을 사원수 두 개에 담아 섞고, 길이를 1 로 되돌리면 여전히 회전과 이동이다.
fn dual(p: vec3f, n: vec3f, joints: vec4f, weights: vec4f) -> Skinned {
  var real = vec4f(0.0);
  var rest = vec4f(0.0);
  let first = u.joints[u32(joints.x) * 2u];
  for (var k = 0; k < 4; k++) {
    let j = u32(joints[k]) * 2u;
    let q = u.joints[j];
    let w = weights[k] * select(1.0, -1.0, dot(q, first) < 0.0); // 짧은 쪽으로 돌게 부호를 맞춘다
    real += w * q;
    rest += w * 0.5 * times(vec4f(u.joints[j + 1u].xyz, 0.0), q);
  }
  let size = length(real);
  real /= size;
  rest /= size;
  let shift = 2.0 * times(rest, vec4f(-real.xyz, real.w)).xyz;
  return Skinned(turn(real, p) + shift, turn(real, n));
}

@vertex fn vs(@location(0) pos: vec3f, @location(1) normal: vec3f, @location(2) joints: vec4f, @location(3) weights: vec4f, @location(4) color: vec4f) -> V {
  var out: V;
  if (weights.x == 0.0) { // 살이 아닌 것: 바닥과 뼈
    out.world = pos;
    out.normal = normal;
    out.color = color;
    out.pos = u.camera * vec4f(pos, 1.0);
    if (color.a > 1.5) { out.pos.z *= 0.05; } // 뼈는 살을 뚫고 보이게 앞으로 당긴다
    return out;
  }
  var s: Skinned;
  if (u.method > 0.5) { s = dual(pos, normal, joints, weights); } else { s = linear(pos, normal, joints, weights); }
  out.world = s.pos;
  out.normal = s.normal;
  out.pos = u.camera * vec4f(s.pos, 1.0);
  out.color = color;
  if (u.paint > 0.5) {
    var c = vec3f(0.0);
    for (var k = 0; k < 4; k++) { c += weights[k] * hue(joints[k]); }
    out.color = vec4f(c * c, 1.0);
  }
  return out;
}

@fragment fn fs(v: V) -> @location(0) vec4f {
  if (v.color.a < 0.5) { // 바닥
    let p = v.world.xz + vec2f(0.0, u.scroll);
    let c = floor(p / 0.45);
    let tone = select(0.1, 0.135, (i32(c.x) + i32(c.y)) % 2 == 0);
    let shade = 1.0 - 0.7 * exp(-dot(v.world.xz, v.world.xz) * 11.0); // 발밑의 그늘
    return vec4f(vec3f(0.05, 0.06, 0.09) + vec3f(0.9, 0.95, 1.05) * tone * exp(-length(v.world.xz) * 0.55) * shade, 1.0);
  }
  let eye = normalize(u.eye - v.world);
  let n = normalize(v.normal);
  let sun = normalize(vec3f(0.5, 0.75, 0.65));
  let light = max(dot(n, sun), 0.0) * 0.8 + 0.3 + 0.16 * n.y;
  let rim = pow(1.0 - abs(dot(n, eye)), 3.0) * 0.2;
  return vec4f(pow(max(v.color.rgb * light + rim, vec3f(0.0)), vec3f(1.0 / 2.2)), 1.0);
}
