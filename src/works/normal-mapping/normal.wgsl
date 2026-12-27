// 노멀 매핑. 평평한 벽(또는 매끈한 공)의 법선만 픽셀마다 바꿔서 울퉁불퉁해 보이게 한다.
// 높이와 법선은 텍스처 대신 식으로 만든다. 텍스처에 구워 두면 그것이 높이 맵과 노멀 맵이다.

struct U {
  res: vec2f,
  time: f32,
  show: f32,      // 0 결과, 1 노멀 맵의 색, 2 높이 맵, 3 빛 계산만
  bump: f32,      // 1 이면 노멀 매핑을 쓴다
  strength: f32,  // 울퉁불퉁한 정도
  shape: f32,     // 0 평평한 벽, 1 공
  tbn: f32,       // 1 이면 접선 공간의 법선을 표면에 맞춰 돌린다
  light: vec3f,   // 빛이 오는 방향
}
@group(0) @binding(0) var<uniform> u: U;

fn hash(p: vec2f) -> f32 {
  let q = fract(p * vec2f(0.1031, 0.1030));
  let r = q + dot(q, q.yx + 33.33);
  return fract((r.x + r.y) * r.x);
}

// 부드러운 얼룩 (값 노이즈).
fn noise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let s = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2f(1.0, 0.0)), s.x), mix(hash(i + vec2f(0.0, 1.0)), hash(i + vec2f(1.0, 1.0)), s.x), s.y);
}

// 벽돌의 자리. xy 는 벽돌 안에서의 위치(0 ~ 1), z 는 벽돌마다 다른 번호.
fn brick(uv: vec2f) -> vec3f {
  var p = uv * vec2f(4.0, 8.0);
  let row = floor(p.y);
  p.x += 0.5 * (row - 2.0 * floor(row * 0.5)); // 한 줄 걸러 반 칸씩 민다
  return vec3f(fract(p), hash(floor(p)));
}

// 높이 맵: 벽돌은 높고 (1), 줄눈은 낮다 (0). 벽돌 윗면에는 잔 얼룩이 있다.
fn height(uv: vec2f) -> f32 {
  let b = brick(uv);
  let edge = min(min(b.x, 1.0 - b.x) * 2.0, min(b.y, 1.0 - b.y));
  let top = smoothstep(0.03, 0.12, edge);
  return top * (0.82 + 0.18 * noise(uv * 60.0) + 0.1 * (b.z - 0.5));
}

// 높이에서 접선 공간의 법선을 구한다: 옆 자리와의 높이 차이가 기울기다.
// 접선 공간에서 x 는 u 가 커지는 쪽, y 는 v 가 커지는 쪽, z 는 표면에서 솟은 쪽이다.
fn tangentNormal(uv: vec2f) -> vec3f {
  let e = 0.0015;
  let du = (height(uv + vec2f(e, 0.0)) - height(uv - vec2f(e, 0.0))) / (2.0 * e);
  let dv = (height(uv + vec2f(0.0, e)) - height(uv - vec2f(0.0, e))) / (2.0 * e);
  return normalize(vec3f(-du * u.strength * 0.03, -dv * u.strength * 0.03, 1.0));
}

@fragment fn fs(@builtin(position) frag: vec4f) -> @location(0) vec4f {
  let p = (frag.xy - 0.5 * u.res) / min(u.res.x, u.res.y) * vec2f(2.0, -2.0);

  // ---- 표면의 한 점: 텍스처 좌표와 접선 T, 종접선 B, 법선 N ----
  var uv: vec2f;
  var T: vec3f;
  var B: vec3f;
  var N: vec3f;
  if (u.shape < 0.5) {
    // 화면을 마주 보는 벽. 접선 공간이 세계 공간과 겹친다.
    uv = p * 0.5 + 0.5;
    uv.y = 1.0 - uv.y;
    T = vec3f(1.0, 0.0, 0.0);
    B = vec3f(0.0, -1.0, 0.0);
    N = vec3f(0.0, 0.0, 1.0);
  } else {
    let r = 0.82;
    let d2 = dot(p, p);
    if (d2 > r * r) { return vec4f(0.05, 0.06, 0.09, 1.0); }
    N = vec3f(p, sqrt(r * r - d2)) / r;
    let spin = u.time * 0.15;
    uv = vec2f(atan2(N.x, N.z) / 6.2831853 + spin, acos(clamp(N.y, -1.0, 1.0)) / 3.14159265) * vec2f(2.0, 1.0);
    T = normalize(vec3f(N.z, 0.0, -N.x)); // u 가 커지는 쪽: 공을 따라 옆으로
    B = cross(T, N);                       // v 가 커지는 쪽: 아래로
  }

  // ---- 법선을 정한다 ----
  let nt = tangentNormal(uv);
  var n = N;
  if (u.bump > 0.5) {
    if (u.tbn > 0.5) {
      // 접선 공간의 법선을 표면의 세 축으로 옮긴다: n = T·x + B·y + N·z. (TBN 행렬을 곱하는 것이다.)
      n = normalize(T * nt.x + B * nt.y + N * nt.z);
    } else {
      // 틀린 방법: 접선 공간의 법선을 그대로 세계의 법선으로 쓴다. 벽에서는 우연히 맞는다.
      n = normalize(vec3f(nt.x, -nt.y, nt.z));
    }
  }

  if (u.show > 0.5 && u.show < 1.5) { return vec4f(nt * 0.5 + 0.5, 1.0); }   // 노멀 맵: 법선을 색으로
  if (u.show > 1.5 && u.show < 2.5) { return vec4f(vec3f(height(uv)), 1.0); } // 높이 맵

  // ---- 빛 ----
  let L = normalize(u.light);
  let V = vec3f(0.0, 0.0, 1.0);
  let diffuse = max(dot(n, L), 0.0);
  let H = normalize(L + V);
  let specular = pow(max(dot(n, H), 0.0), 48.0) * 0.25;
  if (u.show > 2.5) { return vec4f(vec3f(diffuse), 1.0); }

  let b = brick(uv);
  let edge = min(min(b.x, 1.0 - b.x) * 2.0, min(b.y, 1.0 - b.y));
  let mortar = vec3f(0.55, 0.53, 0.5);
  let clay = vec3f(0.62, 0.27, 0.2) * (0.8 + 0.4 * b.z);
  let albedo = mix(mortar, clay, smoothstep(0.03, 0.08, edge));
  let col = albedo * (0.12 + 0.95 * diffuse) + vec3f(specular);
  return vec4f(pow(col, vec3f(1.0 / 2.2)), 1.0);
}
