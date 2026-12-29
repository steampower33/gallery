// 산을 만들고 물로 깎는다. 높이의 단위는 칸의 너비다.
const N = __N__i;
struct E { octaves: f32, ridge: f32, warp: f32, tall: f32, dig: f32, creep: f32, lift: f32, pad: f32 }
@group(0) @binding(0) var<uniform> e: E;
@group(0) @binding(1) var<storage, read_write> land: array<vec4f>;   // 땅의 높이, 흘러드는 땅의 넓이, 나눠 보내는 몫의 합, 솟는 빠르기
@group(0) @binding(2) var<storage, read_write> next: array<vec4f>;
fn at(p: vec2i) -> u32 { let q = (p + N) % N; return u32(q.y * N + q.x); } // 가장자리는 반대쪽과 이어진다

// ---- 처음의 땅: 노이즈를 겹친다 ----
fn way(c: vec2i, period: i32, seed: i32) -> vec2f {
  let q = (c % period + period) % period;
  var h = u32(q.x * 374761393 + q.y * 668265263 + seed * 1274126177);
  h = (h ^ (h >> 13u)) * 1274126177u;
  h = h ^ (h >> 16u);
  let a = f32(h & 0xffffu) / 65536.0 * 6.2831853;
  return vec2f(cos(a), sin(a));
}
fn noise(p: vec2f, period: i32, seed: i32) -> f32 {
  let c = vec2i(floor(p));
  let f = p - floor(p);
  let s = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  let a = dot(way(c, period, seed), f);
  let b = dot(way(c + vec2i(1, 0), period, seed), f - vec2f(1.0, 0.0));
  let d = dot(way(c + vec2i(0, 1), period, seed), f - vec2f(0.0, 1.0));
  let g = dot(way(c + vec2i(1, 1), period, seed), f - vec2f(1.0, 1.0));
  return mix(mix(a, b, s.x), mix(d, g, s.x), s.y) * 1.5;
}
@compute @workgroup_size(8, 8) fn seed(@builtin(global_invocation_id) id: vec3u) {
  var p = (vec2f(id.xy) + 0.5) / f32(N);
  p += e.warp * vec2f(noise(p * 4.0, 4, 91), noise(p * 4.0, 4, 92)) * 0.09;
  var h = 0.0;
  var size = 1.0;
  var carry = 1.0;
  var period = 3;
  for (var i = 0; i < i32(e.octaves); i++) {
    let n = noise(p * f32(period), period, i);
    let sharp = 1.0 - abs(n) * 1.9;                    // 0 을 지나는 곳이 날카로운 능선이 된다
    let r = sharp * sharp * carry;
    h += size * mix(n, r - 0.45, e.ridge);
    carry = mix(1.0, clamp(r * 1.6, 0.0, 1.0), e.ridge);
    size *= 0.5;
    period *= 2;
  }
  let up = clamp(h * 0.5 + 0.5, 0.0, 1.2);
  land[at(vec2i(id.xy))] = vec4f((h * 0.5 + 0.5) * e.tall, 1.0, 0.0, smoothstep(0.12, 0.8, up)); // 높던 곳이 계속 솟는다
}

// ---- 침식: 한 걸음에 두 번의 셈 ----
fn around(k: i32) -> vec2i { return vec2i(k % 3, k / 3) - 1; }
// 1. 이웃 여덟에게서 흘러든 물을 모으고, 모인 만큼 바닥을 깎는다
@compute @workgroup_size(8, 8) fn dig(@builtin(global_invocation_id) id: vec3u) {
  let p = vec2i(id.xy);
  let me = land[at(p)];
  var area = 1.0;                                       // 내 칸에 내린 비
  var shares = 0.0;
  var steep = 0.0;
  var lowest = 1e9;
  for (var k = 0; k < 9; k++) {
    if (k == 4) { continue; }
    let o = around(k);
    let other = land[at(p + o)];
    let s = (me.x - other.x) / length(vec2f(o));
    lowest = min(lowest, other.x);
    if (s > 0.0) {
      shares += pow(s, 1.6);                            // 가파른 쪽으로 더 많이 나눠 보낸다
      steep = max(steep, s);
    } else if (other.z > 0.0) { area += other.y * pow(-s, 1.6) / other.z; }
  }
  let risen = me.x + e.lift * me.w;
  var h = risen - e.dig * pow(area, 0.45) * steep;      // 물이 많이 모일수록, 가파를수록 깊이
  if (steep > 0.0) { h = max(h, lowest); }
  else { h = min(lowest + 0.02, h + 0.05); }            // 구덩이는 흙이 메운다
  next[at(p)] = vec4f(h, area, shares, me.w);
}
// 2. 너무 가파른 비탈은 무너지고, 뾰족한 곳은 조금씩 뭉개진다
@compute @workgroup_size(8, 8) fn settle(@builtin(global_invocation_id) id: vec3u) {
  let p = vec2i(id.xy);
  let me = next[at(p)];
  var fall = 0.0;
  for (var k = 0; k < 9; k++) {
    if (k == 4) { continue; }
    let o = vec2f(around(k));
    let d = next[at(p + around(k))].x - me.x;
    fall += sign(d) * max(abs(d) - 0.9 * length(o), 0.0) * 0.07 + d * e.creep / dot(o, o);
  }
  land[at(p)] = vec4f(me.x + fall, me.y, me.z, me.w);
}
