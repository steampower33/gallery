@group(0) @binding(1) var<storage, read> lights: array<Light>;
@group(0) @binding(2) var<storage, read> shapes: array<Shape>;
@group(0) @binding(3) var<storage, read_write> surfaces: array<Surface>;
@group(0) @binding(4) var<storage, read> oldSurfaces: array<Surface>;
@group(0) @binding(5) var<storage, read_write> fresh: array<Reservoir>;  // 이번 프레임에 고른 것
@group(0) @binding(6) var<storage, read> oldKept: array<Reservoir>;      // 지난 프레임이 남긴 것
@group(0) @binding(7) var<storage, read_write> kept: array<Reservoir>;   // 이번 프레임이 남길 것
@group(0) @binding(8) var<storage, read_write> image: array<vec4f>;

// ---- 난수 ----
var<private> seed: u32;
fn random() -> f32 {
  seed = seed * 747796405u + 2891336453u;
  var v = ((seed >> ((seed >> 28u) + 4u)) ^ seed) * 277803737u;
  v = (v >> 22u) ^ v;
  return f32(v >> 8u) / 16777216.0;
}
fn plant(at: vec2u, salt: u32) {
  seed = (at.x * 1973u + at.y * 9277u) * 26699u + u32(u.frame) * 6151u + salt * 7919u;
  _ = random();
  _ = random();
}

// ---- 광선 ----
struct Hit { t: f32, normal: vec3f, paint: f32 }
fn boxHit(o: vec3f, inv: vec3f, s: Shape) -> vec2f {
  let a = (s.center - s.half - o) * inv;
  let b = (s.center + s.half - o) * inv;
  let lo = min(a, b);
  let hi = max(a, b);
  return vec2f(max(max(lo.x, lo.y), lo.z), min(min(hi.x, hi.y), hi.z));
}
fn trace(o: vec3f, d: vec3f) -> Hit {
  var hit = Hit(1e9, vec3f(0.0), -1.0);
  if (d.y < 0.0) { hit = Hit(-o.y / d.y, vec3f(0.0, 1.0, 0.0), 0.0); }
  let inv = 1.0 / d;
  for (var i = 0u; i < u32(u.boxes + u.balls); i++) {
    let s = shapes[i];
    if (s.kind < 0.5) {
      let t = boxHit(o, inv, s);
      if (t.x < t.y && t.x > 0.001 && t.x < hit.t) {
        let p = (o + d * t.x - s.center) / s.half;
        let a = abs(p);
        let n = select(select(vec3f(0.0, 0.0, sign(p.z)), vec3f(0.0, sign(p.y), 0.0), a.y > a.z), vec3f(sign(p.x), 0.0, 0.0), a.x > max(a.y, a.z));
        hit = Hit(t.x, n, s.paint);
      }
    } else {
      let c = o - s.center;
      let b = dot(c, d);
      let q = b * b - dot(c, c) + s.half.x * s.half.x;
      if (q > 0.0) {
        let t = -b - sqrt(q);
        if (t > 0.001 && t < hit.t) { hit = Hit(t, (c + d * t) / s.half.x, s.paint); }
      }
    }
  }
  return hit;
}
// 이 자리에서 그 등불이 보이는가.
fn sees(p: Surface, l: vec3f) -> bool {
  let o = p.pos + p.normal * 0.003;
  let v = l - o;
  let far = length(v);
  let d = v / far;
  let inv = 1.0 / d;
  for (var i = 0u; i < u32(u.boxes + u.balls); i++) {
    let s = shapes[i];
    if (s.kind < 0.5) {
      let t = boxHit(o, inv, s);
      if (t.x < t.y && t.y > 0.0 && t.x < far) { return false; }
    } else {
      let c = o - s.center;
      let b = dot(c, d);
      let q = b * b - dot(c, c) + s.half.x * s.half.x;
      if (q > 0.0) {
        let t = -b - sqrt(q);
        if (t > 0.0 && t < far) { return false; }
      }
    }
  }
  return true;
}

// ---- 빛 ----
fn paintOf(p: Surface) -> vec3f {
  if (p.paint < 0.5) { // 젖은 돌바닥
    let c = floor(p.pos.xz * vec2f(1.6, 1.6));
    return vec3f(0.2, 0.19, 0.2) * (0.7 + 0.5 * fract(sin(dot(c, vec2f(12.9, 78.2))) * 43758.5));
  }
  if (p.paint < 1.5) { return vec3f(0.52, 0.42, 0.33); }
  if (p.paint < 2.5) { return vec3f(0.5, 0.5, 0.52); }
  if (p.paint < 3.5) { return vec3f(0.42, 0.13, 0.1); }
  return vec3f(0.75, 0.72, 0.68);
}
// 가려짐을 빼고, 이 등불 하나가 이 자리에 보태는 빛.
fn light(p: Surface, i: u32) -> vec3f {
  let l = lights[i];
  let v = l.pos - p.pos;
  let d2 = dot(v, v);
  let d = v / sqrt(d2);
  let c = dot(p.normal, d);
  if (c <= 0.0) { return vec3f(0.0); }
  let h = normalize(d + normalize(u.eye - p.pos));
  let gloss = select(select(24.0, 90.0, p.paint > 3.5), 110.0, p.paint < 0.5);
  let shine = select(0.03, 0.09, p.paint < 0.5 || p.paint > 3.5) * (gloss + 8.0) / 25.13 * pow(max(dot(p.normal, h), 0.0), gloss);
  return l.color * l.power * (paintOf(p) / 3.14159 + shine) * c / (d2 + 0.004);
}
fn bright(c: vec3f) -> f32 { return dot(c, vec3f(0.2126, 0.7152, 0.0722)); }
// 얼마나 쓸모 있는 등불인가. 뽑는 비율의 목표다.
fn worth(p: Surface, i: u32) -> f32 { return bright(light(p, i)); }

// ---- 저장소 ----
// 후보를 하나씩 흘려보낸다. 무게만큼의 확률로 자리를 바꾸므로, 끝나면 무게에 비례해 하나가 남는다.
fn offer(r: ptr<function, Reservoir>, i: u32, w: f32, seen: f32) {
  (*r).sum += w;
  (*r).seen += seen;
  if (w > 0.0 && random() * (*r).sum < w) { (*r).light = i; }
}

fn at(id: vec2u) -> u32 { return id.y * u32(u.size.x) + id.x; }

@compute @workgroup_size(8, 8) fn look(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= vec2u(u.size))) { return; }
  let uv = ((vec2f(id.xy) + 0.5) / u.size * 2.0 - 1.0) * vec2f(1.0, -1.0);
  let d = normalize(u.forward + u.right * uv.x * u.tan * u.wide + u.up * uv.y * u.tan);
  let h = trace(u.eye, d);
  if (h.paint < 0.0 || h.t > 60.0) { surfaces[at(id.xy)] = Surface(d, -1.0, -d, 1e9); return; }
  surfaces[at(id.xy)] = Surface(u.eye + d * h.t, h.paint, h.normal, h.t);
}

// 1. 후보를 여럿 뽑아 하나로 줄이고, 지난 프레임의 것을 물려받는다.
@compute @workgroup_size(8, 8) fn choose(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= vec2u(u.size))) { return; }
  let me = at(id.xy);
  let p = surfaces[me];
  var r = Reservoir(0u, 0.0, 0.0, 0.0);
  if (p.paint < 0.0 || u.mode > 1.5) { fresh[me] = r; return; }
  plant(id.xy, 1u);
  let n = u.lights;
  let tries = select(u.tries, 1.0, u.mode < 0.5);
  for (var k = 0.0; k < tries; k += 1.0) {
    let i = min(u32(random() * n), u32(n) - 1u);
    offer(&r, i, select(worth(p, i), 1.0, u.mode < 0.5) * n, 1.0); // 고르게 뽑았으니 확률은 1/n 이다
  }
  if (u.mode < 0.5) { // 아무거나 하나
    r.weight = n;
    fresh[me] = r;
    return;
  }
  var value = worth(p, r.light);
  r.weight = select(0.0, r.sum / (r.seen * value), value > 0.0);
  if (u.temporal + u.spatial > 0.0 && r.weight > 0.0 && !sees(p, lights[r.light].pos)) { r.weight = 0.0; } // 가려진 것은 남에게 물려주지 않는다

  if (u.temporal > 0.5) {
    // 이 자리가 지난 프레임에는 화면의 어디였나
    let v = p.pos - u.oldEye;
    let z = dot(v, u.oldForward);
    let q = vec2f(dot(v, u.oldRight) / (z * u.tan * u.wide), -dot(v, u.oldUp) / (z * u.tan));
    let c = vec2i(floor((q * 0.5 + 0.5) * u.size));
    if (z > 0.0 && all(c >= vec2i(0)) && all(c < vec2i(u.size))) {
      let j = at(vec2u(c));
      let o = oldSurfaces[j];
      if (o.paint == p.paint && dot(o.normal, p.normal) > 0.95 && length(o.pos - p.pos) < 0.03 * p.far) {
        let old = oldKept[j];
        let seen = min(old.seen, u.cap * r.seen);
        var both = Reservoir(0u, 0.0, 0.0, 0.0);
        offer(&both, r.light, value * r.weight * r.seen, r.seen);
        offer(&both, old.light, worth(p, old.light) * old.weight * seen, seen);
        value = worth(p, both.light);
        both.weight = select(0.0, both.sum / (both.seen * value), value > 0.0);
        r = both;
      }
    }
  }
  fresh[me] = r;
}

// 2. 이웃 픽셀이 고른 것도 물려받는다. 3. 남은 하나에만 그림자 광선을 쏜다.
@compute @workgroup_size(8, 8) fn share(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= vec2u(u.size))) { return; }
  let me = at(id.xy);
  let p = surfaces[me];
  if (p.paint < 0.0) { image[me] = vec4f(0.0015, 0.002, 0.005, 1.0); return; }
  if (u.mode > 1.5) { answer(me, p); return; }
  plant(id.xy, 2u);
  var r = fresh[me];
  if (u.spatial > 0.5) {
    var both = Reservoir(0u, 0.0, 0.0, 0.0);
    offer(&both, r.light, worth(p, r.light) * r.weight * r.seen, r.seen);
    var source: array<u32, 6>;
    source[0] = me;
    var count = 1u;
    for (var k = 0; k < 5; k++) {
      let a = random() * 6.2831853;
      let c = vec2i(vec2f(id.xy) + 0.5 + vec2f(cos(a), sin(a)) * sqrt(random()) * u.reach);
      if (any(c < vec2i(0)) || any(c >= vec2i(u.size))) { continue; }
      let j = at(vec2u(c));
      let q = surfaces[j];
      if (q.paint < 0.0 || dot(q.normal, p.normal) < 0.9 || abs(q.far - p.far) > 0.1 * p.far) { continue; }
      let o = fresh[j];
      offer(&both, o.light, worth(p, o.light) * o.weight * o.seen, o.seen);
      source[count] = j;
      count++;
    }
    let value = worth(p, both.light);
    // 뽑힌 등불을 애초에 고를 수 있었던 이웃만 센다. 못 고르는 이웃까지 세면 그만큼 어두워진다
    var could = both.seen;
    if (u.fair > 0.5) {
      could = 0.0;
      for (var k = 0u; k < count; k++) {
        let q = surfaces[source[k]];
        if (worth(q, both.light) > 0.0 && sees(q, lights[both.light].pos)) { could += fresh[source[k]].seen; }
      }
    }
    both.weight = select(0.0, both.sum / (could * value), value > 0.0 && could > 0.0);
    r = both;
  }
  var c = vec3f(0.0);
  if (r.weight > 0.0) {
    if (sees(p, lights[r.light].pos)) { c = light(p, r.light) * r.weight; } else { r.weight = 0.0; } // 가려졌다면 다음 프레임에 물려주지 않는다
  }
  // 이웃과 섞은 것을 다시 다음 프레임에 넘기면 같은 표본이 돌고 돌아 치우친다. 섞기 전의 것을 넘긴다
  if (u.spatial > 0.5) { kept[me] = fresh[me]; } else { kept[me] = r; }
  if (u.average > 0.0) { c = mix(image[me].rgb, c, 1.0 / (u.average + 1.0)); }
  image[me] = vec4f(c, r.seen);
}

// 정답: 등불을 차례로 모두 더한다. 한 프레임에 16개씩.
fn answer(me: u32, p: Surface) {
  let n = u32(u.lights);
  let step = u32(u.average);
  if (step * 16u >= n) { return; }
  var c = select(image[me].rgb, vec3f(0.0), step == 0u);
  for (var i = step * 16u; i < min(n, step * 16u + 16u); i++) {
    let l = light(p, i);
    if (l.x + l.y + l.z > 0.0 && sees(p, lights[i].pos)) { c += l; }
  }
  image[me] = vec4f(c, 0.0);
}
