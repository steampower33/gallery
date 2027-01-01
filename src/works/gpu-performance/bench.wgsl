// 시간을 재는 셰이더 넷. 하는 일의 양은 같고, 순서와 모양만 다르다.

struct Knobs {
  reads: u32,  // 한 명이 몇 번 읽나
  mask: u32,   // 건드리는 넓이 (칸 수 - 1, 2의 거듭제곱 - 1)
  stride: u32, // 몇 칸씩 건너뛰나. 0 이면 뒤죽박죽
  work: u32,   // 셈의 양
  block: u32,  // 일이 많은 사람이 몇 명씩 모여 있나
  people: u32,
}
@group(0) @binding(0) var<uniform> k: Knobs;
@group(0) @binding(1) var<storage, read> big: array<u32>;
@group(0) @binding(2) var<storage, read_write> out: array<u32>;

fn shuffle(v: u32) -> u32 {
  var x = v * 0x9e3779b1u;
  x = (x ^ (x >> 15u)) * 0x85ebca77u;
  x = (x ^ (x >> 13u)) * 0xc2b2ae3du;
  return x ^ (x >> 16u);
}

// 큰 버퍼를 읽어 더한다
@compute @workgroup_size(64)
fn walk(@builtin(global_invocation_id) id: vec3u) {
  var sum = 0u;
  for (var n = 0u; n < k.reads; n++) {
    let turn = id.x + n * k.people;
    // 어느 쪽이든 섞는 셈은 똑같이 한다. 달라지는 것은 읽는 자리뿐이다
    let mixed = shuffle(turn);
    sum += big[select(turn * k.stride, mixed, k.stride == 0u) & k.mask] ^ mixed;
  }
  out[id.x & 63u] = sum;
}

// 절반은 두 배로 일하고 절반은 논다. 어떻게 모여 있느냐만 다르다
@compute @workgroup_size(64)
fn uneven(@builtin(global_invocation_id) id: vec3u) {
  var x = f32(id.x) * 1e-6;
  if ((id.x / k.block) % 2u == 0u) {
    for (var n = 0u; n < k.work; n++) { x = x * 0.999 + 0.1; }
  }
  out[id.x & 63u] = bitcast<u32>(x);
}

// 한 칸을 읽을 때마다 셈을 work 번 한다. 읽는 자리는 walk 와 같은 방법으로 고른다
@compute @workgroup_size(64)
fn chew(@builtin(global_invocation_id) id: vec3u) {
  var total = 0.0;
  for (var n = 0u; n < k.reads; n++) {
    let turn = id.x + n * k.people;
    var x = f32(big[select(turn * k.stride, shuffle(turn), k.stride == 0u) & k.mask] & 255u);
    for (var w = 0u; w < k.work; w++) { x = x * 0.999 + 0.1; }
    total += x;
  }
  out[id.x & 63u] = bitcast<u32>(total);
}

// 아주 작은 일 하나
@compute @workgroup_size(64)
fn small(@builtin(global_invocation_id) id: vec3u) {
  out[id.x & 63u] = out[(id.x + 1u) & 63u] + 1u;
}
