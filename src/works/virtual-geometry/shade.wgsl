// 둘째 패스: 화면의 픽셀마다 한 번. 이름표를 보고 삼각형을 도로 찾아와 색을 셈한다.
@group(0) @binding(3) var<storage, read> visible: array<u32>;
@group(0) @binding(4) var<storage, read> index: array<u32>;
@group(0) @binding(5) var<storage, read> vertices: array<vec4f>;
@group(0) @binding(6) var names: texture_2d<u32>;

const SUN = vec3f(0.62, 0.42, 0.66);

fn hash(p: vec3f) -> f32 { return fract(sin(dot(floor(p), vec3f(127.1, 311.7, 74.7))) * 43758.5453); }
fn noise(p: vec3f) -> f32 {
  let f = fract(p);
  let w = f * f * (3.0 - 2.0 * f);
  var s = 0.0;
  for (var i = 0; i < 8; i++) {
    let o = vec3f(vec3i(i & 1, (i >> 1) & 1, i >> 2));
    let k = mix(1.0 - w, w, o);
    s += hash(p + o) * k.x * k.y * k.z;
  }
  return s;
}
fn hue(i: u32) -> vec3f {
  let h = fract(f32(i) * 0.61803);
  return (0.5 + 0.42 * cos(6.2832 * (h + vec3f(0.0, 0.33, 0.67)))) * (0.75 + 0.25 * fract(f32(i) * 0.317));
}
fn sky(d: vec3f) -> vec3f {
  let t = pow(1.0 - max(d.y, 0.0), 5.0);
  return mix(vec3f(0.16, 0.3, 0.52), vec3f(0.78, 0.72, 0.62), t) + vec3f(0.5, 0.3, 0.12) * pow(max(dot(d, normalize(SUN)), 0.0), 24.0);
}
// 팔면체로 접어 둔 법선을 편다
fn unfold(w: f32) -> vec3f {
  let e = unpack2x16snorm(bitcast<u32>(w));
  var n = vec3f(e, 1.0 - abs(e.x) - abs(e.y));
  let t = max(-n.z, 0.0);
  n.x -= select(-t, t, n.x >= 0.0);
  n.y -= select(-t, t, n.y >= 0.0);
  return normalize(n);
}
fn finish(c: vec3f) -> vec4f { return vec4f(pow(c / (1.0 + c * 0.35), vec3f(1.0 / 2.2)), 1.0); }

@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let uv = (pos.xy / u.screen * 2.0 - 1.0) * vec2f(1.0, -1.0);
  let ray = normalize(u.lookForward + u.lookRight * uv.x * u.tanX + u.lookUp * uv.y * u.tanY);
  let name = textureLoad(names, vec2u(pos.xy), 0).r;
  let light = normalize(SUN);
  if (name == 0u) { // 아무 삼각형도 없는 픽셀: 하늘이거나 풀밭
    if (ray.y > -0.0005) { return finish(sky(ray)); }
    let t = -u.eye.y / ray.y;
    let p = u.eye + ray * t;
    let n = noise(vec3f(p.xz * 1.3, 1.0)) * 0.6 + noise(vec3f(p.xz * 9.0, 4.0)) * 0.4 * exp(-t * 0.05);
    var c = mix(vec3f(0.12, 0.16, 0.05), vec3f(0.3, 0.29, 0.1), n);
    // 가까운 석상의 그늘
    let cell = floor(p.xz / u.gap + u.side * 0.5);
    for (var k = 0; k < 9; k++) {
      let g = cell + vec2f(f32(k % 3) - 1.0, f32(k / 3) - 1.0);
      if (any(g < vec2f(0.0)) || any(g >= vec2f(u.side))) { continue; }
      let m = placed[u32(g.y * u.side + g.x)];
      let d = p.xz - m.pos.xz;
      let along = clamp(-dot(d, normalize(light.xz)), 0.0, 3.6 * m.scale);
      let off = length(d + normalize(light.xz) * along) / m.scale;
      c *= 1.0 - 0.72 * smoothstep(0.52, 0.3, off) * smoothstep(3.6 * m.scale, 2.6 * m.scale, along);
      c *= 1.0 - 0.5 * exp(-dot(d, d) * 3.0 / (m.scale * m.scale));
    }
    return finish(mix(sky(normalize(vec3f(ray.x, 0.02, ray.z))), c * 1.6, exp(-t * 0.014)));
  }

  let slot = (name >> 7u) - 1u;
  let entry = visible[8u + slot];
  let c = clusters[entry & 0xffffu];
  let m = placed[entry >> 16u];
  let first = c.first + (name & 127u) * 3u;
  let v = array<vec4f, 3>(vertices[index[first]], vertices[index[first + 1u]], vertices[index[first + 2u]]);
  let a = toWorld(v[0].xyz, m);
  let b = toWorld(v[1].xyz, m);
  let d = toWorld(v[2].xyz, m);

  // 시선이 삼각형을 뚫는 자리에서 세 꼭짓점의 몫을 구한다
  let e1 = b - a;
  let e2 = d - a;
  let q = cross(ray, e2);
  let det = dot(e1, q);
  let s = u.eye - a;
  let w1 = dot(s, q) / det;
  let w2 = dot(ray, cross(s, e1)) / det;
  let w = clamp(vec3f(1.0 - w1 - w2, w1, w2), vec3f(0.0), vec3f(1.0));
  let far = dot(e2, cross(s, e1)) / det;
  let local = v[0].xyz * w.x + v[1].xyz * w.y + v[2].xyz * w.z;
  let ln = normalize(unfold(v[0].w) * w.x + unfold(v[1].w) * w.y + unfold(v[2].w) * w.z);
  let n = vec3f(m.turn.x * ln.x + m.turn.y * ln.z, ln.y, m.turn.x * ln.z - m.turn.y * ln.x);

  let shade = max(dot(n, light), 0.0);
  let bounce = 0.3 + 0.2 * n.y;
  var base = vec3f(0.42, 0.39, 0.35) * (0.7 + 0.5 * m.tint);
  if (u.view < 0.5) {
    let moss = noise(local * vec3f(5.0, 3.0, 5.0) + m.tint * 30.0);
    let grain = noise(local * 40.0);
    base *= 0.72 + 0.5 * grain;
    base = mix(base, vec3f(0.3, 0.3, 0.12), smoothstep(0.55, 0.75, moss) * 0.6);
    let low = smoothstep(0.0, 0.35, local.y);
    let c0 = base * (vec3f(1.5, 1.22, 0.9) * shade * 1.5 + vec3f(0.55, 0.68, 0.9) * bounce) * (0.55 + 0.45 * low);
    return finish(mix(sky(normalize(vec3f(ray.x, 0.02, ray.z))), c0, exp(-far * 0.014)));
  }
  var color = hue(name * 7u + 3u);
  if (u.view > 3.5) { // 삼각형 하나가 몇 픽셀인가
    let pa = u.camera * vec4f(a, 1.0);
    let pb = u.camera * vec4f(b, 1.0);
    let pc = u.camera * vec4f(d, 1.0);
    let x = (pb.xy / pb.w - pa.xy / pa.w) * u.screen * 0.5;
    let y = (pc.xy / pc.w - pa.xy / pa.w) * u.screen * 0.5;
    let area = abs(x.x * y.y - x.y * y.x) * 0.5;
    let t = clamp((log2(max(area, 0.01)) + 2.0) / 9.0, 0.0, 1.0); // 1/4 픽셀에서 128픽셀까지
    color = mix(mix(vec3f(0.95, 0.12, 0.1), vec3f(0.95, 0.75, 0.15), smoothstep(0.0, 0.4, t)), vec3f(0.12, 0.45, 0.85), smoothstep(0.4, 0.9, t));
  } else if (u.view > 2.5) { color = 0.5 + 0.45 * cos(6.2832 * (f32(c.level) * 0.13 + vec3f(0.62, 0.3, 0.0))); }
  else if (u.view > 1.5) { color = hue((entry & 0xffffu) * 13u + 5u); }
  return finish(color * color * (0.55 + 0.5 * shade + 0.35 * bounce) * 1.5);
}
