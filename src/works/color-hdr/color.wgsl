// 선형 색 공간, HDR, 톤 매핑.
// 계산은 빛의 양에 비례하는 값(선형)으로 하고, 화면에 내보낼 때 sRGB 로 바꾼다. 그 사이에 톤 매핑이 있다.

struct U {
  res: vec2f,
  time: f32,
  view: f32,      // 0 띠와 무늬, 1 조명 비교, 2 섞기 비교, 3 밝은 장면, 4 톤 매핑 곡선
  op: f32,        // 톤 매핑: 0 자르기, 1 Reinhard, 2 흰 점이 있는 Reinhard, 3 Hable, 4 ACES 근사, 5 Khronos PBR Neutral
  exposure: f32,  // 노출 (스톱: 1 올리면 두 배 밝다)
  split: f32,     // 1 이면 왼쪽 절반을 "자르기"로 그려서 견준다
  wrong: f32,     // 조명 비교에서: 1 이면 감마를 무시하고 계산한다
}
@group(0) @binding(0) var<uniform> u: U;

const PI = 3.14159265;

// ---------- sRGB ----------

// 선형 값을 화면에 보낼 값으로 (sRGB 로 부호화). 어두운 쪽은 직선, 나머지는 2.4 제곱근 꼴이다.
fn encode(c: vec3f) -> vec3f {
  let lo = c * 12.92;
  let hi = 1.055 * pow(max(c, vec3f(0.0)), vec3f(1.0 / 2.4)) - 0.055;
  return select(hi, lo, c <= vec3f(0.0031308));
}
// 거꾸로: 화면용 값(텍스처에 저장된 색)을 선형 값으로.
fn decode(c: vec3f) -> vec3f {
  let lo = c / 12.92;
  let hi = pow((c + 0.055) / 1.055, vec3f(2.4));
  return select(hi, lo, c <= vec3f(0.04045));
}

// ---------- 톤 매핑: 0 부터 한없이 큰 값까지를 0 ~ 1 로 눌러 담는다 ----------

fn luminance(c: vec3f) -> f32 { return dot(c, vec3f(0.2126, 0.7152, 0.0722)); }

fn reinhard(c: vec3f) -> vec3f { return c / (1.0 + c); }

// 흰 점 white 이상은 흰색이 되게 한 Reinhard. 밝기에만 적용하고 색의 비는 그대로 둔다.
fn reinhardWhite(c: vec3f, white: f32) -> vec3f {
  let l = luminance(c);
  let mapped = l * (1.0 + l / (white * white)) / (1.0 + l);
  return c * (mapped / max(l, 1e-5));
}

// Hable 의 필름 곡선 (언차티드 2).
fn hableCurve(x: vec3f) -> vec3f {
  let A = 0.15; let B = 0.50; let C = 0.10; let D = 0.20; let E = 0.02; let F = 0.30;
  return ((x * (A * x + C * B) + D * E) / (x * (A * x + B) + D * F)) - E / F;
}
fn hable(c: vec3f) -> vec3f {
  return hableCurve(c * 2.0) / hableCurve(vec3f(11.2));
}

// Narkowicz 가 ACES 의 결과에 맞춘 짧은 식. 0.6 을 곱해 원래 ACES 의 밝기에 맞춘다.
fn acesFit(c: vec3f) -> vec3f {
  let x = c * 0.6;
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0.0), vec3f(1.0));
}

// Khronos PBR Neutral: 0.8 아래의 색은 건드리지 않고, 그 위만 눌러 담으면서 흰색 쪽으로 보낸다.
fn neutral(color: vec3f) -> vec3f {
  let startCompression = 0.8 - 0.04;
  let desaturation = 0.15;
  var c = color;
  let x = min(c.r, min(c.g, c.b));
  let offset = select(0.04, x - 6.25 * x * x, x < 0.08);
  c -= offset;
  let peak = max(c.r, max(c.g, c.b));
  if (peak < startCompression) { return c; }
  let d = 1.0 - startCompression;
  let newPeak = 1.0 - d * d / (peak + d - startCompression);
  c *= newPeak / peak;
  let g = 1.0 - 1.0 / (desaturation * (peak - newPeak) + 1.0);
  return mix(c, vec3f(newPeak), g);
}

fn toneMap(c: vec3f, op: f32) -> vec3f {
  if (op < 0.5) { return clamp(c, vec3f(0.0), vec3f(1.0)); }
  if (op < 1.5) { return reinhard(c); }
  if (op < 2.5) { return clamp(reinhardWhite(c, 4.0), vec3f(0.0), vec3f(1.0)); }
  if (op < 3.5) { return clamp(hable(c), vec3f(0.0), vec3f(1.0)); }
  if (op < 4.5) { return acesFit(c); }
  return clamp(neutral(c), vec3f(0.0), vec3f(1.0));
}

// ---------- 밝은 장면 ----------

const SUN = vec3f(-0.5, 0.45, 0.74); // 카메라의 왼쪽 뒤

// 방향 d 에서 오는 빛. 해는 하늘보다 수백 배 밝다.
fn sky(d: vec3f) -> vec3f {
  if (d.y < 0.0) {
    let p = d.xz / -d.y;
    let check = (floor(p.x * 1.5) + floor(p.y * 1.5)) - 2.0 * floor((floor(p.x * 1.5) + floor(p.y * 1.5)) * 0.5);
    let ground = mix(vec3f(0.10, 0.11, 0.10), vec3f(0.22, 0.23, 0.2), check);
    return mix(ground, vec3f(0.75, 0.6, 0.45), exp(d.y * 9.0));
  }
  let s = max(dot(d, SUN), 0.0);
  var c = mix(vec3f(0.75, 0.6, 0.45), vec3f(0.1, 0.2, 0.45), pow(d.y, 0.45));
  c += vec3f(1.0, 0.7, 0.35) * (pow(s, 12.0) * 2.5 + pow(s, 200.0) * 20.0);
  if (s > 0.9985) { c = vec3f(260.0, 220.0, 170.0); }
  return c;
}

fn sphere(ro: vec3f, rd: vec3f, center: vec3f, radius: f32) -> f32 {
  let oc = ro - center;
  let b = dot(oc, rd);
  let h = b * b - (dot(oc, oc) - radius * radius);
  if (h < 0.0) { return -1.0; }
  return -b - sqrt(h);
}

fn scene(p: vec2f) -> vec3f {
  let ro = vec3f(0.0, 0.15, 4.0);
  let rd = normalize(vec3f(p.x, p.y + 0.12, -1.5));
  // 왼쪽: 거울 공. 오른쪽: 주황색 무광 공.
  let t1 = sphere(ro, rd, vec3f(-1.15, 0.0, 0.0), 1.0);
  let t2 = sphere(ro, rd, vec3f(1.15, 0.0, 0.0), 1.0);
  if (t1 > 0.0 && (t2 < 0.0 || t1 < t2)) {
    let n = normalize(ro + rd * t1 - vec3f(-1.15, 0.0, 0.0));
    let f = 0.6 + 0.4 * pow(1.0 - max(dot(n, -rd), 0.0), 5.0);
    return sky(reflect(rd, n)) * f;
  }
  if (t2 > 0.0) {
    let n = normalize(ro + rd * t2 - vec3f(1.15, 0.0, 0.0));
    let albedo = vec3f(0.85, 0.35, 0.08);
    let sun = vec3f(6.0, 5.0, 3.6) * max(dot(n, SUN), 0.0);
    let ambient = mix(vec3f(0.12, 0.11, 0.09), vec3f(0.15, 0.22, 0.4), n.y * 0.5 + 0.5);
    return albedo / PI * (sun + ambient * PI);
  }
  return sky(rd);
}

// 한 칸 오른쪽으로 갈 때마다 두 배 밝아지는 색 띠. 줄마다 색이 다르다.
fn ladder(q: vec2f) -> vec3f {
  let cols = 10.0;
  let rows = 4.0;
  let col = floor(q.x * cols);
  let row = floor(q.y * rows);
  let f = fract(vec2f(q.x * cols, q.y * rows));
  if (f.x < 0.04 || f.y < 0.08) { return vec3f(0.0); }
  var hue = vec3f(1.0);
  if (row > 0.5) { hue = vec3f(1.0, 0.25, 0.1); }
  if (row > 1.5) { hue = vec3f(0.15, 0.8, 0.2); }
  if (row > 2.5) { hue = vec3f(0.1, 0.3, 1.0); }
  return hue * exp2(col - 3.0); // 1/8 배부터 64 배까지
}

@fragment fn fs(@builtin(position) frag: vec4f) -> @location(0) vec4f {
  let bg = vec3f(0.05, 0.06, 0.09);
  let uv = frag.xy / u.res;
  let left = uv.x < 0.5;

  if (u.view < 0.5) {
    // ---- 0. 띠와 무늬 ----
    let x = clamp((uv.x - 0.08) / 0.84, 0.0, 1.0);
    if (uv.x < 0.08 || uv.x > 0.92) { return vec4f(bg, 1.0); }
    // 위: 빛의 양이 고르게 느는 띠. 아래: 숫자가 고르게 느는 띠.
    if (uv.y > 0.24 && uv.y < 0.36) { return vec4f(encode(vec3f(x)), 1.0); }
    if (uv.y > 0.44 && uv.y < 0.56) { return vec4f(vec3f(x), 1.0); }
    // 맨 아래: 검은 줄과 흰 줄을 번갈아 그린 무늬 (빛의 양이 정확히 절반) 와, 회색 둘.
    if (uv.y > 0.68 && uv.y < 0.9) {
      let third = floor(x * 3.0);
      if (fract(x * 3.0) < 0.03) { return vec4f(bg, 1.0); }
      if (third < 0.5) { return vec4f(vec3f(0.5), 1.0); }                                  // 숫자로 절반
      let stripe = floor(frag.y) - 2.0 * floor(frag.y * 0.5); // 한 줄 걸러 0 과 1
      if (third < 1.5) { return vec4f(vec3f(stripe), 1.0); }                                // 줄무늬
      return vec4f(encode(vec3f(0.5)), 1.0);                                               // 빛으로 절반
    }
    return vec4f(bg, 1.0);
  }

  if (u.view < 1.5) {
    // ---- 1. 조명 비교: 텍스처의 색을 그대로 계산에 쓰면 (왼쪽) 과 선형으로 풀어서 쓰면 (오른쪽) ----
    let aspect = u.res.x / u.res.y;
    var p = (frag.xy - 0.5 * u.res) / u.res.y * vec2f(2.0, -2.0);
    let correct = select((u.wrong < 0.5), !left, (u.split > 0.5));
    if (u.split > 0.5) {
      if (abs(frag.x - 0.5 * u.res.x) < 1.0) { return vec4f(0.32, 0.35, 0.44, 1.0); }
      p.x += select(-0.5 * aspect, 0.5 * aspect, left);
    }
    p *= select(1.25, 1.7, u.split > 0.5);
    let d2 = dot(p, p);
    if (d2 > 1.0) { return vec4f(bg, 1.0); }
    let n = vec3f(p, sqrt(1.0 - d2));
    let stored = vec3f(0.80, 0.52, 0.25); // 텍스처에 저장된 색 (화면용 값)
    let l1 = max(dot(n, normalize(vec3f(-0.7, 0.5, 0.5))), 0.0);
    let l2 = max(dot(n, normalize(vec3f(0.8, 0.1, 0.45))), 0.0);
    if (correct) {
      // 풀어서 계산하고, 끝에서 다시 화면용으로 바꾼다.
      let c = decode(stored) * (l1 * vec3f(1.0, 0.95, 0.9) + l2 * vec3f(0.35, 0.5, 1.0) * 0.8);
      return vec4f(encode(clamp(c, vec3f(0.0), vec3f(1.0))), 1.0);
    }
    // 저장된 값을 그대로 곱하고 더해서 그대로 내보낸다.
    let c = stored * (l1 * vec3f(1.0, 0.95, 0.9) + l2 * vec3f(0.35, 0.5, 1.0) * 0.8);
    return vec4f(clamp(c, vec3f(0.0), vec3f(1.0)), 1.0);
  }

  if (u.view < 2.5) {
    // ---- 2. 섞기 비교: 두 색을 화면용 값으로 섞은 띠 (위) 와 선형으로 섞은 띠 (아래) ----
    let x = clamp((uv.x - 0.08) / 0.84, 0.0, 1.0);
    if (uv.x < 0.08 || uv.x > 0.92) { return vec4f(bg, 1.0); }
    let pair = floor((uv.y - 0.2) / 0.36);
    let fy = fract((uv.y - 0.2) / 0.36);
    if (uv.y < 0.2 || pair > 1.5 || fy > 0.86) { return vec4f(bg, 1.0); }
    var a = vec3f(1.0, 0.0, 0.0);
    var b = vec3f(0.0, 1.0, 0.0);
    if (pair > 0.5) { a = vec3f(0.0, 0.25, 1.0); b = vec3f(1.0, 0.85, 0.0); }
    if (fy < 0.43) { return vec4f(mix(a, b, x), 1.0); }                       // 화면용 값끼리 섞는다
    if (fy < 0.46) { return vec4f(bg, 1.0); }
    return vec4f(encode(mix(decode(a), decode(b), x)), 1.0);                   // 선형으로 섞는다
  }

  if (u.view < 3.5) {
    // ---- 3. 밝은 장면과 밝기 사다리 ----
    var op = u.op;
    if (u.split > 0.5) {
      if (abs(frag.x - 0.5 * u.res.x) < 1.0) { return vec4f(0.32, 0.35, 0.44, 1.0); }
      if (left) { op = 0.0; }
    }
    // 견줄 때는 같은 그림을 좌우에 한 번씩 그린다.
    let halves = u.split > 0.5;
    let sx = select(uv.x, fract(uv.x * 2.0), halves);
    var hdr: vec3f;
    let cut = 0.66;      // 위쪽은 장면
    let ladderTop = 0.73; // 아래쪽은 사다리
    if (uv.y < cut) {
      var p = vec2f((sx - 0.5) * u.res.x * select(1.0, 0.5, halves), -(frag.y - 0.5 * cut * u.res.y)) / (cut * u.res.y);
      if (halves) { p *= 1.75; }
      hdr = scene(p);
    } else {
      if (uv.y < ladderTop) { return vec4f(bg, 1.0); }
      hdr = ladder(vec2f(sx, (uv.y - ladderTop) / (1.0 - ladderTop)));
    }
    // 노출을 정하고 → 톤 매핑 → sRGB 부호화. 이 순서다.
    return vec4f(encode(toneMap(hdr * exp2(u.exposure), op)), 1.0);
  }

  // ---- 4. 톤 매핑 곡선: 가로는 들어온 밝기 (한 칸에 두 배), 세로는 나가는 밝기 ----
  let gx = (uv.x - 0.1) / 0.8;
  let gy = (0.88 - uv.y) / 0.66;
  if (gx < 0.0 || gx > 1.0 || gy < -0.02 || gy > 1.08) { return vec4f(bg, 1.0); }
  var col = vec3f(0.07, 0.08, 0.12);
  let stops = gx * 12.0 - 7.0; // -7 ~ +5 스톱
  if (abs(fract(stops + 0.5) - 0.5) * (0.8 * u.res.x / 12.0) < 0.6) { col = vec3f(0.14, 0.16, 0.21); }
  if (abs(stops) * (0.8 * u.res.x / 12.0) < 1.0) { col = vec3f(0.3, 0.33, 0.42); }
  if (abs(gy - 1.0) * 0.66 * u.res.y < 0.8 || abs(gy) * 0.66 * u.res.y < 0.8) { col = vec3f(0.3, 0.33, 0.42); }
  let level = exp2(stops);
  for (var i = 0; i < 6; i++) {
    // 곡선 위의 값과 그 기울기로 선의 굵기를 고르게 맞춘다.
    let y0 = encode(toneMap(vec3f(level), f32(i))).x;
    let y1 = encode(toneMap(vec3f(exp2(stops + 0.02)), f32(i))).x;
    let slope = (y1 - y0) / 0.02 * 12.0 * (0.66 * u.res.y) / (0.8 * u.res.x);
    let dist = abs(gy - y0) * 0.66 * u.res.y / sqrt(1.0 + slope * slope);
    let selected = abs(f32(i) - u.op) < 0.5;
    if (dist < select(1.0, 2.2, selected)) {
      col = select(mix(col, vec3f(0.5, 0.53, 0.62), 0.6), vec3f(1.0, 0.82, 0.4), selected);
    }
  }
  return vec4f(col, 1.0);
}
