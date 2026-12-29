/// 타일 안에서 가장 빠른 움직임
@fragment fn fsTile(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let k = i32(u.size.w);
  let from0 = vec2i(at.xy) * k;
  let side = vec2i(textureDimensions(t0));
  var best = vec2f(0);
  for (var y = 0; y < k; y++) {
    for (var x = 0; x < k; x++) {
      let v = textureLoad(t0, min(from0 + vec2i(x, y), side - 1), 0).xy;
      if (dot(v, v) > dot(best, best)) { best = v; }
    }
  }
  return vec4f(best, 0, 1);
}
/// 이웃 아홉 타일에서 가장 빠른 움직임. 옆 타일의 빠른 것이 여기까지 번져 올 수 있다.
@fragment fn fsNeighbor(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let side = vec2i(textureDimensions(t0));
  var best = vec2f(0);
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      let v = textureLoad(t0, clamp(vec2i(at.xy) + vec2i(x, y), vec2i(0), side - 1), 0).xy;
      if (dot(v, v) > dot(best, best)) { best = v; }
    }
  }
  return vec4f(best, 0, 1);
}

fn grain(p: vec2f) -> f32 { return fract(52.9829189 * fract(dot(floor(p), vec2f(0.06711056, 0.00583715)))); }
/// a 가 b 보다 앞에 있는 정도. 딱 자르지 않고 부드럽게 넘어간다.
fn before(a: f32, b: f32) -> f32 { return saturate(1 + (b - a) / (0.04 * min(a, b))); }
fn cone(d: f32, v: f32) -> f32 { return saturate(1 - d / v); }
fn cylinder(d: f32, v: f32) -> f32 { return 1 - smoothstep(0.95 * v, 1.05 * v, d); }

/// t0 색과 깊이, t1 움직임, t2 이웃에서 가장 빠른 움직임
fn blur(at: vec2f) -> vec3f {
  let px = vec2i(at);
  let size = vec2i(u.size.xy);
  let here = textureLoad(t0, px, 0);
  let own = textureLoad(t1, px, 0).xy;
  let method = i32(u.opt.x);
  let n = i32(u.time.w);
  let j = grain(at) - 0.5; // 픽셀마다 표본을 조금씩 밀어 띠 대신 잡티로 만든다
  if (method == 2) { // 제 움직임을 따라 모아 평균만 낸다
    var sum = here.rgb;
    for (var i = 0; i < n; i++) {
      let t = (f32(i) + 0.5 + j) / f32(n) * 2 - 1;
      sum += textureLoad(t0, clamp(vec2i(at + own * t), vec2i(0), size - 1), 0).rgb;
    }
    return sum / f32(n + 1);
  }
  // 이웃에서 가장 빠른 움직임을 따라 모은다. 타일의 경계가 보이지 않게 찾는 자리를 조금 흔든다.
  var tile = at / u.size.w;
  if (method == 4) { tile += (vec2f(grain(at + 31), grain(at + 77)) - 0.5) * 0.6; }
  let fast = textureLoad(t2, clamp(vec2i(tile), vec2i(0), vec2i(textureDimensions(t2)) - 1), 0).xy;
  if (length(fast) < 0.6) { return here.rgb; }
  let slow = max(length(own), 0.5);
  var weight = f32(n) / (40 * slow);
  if (method == 3) { weight = 1 / slow; }
  var sum = here.rgb * weight;
  for (var i = 0; i < n; i++) {
    let t = (f32(i) + 0.5 + j) / f32(n) * 2 - 1;
    var way = fast;
    if (method == 4 && (i & 1) == 1 && slow > 1) { way = own; } // 하나 걸러 하나는 제 움직임을 따라
    let q = clamp(vec2i(at + way * t), vec2i(0), size - 1);
    let there = textureLoad(t0, q, 0);
    let v = max(length(textureLoad(t1, q, 0).xy), 0.5);
    let d = length(way) * abs(t);
    var a = before(there.a, here.a) * cone(d, v);                    // 앞의 것이 번져 와서 나를 덮는다
    a += before(here.a, there.a) * cone(d, slow);                    // 내가 번져 나가며 뒤의 것이 비친다
    a += cylinder(d, v) * cylinder(d, slow) * 2;                     // 둘이 함께 번진다
    weight += a;
    sum += there.rgb * a;
  }
  return sum / weight;
}
fn tone(c: vec3f) -> vec3f { return pow(c / (1 + c * 0.25), vec3f(1 / 2.0)); }
fn wheel(v: vec2f) -> vec3f { // 방향은 색, 빠르기는 밝기
  let a = atan2(v.y, v.x);
  return (0.5 + 0.5 * cos(a + vec3f(0, 2.1, 4.2))) * saturate(length(v) / (u.size.w * 0.7)) + 0.03;
}
@fragment fn fsShow(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let view = i32(u.opt.y);
  if (view == 1) { return vec4f(wheel(textureLoad(t1, vec2i(at.xy), 0).xy), 1); }
  if (view == 2) { return vec4f(wheel(textureLoad(t3, vec2i(at.xy / u.size.w), 0).xy), 1); }
  if (view == 3) { return vec4f(wheel(textureLoad(t2, vec2i(at.xy / u.size.w), 0).xy), 1); }
  if (u.opt.x < 1.5) { return vec4f(tone(textureLoad(t0, vec2i(at.xy), 0).rgb), 1); }
  return vec4f(tone(blur(at.xy)), 1);
}
