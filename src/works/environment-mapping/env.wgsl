// 큐브맵과 환경 매핑. 여섯 장짜리 큐브맵을 방향으로 읽어서 하늘을 그리고, 가운데 물체에 그 하늘을 비춘다.
// 큐브맵은 index.ts 가 만들어 올린다 (풍경 한 벌, 면마다 색을 칠한 것 한 벌).

struct U {
  res: vec2f,
  time: f32,
  mode: f32,    // 0 하늘만, 1 반사, 2 굴절, 3 반사와 굴절을 프레넬로 섞기
  shape: f32,   // 0 공, 1 상자
  eta: f32,     // 굴절률 (공기는 1)
  rough: f32,   // 거칠기: 클수록 흐린 단계를 읽는다
  faces: f32,   // 1 이면 면마다 색을 칠한 큐브맵을 쓴다
  yaw: f32,     // 카메라가 돈 각도
  pitch: f32,   // 카메라를 올린 각도
  view: f32,    // 0 장면, 1 여섯 면을 펼친 그림
}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var sky: texture_cube<f32>;
@group(0) @binding(2) var tinted: texture_cube<f32>;
@group(0) @binding(3) var samp: sampler;

// 큐브맵을 읽는다. 텍스처 좌표가 아니라 방향 벡터를 준다. 길이는 상관없다.
fn env(dir: vec3f, lod: f32) -> vec3f {
  if (u.faces > 0.5) { return textureSampleLevel(tinted, samp, dir, lod).rgb; }
  return textureSampleLevel(sky, samp, dir, lod).rgb;
}

// 광선과 공 (반지름 1, 원점). 닿은 거리. 안 닿으면 음수.
fn hitSphere(ro: vec3f, rd: vec3f) -> f32 {
  let b = dot(ro, rd);
  let c = dot(ro, ro) - 1.0;
  let h = b * b - c;
  if (h < 0.0) { return -1.0; }
  return -b - sqrt(h);
}

// 광선과 상자 (가운데가 원점, 반 변 0.78). xyz 는 법선, w 는 거리 (안 닿으면 음수).
fn hitBox(ro: vec3f, rd: vec3f) -> vec4f {
  let size = vec3f(0.78);
  let m = 1.0 / rd;
  let n = m * ro;
  let k = abs(m) * size;
  let t1 = -n - k;
  let t2 = -n + k;
  let tn = max(max(t1.x, t1.y), t1.z);
  let tf = min(min(t2.x, t2.y), t2.z);
  if (tn > tf || tf < 0.0) { return vec4f(0.0, 0.0, 0.0, -1.0); }
  let normal = -sign(rd) * step(t1.yzx, t1.xyz) * step(t1.zxy, t1.xyz);
  return vec4f(normal, tn);
}

// 펼친 그림의 한 칸 (면 번호와 칸 안의 자리 s, t: -1 ~ 1) 에서 그 면이 맡은 방향.
// WebGPU 의 면 순서는 +X, -X, +Y, -Y, +Z, -Z 다.
fn faceDir(face: i32, s: f32, t: f32) -> vec3f {
  if (face == 0) { return vec3f(1.0, -t, -s); }
  if (face == 1) { return vec3f(-1.0, -t, s); }
  if (face == 2) { return vec3f(s, 1.0, t); }
  if (face == 3) { return vec3f(s, -1.0, -t); }
  if (face == 4) { return vec3f(s, -t, 1.0); }
  return vec3f(-s, -t, -1.0);
}

@fragment fn fs(@builtin(position) frag: vec4f) -> @location(0) vec4f {
  let bg = vec3f(0.05, 0.06, 0.09);

  if (u.view > 0.5) {
    // ---- 여섯 면을 십자 모양으로 펼친다: 가로 넷, 세로 셋 ----
    let cell = min(u.res.x / 4.2, (u.res.y * 0.8) / 3.0);
    let origin = vec2f((u.res.x - cell * 4.0) * 0.5, (u.res.y - cell * 3.0) * 0.5 + u.res.y * 0.05);
    let g = (frag.xy - origin) / cell;
    let c = vec2i(floor(g));
    var face = -1;
    if (c.y == 1 && c.x == 0) { face = 1; }  // -X
    if (c.y == 1 && c.x == 1) { face = 4; }  // +Z
    if (c.y == 1 && c.x == 2) { face = 0; }  // +X
    if (c.y == 1 && c.x == 3) { face = 5; }  // -Z
    if (c.y == 0 && c.x == 1) { face = 2; }  // +Y
    if (c.y == 2 && c.x == 1) { face = 3; }  // -Y
    if (face < 0 || g.x < 0.0 || g.y < 0.0) { return vec4f(bg, 1.0); }
    let st = fract(g) * 2.0 - 1.0;
    var col = env(faceDir(face, st.x, st.y), 0.0);
    if (max(abs(st.x), abs(st.y)) > 0.985) { col = bg; }
    return vec4f(col, 1.0);
  }

  // ---- 카메라: 원점 둘레를 돌며 가운데를 본다 ----
  let p = (frag.xy - 0.5 * u.res) / u.res.y * vec2f(1.0, -1.0);
  let eye = vec3f(cos(u.pitch) * sin(u.yaw), sin(u.pitch), cos(u.pitch) * cos(u.yaw)) * 3.4;
  let forward = normalize(-eye);
  let right = normalize(cross(forward, vec3f(0.0, 1.0, 0.0)));
  let up = cross(right, forward);
  let rd = normalize(forward * 1.25 + right * p.x + up * p.y);

  // 배경: 보는 방향으로 큐브맵을 읽으면 하늘 상자다.
  var col = env(rd, 0.0);
  if (u.mode < 0.5) { return vec4f(col, 1.0); }

  var t = -1.0;
  var n = vec3f(0.0);
  if (u.shape < 0.5) {
    t = hitSphere(eye, rd);
    n = normalize(eye + rd * t);
  } else {
    let hit = hitBox(eye, rd);
    t = hit.w;
    n = hit.xyz;
  }
  if (t < 0.0) { return vec4f(col, 1.0); }

  // 거칠수록 작은(흐린) 단계를 읽는다.
  let lod = u.rough * 6.0;
  let reflected = env(reflect(rd, n), lod);
  // 굴절: 공기에서 물체 안으로 들어갈 때 한 번만 꺾는다. 꺾을 수 없으면 (전반사) 0 벡터가 나온다.
  var bent = refract(rd, n, 1.0 / u.eta);
  if (dot(bent, bent) < 0.5) { bent = reflect(rd, n); }
  let refracted = env(bent, lod);

  if (u.mode < 1.5) { col = reflected; }
  else if (u.mode < 2.5) { col = refracted; }
  else {
    // 프레넬 (Schlick 의 근사): 비스듬히 볼수록 반사가 많다.
    let r0 = pow((1.0 - u.eta) / (1.0 + u.eta), 2.0);
    let fresnel = r0 + (1.0 - r0) * pow(1.0 - max(dot(-rd, n), 0.0), 5.0);
    col = mix(refracted, reflected, fresnel);
  }
  return vec4f(col, 1.0);
}
