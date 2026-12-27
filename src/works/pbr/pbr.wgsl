// 물리 기반 렌더링: 미세면 모델 (Cook-Torrance). 공에 빛 하나를 비추고 반사광을 D, F, G 세 함수로 계산한다.
// 조명 계산은 brdf 함수가 전부다. 공은 화면에 똑바로 내려 그린다 (직교 투영).

struct U {
  res: vec2f,
  time: f32,
  show: f32,      // 0 결과, 1 D (분포), 2 F (프레넬), 3 G (가림), 4 반사광만, 5 확산만
  rough: f32,     // 거칠기 (0 매끈 ~ 1 거침)
  metal: f32,     // 금속성 (0 비금속 ~ 1 금속)
  grid: f32,      // 1 이면 공을 여러 개 놓는다: 가로로 거칠기, 위아래로 비금속과 금속
  tint: f32,      // 바탕색 번호
  light: vec3f,   // 빛이 오는 방향
  sky: f32,       // 1 이면 주변에서 오는 빛을 어림해서 더한다
}
@group(0) @binding(0) var<uniform> u: U;

const PI = 3.14159265;

// D: 법선 분포 (GGX). 미세면 가운데 중간 벡터 h 쪽을 보는 것이 얼마나 많은가.
fn distribution(nh: f32, alpha: f32) -> f32 {
  let a2 = alpha * alpha;
  let d = nh * nh * (a2 - 1.0) + 1.0;
  return a2 / (PI * d * d);
}

// G 의 한쪽: 미세면이 서로를 가려서 빛이 못 닿거나 (그림자) 눈에 안 보이는 (가림) 비율.
fn visibleOne(nx: f32, k: f32) -> f32 {
  return nx / (nx * (1.0 - k) + k);
}
// G: 빛 쪽과 눈 쪽을 각각 구해서 곱한다 (Smith 의 방법). k 는 직접 조명용 값이다.
fn geometry(nl: f32, nv: f32, roughness: f32) -> f32 {
  let k = (roughness + 1.0) * (roughness + 1.0) / 8.0;
  return visibleOne(nl, k) * visibleOne(nv, k);
}

// F: 프레넬 (Schlick 의 근사). 정면에서의 반사율 f0 에서 시작해서, 스칠수록 1 로 올라간다.
fn fresnel(vh: f32, f0: vec3f) -> vec3f {
  return f0 + (1.0 - f0) * pow(1.0 - vh, 5.0);
}

struct Terms { d: f32, g: f32, f: vec3f, specular: vec3f, diffuse: vec3f }

// 한 방향의 빛에 대한 BRDF. 반사광 = D·F·G / (4 (n·l)(n·v)), 확산 = 바탕색 / π.
fn brdf(n: vec3f, v: vec3f, l: vec3f, base: vec3f, roughness: f32, metallic: f32) -> Terms {
  let h = normalize(l + v);
  let nl = max(dot(n, l), 0.0);
  let nv = max(dot(n, v), 1e-4);
  let nh = max(dot(n, h), 0.0);
  let vh = max(dot(v, h), 0.0);
  let alpha = roughness * roughness; // 거칠기를 제곱해서 쓴다: 슬라이더가 고르게 느껴지도록

  // 정면 반사율: 비금속은 4% 쯤으로 색이 없고, 금속은 바탕색이 곧 반사율이다.
  let f0 = mix(vec3f(0.04), base, metallic);

  var t: Terms;
  t.d = distribution(nh, alpha);
  t.g = geometry(nl, nv, roughness);
  t.f = fresnel(vh, f0);
  t.specular = t.d * t.g * t.f / max(4.0 * nl * nv, 1e-4);
  // 반사된 만큼은 확산으로 갈 수 없다. 금속에는 확산이 없다.
  t.diffuse = (1.0 - t.f) * (1.0 - metallic) * base / PI;
  return t;
}

// 주변의 풍경을 흉내 낸 것: 위는 하늘, 아래는 땅.
fn surroundings(dir: vec3f, blur: f32) -> vec3f {
  let horizon = smoothstep(-0.05 - blur, 0.05 + blur, dir.y);
  return mix(vec3f(0.10, 0.09, 0.08), vec3f(0.35, 0.45, 0.62), horizon);
}

fn baseColor(i: f32) -> vec3f {
  if (i < 0.5) { return vec3f(0.80, 0.10, 0.08); }  // 빨강
  if (i < 1.5) { return vec3f(1.00, 0.71, 0.29); }  // 금
  if (i < 2.5) { return vec3f(0.95, 0.64, 0.54); }  // 구리
  if (i < 3.5) { return vec3f(0.95, 0.93, 0.88); }  // 은
  return vec3f(0.10, 0.35, 0.80);                   // 파랑
}

@fragment fn fs(@builtin(position) frag: vec4f) -> @location(0) vec4f {
  let bg = vec3f(0.05, 0.06, 0.09);
  var roughness = clamp(u.rough, 0.04, 1.0);
  var metallic = u.metal;

  // 공의 자리: 하나면 화면 가운데, 여럿이면 가로 5 × 세로 2 의 칸마다.
  var p: vec2f;
  if (u.grid > 0.5) {
    let cols = 5.0;
    let rows = 2.0;
    let cell = min(u.res.x / cols, u.res.y * 0.78 / rows);
    let origin = vec2f((u.res.x - cell * cols) * 0.5, (u.res.y - cell * rows) * 0.5 + u.res.y * 0.06);
    let g = (frag.xy - origin) / cell;
    if (g.x < 0.0 || g.x >= cols || g.y < 0.0 || g.y >= rows) { return vec4f(bg, 1.0); }
    roughness = mix(0.08, 1.0, floor(g.x) / (cols - 1.0));
    metallic = floor(g.y);
    p = (fract(g) - 0.5) * vec2f(2.3, -2.3);
  } else {
    p = (frag.xy - 0.5 * u.res) / min(u.res.x, u.res.y) * vec2f(2.6, -2.6);
    p.y += 0.12;
  }
  let d2 = dot(p, p);
  if (d2 > 1.0) { return vec4f(bg, 1.0); }

  let n = vec3f(p, sqrt(1.0 - d2));
  let v = vec3f(0.0, 0.0, 1.0);
  let l = normalize(u.light);
  let base = baseColor(u.tint);
  let t = brdf(n, v, l, base, roughness, metallic);
  let nl = max(dot(n, l), 0.0);

  // 항을 하나씩 보는 모드.
  if (u.show > 0.5 && u.show < 1.5) { return vec4f(vec3f(pow(t.d / (t.d + 1.0), 1.0 / 2.2)), 1.0); }
  // F 는 눈과 중간 벡터 사이의 각으로 잰다. 빛이 하나면 공 전체에서 그 각이 거의 같아서 볼 것이 없다.
  // 그래서 여기서는 주변 풍경이 비칠 때의 각, 곧 눈과 법선 사이의 각으로 그린다.
  if (u.show > 1.5 && u.show < 2.5) { return vec4f(pow(fresnel(n.z, mix(vec3f(0.04), base, metallic)), vec3f(1.0 / 2.2)), 1.0); }
  if (u.show > 2.5 && u.show < 3.5) { return vec4f(vec3f(pow(t.g, 1.0 / 2.2)), 1.0); }

  // 렌더링 방정식: BRDF × 빛 × 코사인.
  let radiance = vec3f(2.2);
  var specular = t.specular * radiance * nl;
  var diffuse = t.diffuse * radiance * nl;

  if (u.sky > 0.5) {
    // 주변에서 오는 빛의 거친 어림. 거칠수록 흐린 풍경을 비춘다. 제대로 하는 법은 다음 장에서.
    let f0 = mix(vec3f(0.04), base, metallic);
    let grazing = f0 + (max(vec3f(1.0 - roughness), f0) - f0) * pow(1.0 - n.z, 5.0);
    specular += grazing * surroundings(reflect(-v, n), roughness * roughness * 1.2);
    diffuse += (1.0 - grazing) * (1.0 - metallic) * base * surroundings(n, 0.9) * 0.6;
  }

  var color = diffuse + specular;
  if (u.show > 3.5 && u.show < 4.5) { color = specular; }
  if (u.show > 4.5) { color = diffuse; }
  // 1 을 넘는 값은 잘라 내고 감마를 입힌다. 밝은 값을 제대로 담는 법은 이 부의 마지막 장에서.
  return vec4f(pow(clamp(color, vec3f(0.0), vec3f(1.0)), vec3f(1.0 / 2.2)), 1.0);
}
