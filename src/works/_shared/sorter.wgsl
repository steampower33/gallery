// GPU 기수 정렬. 열쇠 32비트를 낮은 자리부터 4비트씩 본다. 한 번에 256개를 한 묶음으로 다룬다.
struct Pass { count: u32, shift: u32, groups: u32, pad: u32 }
@group(0) @binding(0) var<uniform> u: Pass;
@group(0) @binding(1) var<storage, read> keysIn: array<u32>;
@group(0) @binding(2) var<storage, read> valuesIn: array<u32>;
@group(0) @binding(3) var<storage, read_write> keysOut: array<u32>;
@group(0) @binding(4) var<storage, read_write> valuesOut: array<u32>;
@group(0) @binding(5) var<storage, read_write> table: array<u32>; // 숫자마다, 묶음마다 몇 개인가 → 어디서부터 쓰는가
@group(0) @binding(6) var<storage, read_write> sums: array<u32>;  // table 256칸마다의 합

const N = 256u;
var<workgroup> counts: array<atomic<u32>, 16>;
var<workgroup> marks: array<atomic<u32>, 128>; // 숫자 16가지 × 256비트. 누가 그 숫자인지 표시한다
var<workgroup> row: array<u32, 256>;

fn digit(key: u32) -> u32 { return (key >> u.shift) & 15u; }

// 1. 묶음마다 숫자 16가지가 몇 개씩인지 센다.
@compute @workgroup_size(256) fn count(@builtin(global_invocation_id) id: vec3u, @builtin(workgroup_id) g: vec3u, @builtin(local_invocation_index) l: u32) {
  if (id.x < u.count) { atomicAdd(&counts[digit(keysIn[id.x])], 1u); }
  workgroupBarrier();
  if (l < 16u) { table[l * u.groups + g.x] = atomicLoad(&counts[l]); }
}

// 묶음 안의 256칸을 누적합으로 바꾼다. 거리를 1, 2, 4, … 로 늘리며 앞의 것을 더한다.
fn scanRow(l: u32) {
  for (var d = 1u; d < N; d <<= 1u) {
    var left = 0u;
    if (l >= d) { left = row[l - d]; }
    workgroupBarrier();
    row[l] += left;
    workgroupBarrier();
  }
}

// 2. 표를 256칸씩 더해 합을 남기고, 3. 그 합들의 누적합을 구하고, 4. 각 칸의 누적합을 완성한다.
@compute @workgroup_size(256) fn reduce(@builtin(global_invocation_id) id: vec3u, @builtin(workgroup_id) g: vec3u, @builtin(local_invocation_index) l: u32) {
  row[l] = select(0u, table[id.x], id.x < u.groups * 16u);
  workgroupBarrier();
  scanRow(l);
  if (l == N - 1u) { sums[g.x] = row[l]; }
}
@compute @workgroup_size(256) fn top(@builtin(local_invocation_index) l: u32) {
  row[l] = select(0u, sums[l], l < (u.groups * 16u + N - 1u) / N);
  workgroupBarrier();
  scanRow(l);
  sums[l] = select(0u, row[max(l, 1u) - 1u], l > 0u); // 나를 뺀, 내 앞까지의 합
}
@compute @workgroup_size(256) fn spread(@builtin(global_invocation_id) id: vec3u, @builtin(workgroup_id) g: vec3u, @builtin(local_invocation_index) l: u32) {
  row[l] = select(0u, table[id.x], id.x < u.groups * 16u);
  workgroupBarrier();
  scanRow(l);
  if (id.x < u.groups * 16u) { table[id.x] = sums[g.x] + select(0u, row[max(l, 1u) - 1u], l > 0u); }
}

// 5. 자기 자리로 옮긴다. 묶음 안에서 나와 숫자가 같은 앞사람이 몇인지는 표시해 둔 비트를 세어 안다.
@compute @workgroup_size(256) fn scatter(@builtin(global_invocation_id) id: vec3u, @builtin(workgroup_id) g: vec3u, @builtin(local_invocation_index) l: u32) {
  let on = id.x < u.count;
  var key = 0u;
  var d = 0u;
  if (on) {
    key = keysIn[id.x];
    d = digit(key);
    atomicOr(&marks[d * 8u + l / 32u], 1u << (l % 32u));
  }
  workgroupBarrier();
  if (!on) { return; }
  var before = countOneBits(atomicLoad(&marks[d * 8u + l / 32u]) & ((1u << (l % 32u)) - 1u));
  for (var i = 0u; i < l / 32u; i++) { before += countOneBits(atomicLoad(&marks[d * 8u + i])); }
  let to = table[d * u.groups + g.x] + before;
  keysOut[to] = key;
  valuesOut[to] = valuesIn[id.x];
}
