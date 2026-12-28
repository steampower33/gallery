// 장면을 그리는 셰이더. 안티에일리어싱마다 다르게 실패하도록 고른 것들이 들어 있다.
// 색과 함께 "이 자리가 앞 프레임에는 화면의 어디에 있었는가" (움직임) 를 내놓는다. TAA 가 쓴다.

struct U {
  viewProj: mat4x4f,
  prevViewProj: mat4x4f,
  eye: vec3f,
  angle: f32,      // 바람개비의 각도
  jitter: vec2f,   // 화면을 픽셀 하나 안에서 흔드는 양 (-1 ~ 1 좌표)
  prevAngle: f32,
  a2c: f32,        // 1 이면 구멍 난 판의 가장자리를 알파로 내보낸다
}
@group(0) @binding(0) var<uniform> u: U;

const HUB = vec3f(0.15, 1.45, -1.2);

struct Out {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) normal: vec3f,
  @location(2) uv: vec2f,
  @location(3) @interpolate(flat) kind: f32,
  @location(4) now: vec4f,
  @location(5) before: vec4f,
}

fn spin(p: vec3f, a: f32) -> vec3f {
  let q = p - HUB;
  return HUB + vec3f(q.x * cos(a) - q.y * sin(a), q.x * sin(a) + q.y * cos(a), q.z);
}

@vertex fn vs(@location(0) position: vec3f, @location(1) normal: vec3f, @location(2) uv: vec2f, @location(3) kind: f32) -> Out {
  var out: Out;
  var here = position;
  var past = position;
  if (kind == 4.0) { here = spin(position, u.angle); past = spin(position, u.prevAngle); }
  out.world = here;
  out.normal = normal;
  out.uv = uv;
  out.kind = kind;
  out.now = u.viewProj * vec4f(here, 1.0);
  out.before = u.prevViewProj * vec4f(past, 1.0);
  out.clip = out.now;
  out.clip = vec4f(out.now.xy + u.jitter * out.now.w, out.now.zw);
  return out;
}

struct Pixel {
  @location(0) color: vec4f,
  @location(1) motion: vec2f,
}

@fragment fn fs(in: Out) -> Pixel {
  let sun = normalize(vec3f(0.5, 0.8, 0.45));
  var n = normalize(in.normal);
  var base = vec3f(0.75, 0.72, 0.68);
  var alpha = 1.0;
  var shine = 0.0;
  if (in.kind == 1.0) {
    // 바닥의 체크무늬를 셰이더에서 계산한다. 밉맵 같은 것이 없으므로 멀리서 어른거린다.
    let c = floor(in.world.xz * 3.0);
    base = mix(vec3f(0.07, 0.08, 0.11), vec3f(0.55, 0.56, 0.6), abs(c.x + c.y) % 2.0);
  }
  // 구멍 난 판: 삼각형은 네모난 판 하나뿐이고, 무늬는 알파로 오려 낸다.
  let grid = abs(fract(vec2f(in.uv.x + in.uv.y, in.uv.x - in.uv.y) * 5.0) - 0.5);
  let hole = 0.38 - max(grid.x, grid.y);
  let width = max(fwidth(in.uv.x) * 5.0, 1e-4);
  if (in.kind == 2.0) {
    base = vec3f(0.35, 0.75, 0.45);
    if (u.a2c > 0.5) { alpha = clamp(0.5 - hole / width, 0.0, 1.0); }
    else if (hole > 0.0) { discard; }
  }
  if (in.kind == 3.0) {
    // 잔물결이 새겨진 매끈한 공: 하이라이트가 픽셀보다 잘게 부서진다.
    base = vec3f(0.12, 0.2, 0.45);
    n = normalize(n + 0.25 * vec3f(sin(in.world.x * 70.0), sin(in.world.y * 70.0), sin(in.world.z * 70.0)));
    shine = 1.0;
  }
  if (in.kind == 4.0) { base = vec3f(0.95, 0.35, 0.25); }
  let view = normalize(u.eye - in.world);
  let halfway = normalize(view + sun);
  var color = base * (0.25 + 0.85 * max(dot(n, sun), 0.0)) + shine * 3.0 * pow(max(dot(n, halfway), 0.0), 220.0);
  let far = smoothstep(8.0, 20.0, length(in.world - u.eye));
  color = mix(min(color, vec3f(1.0)), vec3f(0.05, 0.08, 0.16), far);

  var out: Pixel;
  out.color = vec4f(color, alpha);
  // 화면 좌표(0 ~ 1) 로 잰, 앞 프레임의 자리까지의 거리.
  out.motion = (in.before.xy / in.before.w - in.now.xy / in.now.w) * vec2f(0.5, -0.5);
  return out;
}
