// 이 장의 그림에 쓰는 컴퓨트 셰이더 여섯. 모두 진짜로 GPU 에서 돈다.

struct Info { size: vec2u, feed: f32, kill: f32, touch: vec4f }
@group(0) @binding(0) var<uniform> info: Info;
@group(0) @binding(1) var<storage, read> before: array<vec2f>;
@group(0) @binding(2) var<storage, read_write> after: array<vec2f>;

fn at(p: vec2u, dx: u32, dy: u32) -> vec2f {
  // 가장자리는 반대쪽과 이어진다. 음수가 없으니 size 를 더하고 나머지를 구한다
  let q = (p + info.size + vec2u(dx, dy) - 1u) % info.size;
  return before[q.y * info.size.x + q.x];
}

// 1. 번지며 반응하는 두 물감. 칸 하나를 한 명이 맡는다
@compute @workgroup_size(8, 8)
fn react(@builtin(global_invocation_id) id: vec3u) {
  let p = id.xy;
  if (p.x >= info.size.x || p.y >= info.size.y) { return; }
  let c = before[p.y * info.size.x + p.x];
  let spread = 0.2 * (at(p, 0, 1) + at(p, 2, 1) + at(p, 1, 0) + at(p, 1, 2))
    + 0.05 * (at(p, 0, 0) + at(p, 2, 0) + at(p, 0, 2) + at(p, 2, 2)) - c;
  let eaten = c.x * c.y * c.y;
  var next = c + vec2f(spread.x - eaten + info.feed * (1.0 - c.x),
                       0.5 * spread.y + eaten - (info.kill + info.feed) * c.y);
  if (info.touch.z > 0.0 && distance(vec2f(p), info.touch.xy) < info.touch.z) { next.y = 0.9; }
  after[p.y * info.size.x + p.x] = clamp(next, vec2f(0.0), vec2f(1.0));
}

@group(0) @binding(3) var<storage, read_write> ticket: atomic<u32>;
@group(0) @binding(4) var<storage, read_write> turn: array<u32>;

// 2. 조마다 번호표를 뽑는다. 뽑은 번호가 곧 시작한 차례다
@compute @workgroup_size(8, 8)
fn order(@builtin(workgroup_id) group: vec3u, @builtin(num_workgroups) groups: vec3u, @builtin(local_invocation_index) me: u32) {
  if (me == 0u) { turn[group.y * groups.x + group.x] = atomicAdd(&ticket, 1u); }
}

struct Plain { count: array<u32> }
struct Safe { count: array<atomic<u32>> }
@group(0) @binding(5) var<storage, read_write> plain: Plain;
@group(0) @binding(6) var<storage, read_write> safe: Safe;

// 3. 모두가 숫자를 하나씩 올린다. 왼쪽은 읽고 더하고 쓰기, 오른쪽은 끊기지 않는 더하기
@compute @workgroup_size(64)
fn tally(@builtin(global_invocation_id) id: vec3u) {
  let k = id.x % arrayLength(&plain.count);
  plain.count[k] = plain.count[k] + 1u;
  atomicAdd(&safe.count[k], 1u);
}

@group(0) @binding(7) var<storage, read_write> same: array<u32>;
@group(0) @binding(8) var<storage, read> old: array<u32>;
@group(0) @binding(9) var<storage, read_write> fresh: array<u32>;

// 4. 왼쪽 이웃을 베낀다. 한 판에서 읽고 쓰기와, 읽는 판과 쓰는 판 나누기
@compute @workgroup_size(8, 8)
fn shiftSame(@builtin(global_invocation_id) id: vec3u, @builtin(workgroup_id) group: vec3u, @builtin(num_workgroups) groups: vec3u) {
  let w = groups.x * 8u;
  // 조마다 다른 만큼 딴 일을 하고 온다. 진짜 셰이더도 조마다 걸리는 시간이 다르다
  var chore = id.x;
  for (var n = (group.x * 7u + group.y * 13u) % 8u * 500u; n > 0u; n--) { chore = chore * 1664525u + 1013904223u; }
  if (chore == 1u) { return; } // 딴 일의 답을 쓰는 척해야 컴파일러가 지우지 않는다
  same[id.y * w + id.x] = same[id.y * w + (id.x + w - 1u) % w];
}
@compute @workgroup_size(8, 8)
fn shiftTwo(@builtin(global_invocation_id) id: vec3u, @builtin(num_workgroups) groups: vec3u) {
  let w = groups.x * 8u;
  fresh[id.y * w + id.x] = old[id.y * w + (id.x + w - 1u) % w];
}

var<workgroup> board: array<u32, 64>; // 한 조가 함께 쓰는 칠판
@group(0) @binding(10) var<storage, read_write> total: array<u32>;

// 5. 예순네 명이 여섯 번 만에 합을 구한다
@compute @workgroup_size(64)
fn together(@builtin(local_invocation_index) me: u32, @builtin(workgroup_id) group: vec3u) {
  board[me] = me + 1u;
  for (var gap = 1u; gap < 64u; gap *= 2u) {
    workgroupBarrier(); // 모두 적을 때까지 기다린다
    if (me % (gap * 2u) == 0u) { board[me] += board[me + gap]; }
  }
  if (me == 0u) { total[group.x] = board[0]; }
}
