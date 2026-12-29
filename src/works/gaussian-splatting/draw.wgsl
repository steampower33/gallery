@group(0) @binding(2) var<storage, read> order: array<u32>;

struct V {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
  @location(1) @interpolate(flat) color: vec4f,
}

fn spin(q: vec4f, v: vec3f) -> vec3f {
  let t = 2.0 * cross(q.xyz, v);
  return v + q.w * t + cross(q.xyz, t);
}
fn view(v: vec3f) -> vec3f { return vec3f(dot(v, u.right), dot(v, u.up), dot(v, u.forward)); }

@vertex fn vs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> V {
  var out: V;
  out.pos = vec4f(2.0, 2.0, 2.0, 1.0);
  let s = splats[select(i, order[i], u.sorted > 0.5)];
  let c = view(s.pos - u.eye);
  if (c.z < u.near) { return out; }

  // 타원체의 세 반지름을 화면에 비춘다. 비춘 화살표 셋으로 2×2 공분산을 만든다: J W R S (J W R S)ᵀ
  var cov = vec3f(0.35, 0.0, 0.35); // xx, xy, yy. 픽셀보다 작은 것이 깜빡이지 않게 조금 넓혀 둔다
  for (var k = 0; k < 3; k++) {
    var axis = vec3f(0.0);
    axis[k] = s.size[k] * u.size;
    let a = view(spin(s.turn, axis));
    let p = u.focal * (a.xy - c.xy * a.z / c.z) / c.z; // 원근 나눗셈을 그 자리에서 미분한 것이 J 다
    cov += vec3f(p.x * p.x, p.x * p.y, p.y * p.y);
  }
  // 화면 위 타원의 긴 축과 짧은 축
  let mid = (cov.x + cov.z) * 0.5;
  let spread = length(vec2f((cov.x - cov.z) * 0.5, cov.y));
  let long = sqrt(mid + spread);
  let short = sqrt(max(mid - spread, 0.05));
  var dir = vec2f(1.0, 0.0);
  if (spread > 1e-4) {
    let a = 0.5 * atan2(2.0 * cov.y, cov.x - cov.z);
    dir = vec2f(cos(a), sin(a));
  }
  var corners = array<vec2f, 4>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0), vec2f(1.0, 1.0));
  var reach = 3.0;
  var axes = vec2f(long, short);
  if (u.shape > 1.5) { reach = 1.6; }
  else if (u.shape > 0.5) { reach = 1.0; axes = vec2f(u.screen.y / 420.0); }
  let uv = corners[v] * reach;
  let offset = dir * uv.x * axes.x + vec2f(-dir.y, dir.x) * uv.y * axes.y;
  let pixel = u.focal * c.xy / c.z + offset;
  out.pos = vec4f(pixel / u.screen * 2.0, 0.5, 1.0);
  out.uv = uv;

  var color = s.color;
  if (s.shine > 0.0 && u.shiny > 0.5) {
    // 되비치는 쪽을 볼수록 밝다. 3차까지의 구면 조화로 적은 봉우리와 같은 값이다
    let t = dot(normalize(u.eye - s.pos), s.mirror);
    let lobe = 0.0796 * (1.0 + 2.6 * t + 1.9 * (1.5 * t * t - 0.5) * 1.6 + 1.6 * (2.5 * t * t * t - 1.5 * t) * 1.7);
    color += vec3f(1.0, 0.96, 0.88) * s.shine * max(lobe, 0.0) * 0.9;
  }
  out.color = vec4f(pow(max(color, vec3f(0.0)), vec3f(1.0 / 2.2)), s.opacity * u.opacity);
  return out;
}

@fragment fn fs(in: V) -> @location(0) vec4f {
  let r = dot(in.uv, in.uv);
  var a = in.color.a * exp(-0.5 * r);
  var c = in.color.rgb;
  if (u.shape > 1.5) {
    if (r > 2.56) { discard; }
    a = 1.0;
    c *= select(1.0, 0.55, r > 2.0);
  } else if (u.shape > 0.5) {
    if (r > 1.0) { discard; }
    a = 1.0;
  }
  return vec4f(c * a, a);
}
