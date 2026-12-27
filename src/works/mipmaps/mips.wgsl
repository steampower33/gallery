// 밉맵과 비등방성 필터링. 멀리 뻗은 바닥에 체크무늬 텍스처를 입히고, 샘플러 설정만 바꿔 가며 견준다.
// 텍스처와 밉 사슬은 index.ts 가 만들어 올린다. 샘플러 넷은 설정만 다르고 같은 텍스처를 읽는다.

struct U {
  res: vec2f,
  time: f32,
  view: f32,    // 0 바닥, 1 밉 사슬 펼쳐 보기
  mode: f32,    // 0 밉맵 없음, 1 가장 가까운 단계, 2 삼중 선형, 3 비등방성
  tint: f32,    // 1 이면 단계마다 다른 색을 입힌 텍스처를 쓴다
  bias: f32,    // 단계를 고를 때 더할 값
  split: f32,   // 1 이면 화면을 반으로 갈라 왼쪽에 다른 필터를 보여 준다
  travel: f32,  // 카메라가 앞으로 간 거리
}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var plain: texture_2d<f32>;
@group(0) @binding(2) var tinted: texture_2d<f32>;
@group(0) @binding(3) var sNone: sampler;       // 밉맵을 쓰지 않는다 (0 단계만)
@group(0) @binding(4) var sNearest: sampler;    // 가장 가까운 단계 하나
@group(0) @binding(5) var sTrilinear: sampler;  // 두 단계를 섞는다
@group(0) @binding(6) var sAniso: sampler;      // 비등방성 16배

// 고른 필터로 텍스처를 읽는다.
// dx, dy 는 "화면에서 한 픽셀 옆으로 갔을 때 텍스처 좌표가 얼마나 변하는가" 다. GPU 는 이 둘의 크기로 밉 단계를 고른다.
fn read(mode: i32, uv: vec2f, dx: vec2f, dy: vec2f) -> vec3f {
  if (u.tint > 0.5) {
    if (mode == 0) { return textureSampleGrad(tinted, sNone, uv, dx, dy).rgb; }
    if (mode == 1) { return textureSampleGrad(tinted, sNearest, uv, dx, dy).rgb; }
    if (mode == 2) { return textureSampleGrad(tinted, sTrilinear, uv, dx, dy).rgb; }
    return textureSampleGrad(tinted, sAniso, uv, dx, dy).rgb;
  }
  if (mode == 0) { return textureSampleGrad(plain, sNone, uv, dx, dy).rgb; }
  if (mode == 1) { return textureSampleGrad(plain, sNearest, uv, dx, dy).rgb; }
  if (mode == 2) { return textureSampleGrad(plain, sTrilinear, uv, dx, dy).rgb; }
  return textureSampleGrad(plain, sAniso, uv, dx, dy).rgb;
}

// 화면의 한 점에서 바닥(y = 0)을 보는 광선이 닿는 자리의 텍스처 좌표. 바닥에 닿지 않으면 w 가 0 이다.
fn floorUv(frag: vec2f) -> vec3f {
  let p = (frag - 0.5 * u.res) / u.res.y;
  let ro = vec3f(0.0, 1.0, -u.travel);
  let rd = normalize(vec3f(p.x, -p.y - 0.18, -1.1));
  if (rd.y > -0.002) { return vec3f(0.0); }
  let t = -ro.y / rd.y;
  let hit = ro + rd * t;
  return vec3f(hit.xz * 0.25, 1.0);
}

@fragment fn fs(@builtin(position) frag: vec4f) -> @location(0) vec4f {
  let xy = frag.xy;

  if (u.view > 0.5) {
    // ---- 밉 사슬: 0 단계를 왼쪽에 크게, 다음 단계들을 그 오른쪽에 절반씩 줄여 가며 놓는다 ----
    let side = min(u.res.x * 0.62, u.res.y * 0.62);
    let origin = vec2f((u.res.x - side * 1.52) * 0.5, (u.res.y - side) * 0.5 + u.res.y * 0.04);
    var col = vec3f(0.05, 0.06, 0.09);
    var x0 = origin.x;
    var size = side;
    for (var level = 0; level < 9; level++) {
      // 0 단계는 왼쪽, 1 단계부터는 오른쪽 기둥에 위에서 아래로 쌓는다.
      var corner = vec2f(x0, origin.y);
      if (level >= 1) {
        corner = vec2f(origin.x + side * 1.02, origin.y + side * (1.0 - 2.0 * size / side));
      }
      let q = (xy - corner) / size;
      if (q.x >= 0.0 && q.x < 1.0 && q.y >= 0.0 && q.y < 1.0) {
        if (u.tint > 0.5) { col = textureSampleLevel(tinted, sTrilinear, q, f32(level)).rgb; }
        else { col = textureSampleLevel(plain, sTrilinear, q, f32(level)).rgb; }
      }
      size *= 0.5;
    }
    return vec4f(col, 1.0);
  }

  // ---- 바닥 ----
  let here = floorUv(xy);
  // 옆 픽셀과 아래 픽셀에서의 텍스처 좌표를 직접 구해 차이를 낸다 (GPU 가 하는 계산을 손으로 한 것).
  let right = floorUv(xy + vec2f(1.0, 0.0));
  let below = floorUv(xy + vec2f(0.0, 1.0));
  let scale = exp2(u.bias);
  let dx = (right.xy - here.xy) * scale;
  let dy = (below.xy - here.xy) * scale;

  var mode = i32(u.mode + 0.5);
  let middle = u.res.x * 0.5;
  if (u.split > 0.5 && xy.x < middle) {
    // 왼쪽 절반: 비등방성을 볼 때는 삼중 선형과, 그 밖에는 밉맵 없음과 견준다.
    if (mode == 3) { mode = 2; } else { mode = 0; }
  }

  var col = vec3f(0.07, 0.09, 0.14) + vec3f(0.05, 0.06, 0.1) * (1.0 - xy.y / u.res.y);
  if (here.z > 0.5 && right.z > 0.5 && below.z > 0.5) {
    col = read(mode, here.xy, dx, dy);
  }
  if (u.split > 0.5 && abs(xy.x - middle) < 1.0) { col = vec3f(1.0, 0.82, 0.4); }
  return vec4f(col, 1.0);
}
