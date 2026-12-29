fn at(t: texture_2d<f32>, p: vec2i) -> vec3f { return textureLoad(t, clamp(p, vec2i(0), vec2i(textureDimensions(t)) - 1), 0).rgb; }
fn luma(c: vec3f) -> f32 { return dot(c, vec3f(0.299, 0.587, 0.114)); }

// ---- 그림 한 장만 보고 키우기 ----

@fragment fn nearest(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  return vec4f(at(t0, vec2i(floor(pos.xy / u.high * u.low))), 1.0);
}
@fragment fn smoothed(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  return vec4f(textureSampleLevel(t0, smp, pos.xy / u.high, 0.0).rgb, 1.0);
}

// 가장자리의 방향을 재서, 가장자리를 따라서는 길게 가로질러서는 짧게 섞는다.
@fragment fn edges(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let p = pos.xy / u.high * u.low - 0.5;
  let i = vec2i(floor(p));
  let f = fract(p);
  // 둘레 네 픽셀에서 밝기의 기울기를 재어 섞는다
  var g = vec2f(0.0);
  for (var k = 0; k < 4; k++) {
    let o = vec2i(k & 1, k >> 1);
    let w = mix(1.0 - f.x, f.x, f32(o.x)) * mix(1.0 - f.y, f.y, f32(o.y));
    let c = i + o;
    let v = vec2f(luma(at(t0, c + vec2i(1, 0))) - luma(at(t0, c - vec2i(1, 0))), luma(at(t0, c + vec2i(0, 1))) - luma(at(t0, c - vec2i(0, 1))));
    g += w * v * select(1.0, -1.0, dot(v, g) < 0.0);
  }
  let strength = clamp(length(g) * 3.0, 0.0, 1.0);
  let across = select(vec2f(1.0, 0.0), g / max(length(g), 1e-5), length(g) > 1e-4);
  let along = vec2f(-across.y, across.x);
  var sum = vec3f(0.0);
  var total = 0.0;
  var lo = vec3f(1e9);
  var hi = vec3f(-1e9);
  for (var y = -1; y < 3; y++) {
    for (var x = -1; x < 3; x++) {
      let c = at(t0, i + vec2i(x, y));
      let d = vec2f(f32(x), f32(y)) - f;
      let q = vec2f(dot(d, across) * mix(1.0, 1.15, strength), dot(d, along) * mix(1.0, 0.55, strength));
      let r = min(dot(q, q), 4.0);
      let a = 0.4 * r - 1.0; // 란초시 창을 흉내 낸 다항식. 가까우면 크고 조금 멀면 음수다
      let b = 0.25 * r - 1.0;
      let w = (1.5625 * a * a - 0.5625) * b * b;
      sum += c * w;
      total += w;
      if (x >= 0 && x < 2 && y >= 0 && y < 2) { lo = min(lo, c); hi = max(hi, c); }
    }
  }
  return vec4f(clamp(sum / total, lo, hi), 1.0); // 가까운 넷의 범위를 벗어나지 않게
}

// ---- 여러 프레임을 모아 키우기 ----
// t0 작게 그린 그림, t1 움직임, t2 지금까지 모은 것(a 는 얼마나 모았는가)

fn toYcc(c: vec3f) -> vec3f { return vec3f(dot(c, vec3f(0.25, 0.5, 0.25)), 0.5 * (c.r - c.b), dot(c, vec3f(-0.25, 0.5, -0.25))); }
fn toRgb(c: vec3f) -> vec3f { return vec3f(c.x + c.y - c.z, c.x + c.z, c.x - c.y - c.z); }

// 지난 그림을 부드러운 곡선으로 읽는다. 두 번 세 번 옮겨 읽어도 덜 흐려진다
fn history(uv: vec2f) -> vec4f {
  let p = uv * u.high;
  let c = floor(p - 0.5) + 0.5;
  let f = p - c;
  let w0 = f * (-0.5 + f * (1.0 - 0.5 * f));
  let w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  let w2 = f * (0.5 + f * (2.0 - 1.5 * f));
  let w3 = f * f * (-0.5 + 0.5 * f);
  let w12 = w1 + w2;
  let a = (c - 1.0) / u.high;
  let b = (c + w2 / w12) / u.high;
  let d = (c + 2.0) / u.high;
  var s = textureSampleLevel(t2, smp, b, 0.0) * w12.x * w12.y;
  s += textureSampleLevel(t2, smp, vec2f(a.x, b.y), 0.0) * w0.x * w12.y;
  s += textureSampleLevel(t2, smp, vec2f(d.x, b.y), 0.0) * w3.x * w12.y;
  s += textureSampleLevel(t2, smp, vec2f(b.x, a.y), 0.0) * w12.x * w0.y;
  s += textureSampleLevel(t2, smp, vec2f(b.x, d.y), 0.0) * w12.x * w3.y;
  let total = w12.x * w12.y + (w0.x + w3.x) * w12.y + w12.x * (w0.y + w3.y);
  return max(s / total, vec4f(0.0));
}

@fragment fn gather(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let uv = pos.xy / u.high;
  let p = uv * u.low - u.jitter; // 이 픽셀이 작은 그림의 어디인가. 표본은 흔들린 자리에 있다
  let i = vec2i(floor(p));
  var sum = vec3f(0.0);
  var total = 0.0;
  var closest = 1e9;
  var near = i;
  var mean = vec3f(0.0);
  var square = vec3f(0.0);
  let ratio = u.high.x / u.low.x;
  for (var y = -1; y < 2; y++) {
    for (var x = -1; x < 2; x++) {
      let q = i + vec2i(x, y);
      let c = toYcc(at(t0, q));
      let d = (vec2f(q) + 0.5 - p) * ratio; // 표본까지의 거리를 큰 픽셀로 잰다
      let w = exp(-dot(d, d) * 1.6);
      sum += c * w;
      total += w;
      mean += c;
      square += c * c;
      let z = textureLoad(t1, clamp(q, vec2i(0), vec2i(u.low) - 1), 0).z;
      if (z < closest) { closest = z; near = q; } // 가장자리에서는 앞엣것의 움직임을 따른다
    }
  }
  let now = sum / max(total, 1e-4);
  mean /= 9.0;
  let spread = sqrt(max(square / 9.0 - mean * mean, vec3f(0.0))) * 1.6 + 0.004;
  let step = textureLoad(t1, clamp(near, vec2i(0), vec2i(u.low) - 1), 0).xy * u.follow;
  let old = uv + step;
  if (u.fresh > 0.5 || any(old < vec2f(0.0)) || any(old > vec2f(1.0))) {
    return vec4f(textureSampleLevel(t0, smp, (p / u.low), 0.0).rgb, min(total, 1.0));
  }
  let h = history(old);
  var past = toYcc(h.rgb);
  var trust = h.a;
  if (u.clampOn > 0.5) { // 지금 둘레의 색에서 너무 벗어난 과거는 끌어당긴다
    let held = clamp(past, mean - spread, mean + spread);
    trust *= 1.0 - clamp(length(held - past) * 3.0, 0.0, 0.8);
    past = held;
  }
  // 표본이 이 픽셀에 가까울수록 많이 믿는다
  let full = trust + total;
  let c = mix(past, now, clamp(total / full, 0.0, 1.0));
  // 한도를 두어야 옮겨 읽느라 흐려진 과거에 오래 매이지 않는다
  return vec4f(max(toRgb(c), vec3f(0.0)), min(full, 3.0));
}

// ---- 다듬기 ----

// 네 이웃보다 튀는 만큼 더 튀게 한다. 이웃의 범위를 넘지 않을 만큼만.
@fragment fn sharpen(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let p = vec2i(pos.xy);
  let e = at(t0, p);
  let b = at(t0, p + vec2i(0, -1));
  let d = at(t0, p + vec2i(-1, 0));
  let f = at(t0, p + vec2i(1, 0));
  let h = at(t0, p + vec2i(0, 1));
  let lo = min(min(b, d), min(f, h));
  let hi = max(max(b, d), max(f, h));
  let room = min(min(lo, e) / (4.0 * hi + 1e-4), (1.0 - min(max(hi, e), vec3f(1.0))) / (4.0 * min(lo, vec3f(0.99)) - 4.0) * -1.0);
  let w = -clamp(min(room.r, min(room.g, room.b)), 0.0, 0.1875) * u.sharp;
  return vec4f(max((e + (b + d + f + h) * w) / (1.0 + 4.0 * w), vec3f(0.0)), 1.0);
}

// 정답: 표본의 자리를 바꿔 가며 크게 그린 것을 평균 낸다
@fragment fn average(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let p = vec2i(pos.xy);
  return vec4f(mix(at(t1, p), at(t0, p), 1.0 / u.count), 1.0);
}

// 끼워 넣기: 앞뒤 두 장(t0, t1)을 움직임(t2)을 따라 당겨 섞는다
@fragment fn between(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let uv = pos.xy / u.high;
  if (u.follow < 0.5) { return vec4f(at(t0, vec2i(pos.xy)), 1.0); }
  // 이 자리에 와 있을 것의 움직임을 짐작한다
  var m = textureSampleLevel(t2, smp, uv, 0.0).xy;
  m = textureSampleLevel(t2, smp, uv - m * (1.0 - u.blend), 0.0).xy;
  let a = textureSampleLevel(t0, smp, uv + m * u.blend, 0.0).rgb;
  let b = textureSampleLevel(t1, smp, uv - m * (1.0 - u.blend), 0.0).rgb;
  return vec4f(mix(a, b, u.blend), 1.0);
}

// 화면으로: 왼쪽 t1, 오른쪽 t0. 돋보기로 키워 본다
@fragment fn show(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let uv = (pos.xy / u.screen - u.focus) / u.zoom + u.focus;
  let x = pos.x / u.screen.x;
  var c = at(t0, vec2i(floor(uv * u.high)));
  if (x < u.split) { c = at(t1, vec2i(floor(uv * u.high))); }
  if (abs(pos.x - u.split * u.screen.x) < 1.0 && u.split > 0.0) { c = vec3f(1.0); }
  return vec4f(pow(clamp(c, vec3f(0.0), vec3f(1.0)), vec3f(1.0 / 2.2)), 1.0);
}
