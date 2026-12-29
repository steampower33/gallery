@group(0) @binding(0) var<uniform> u: Uniforms;
@group(0) @binding(1) var<storage, read> particles: array<Particle>;
@group(0) @binding(2) var<storage, read> order: array<u32>;

struct V {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
  @location(1) color: vec4f,
  @location(2) world: vec3f,
}

// 알갱이 하나마다 사각형 하나. 꼭짓점 여섯을 카메라의 오른쪽과 위쪽으로 벌려 늘 눈을 마주 보게 한다.
@vertex fn vs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> V {
  var out: V;
  let index = select(i, order[i], u.sorted > 0.5 || (u.scene > 0.5 && u.scene < 1.5));
  let p = particles[index];
  let t = clamp(p.age / p.life, 0.0, 1.0);
  var corners = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0), vec2f(-1.0, 1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0));
  let uv = corners[v];
  var x = u.right;
  var y = u.up;
  var size = u.size;
  if (u.scene > 0.5 && u.scene < 1.5) { size *= 0.35 + t * 1.3; } // 연기는 퍼지며 커진다
  var long = 1.0;
  if (u.stretch > 0.0) { // 움직이는 쪽으로 늘인다
    let s = vec2f(dot(p.vel, u.right), dot(p.vel, u.up));
    let speed = length(s);
    if (speed > 0.001) {
      y = (u.right * s.x + u.up * s.y) / speed;
      x = (u.right * s.y - u.up * s.x) / speed;
      long = 1.0 + speed * u.stretch * select(1.0, 14.0, u.scene > 2.5);
    }
  }
  let world = p.pos + (x * uv.x + y * uv.y * long) * size;
  let r = world - u.eye;
  let z = dot(r, u.forward);
  out.pos = vec4f(dot(r, u.right) * u.scale.x, dot(r, u.up) * u.scale.y, z * 0.5, z);
  if (p.age < 0.0) { out.pos = vec4f(2.0, 2.0, 2.0, 1.0); } // 태어나기 전에는 화면 밖으로
  out.uv = uv;
  out.world = world;

  if (u.scene < 0.5) {
    let heat = 1.0 - t;
    out.color = vec4f(vec3f(1.0, 0.25 + 0.6 * heat, 0.08 + 0.55 * heat * heat), heat * 0.9 * min(1.0, pow(6000.0 / u.count, 0.65)));
  } else if (u.scene < 1.5) {
    let base = select(vec3f(1.0, 0.42, 0.18), vec3f(0.2, 0.5, 1.0), (index & 1u) == 1u);
    let shade = 0.55 + 0.45 * fract(f32(index) * 0.618);
    out.color = vec4f(base * shade, 0.55 * smoothstep(0.0, 0.1, t) * (1.0 - t));
  } else if (u.scene < 2.5) {
    let k = fract(f32(index) * 0.2);
    out.color = vec4f(0.45 + 0.5 * cos(6.283 * (k + vec3f(0.0, 0.33, 0.67))), 0.9);
  } else {
    let speed = length(p.vel);
    out.color = vec4f(mix(vec3f(0.15, 0.4, 0.95), vec3f(0.95, 0.9, 0.6), clamp(speed * 1.1, 0.0, 1.0)), 0.55 * sin(t * 3.14159));
  }
  return out;
}

@fragment fn fs(in: V) -> @location(0) vec4f {
  var a = in.color.a;
  if (u.shape > 1.5) { return vec4f(vec3f(0.026, 0.013, 0.005), 0.0); } // 겹친 만큼 밝아지게
  if (u.shape > 0.5) {
    let r = dot(in.uv, in.uv);
    if (r > 1.0) { discard; }
    a *= (1.0 - r) * (1.0 - r);
  } else if (max(abs(in.uv.x), abs(in.uv.y)) > 0.9) { a = 1.0; } // 사각형의 테두리
  if (u.scene < 1.5) {
    if (in.world.y < 0.0) { discard; } // 바닥에 가려졌다
    if (u.soft > 0.5) { // 시선이 이 자리에서 바닥까지 얼마나 더 가는가
      let d = normalize(in.world - u.eye);
      a *= clamp(in.world.y / max(-d.y, 0.001) / 0.5, 0.0, 1.0);
    }
  }
  // 색에 알파를 미리 곱해 둔다. 내보내는 알파가 0 이면 더하기, 그대로면 덮기가 된다.
  return vec4f(in.color.rgb * a, a * u.blend);
}
