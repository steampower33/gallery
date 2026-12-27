// 이미지 기반 조명. 주변 풍경 전체를 광원으로 삼아 공을 비춘다.
// 확산은 구면 조화 계수 9개로, 반사광은 미리 흐려 둔 큐브맵과 BRDF 표로 구한다. 광원은 따로 없다.

struct U {
  res: vec2f,
  time: f32,
  show: f32,     // 0 결과, 1 확산만, 2 반사광만, 3 BRDF 표
  rough: f32,    // 거칠기
  metal: f32,    // 금속성
  tint: f32,     // 바탕색 번호
  back: f32,     // 배경: 0 풍경 그대로, 1 지금 거칠기로 흐린 풍경, 2 방향마다 쌓인 빛 (확산용)
  bands: f32,    // 구면 조화를 몇 차까지 쓰는가: 1 (계수 1개), 2 (4개), 3 (9개)
  yaw: f32,
  pitch: f32,
  levels: f32,   // 흐린 풍경이 담긴 밉 단계의 수
  sh: array<vec4f, 9>, // 구면 조화 계수 (코사인까지 곱해 둔 것)
}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var envMap: texture_cube<f32>;  // 밉 단계마다 더 거친 표면용으로 흐려 둔 풍경
@group(0) @binding(2) var lut: texture_2d<f32>;       // BRDF 표: 가로 = 법선·눈, 세로 = 거칠기
@group(0) @binding(3) var samp: sampler;

const PI = 3.14159265;

// 법선이 n 인 표면에 쌓이는 빛 (복사 조도). 큐브맵을 읽지 않고 숫자 아홉 개로 계산한다.
fn irradiance(n: vec3f) -> vec3f {
  var e = u.sh[0].rgb * 0.282095;
  if (u.bands > 1.5) {
    e += u.sh[1].rgb * 0.488603 * n.y + u.sh[2].rgb * 0.488603 * n.z + u.sh[3].rgb * 0.488603 * n.x;
  }
  if (u.bands > 2.5) {
    e += u.sh[4].rgb * 1.092548 * n.x * n.y + u.sh[5].rgb * 1.092548 * n.y * n.z
       + u.sh[6].rgb * 0.315392 * (3.0 * n.z * n.z - 1.0)
       + u.sh[7].rgb * 1.092548 * n.x * n.z + u.sh[8].rgb * 0.546274 * (n.x * n.x - n.y * n.y);
  }
  return max(e, vec3f(0.0));
}

// 거칠기에 맞는 단계에서 흐린 풍경을 읽는다.
fn prefiltered(dir: vec3f, roughness: f32) -> vec3f {
  return textureSampleLevel(envMap, samp, dir, roughness * (u.levels - 1.0)).rgb;
}

fn baseColor(i: f32) -> vec3f {
  if (i < 0.5) { return vec3f(0.80, 0.10, 0.08); }  // 빨강
  if (i < 1.5) { return vec3f(1.00, 0.71, 0.29); }  // 금
  if (i < 2.5) { return vec3f(0.95, 0.93, 0.88); }  // 은
  return vec3f(0.9, 0.9, 0.9);                      // 흰색
}

// 밝은 값을 화면에 담는다 (노출을 정하고, 눌러 담고, 감마).
fn display(c: vec3f) -> vec4f {
  let mapped = vec3f(1.0) - exp(-c * 0.9);
  return vec4f(pow(mapped, vec3f(1.0 / 2.2)), 1.0);
}

@fragment fn fs(@builtin(position) frag: vec4f) -> @location(0) vec4f {
  let p = (frag.xy - 0.5 * u.res) / u.res.y * vec2f(1.0, -1.0);

  if (u.show > 2.5) {
    // ---- BRDF 표를 그대로 보여 준다: 빨강 = 곱할 값, 초록 = 더할 값 ----
    let size = min(u.res.x, u.res.y) * 0.62;
    let q = (frag.xy - 0.5 * u.res) / size + 0.5;
    if (q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0) { return vec4f(0.05, 0.06, 0.09, 1.0); }
    let ab = textureSampleLevel(lut, samp, vec2f(q.x, 1.0 - q.y), 0.0).rg;
    return vec4f(pow(vec3f(ab, 0.0), vec3f(1.0 / 2.2)), 1.0);
  }

  let eye = vec3f(cos(u.pitch) * sin(u.yaw), sin(u.pitch), cos(u.pitch) * cos(u.yaw)) * 3.4;
  let forward = normalize(-eye);
  let right = normalize(cross(forward, vec3f(0.0, 1.0, 0.0)));
  let up = cross(right, forward);
  let rd = normalize(forward * 1.35 + right * p.x + up * p.y);

  // 공 (반지름 1, 원점)
  let b = dot(eye, rd);
  let h = b * b - (dot(eye, eye) - 1.0);
  if (h < 0.0) {
    // 배경
    if (u.back > 1.5) { return display(irradiance(rd) / PI); }
    if (u.back > 0.5) { return display(prefiltered(rd, u.rough)); }
    return display(textureSampleLevel(envMap, samp, rd, 0.0).rgb);
  }
  let n = normalize(eye + rd * (-b - sqrt(h)));
  let v = -rd;
  let nv = max(dot(n, v), 0.0);
  let base = baseColor(u.tint);
  let f0 = mix(vec3f(0.04), base, u.metal);

  // 확산: 쌓인 빛 × 바탕색 / π. 금속에는 없다.
  let diffuse = (1.0 - u.metal) * base / PI * irradiance(n);

  // 반사광: (흐린 풍경) × (정면 반사율 × 곱할 값 + 더할 값). 적분 하나를 둘로 쪼갠 어림이다.
  let ab = textureSampleLevel(lut, samp, vec2f(nv, u.rough), 0.0).rg;
  let specular = prefiltered(reflect(rd, n), u.rough) * (f0 * ab.x + ab.y);

  if (u.show > 0.5 && u.show < 1.5) { return display(diffuse); }
  if (u.show > 1.5) { return display(specular); }
  return display(diffuse + specular);
}
