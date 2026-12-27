// Lambert, Phong, Blinn-Phong. 공 하나와 바닥에 빛 하나를 비추고, 밝기를 세 항으로 나눠 계산한다.
// 삼각형 없이 픽셀마다 시선과 공·바닥이 만나는 자리를 직접 구한다. 조명 계산은 shade 함수가 전부다.

struct U {
  res: vec2f,
  time: f32,
  ambient: f32,   // 주변광 항을 켜는가
  diffuse: f32,   // 확산 항을 켜는가
  specular: f32,  // 반사광 항을 켜는가
  model: f32,     // 0 Phong, 1 Blinn-Phong
  shininess: f32, // 반사광의 지수
  light: vec3f,   // 빛이 오는 방향 (표면에서 빛 쪽)
  scene: f32,     // 0 공, 1 낮게 깔려서 본 바닥
  split: f32,     // 1 이면 왼쪽은 Phong, 오른쪽은 Blinn-Phong
  matched: f32,   // 1 이면 Blinn-Phong 의 지수를 네 배로 해서 Phong 과 비슷하게 맞춘다
  normalized: f32, // 1 이면 지수가 바뀌어도 반사광의 총량이 같도록 보정한다
}
@group(0) @binding(0) var<uniform> u: U;

const PI = 3.14159265;

// 한 점의 색. n 법선, v 눈 쪽, l 빛 쪽 (모두 길이 1). useBlinn 이면 Blinn-Phong.
fn shade(albedo: vec3f, n: vec3f, v: vec3f, l: vec3f, useBlinn: bool) -> vec3f {
  var color = vec3f(0.0);

  // 1. 주변광: 사방에서 고르게 온다고 치는 빛. 방향이 없어서 어디나 같은 밝기다.
  color += u.ambient * 0.08 * albedo;

  // 2. 확산 (Lambert): 빛을 정면으로 받을수록 밝다. 보는 방향과는 상관없다.
  let nl = max(dot(n, l), 0.0);
  color += u.diffuse * albedo * nl;

  // 3. 반사광: 빛이 거울처럼 튀는 방향 근처에서만 번쩍인다. 보는 방향에 따라 달라진다.
  var s = 0.0;
  var scale = 0.5;
  if (useBlinn) {
    // Blinn-Phong: 빛 쪽과 눈 쪽의 한가운데 방향(중간 벡터)이 법선과 얼마나 가까운가.
    let h = normalize(l + v);
    let e = u.shininess * select(1.0, 4.0, u.matched > 0.5);
    s = pow(max(dot(n, h), 0.0), e);
    if (u.normalized > 0.5) { scale = 0.12 * (e + 8.0) / (8.0 * PI); }
  } else {
    // Phong: 빛을 법선에 대해 반사한 방향이 눈 쪽과 얼마나 가까운가.
    let r = reflect(-l, n);
    s = pow(max(dot(r, v), 0.0), u.shininess);
    if (u.normalized > 0.5) { scale = 0.12 * (u.shininess + 2.0) / (2.0 * PI); }
  }
  // 빛을 등진 면에는 반사광이 없다.
  color += u.specular * scale * s * step(0.0, dot(n, l)) * select(1.0, nl, u.normalized > 0.5);
  return color;
}

@fragment fn fs(@builtin(position) frag: vec4f) -> @location(0) vec4f {
  let bg = vec3f(0.0036, 0.0048, 0.0091); // 화면 바탕색 (감마를 풀어 둔 값)
  var p = (frag.xy - 0.5 * u.res) / u.res.y * vec2f(1.0, -1.0);
  var useBlinn = u.model > 0.5;
  if (u.split > 0.5) {
    // 화면을 반으로 갈라 같은 장면을 두 번 그린다.
    let quarter = 0.25 * u.res.x / u.res.y;
    if (abs(frag.x - 0.5 * u.res.x) < 1.0) { return vec4f(0.32, 0.35, 0.44, 1.0); }
    useBlinn = frag.x > 0.5 * u.res.x;
    p.x += select(quarter, -quarter, useBlinn);
  }
  let l = normalize(u.light);

  var ro = vec3f(0.0, 0.5, 4.2);
  var lookAt = vec3f(0.0, -0.1, 0.0);
  var zoom = select(1.45, 1.0, u.split > 0.5);
  if (u.scene > 0.5) { ro = vec3f(0.0, -0.6, 3.0); lookAt = vec3f(0.0, -1.0, -1.5); zoom = 1.2; }
  let forward = normalize(lookAt - ro);
  let right = normalize(cross(forward, vec3f(0.0, 1.0, 0.0)));
  let up = cross(right, forward);
  let rd = normalize(forward * zoom + right * p.x + up * p.y);

  var color = bg;
  var hit = false;
  // 공 (반지름 1, 원점)
  if (u.scene < 0.5) {
    let b = dot(ro, rd);
    let h = b * b - (dot(ro, ro) - 1.0);
    if (h > 0.0) {
      let pos = ro + rd * (-b - sqrt(h));
      color = shade(vec3f(0.62, 0.11, 0.08), normalize(pos), -rd, l, useBlinn);
      hit = true;
    }
  }
  // 바닥 (y = -1)
  if (!hit && rd.y < -0.0005) {
    let pos = ro + rd * ((-1.0 - ro.y) / rd.y);
    if (abs(pos.x) < 9.0 && pos.z > -30.0) {
      let check = (floor(pos.x) + floor(pos.z)) - 2.0 * floor((floor(pos.x) + floor(pos.z)) * 0.5);
      var albedo = mix(vec3f(0.2, 0.22, 0.27), vec3f(0.26, 0.28, 0.34), check);
      // 공의 그림자: 빛 쪽으로 가는 길에 공이 있으면 확산과 반사광을 뺀다.
      var lit = 1.0;
      if (u.scene < 0.5) {
        let b = dot(pos, l);
        if (b * b - (dot(pos, pos) - 1.0) > 0.0 && b < 0.0) { lit = 0.0; }
      }
      let full = shade(albedo, vec3f(0.0, 1.0, 0.0), -rd, l, useBlinn);
      let dark = u.ambient * 0.08 * albedo;
      color = mix(dark, full, lit);
      color = mix(color, bg, smoothstep(12.0, 30.0, length(pos - ro)));
    }
  }
  return vec4f(pow(clamp(color, vec3f(0.0), vec3f(1.0)), vec3f(1.0 / 2.2)), 1.0);
}
