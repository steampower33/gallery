// 피킹과 카메라 조작: 화면의 한 점에서 눈길을 쏘아 물체를 고르고, 끌어서 카메라를 돌리고 옮긴다.

export type V3 = [number, number, number]
/** 회전을 적는 사원수 [x, y, z, w]. */
export type Quat = [number, number, number, number]

export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k]
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
export const unit = (a: V3): V3 => mul(a, 1 / (Math.hypot(...a) || 1))

/** 회전 둘을 잇는다: b 를 먼저, a 를 나중에. */
export const join = (a: Quat, b: Quat): Quat => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
]
export const undo = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]]
export const about = (axis: V3, angle: number): Quat => [...mul(unit(axis), Math.sin(angle / 2)), Math.cos(angle / 2)] as Quat
/** 벡터를 돌린다. */
export function turn(q: Quat, v: V3): V3 {
  const u: V3 = [q[0], q[1], q[2]]
  const t = mul(cross(u, v), 2)
  return add(add(v, mul(t, q[3])), cross(u, t))
}

// ── 카메라 ───────────────────────────────────────────────
/** 보는 곳(target)을 가운데 두고 그 둘레에 떠 있는 카메라. 자세는 사원수 하나다. */
export interface Camera {
  target: V3
  /** 카메라의 자세. 카메라 자리에서의 (오른쪽, 위, 뒤)를 세상의 방향으로 돌린다. */
  rot: Quat
  /** 보는 곳에서 눈까지의 거리. */
  dist: number
  /** 세로 시야각의 절반의 탄젠트. */
  tan: number
}
export const right = (c: Camera) => turn(c.rot, [1, 0, 0])
export const up = (c: Camera) => turn(c.rot, [0, 1, 0])
export const forward = (c: Camera) => turn(c.rot, [0, 0, -1])
export const eye = (c: Camera) => sub(c.target, mul(forward(c), c.dist))

/** 세상의 점을 화면으로 보내는 4×4 행렬 (열 우선). 깊이는 0(가까운 쪽)에서 1까지. */
export function matrix(c: Camera, aspect: number, near: number, far: number): number[] {
  const [r, u, f, e] = [right(c), up(c), forward(c), eye(c)]
  const [sx, sy, k] = [1 / (c.tan * aspect), 1 / c.tan, far / (far - near)]
  const rows = [
    [...mul(r, sx), -dot(r, e) * sx],
    [...mul(u, sy), -dot(u, e) * sy],
    [...mul(f, k), (-dot(f, e) - near) * k],
    [...f, -dot(f, e)],
  ]
  return [0, 1, 2, 3].flatMap((col) => rows.map((row) => row[col]!))
}
/** 세상의 점이 화면의 어디에 찍히나. [가로 -1..1, 세로 -1..1 (위가 +), 눈에서의 깊이] */
export function project(c: Camera, aspect: number, p: V3): V3 {
  const d = sub(p, eye(c))
  const z = dot(d, forward(c))
  return [dot(d, right(c)) / (z * c.tan * aspect), dot(d, up(c)) / (z * c.tan), z]
}

// ── 고르기: 화면의 점에서 눈길을 쏜다 ────────────────────
export interface Ray {
  from: V3
  dir: V3
}
/** 화면의 점 (가로 -1..1, 세로 -1..1) 을 지나는 눈길. project 를 거꾸로 한 것이다. */
export function ray(c: Camera, aspect: number, x: number, y: number): Ray {
  const dir = add(forward(c), add(mul(right(c), x * c.tan * aspect), mul(up(c), y * c.tan)))
  return { from: eye(c), dir: unit(dir) }
}
export type Thing = { kind: 'ball'; at: V3; r: number } | { kind: 'box'; at: V3; half: V3 }
/** 눈길이 물체에 닿는 거리. 닿지 않으면 Infinity. */
export function hit(ray: Ray, thing: Thing): number {
  const o = sub(ray.from, thing.at)
  if (thing.kind === 'ball') {
    const b = dot(o, ray.dir)
    const disc = b * b - dot(o, o) + thing.r * thing.r
    if (disc < 0) return Infinity
    const t = -b - Math.sqrt(disc)
    return t > 0 ? t : Infinity
  }
  // 상자: 세 쌍의 벽마다 들어가는 때와 나오는 때를 구해 겹치는 구간을 찾는다
  let [enter, leave] = [0, Infinity]
  for (let k = 0; k < 3; k++) {
    const [a, b] = [(-thing.half[k]! - o[k]!) / ray.dir[k]!, (thing.half[k]! - o[k]!) / ray.dir[k]!]
    enter = Math.max(enter, Math.min(a, b))
    leave = Math.min(leave, Math.max(a, b))
  }
  return enter <= leave ? enter : Infinity
}
/** 가장 먼저 닿는 물체의 번호와 거리. 아무것도 없으면 번호가 -1. */
export function pick(ray: Ray, things: readonly Thing[]): { index: number; t: number } {
  let best = { index: -1, t: Infinity }
  things.forEach((thing, index) => {
    const t = hit(ray, thing)
    if (t < best.t) best = { index, t }
  })
  return best
}

// ── 돌리기 1: 턴테이블 ───────────────────────────────────
/** 가로로 끌면 세로축 둘레로 돌고(yaw), 세로로 끌면 고개를 든다(pitch). 수평선이 기울지 않는다. */
export function turntable(yaw: number, pitch: number): Quat {
  const limit = Math.PI / 2 - 0.01 // 꼭대기를 넘으면 위아래가 뒤집히므로 그 앞에서 막는다
  return join(about([0, 1, 0], yaw), about([1, 0, 0], -Math.max(-limit, Math.min(limit, pitch))))
}

// ── 돌리기 2: 아크볼 (Shoemake 1992) ─────────────────────
/**
 * 화면의 점을 화면 앞에 놓인 반지름 1의 공 위로 올린다. 공 밖의 점은 sheet 에 따라
 * 공의 가장자리에 붙이거나(Shoemake), 공과 매끄럽게 이어지는 쌍곡면 위에 놓는다(Bell).
 */
export function onBall(x: number, y: number, sheet = false): V3 {
  const d2 = x * x + y * y
  if (sheet) return unit(d2 <= 0.5 ? [x, y, Math.sqrt(1 - d2)] : [x, y, 0.5 / Math.sqrt(d2)])
  if (d2 <= 1) return [x, y, Math.sqrt(1 - d2)]
  const d = Math.sqrt(d2)
  return [x / d, y / d, 0]
}
/** 공 위의 점 a 를 b 로 끌었을 때의 회전. 두 점 사이 각의 두 배를 돈다. */
export const drag = (a: V3, b: V3): Quat => [...cross(a, b), dot(a, b)] as Quat

// ── 옮기기와 다가가기 ────────────────────────────────────
/** 화면에서 (dx, dy) 픽셀만큼 끌었다. 깊이 depth 에 있는 것이 손가락을 따라오도록 카메라를 옆으로 옮긴다. */
export function pan(c: Camera, dx: number, dy: number, height: number, depth = c.dist): Camera {
  const perPixel = (2 * depth * c.tan) / height // 그 깊이에서 픽셀 하나의 크기
  return { ...c, target: add(c.target, add(mul(right(c), -dx * perPixel), mul(up(c), dy * perPixel))) }
}
/** 점 p 를 화면의 제자리에 붙들어 둔 채 k 배로 다가간다 (k 가 1보다 작으면 가까이). */
export function zoomAt(c: Camera, p: V3, k: number): Camera {
  const moved = add(p, mul(sub(eye(c), p), k)) // 눈을 p 쪽으로 당긴다
  const dist = c.dist * k
  return { ...c, dist, target: add(moved, mul(forward(c), dist)) }
}
/** 반지름 r 인 공이 화면에 꼭 맞게 들어오는 거리. 화면이 세로로 길면 가로 시야각으로 셈한다. */
export const fitDistance = (r: number, tan: number, aspect: number) => r / Math.sin(Math.atan(tan * Math.min(1, aspect)))
