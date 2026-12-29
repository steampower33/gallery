// 세상의 점이 사진의 어디에 찍히는지 정하는 식과, 사진만 보고 그 식의 숫자를 알아내는 보정.

import { normal, solve } from '../least-squares/fit'

export type V2 = readonly [number, number]
export type V3 = readonly [number, number, number]
export type M3 = readonly [number, number, number, number, number, number, number, number, number]
/** 카메라 안의 숫자. f 는 초점거리(픽셀), (cx, cy) 는 렌즈의 한가운데가 닿는 픽셀, k1 k2 는 렌즈가 휜 정도다. */
export interface Lens { f: number; cx: number; cy: number; k1: number; k2: number }
/** 카메라 밖의 숫자: 돌린 만큼(축 × 각)과 옮긴 만큼 */
export type Pose = readonly [number, number, number, number, number, number]

/** 축과 각으로 돌리기 (로드리게스) */
export function turn([x, y, z]: V3): M3 {
  const a = Math.hypot(x, y, z)
  if (a < 1e-9) return [1, -z, y, z, 1, -x, -y, x, 1]
  const [u, v, w, c, s] = [x / a, y / a, z / a, Math.cos(a), Math.sin(a)]
  const k = 1 - c
  return [c + u * u * k, u * v * k - w * s, u * w * k + v * s, v * u * k + w * s, c + v * v * k, v * w * k - u * s, w * u * k - v * s, w * v * k + u * s, c + w * w * k]
}

/** 렌즈의 휨: 한가운데에서 먼 점일수록 안이나 밖으로 밀린다. */
export function bend([x, y]: V2, { k1, k2 }: Lens): V2 {
  const r2 = x * x + y * y
  const s = 1 + k1 * r2 + k2 * r2 * r2
  return [x * s, y * s]
}
/** 휨을 되돌리기. 바로 푸는 식이 없어서 조금씩 고쳐 간다. */
export function unbend(p: V2, lens: Lens, rounds = 12): V2 {
  let q = p
  for (let i = 0; i < rounds; i++) {
    const b = bend(q, lens)
    q = [q[0] + p[0] - b[0], q[1] + p[1] - b[1]]
  }
  return q
}

/** 세상의 점 → 카메라에서 본 자리 → 깊이로 나누기 → 렌즈의 휨 → 픽셀 */
export function project([X, Y, Z]: V3, R: M3, t: V3, lens: Lens): V2 {
  const x = R[0] * X + R[1] * Y + R[2] * Z + t[0]
  const y = R[3] * X + R[4] * Y + R[5] * Z + t[1]
  const z = R[6] * X + R[7] * Y + R[8] * Z + t[2]
  const [u, v] = bend([x / z, y / z], lens)
  return [lens.f * u + lens.cx, lens.f * v + lens.cy]
}

/** 평면에서 평면으로 가는 변환. 점 넷이면 정해지고, 더 많으면 가장 덜 어긋나는 것을 고른다. */
export function homography(from: readonly V2[], to: readonly V2[]): M3 {
  const A: number[][] = []
  const b: number[] = []
  from.forEach(([x, y], i) => {
    const [u, v] = to[i]!
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y], [0, 0, 0, x, y, 1, -v * x, -v * y])
    b.push(u, v)
  })
  return [...(from.length === 4 ? solve(A, b) : normal(A, b)), 1] as unknown as M3
}
export const warp = (H: M3, [x, y]: V2): V2 => {
  const w = H[6] * x + H[7] * y + H[8]
  return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w]
}

/** 첫 어림 (Zhang 의 방법): 바둑판을 찍은 사진마다 평면 변환을 구한다. 바둑판의 두 축이 직각이고 길이가 같다는 것에서 카메라 안의 숫자가 나온다. */
export function firstGuess(board: readonly V2[], shots: readonly (readonly V2[])[], w: number, h: number): { lens: Lens; poses: Pose[] } {
  // 숫자의 크기를 비슷하게 맞춰 두고 푼다
  const small = (p: V2): V2 => [(p[0] - w / 2) / w, (p[1] - h / 2) / w]
  const Hs = shots.map((s) => homography(board, s.map(small)))
  const A: number[][] = []
  const y: number[] = []
  for (const H of Hs) {
    const [a, b] = [[H[0], H[3], H[6]], [H[1], H[4], H[7]]] as [number[], number[]]
    const pair = (p: number[], q: number[]) => [p[0]! * q[0]! + p[1]! * q[1]!, p[0]! * q[2]! + p[2]! * q[0]!, p[1]! * q[2]! + p[2]! * q[1]!, p[2]! * q[2]!]
    const [ab, aa, bb] = [pair(a, b), pair(a, a), pair(b, b)]
    A.push(ab.slice(1), aa.slice(1).map((v, i) => v - bb[i + 1]!))
    y.push(-ab[0]!, bb[0]! - aa[0]!)
  }
  const [p, q, s] = normal(A, y) as [number, number, number]
  const f = Math.sqrt(Math.max(0.04, s - p * p - q * q))
  const poses = Hs.map((H): Pose => {
    const col = (i: number): V3 => [(H[i]! + p * H[i + 6]!) / f, (H[i + 3]! + q * H[i + 6]!) / f, H[i + 6]!]
    const k = 1 / Math.hypot(...col(0))
    const unit = (v: V3): V3 => v.map((c) => c / Math.hypot(...v)) as unknown as V3
    const a = unit(col(0))
    const b0 = col(1)
    const d = a[0] * b0[0] + a[1] * b0[1] + a[2] * b0[2]
    const b = unit([b0[0] - a[0] * d, b0[1] - a[1] * d, b0[2] - a[2] * d])
    const c: V3 = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
    // 돌리기 행렬에서 축과 각으로
    const angle = Math.acos(Math.max(-1, Math.min(1, (a[0] + b[1] + c[2] - 1) / 2)))
    const m = angle < 1e-6 ? 0.5 : angle / (2 * Math.sin(angle))
    return [(b[2] - c[1]) * m, (c[0] - a[2]) * m, (a[1] - b[0]) * m, ...(col(2).map((v) => v * k) as unknown as V3)]
  })
  return { lens: { f: f * w, cx: w / 2 - p * w, cy: h / 2 - q * w, k1: 0, k2: 0 }, poses }
}

/** 다시 찍어 보기: 지금의 숫자로 찍힐 자리와 진짜 찍힌 자리의 거리 */
export function misses(board: readonly V2[], shots: readonly (readonly V2[])[], lens: Lens, poses: readonly Pose[]): number[] {
  return shots.flatMap((s, i) => {
    const p = poses[i]!
    const R = turn([p[0], p[1], p[2]])
    return board.flatMap((b, j) => {
      const [u, v] = project([b[0], b[1], 0], R, [p[3], p[4], p[5]], lens)
      return [u - s[j]![0], v - s[j]![1]]
    })
  })
}
export const rms = (r: readonly number[]): number => Math.sqrt((2 * r.reduce((a, v) => a + v * v, 0)) / r.length)

/** 다듬기: 모든 숫자를 함께 조금씩 고쳐서 어긋남을 줄인다 (레벤버그-마쿼트). */
export function refine(board: readonly V2[], shots: readonly (readonly V2[])[], lens: Lens, poses: readonly Pose[], rounds = 12): { lens: Lens; poses: Pose[] } {
  const pack = [lens.f / 100, lens.cx / 100, lens.cy / 100, lens.k1, lens.k2]
  let x = [...pack, ...poses.flat()]
  const open = (v: readonly number[]) => ({
    lens: { f: v[0]! * 100, cx: v[1]! * 100, cy: v[2]! * 100, k1: v[3]!, k2: v[4]! },
    poses: poses.map((_, i) => v.slice(5 + i * 6, 11 + i * 6) as unknown as Pose),
  })
  const score = (v: readonly number[]) => {
    const o = open(v)
    return misses(board, shots, o.lens, o.poses)
  }
  let r = score(x)
  let damp = 1e-3
  for (let k = 0; k < rounds; k++) {
    // 숫자 하나씩 살짝 바꿔 보고 어긋남이 얼마나 변하는지 잰다
    const J: number[][] = r.map(() => new Array<number>(x.length))
    x.forEach((v, j) => {
      const e = 1e-6
      const moved = score(x.map((q, i) => (i === j ? v + e : q)))
      for (let i = 0; i < r.length; i++) J[i]![j] = (moved[i]! - r[i]!) / e
    })
    const step = normal(J, r.map((v) => -v), damp)
    const next = x.map((v, i) => v + step[i]!)
    const s = score(next)
    if (rms(s) < rms(r)) [x, r, damp] = [next, s, damp / 5]
    else damp *= 8
  }
  return open(x)
}
