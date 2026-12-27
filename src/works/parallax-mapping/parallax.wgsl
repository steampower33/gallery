// 시차 매핑. 평평한 바닥을 비스듬히 내려다보면서, 높이 맵을 보고 텍스처 좌표를 밀어서 깊이가 있는 것처럼 보이게 한다.
// 위쪽은 바닥을 그린 결과고, 아래쪽 띠는 같은 일을 옆에서 본 단면 그림이다.

struct U {
  res: vec2f,
  time: f32,
  mode: f32,     // 0 노멀 매핑만, 1 단순 시차 매핑, 2 계단식 (층을 따라 걷기), 3 시차 가림 매핑 (마지막에 보간)
  depth: f32,    // 파인 깊이
  layers: f32,   // 층의 수
  shadow: f32,   // 1 이면 빛 쪽으로도 걸어서 그림자를 만든다
  tilt: f32,     // 내려다보는 각도 (도). 작을수록 비스듬히 본다
  yaw: f32,      // 카메라가 바닥 둘레를 돈 각도 (라디안)
  view: f32,     // 0 바닥만, 1 단면 그림을 함께
}
@group(0) @binding(0) var<uniform> u: U;

fn hash(p: vec2f) -> f32 {
  let q = fract(p * vec2f(0.1031, 0.1030));
  let r = q + dot(q, q.yx + 33.33);
  return fract((r.x + r.y) * r.x);
}
fn noise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let s = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2f(1.0, 0.0)), s.x), mix(hash(i + vec2f(0.0, 1.0)), hash(i + vec2f(1.0, 1.0)), s.x), s.y);
}

// 돌 타일의 자리. xy 는 타일 안에서의 위치, z 는 타일마다 다른 번호.
fn tile(uv: vec2f) -> vec3f {
  var p = uv * 3.0;
  let row = floor(p.y);
  p.x += 0.5 * (row - 2.0 * floor(row * 0.5));
  return vec3f(fract(p), hash(floor(p)));
}

// 깊이 맵: 0 이 표면, 1 이 가장 깊은 곳. 타일 윗면은 얕고 줄눈은 깊다. (높이 맵을 뒤집은 것이다.)
fn depthAt(uv: vec2f) -> f32 {
  let t = tile(uv);
  let edge = min(min(t.x, 1.0 - t.x), min(t.y, 1.0 - t.y));
  let top = smoothstep(0.05, 0.2, edge);
  return 1.0 - top * (0.86 + 0.14 * noise(uv * 24.0));
}

fn albedo(uv: vec2f) -> vec3f {
  let t = tile(uv);
  let edge = min(min(t.x, 1.0 - t.x), min(t.y, 1.0 - t.y));
  let stone = mix(vec3f(0.5, 0.52, 0.56), vec3f(0.66, 0.6, 0.5), t.z) * (0.85 + 0.3 * noise(uv * 40.0));
  return mix(vec3f(0.16, 0.15, 0.14), stone, smoothstep(0.05, 0.13, edge));
}

// 깊이의 기울기로 구한 접선 공간의 법선.
fn normalAt(uv: vec2f) -> vec3f {
  let e = 0.002;
  let du = (depthAt(uv + vec2f(e, 0.0)) - depthAt(uv - vec2f(e, 0.0))) / (2.0 * e);
  let dv = (depthAt(uv + vec2f(0.0, e)) - depthAt(uv - vec2f(0.0, e))) / (2.0 * e);
  return normalize(vec3f(du * u.depth * 0.6, dv * u.depth * 0.6, 1.0));
}

// 시선을 따라 표면 아래로 걸어 들어가서, 높이 맵과 만나는 자리의 텍스처 좌표를 찾는다.
// v 는 접선 공간의 시선 방향 (표면에서 눈 쪽, 길이 1). 돌려주는 z 는 만난 곳의 깊이 (0 ~ 1).
fn march(uv: vec2f, v: vec3f, count: f32, refine: bool) -> vec3f {
  // 표면에서 바닥(깊이 1)까지 내려가는 동안 텍스처 좌표가 옮겨 가는 양.
  let shift = -v.xy / v.z * u.depth;
  let stepDepth = 1.0 / count;
  var layer = 0.0;        // 지금 광선의 깊이
  var at = uv;            // 지금 광선의 텍스처 좌표
  var surface = depthAt(at);
  var prevAt = at;
  var prevSurface = surface;
  var prevLayer = 0.0;
  for (var i = 0; i < 64; i++) {
    if (layer >= surface || f32(i) >= count) { break; }
    prevAt = at; prevSurface = surface; prevLayer = layer;
    layer += stepDepth;
    at += shift * stepDepth;
    surface = depthAt(at);
  }
  if (refine) {
    // 마지막 두 걸음 사이 어딘가에서 만났다. 두 걸음에서의 "광선과 표면의 차이"로 만난 자리를 어림한다.
    let after = surface - layer;        // 음수: 광선이 표면 아래에 있다
    let before = prevSurface - prevLayer; // 양수: 아직 표면 위에 있다
    let w = before / max(before - after, 1e-5);
    return vec3f(mix(prevAt, at, w), mix(prevLayer, layer, w));
  }
  return vec3f(at, layer);
}

// 만난 자리에서 빛 쪽으로 걸어 올라가며, 중간에 표면에 막히는지 본다. 1 이면 빛을 받고 0 이면 그늘이다.
fn lit(uv: vec2f, startDepth: f32, l: vec3f) -> f32 {
  if (l.z <= 0.0) { return 0.0; }
  let shift = l.xy / l.z * u.depth;
  let steps = 16.0;
  var blocked = 0.0;
  for (var i = 1; i < 16; i++) {
    let t = f32(i) / steps;
    let layer = startDepth * (1.0 - t);
    let surface = depthAt(uv + shift * startDepth * t);
    blocked = max(blocked, (layer - surface) * 6.0);
  }
  return 1.0 - clamp(blocked, 0.0, 1.0);
}

@fragment fn fs(@builtin(position) frag: vec4f) -> @location(0) vec4f {
  let bg = vec3f(0.05, 0.06, 0.09);
  // 화면 아래쪽 띠는 단면 그림이다.
  let band = select(0.0, 0.3, u.view > 0.5) * u.res.y;
  let viewH = u.res.y - band;

  let tilt = radians(u.tilt);
  // 접선 공간의 축: x 는 u 방향, y 는 v 방향, z 는 표면에서 솟은 쪽.
  let eyeDir = normalize(vec3f(cos(tilt) * sin(u.yaw), -cos(tilt) * cos(u.yaw), sin(tilt))); // 표면에서 눈 쪽
  let lightDir = normalize(vec3f(0.5, 0.35, 0.55));

  if (frag.y > viewH) {
    // ---- 단면 그림: 가로가 텍스처 좌표, 세로가 깊이. 시선 하나가 층을 따라 내려가는 모습 ----
    let q = vec2f(frag.x / u.res.x, (frag.y - viewH) / band); // 0 ~ 1
    let x = q.x * 2.2 - 0.1;        // 텍스처 좌표 (u 방향)
    let d = (q.y - 0.18) / 0.7;     // 깊이: 0 표면, 1 바닥
    var col = bg;
    let cut = vec2f(x, 0.5 / 3.0);  // 타일 한 줄의 가운데를 자른 단면
    if (d >= 0.0 && d <= 1.0) {
      col = mix(vec3f(0.1, 0.11, 0.15), vec3f(0.33, 0.33, 0.36), step(depthAt(cut), d));
      // 층의 경계
      let count = max(u.layers, 1.0);
      let line = abs(fract(d * count + 0.5) - 0.5) / count * band * 0.7;
      if (u.mode > 1.5 && line < 0.6) { col = mix(col, vec3f(0.5, 0.53, 0.62), 0.45); }
    }
    // 시선: 표면의 (startX, 0) 으로 들어와서 비스듬히 내려간다.
    let startX = 0.55;
    let slope = cos(tilt) / max(sin(tilt), 0.05) * u.depth; // 바닥까지 내려가는 동안 옆으로 가는 거리
    let px = vec2f(u.res.x / 2.2, band * 0.7);                // 단면 좌표 한 칸의 픽셀 크기
    let along = vec2f(slope, 1.0);
    let rel = vec2f(x - startX, d);
    let t = clamp(dot(rel * px, along * px) / dot(along * px, along * px), -0.6, 1.0);
    let dist = length((rel - along * t) * px);
    if (dist < 1.3) { col = vec3f(1.0, 0.82, 0.4); }
    // 찾은 자리
    var found = vec2f(startX, 0.0);
    if (u.mode > 0.5 && u.mode < 1.5) {
      let h = depthAt(vec2f(startX, cut.y));
      found = vec2f(startX + slope * h, h); // 한 번에: 처음 자리의 깊이만큼만 민다
      if (length((vec2f(x, d) - vec2f(found.x, depthAt(vec2f(found.x, cut.y)))) * px) < 4.5) { col = vec3f(1.0, 0.45, 0.38); }
    } else if (u.mode > 1.5) {
      let hit = march(vec2f(startX, cut.y), normalize(vec3f(-cos(tilt), 0.0, sin(tilt))), max(u.layers, 1.0), u.mode > 2.5);
      found = vec2f(hit.x, hit.z);
      if (length((vec2f(x, d) - found) * px) < 4.5) { col = vec3f(0.45, 0.85, 0.5); }
    }
    if (abs(frag.y - viewH) < 1.0) { col = vec3f(0.32, 0.35, 0.44); }
    return vec4f(col, 1.0);
  }

  // ---- 바닥: 카메라가 바닥을 내려다본다. 화면의 점마다 바닥과 만나는 자리를 구한다 ----
  let p = (frag.xy - vec2f(0.5 * u.res.x, 0.5 * viewH)) / viewH * vec2f(1.0, -1.0);
  let forward = -eyeDir;
  let right = normalize(cross(forward, vec3f(0.0, 0.0, 1.0)));
  let up = cross(right, forward);
  let ro = eyeDir * 3.2;
  let rd = normalize(forward * 1.6 + right * p.x + up * p.y);
  if (rd.z >= -0.001) { return vec4f(bg, 1.0); }
  let hitT = -ro.z / rd.z;
  let pos = ro + rd * hitT;
  if (abs(pos.x) > 1.5 || abs(pos.y) > 1.5) { return vec4f(bg, 1.0); }
  var uv = pos.xy / 3.0 + 0.5;
  let v = -rd; // 그 점에서 눈으로 가는 방향 (바닥이 xy 평면이라 접선 공간과 세계 공간이 같다)

  var depthHere = 0.0;
  if (u.mode > 0.5 && u.mode < 1.5) {
    // 단순 시차 매핑: 지금 자리의 깊이만큼 시선 방향으로 좌표를 한 번 민다.
    depthHere = depthAt(uv);
    uv += -v.xy / v.z * (depthHere * u.depth);
  } else if (u.mode > 1.5) {
    // 비스듬히 볼수록 층을 많이 쓴다.
    let count = max(u.layers, 1.0);
    let hit = march(uv, v, count, u.mode > 2.5);
    uv = hit.xy;
    depthHere = hit.z;
  }
  // 밀린 좌표가 바닥 밖으로 나가면 그리지 않는다.
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) { return vec4f(bg, 1.0); }

  let n = normalAt(uv);
  var light = max(dot(n, lightDir), 0.0);
  if (u.shadow > 0.5 && u.mode > 1.5) { light *= mix(0.25, 1.0, lit(uv, depthHere, lightDir)); }
  let col = albedo(uv) * (0.14 + 0.95 * light);
  return vec4f(pow(col, vec3f(1.0 / 2.2)), 1.0);
}
