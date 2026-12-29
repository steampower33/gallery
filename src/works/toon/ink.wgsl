struct U {
  world: mat4x4f,
  eye: vec3f, method: f32,       // 0 매끈하게 1 끊어서 2 따뜻하고 차게
  sun: vec3f, bands: f32,
  size: vec2f, soft: f32, tint: f32,
  width: f32, evenly: f32, welded: f32, line: f32, // 선의 굵기, 거리와 상관없이, 이어 붙인 법선, 선 긋기 (0 없음 1 뒤집은 껍질 2 그림에서 찾기 3 둘 다)
  shine: f32, rim: f32, face: f32, pattern: f32,
  view: f32, blink: f32, scale: f32, only: f32,
}
@group(0) @binding(0) var<uniform> u: U;

struct In { @location(0) p: vec3f, @location(1) n: vec3f, @location(2) whole: vec3f, @location(3) local: vec3f, @location(4) id: f32 }
struct V { @builtin(position) pos: vec4f, @location(0) p: vec3f, @location(1) n: vec3f, @location(2) q: vec3f, @location(3) @interpolate(flat) id: f32 }

@vertex fn solid(i: In) -> V { return V(u.world * vec4f(i.p, 1.0), i.p, i.n, i.local, i.id); }

// 껍질: 법선 쪽으로 조금 부풀린다. 앞면을 버리고 그리면 가장자리만 남는다
@vertex fn hull(i: In) -> V {
  let n = select(i.n, i.whole, u.welded > 0.5);
  var pos = u.world * vec4f(i.p, 1.0);
  let across = (u.world * vec4f(n, 0.0)).xy * u.size;       // 화면에서 법선이 가리키는 쪽 (픽셀)
  let thick = u.width * u.scale * select(6.2 / pos.w, 1.0, u.evenly > 0.5);
  let away = normalize(across + vec2f(1e-6, 0.0)) * thick * 2.0 / u.size;
  pos = vec4f(pos.xy + away * pos.w, pos.z + 0.0007 * pos.w, pos.w); // 살짝 뒤로 밀어야 얕은 골에서 비집고 나오지 않는다
  return V(pos, i.p, n, i.local, i.id);
}
const INK = vec3f(0.16, 0.09, 0.12);
struct Out { @location(0) color: vec4f, @location(1) shape: vec4f }
@fragment fn outline(v: V) -> Out { return Out(vec4f(INK, 0.0), vec4f(0.0, 0.0, 0.0, distance(v.p, u.eye))); }

// 바닥에 눌러 그린 그림자
@vertex fn drop(i: In) -> V {
  let p = i.p - u.sun * (i.p.y / u.sun.y);
  return V(u.world * vec4f(p.x, 0.002, p.z, 1.0), p, vec3f(0.0, 1.0, 0.0), i.local, 0.0);
}

// ---- 색칠: 물감은 자리로 정한다 ----
fn oval(p: vec2f, c: vec2f, r: vec2f) -> f32 { return length((p - c) / r); }
fn paint(q: vec3f, id: f32) -> vec3f {
  if (id > 1.5) { // 상자와 뚜껑: 리본이 십자로 지나간다
    let ribbon = min(abs(q.x), abs(q.z)) < 0.06;
    return select(select(vec3f(0.36, 0.68, 0.72), vec3f(0.42, 0.76, 0.79), id > 2.5), vec3f(0.98, 0.9, 0.62), ribbon);
  }
  if (id < 0.5) { return vec3f(0.93, 0.86, 0.76); }
  let f = vec2f(abs(q.x), q.y);
  let fur = vec3f(0.96, 0.62, 0.28);
  let white = vec3f(0.99, 0.95, 0.88);
  var c = fur;
  if (q.y > 1.05 && q.z > 0.0) { // 얼굴
    if (oval(f, vec2f(0.0, 1.24), vec2f(0.27, 0.17)) < 1.0) { c = white; }
    if (q.y > 1.62 && q.y < 1.95 && f.x < 0.2 && abs(fract(q.x * 7.5 + 0.5) - 0.5) < 0.2 && q.y > 1.66 + f.x * 0.3) { c = vec3f(0.8, 0.42, 0.16); }
    if (oval(f, vec2f(0.4, 1.86), vec2f(0.085, 0.15)) < 1.0 && q.z > 0.1) { c = vec3f(0.98, 0.7, 0.66); }
    if (oval(f, vec2f(0.38, 1.27), vec2f(0.085, 0.05)) < 1.0) { c = mix(c, vec3f(0.98, 0.5, 0.42), 0.6); }
    let e = oval(f, vec2f(0.22, 1.43), vec2f(0.078, max(0.115 * u.blink, 0.012)));
    if (e < 1.0) { c = INK; }
    if (u.blink > 0.6 && (oval(vec2f(q.x, q.y), vec2f(0.245, 1.475), vec2f(0.026, 0.034)) < 1.0 || oval(vec2f(q.x, q.y), vec2f(-0.195, 1.475), vec2f(0.026, 0.034)) < 1.0)) { c = vec3f(1.0); }
    if (oval(f, vec2f(0.0, 1.325), vec2f(0.045, 0.028)) < 1.0) { c = vec3f(0.9, 0.42, 0.42); }
    if (abs(length(f - vec2f(0.045, 1.275)) - 0.045) < 0.0085 && q.y < 1.277) { c = INK; }
    if (f.x > 0.3 && f.x < 0.47 && (abs(q.y - 1.33 - (f.x - 0.3) * 0.12) < 0.006 || abs(q.y - 1.2 + (f.x - 0.3) * 0.12) < 0.006)) { c = INK; }
    return c;
  }
  if (oval(f, vec2f(0.0, 0.62), vec2f(0.27, 0.4)) < 1.0 && q.z > 0.15) { c = white; }
  if (q.y < 0.17 && q.z > 0.25) { c = white; }
  if (q.x > 0.7 && q.y > 0.82) { c = white; }
  else if (q.x > 0.35 && q.z < -0.2 && fract((q.x + q.y) * 3.2) < 0.32) { c = vec3f(0.8, 0.42, 0.16); }
  if (q.z < -0.12 && q.x < 0.45 && fract(q.y * 4.2) < 0.36 && f.x < 0.34 && q.y > 0.35) { c = vec3f(0.8, 0.42, 0.16); }
  return c;
}

/** 0 과 1 사이의 밝기를 몇 단으로 끊는다. 경계만 살짝 문지른다. */
fn cut(x: f32) -> f32 {
  let n = u.bands;
  let y = clamp(x, 0.0, 0.9999) * n;
  let edge = max(u.soft * 0.5, fwidth(y) * 0.7);
  let k = floor(y);
  let f = y - k;
  return clamp((k + smoothstep(1.0 - edge, 1.0, f)) / max(n - 1.0, 1.0), 0.0, 1.0);
}

@fragment fn shade(v: V) -> Out {
  var n = normalize(v.n);
  let eye = normalize(u.eye - v.p);
  if (u.face > 0.5 && v.id > 0.5 && v.id < 1.5 && v.q.y > 1.0) { // 얼굴의 법선을 매끈한 공에서 빌린다
    let ball = normalize((v.p - vec3f(0.0, 1.35, -0.05)) / vec3f(1.0, 1.35, 1.0));
    n = normalize(mix(n, ball, smoothstep(1.02, 1.12, v.q.y) * smoothstep(1.85, 1.65, v.q.y)));
  }
  let base = paint(v.q, v.id);
  let raw = dot(n, u.sun);
  let light = raw * 0.5 + 0.5;
  var c: vec3f;
  let step = cut(smoothstep(0.12, 0.88, light));
  // 그늘은 검정을 섞는 대신 보랏빛으로 곱한다
  let shadow = mix(vec3f(0.42), vec3f(0.62, 0.48, 0.72), u.tint);
  if (u.method < 0.5) { c = base * (vec3f(1.0, 0.95, 0.88) * max(raw, 0.0) + vec3f(0.22, 0.24, 0.3)); }
  else if (u.method < 1.5) { c = base * mix(shadow, vec3f(1.0), step); }
  else { // 구치: 빛을 받는 쪽은 노랗게, 등진 쪽은 파랗게
    let cool = vec3f(0.0, 0.0, 0.4) + 0.2 * base;
    let warm = vec3f(0.4, 0.4, 0.0) + 0.6 * base;
    c = mix(cool, warm, light);
  }
  if (u.pattern > 0.5 && u.method > 0.5) { // 어두운 만큼 굵은 점이나 촘촘한 선으로
    let dark = 1.0 - smoothstep(0.12, 0.88, light);
    let p = v.pos.xy / u.scale;
    var ink = 0.0;
    if (u.pattern < 1.5) {
      let g = vec2f(p.x + p.y, p.x - p.y) * 0.7071 / 7.0;
      let r = length(fract(g) - 0.5);
      let want = sqrt(dark) * 0.72;
      ink = smoothstep(want + 0.06, want - 0.06, r) * step01(0.12, dark);
    } else {
      let a = abs(fract((p.x + p.y) / 8.0) - 0.5) * 2.0;
      let b = abs(fract((p.x - p.y) / 8.0) - 0.5) * 2.0;
      ink = max(smoothstep(0.35, 0.2, a) * step01(0.35, dark), smoothstep(0.35, 0.2, b) * step01(0.62, dark));
    }
    c = mix(base, base * shadow * 0.8, ink);
  }
  let h = normalize(u.sun + eye);
  if (u.method < 0.5) { c += 0.25 * pow(max(dot(n, h), 0.0), 40.0); }
  else {
    let s = dot(n, h);
    c = mix(c, vec3f(1.0, 0.98, 0.92), smoothstep(0.983, 0.983 + fwidth(s) + 0.002, s) * 0.85 * u.shine);
    let r = 1.0 - max(dot(n, eye), 0.0);
    c = mix(c, c * 1.15 + vec3f(0.12, 0.1, 0.06), smoothstep(0.62, 0.62 + fwidth(r) + 0.02, r) * step01(0.15, raw) * u.rim);
  }
  return Out(vec4f(c, v.id / 8.0 + 0.1), vec4f(n, distance(v.p, u.eye)));
}
fn step01(a: f32, x: f32) -> f32 { return smoothstep(a - 0.01, a + 0.01, x); }
@fragment fn flatten(v: V) -> Out { return Out(vec4f(0.68, 0.58, 0.62, 0.0), vec4f(0.0, 0.0, 0.0, -1.0)); }

// ---- 그림에서 선 찾기 ----
@group(1) @binding(0) var colors: texture_2d<f32>;
@group(1) @binding(1) var shapes: texture_2d<f32>;
@vertex fn full(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0, 0.0, 1.0);
}
fn far(d: f32) -> f32 { return select(d, 30.0, d <= 0.0); }
fn marks(p: vec2i) -> vec3f { // 깊이, 법선, 물체 번호가 갑자기 바뀌는가
  let top = vec2i(textureDimensions(colors)) - 1;
  let r = max(i32(round(u.width * u.scale * 0.5)), 1);
  let c = textureLoad(shapes, p, 0);
  let id = textureLoad(colors, p, 0).a;
  var e = vec3f(0.0);
  for (var k = 0; k < 4; k++) {
    let o = array<vec2i, 4>(vec2i(1, 0), vec2i(0, 1), vec2i(1, 1), vec2i(1, -1))[k] * r;
    let pa = clamp(p + o, vec2i(0), top);
    let pb = clamp(p - o, vec2i(0), top);
    let a = textureLoad(shapes, pa, 0);
    let b = textureLoad(shapes, pb, 0);
    // 두 이웃의 가운데와 견준다. 비스듬한 면은 고르게 멀어지므로 걸리지 않는다
    e.x = max(e.x, abs(far(a.w) + far(b.w) - 2.0 * far(c.w)) / far(c.w));
    if (c.w > 0.0 && a.w > 0.0 && b.w > 0.0) { e.y = max(e.y, 1.0 - dot(a.xyz, b.xyz)); }
    e.z = max(e.z, max(abs(textureLoad(colors, pa, 0).a - id), abs(textureLoad(colors, pb, 0).a - id)));
  }
  return vec3f(smoothstep(0.02, 0.035, e.x), smoothstep(0.45, 0.65, e.y), step(0.04, e.z));
}
@fragment fn finish(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let k = i32(u.scale);
  var sum = vec3f(0.0);
  for (var y = 0; y < k; y++) {
    for (var x = 0; x < k; x++) { // 크게 그린 그림의 픽셀 여럿을 하나로 모은다
      let p = vec2i(pos.xy) * k + vec2i(x, y);
      let s = textureLoad(shapes, p, 0);
      var c = textureLoad(colors, p, 0).rgb;
      if (s.w == 0.0) { // 배경: 둥근 바닥
        c = mix(vec3f(0.99, 0.93, 0.84), vec3f(0.96, 0.84, 0.76), f32(p.y) / u.size.y);
      }
      if (u.view > 0.5 && u.view < 1.5) { c = select(vec3f(1.0), vec3f(clamp((s.w - 4.6) / 3.2, 0.0, 1.0)), s.w > 0.0); }
      if (u.view > 1.5 && u.view < 2.5) { c = select(vec3f(0.5, 0.5, 1.0), s.xyz * 0.5 + 0.5, s.w > 0.0); }
      if (u.line > 1.5 || u.view > 2.5) {
        let e = marks(p);
        if (u.view > 2.5) { c = vec3f(1.0) - vec3f(max(e.y, e.z), max(e.x, e.z), max(e.x, e.y)); }
        else {
          let on = select(max(e.x, max(e.y, e.z)), array<f32, 4>(0.0, e.x, e.y, e.z)[i32(u.only)], u.only > 0.5);
          c = mix(c, INK, on);
        }
      }
      sum += c;
    }
  }
  return vec4f(sum / f32(k * k), 1.0);
}
