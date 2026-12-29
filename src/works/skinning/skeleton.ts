// 뼈대: 뼈마다 부모와 처음 자리가 있고, 자세는 뼈마다의 회전이다.

export type Vec = [number, number, number]
export type Quat = [number, number, number, number] // x, y, z, w

export interface Bone {
  parent: number // 없으면 -1
  at: Vec // 처음 자세에서 관절의 자리
  tip: Vec // 뼈의 끝
  r0: number // 관절 쪽 살의 두께
  r1: number // 끝 쪽 살의 두께
}

// ---- 사원수 ----

export const axisAngle = (axis: Vec, angle: number): Quat => {
  const s = Math.sin(angle / 2)
  return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(angle / 2)]
}
export const mul = (a: Quat, b: Quat): Quat => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
]
export const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
export const dot = (a: readonly number[], b: readonly number[]) => a.reduce((s, v, i) => s + v * b[i]!, 0)
export const add = (a: Vec, b: Vec, k = 1): Vec => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
export const unit = (a: Vec): Vec => {
  const l = Math.hypot(...a) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}
export const rotate = (q: Quat, v: Vec): Vec => {
  const u: Vec = [q[0], q[1], q[2]]
  const t = cross(u, v).map((x) => x * 2) as Vec
  return add(add(v, t, q[3]), cross(u, t))
}
/** 두 회전의 사이. 짧은 쪽으로 돌도록 부호를 맞추고, 섞은 뒤 길이를 1 로 되돌린다. */
export function between(a: Quat, b: Quat, t: number): Quat {
  const s = dot(a, b) < 0 ? -1 : 1
  const q = a.map((v, i) => v * (1 - t) + b[i]! * s * t)
  const l = Math.hypot(...q)
  return q.map((v) => v / l) as Quat
}
/** 방향 a 를 방향 b 로 돌리는 회전. */
export function fromTo(a: Vec, b: Vec): Quat {
  const c = cross(a, b)
  const q: Quat = [c[0], c[1], c[2], 1 + dot(a, b)]
  const l = Math.hypot(...q) || 1
  return q.map((v) => v / l) as Quat
}

// ---- 자세 ----

export interface Pose {
  root: Vec // 몸 전체의 이동
  turns: Quat[] // 뼈마다 부모에 대한 회전
}
export interface Placed {
  turn: Quat // 처음 자세에서 지금 자세로 가는 회전
  joint: Vec // 관절의 지금 자리
}

/** 부모부터 차례로 내려가며 지금의 자리와 방향을 구한다. fixed 가 있으면 그 뼈의 방향을 그것으로 바꾼다. */
export function place(bones: readonly Bone[], pose: Pose, fixed?: Map<number, Quat>): Placed[] {
  const out: Placed[] = []
  bones.forEach((b, i) => {
    if (b.parent < 0) {
      out.push({ turn: pose.turns[i]!, joint: add(b.at, pose.root) })
      return
    }
    const p = out[b.parent]!
    const offset = add(b.at, bones[b.parent]!.at, -1) // 부모의 관절에서 본 내 관절
    out.push({ turn: fixed?.get(i) ?? mul(p.turn, pose.turns[i]!), joint: add(p.joint, rotate(p.turn, offset)) })
  })
  return out
}

/** 두 뼈로 목표에 닿기. 세 변의 길이를 아는 삼각형이므로 팔꿈치의 자리가 정해진다. */
export function reach(shoulder: Vec, upper: number, lower: number, target: Vec, pole: Vec): { elbow: Vec; hand: Vec } {
  const to = add(target, shoulder, -1)
  const d = Math.max(0.05, Math.min(upper + lower - 0.001, Math.hypot(...to)))
  const forward = unit(to)
  const c = (upper * upper + d * d - lower * lower) / (2 * upper * d) // 코사인 법칙
  const s = Math.sqrt(Math.max(0, 1 - c * c))
  const side = unit(add(pole, forward, -dot(pole, forward))) // 팔꿈치가 불거지는 쪽
  return { elbow: add(add(shoulder, forward, upper * c), side, upper * s), hand: add(shoulder, forward, d) }
}

// ---- 살: 뼈마다 두께가 있는 막대를 두고 매끄럽게 이어 붙인다 ----

export function rod(b: Bone, x: number, y: number, z: number): number {
  const [ax, ay, az] = b.at
  const dx = b.tip[0] - ax
  const dy = b.tip[1] - ay
  const dz = b.tip[2] - az
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy + (z - az) * dz) / (dx * dx + dy * dy + dz * dz)))
  return Math.hypot(x - ax - dx * t, y - ay - dy * t, z - az - dz * t) - (b.r0 + (b.r1 - b.r0) * t)
}
export function flesh(bones: readonly Bone[], x: number, y: number, z: number, k = 0.035): number {
  let d = 9
  for (const b of bones) {
    const e = rod(b, x, y, z)
    const h = Math.max(0, k - Math.abs(d - e)) / k
    d = Math.min(d, e) - (h * h * k) / 4
  }
  return d
}

/** 꼭짓점이 뼈를 얼마나 따라가는가. 살이 가까운 뼈일수록 크고, band 보다 멀면 0. 큰 것 넷만 남겨 합을 1 로 맞춘다. */
export function weigh(bones: readonly Bone[], x: number, y: number, z: number, band: number): [number, number][] {
  const d = bones.map((b, i) => [i, rod(b, x, y, z)] as [number, number]).sort((a, b) => a[1] - b[1])
  const near = d[0]![1]
  const list = d.slice(0, 4).map(([i, e]) => [i, Math.max(0, 1 - (e - near) / Math.max(band, 1e-5)) ** 2] as [number, number])
  const sum = list.reduce((s, [, w]) => s + w, 0)
  return list.map(([i, w]) => [i, w / sum])
}

// ---- 두 가지 모델 ----

export const ARM: readonly Bone[] = [
  { parent: -1, at: [-0.78, 0, 0], tip: [0, 0, 0], r0: 0.2, r1: 0.18 },
  { parent: 0, at: [0, 0, 0], tip: [0.78, 0, 0], r0: 0.18, r1: 0.15 },
]

const limb = (s: number): Bone[] => [
  { parent: 1, at: [0.2 * s, 0.43, 0], tip: [0.416 * s, 0.268, 0], r0: 0.066, r1: 0.052 },
  { parent: -9, at: [0.416 * s, 0.268, 0], tip: [0.624 * s, 0.112, 0], r0: 0.052, r1: 0.052 },
  { parent: 0, at: [0.1 * s, -0.02, 0], tip: [0.115 * s, -0.46, 0], r0: 0.096, r1: 0.064 },
  { parent: -9, at: [0.115 * s, -0.46, 0], tip: [0.12 * s, -0.86, 0], r0: 0.064, r1: 0.044 },
  { parent: -9, at: [0.12 * s, -0.87, 0], tip: [0.13 * s, -0.905, 0.13], r0: 0.05, r1: 0.046 },
]
/** 0 골반, 1 등, 2 머리, 3~7 왼쪽 (위팔, 아래팔, 허벅지, 정강이, 발), 8~12 오른쪽 */
export const BODY: readonly Bone[] = [
  { parent: -1, at: [0, 0.02, 0], tip: [0, 0.12, 0], r0: 0.145, r1: 0.14 },
  { parent: 0, at: [0, 0.14, 0], tip: [0, 0.42, 0], r0: 0.135, r1: 0.15 },
  { parent: 1, at: [0, 0.57, 0], tip: [0, 0.77, 0.02], r0: 0.07, r1: 0.14 },
  ...[1, -1].flatMap((s, side) => limb(s).map((b, i) => (b.parent === -9 ? { ...b, parent: 3 + side * 5 + i - 1 } : b))),
]

const X: Vec = [1, 0, 0]
const Y: Vec = [0, 1, 0]
const Z: Vec = [0, 0, 1]

/** 걷기와 뛰기. phase 가 2π 늘면 한 바퀴다. */
export function stride(phase: number, run: boolean): Pose {
  const turns: Quat[] = BODY.map(() => [0, 0, 0, 1])
  const swing = run ? 0.85 : 0.48
  turns[0] = axisAngle(Y, Math.sin(phase) * (run ? 0.16 : 0.1))
  turns[1] = mul(axisAngle(X, run ? 0.26 : 0.03), axisAngle(Y, -Math.sin(phase) * (run ? 0.34 : 0.18)))
  turns[2] = mul(axisAngle(Y, Math.sin(phase) * (run ? 0.18 : 0.08)), axisAngle(X, run ? -0.18 : 0))
  ;[1, -1].forEach((s, side) => {
    const o = 3 + side * 5
    const p = phase + (side === 0 ? 0 : Math.PI)
    const thigh = -swing * Math.sin(p) - (run ? 0.22 : 0.02)
    const knee = (run ? 0.35 : 0.1) + (run ? 1.35 : 0.85) * Math.max(0, Math.cos(p)) ** 1.4
    turns[o + 2] = axisAngle(X, thigh)
    turns[o + 3] = axisAngle(X, knee)
    turns[o + 4] = axisAngle(X, -(thigh + knee) * 0.55)
    const drop = axisAngle(Z, -0.78 * s) // 벌린 팔을 옆구리로 내린다
    turns[o] = mul(axisAngle(X, swing * 0.9 * Math.sin(p) + (run ? 0.15 : 0)), drop)
    const back: Quat = [-drop[0], -drop[1], -drop[2], drop[3]]
    turns[o + 1] = axisAngle(rotate(back, X), -(run ? 1.45 : 0.3) - 0.2 * Math.max(0, -Math.sin(p)))
  })
  const bob = run ? 0.05 * Math.cos(2 * phase + 0.4) - 0.02 : 0.018 * Math.cos(2 * phase) - 0.022
  return { root: [0, bob, 0], turns }
}

/** 두 자세를 뼈마다 섞는다. */
export const mix = (a: Pose, b: Pose, t: number): Pose => ({
  root: a.root.map((v, i) => v * (1 - t) + b.root[i]! * t) as Vec,
  turns: a.turns.map((q, i) => between(q, b.turns[i]!, t)),
})
