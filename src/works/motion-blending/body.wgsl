// 나무 인형: 뼈마다 끝이 둥근 막대 하나. 그래프의 선도 같은 버퍼로 그린다.
struct Scene {
  camera: mat4x4f,
  eye: vec4f,
  walked: vec4f,  // x 나아간 거리, zw 화면 크기
}
@group(0) @binding(0) var<uniform> scene: Scene;

struct Out {
  @builtin(position) clip: vec4f,
  @location(0) at: vec3f,
  @location(1) normal: vec3f,
  @location(2) @interpolate(flat) color: vec4f,
}
const RINGS = 5u;

@vertex fn vs(@builtin(vertex_index) i: u32, @location(0) a: vec4f, @location(1) b: vec4f, @location(2) color: vec4f) -> Out {
  let corner = array(vec2u(0, 0), vec2u(1, 0), vec2u(0, 1), vec2u(0, 1), vec2u(1, 0), vec2u(1, 1))[i % 6u];
  var o: Out;
  o.color = color;
  if (color.w > 1.5) { // 화면 위의 선. a, b 는 픽셀 자리이고 a.w 가 굵기다.
    if (i >= 6u) { o.clip = vec4f(2, 2, 2, 1); return o; }
    let d = normalize(b.xy - a.xy + vec2f(1e-5, 0));
    let p = mix(a.xy - d * a.w * 0.3, b.xy + d * a.w * 0.3, f32(corner.x)) + vec2f(-d.y, d.x) * (f32(corner.y) - 0.5) * a.w;
    o.clip = vec4f(p.x / scene.walked.z * 2 - 1, 1 - p.y / scene.walked.w * 2, a.z, 1);
    return o;
  }
  if (color.w < 0.5) { // 바닥
    let p = vec3f((f32(corner.x) - 0.5) * 24, a.y, (0.5 - f32(corner.y)) * 24);
    o.at = p;
    o.normal = vec3f(0, 1, 0);
    o.clip = scene.camera * vec4f(p, 1);
    if (i >= 6u) { o.clip = vec4f(2, 2, 2, 1); }
    return o;
  }
  let cell = i / 6u;
  let ring = cell % (RINGS * 2 + 1) + corner.x;
  let turn = f32(cell / (RINGS * 2 + 1) + corner.y) / 14 * 6.2831853;
  let d = normalize(b.xyz - a.xyz + vec3f(0, 1e-5, 0));
  let s = normalize(cross(d, select(vec3f(0, 1, 0), vec3f(1, 0, 0), abs(d.y) > 0.9)));
  let t = cross(d, s);
  let first = ring <= RINGS;
  let lift = select(f32(ring - RINGS - 1) / f32(RINGS), f32(ring) / f32(RINGS) - 1, first) * 1.5707963;
  let n = d * sin(lift) + (s * cos(turn) + t * sin(turn)) * cos(lift);
  let end = select(b, a, first);
  o.at = end.xyz + n * end.w;
  o.normal = n;
  o.clip = scene.camera * vec4f(o.at, 1);
  return o;
}

@fragment fn fs(v: Out) -> @location(0) vec4f {
  let w = fwidth(v.at.xz) * 1.6; // 갈라지기 전에 구해 둔다
  if (v.color.w > 1.5) { return vec4f(v.color.rgb, 1); }
  let sun = normalize(vec3f(0.5, 0.9, 0.55));
  if (v.color.w < 0.5) {
    let g = abs(fract((v.at.xz + vec2f(0, scene.walked.x)) * 1.6) - 0.5);
    let line = max(smoothstep(0.5 - w.x * 1.5 - 0.012, 0.5 - 0.004, g.x), smoothstep(0.5 - w.y * 1.5 - 0.012, 0.5 - 0.004, g.y));
    var c = mix(vec3f(0.075, 0.09, 0.13), vec3f(0.17, 0.2, 0.28), line);
    let shade = v.at.xz / vec2f(0.34, 0.42);
    c *= 1 - 0.45 * exp(-dot(shade, shade)) * scene.walked.y;
    return vec4f(mix(c, vec3f(0.05, 0.06, 0.09), smoothstep(2.5, 8.0, length(v.at.xz))), 1);
  }
  let n = normalize(v.normal);
  let view = normalize(scene.eye.xyz - v.at);
  let light = max(dot(n, sun), 0.0) * 0.85 + 0.28 + 0.12 * n.y;
  let shine = pow(max(dot(n, normalize(sun + view)), 0.0), 40.0) * 0.25;
  let rim = pow(1 - max(dot(n, view), 0.0), 3.0) * 0.18;
  return vec4f(v.color.rgb * light + shine + rim * v.color.rgb, 1);
}
