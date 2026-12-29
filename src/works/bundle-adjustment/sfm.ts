// 사진 여러 장에서 카메라의 자리와 물체의 점을 한꺼번에 되찾기.
// 초점거리는 안다고 치고, 사진 좌표는 (픽셀 − 한가운데) ÷ f 로 바꿔 둔 것을 쓴다.

import { turn, type M3, type V2, type V3 } from '../camera-model/camera'
import { solve } from '../least-squares/fit'

/** 세상의 점 X 는 카메라에서 R X + t 로 보인다 */
export interface Cam { R: M3; t: V3 }
/** cam 번 사진에 point 번 점이 찍힌 자리 */
export interface Seen { cam: number; point: number; at: V2 }

const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const scale = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s]
export const apply = (R: M3, [x, y, z]: V3): V3 => [R[0] * x + R[1] * y + R[2] * z, R[3] * x + R[4] * y + R[5] * z, R[6] * x + R[7] * y + R[8] * z]
export const times = (A: M3, B: M3): M3 => [0, 1, 2].flatMap((i) => [0, 1, 2].map((j) => A[i * 3]! * B[j]! + A[i * 3 + 1]! * B[j + 3]! + A[i * 3 + 2]! * B[j + 6]!)) as unknown as M3
export const flip = (R: M3): M3 => [R[0], R[3], R[6], R[1], R[4], R[7], R[2], R[5], R[8]]
export const seenFrom = (c: Cam, X: V3): V3 => {
  const p = apply(c.R, X)
  return [p[0] + c.t[0], p[1] + c.t[1], p[2] + c.t[2]]
}
/** 카메라가 서 있는 자리 */
export const centre = (c: Cam): V3 => scale(apply(flip(c.R), c.t), -1)

/** 두 사진의 관계를 담은 행렬 E: 짝마다 q · E p = 0. 여덟 쌍이 넘으면 가장 덜 어긋나는 것을 고른다. */
export function essential(pairs: readonly (readonly [V2, V2])[]): M3 {
  const N = Array.from({ length: 9 }, () => new Array<number>(9).fill(0))
  // 숫자의 크기를 비슷하게 맞춰야 흔들림에 덜 휘둘린다 (하틀리)
  const k = 1 / Math.max(1e-6, pairs.reduce((a, [p, q]) => a + Math.hypot(...p) + Math.hypot(...q), 0) / pairs.length / 2 / Math.SQRT2)
  for (const pair of pairs) {
    const [p, q] = pair.map((v) => [v[0] * k, v[1] * k]) as unknown as [V2, V2]
    const a = [q[0] * p[0], q[0] * p[1], q[0], q[1] * p[0], q[1] * p[1], q[1], p[0], p[1], 1]
    for (let i = 0; i < 9; i++) for (let j = 0; j < 9; j++) N[i]![j]! += a[i]! * a[j]!
  }
  // N v 가 가장 작아지는 v: 거꾸로 곱하기를 되풀이하면 그쪽만 살아남는다
  for (let i = 0; i < 9; i++) N[i]![i]! += 1e-10 * pairs.length
  let v = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((k) => Math.sin(k * 1.7))
  for (let i = 0; i < 30; i++) {
    v = solve(N, v)
    const l = Math.hypot(...v)
    v = v.map((c) => c / l)
  }
  return v.map((c, i) => c * (i < 6 ? k : 1) * (i % 3 < 2 ? k : 1)) as unknown as M3
}

/** 거의 돌리기인 행렬을 가장 가까운 진짜 돌리기로 */
function square(R: M3): M3 {
  let m = R
  for (let i = 0; i < 12; i++) {
    const [p, q, r]: [V3, V3, V3] = [[m[0], m[1], m[2]], [m[3], m[4], m[5]], [m[6], m[7], m[8]]]
    const det = dot(p, cross(q, r))
    const back = [...cross(q, r), ...cross(r, p), ...cross(p, q)]
    m = m.map((v, j) => (v + back[j]! / det) / 2) as unknown as M3
  }
  return m
}

/** E 에서 나오는 네 가지 답. 옮긴 쪽은 방향만 알 수 있어서 길이를 1 로 둔다. */
export function fourAnswers(E: M3): Cam[] {
  const col = [0, 1, 2].map((i): V3 => [E[i]!, E[i + 3]!, E[i + 6]!]) as [V3, V3, V3]
  // 옮긴 방향은 세 열 모두와 직각이다
  const normals = [cross(col[0], col[1]), cross(col[1], col[2]), cross(col[2], col[0])]
  const n = normals.reduce((a, b) => (dot(b, b) > dot(a, a) ? b : a))
  const t = scale(n, 1 / Math.hypot(...n))
  // E 의 크기를 맞춘 뒤 R = 여인수 − [t]E (혼의 식)
  const s = Math.SQRT2 / Math.hypot(...E)
  const e = E.map((v) => v * s) as unknown as M3
  const c = [0, 1, 2].map((i): V3 => [e[i]!, e[i + 3]!, e[i + 6]!]) as [V3, V3, V3]
  const co = [cross(c[1], c[2]), cross(c[2], c[0]), cross(c[0], c[1])]
  const make = (b: V3): M3 => {
    const m = c.map((v) => cross(b, v))
    return square([0, 1, 2].flatMap((i) => [0, 1, 2].map((j) => co[j]![i]! - m[j]![i]!)) as unknown as M3)
  }
  const [A, B] = [make(t), make(scale(t, -1))]
  return [{ R: A, t }, { R: B, t: scale(t, -1) }, { R: A, t: scale(t, -1) }, { R: B, t }]
}

/** 여러 카메라에서 뻗은 반직선들과 가장 가까운 점 */
export function meet(views: readonly { cam: Cam; at: V2 }[]): V3 {
  const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]
  const b = [0, 0, 0]
  for (const { cam, at } of views) {
    const o = centre(cam)
    const g = apply(flip(cam.R), [at[0], at[1], 1])
    const d = scale(g, 1 / Math.hypot(...g))
    const od = dot(o, d)
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) A[i]![j]! += (i === j ? 1 : 0) - d[i]! * d[j]!
      b[i]! += o[i]! - d[i]! * od
    }
  }
  return solve(A, b) as unknown as V3
}

/** 다시 찍은 자리와 찍힌 자리의 차이 */
export function miss(c: Cam, X: V3, at: V2): V2 {
  const p = seenFrom(c, X)
  return [p[0] / p[2] - at[0], p[1] / p[2] - at[1]]
}
export const rms = (cams: readonly Cam[], points: readonly V3[], seen: readonly Seen[]): number =>
  Math.sqrt(seen.reduce((a, s) => a + miss(cams[s.cam]!, points[s.point]!, s.at).reduce((q, v) => q + v * v, 0), 0) / Math.max(1, seen.length))

/** 번들 조정 한 걸음. 카메라와 점을 함께 고친다. fixed 번까지의 카메라는 그대로 둔다. */
export function adjust(cams: readonly Cam[], points: readonly V3[], seen: readonly Seen[], damp: number, fixed = 0, still = false): { cams: Cam[]; points: V3[] } {
  const n = (cams.length - fixed) * 6
  const H = Array.from({ length: n }, () => new Array<number>(n).fill(0)) // 카메라끼리
  const g = new Array<number>(n).fill(0)
  const V = points.map(() => [0, 0, 0, 0, 0, 0, 0, 0, 0]) // 점은 저마다 3 × 3 하나
  const h = points.map((): number[] => [0, 0, 0])
  const W: { c: number; m: number[] }[][] = points.map(() => []) // 카메라와 점 사이 6 × 3
  for (const s of seen) {
    const cam = cams[s.cam]!
    const r = apply(cam.R, points[s.point]!)
    const [x, y, z] = [r[0] + cam.t[0], r[1] + cam.t[1], r[2] + cam.t[2]]
    const e = [x / z - s.at[0], y / z - s.at[1]]
    const c = (s.cam - fixed) * 6
    const m = new Array<number>(18).fill(0)
    for (let k = 0; k < 2; k++) {
      const d: V3 = k ? [0, 1 / z, -y / z / z] : [1 / z, 0, -x / z / z]
      const jc = [...cross(r, d), ...d] // 조금 돌릴 때, 조금 옮길 때
      const jp = apply(flip(cam.R), d) // 점을 조금 옮길 때
      for (let i = 0; i < 3; i++) {
        h[s.point]![i]! += jp[i]! * e[k]!
        for (let j = 0; j < 3; j++) V[s.point]![i * 3 + j]! += jp[i]! * jp[j]!
      }
      if (c < 0) continue
      for (let i = 0; i < 6; i++) {
        g[c + i]! += jc[i]! * e[k]!
        for (let j = 0; j < 6; j++) H[c + i]![c + j]! += jc[i]! * jc[j]!
        for (let j = 0; j < 3; j++) m[i * 3 + j]! += jc[i]! * jp[j]!
      }
    }
    if (c >= 0) W[s.point]!.push({ c, m })
  }
  for (let i = 0; i < n; i++) H[i]![i]! *= 1 + damp
  // 점끼리는 서로 상관이 없다. 점마다 3 × 3 만 뒤집어서 카메라 쪽 식에 미리 녹여 넣는다
  const inv = V.map((v) => {
    const a = v.map((q, i) => (i % 4 === 0 ? q * (1 + damp) + 1e-12 : q)) as unknown as M3
    const [p, q, r]: [V3, V3, V3] = [[a[0], a[1], a[2]], [a[3], a[4], a[5]], [a[6], a[7], a[8]]]
    const det = dot(p, cross(q, r))
    const [u, w, k] = [cross(q, r), cross(r, p), cross(p, q)]
    return [u[0], w[0], k[0], u[1], w[1], k[1], u[2], w[2], k[2]].map((x) => x / det) as unknown as M3
  })
  if (!still) W.forEach((list, p) => {
    const Yh = apply(inv[p]!, h[p] as unknown as V3)
    for (const a of list) {
      const Y = Array.from({ length: 6 }, (_, i) => apply(inv[p]!, [a.m[i * 3]!, a.m[i * 3 + 1]!, a.m[i * 3 + 2]!]))
      for (let i = 0; i < 6; i++) {
        g[a.c + i]! -= a.m[i * 3]! * Yh[0] + a.m[i * 3 + 1]! * Yh[1] + a.m[i * 3 + 2]! * Yh[2]
        for (const b of list) for (let j = 0; j < 6; j++) H[a.c + i]![b.c + j]! -= Y[i]![0] * b.m[j * 3]! + Y[i]![1] * b.m[j * 3 + 1]! + Y[i]![2] * b.m[j * 3 + 2]!
      }
    }
  })
  const step = n ? solve(H, g.map((v) => -v)) : []
  const moved = cams.map((c, k): Cam => {
    const i = (k - fixed) * 6
    if (i < 0) return c
    const D = turn([step[i]!, step[i + 1]!, step[i + 2]!])
    return { R: times(D, c.R), t: [c.t[0] + step[i + 3]!, c.t[1] + step[i + 4]!, c.t[2] + step[i + 5]!] }
  })
  if (still) return { cams: moved, points: [...points] }
  return {
    cams: moved,
    points: points.map((X, p) => {
      const b = [...h[p]!]
      for (const { c, m } of W[p]!) for (let j = 0; j < 3; j++) for (let i = 0; i < 6; i++) b[j]! += m[i * 3 + j]! * step[c + i]!
      const d = apply(inv[p]!, b as unknown as V3)
      return [X[0] - d[0], X[1] - d[1], X[2] - d[2]]
    }),
  }
}

/** 나빠지면 걸음을 줄이며 되풀이한다 (레벤버그-마쿼트). 걸음마다의 모습을 모두 돌려준다. */
export function bundle(cams: readonly Cam[], points: readonly V3[], seen: readonly Seen[], rounds: number, fixed = 1, still = false): { cams: Cam[]; points: V3[]; error: number }[] {
  const log = [{ cams: [...cams], points: [...points], error: rms(cams, points, seen) }]
  let damp = 1e-3
  for (let k = 0; k < rounds; k++) {
    const now = log[log.length - 1]!
    let next = now
    for (let tries = 0; tries < 8; tries++) {
      const a = adjust(now.cams, now.points, seen, damp, fixed, still)
      const error = rms(a.cams, a.points, seen)
      if (error < now.error) {
        next = { ...a, error }
        damp = Math.max(1e-9, damp / 8)
        break
      }
      damp *= 8
    }
    log.push(next)
  }
  return log
}
