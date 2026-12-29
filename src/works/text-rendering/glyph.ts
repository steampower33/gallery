// 글자의 윤곽에서 거리장을 만든다. 윤곽은 트루타입과 같은 2차 곡선이다.

export type P = [number, number]
/** 2차 곡선 하나. 곧은 선은 가운데 점을 한복판에 둔 곡선으로 적는다. */
export interface Curve {
  a: P
  b: P
  c: P
  color: number // 어느 채널에 적히는가 (비트 1, 2, 4)
}
/** 윤곽의 점. 셋째 값이 0 이면 곡선이 지나지 않고 당기기만 하는 점이다. */
export type Outline = [number, number, 0 | 1][]

const sub = (a: P, b: P): P => [a[0] - b[0], a[1] - b[1]]
const dot = (a: P, b: P) => a[0] * b[0] + a[1] * b[1]
const cross = (a: P, b: P) => a[0] * b[1] - a[1] * b[0]
const mid = (a: P, b: P): P => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
const unit = (a: P): P => {
  const l = Math.hypot(...a) || 1
  return [a[0] / l, a[1] / l]
}
export const at = ({ a, b, c }: Curve, t: number): P => [0, 1].map((k) => (1 - t) ** 2 * a[k]! + 2 * t * (1 - t) * b[k]! + t * t * c[k]!) as P
export const slope = ({ a, b, c }: Curve, t: number): P => unit([0, 1].map((k) => (1 - t) * (b[k]! - a[k]!) + t * (c[k]! - b[k]!)) as P)

/** 윤곽의 점들을 곡선으로 푼다. 당기는 점이 잇달아 나오면 그 한가운데를 지난다. */
export function trace(outline: Outline): Curve[] {
  const out: Curve[] = []
  const n = outline.length
  const p = (i: number): P => [outline[i % n]![0], outline[i % n]![1]]
  const on = (i: number) => outline[i % n]![2] === 1
  let from = p(0) // 첫 점은 지나는 점으로 적기로 한다
  for (let i = 1; i <= n; i++) {
    if (on(i)) {
      out.push({ a: from, b: mid(from, p(i)), c: p(i), color: 7 })
      from = p(i)
    } else {
      const to = on(i + 1) ? p(i + 1) : mid(p(i), p(i + 1))
      out.push({ a: from, b: p(i), c: to, color: 7 })
      from = to
      if (on(i + 1)) i++
    }
  }
  return out
}

/** 모서리에서 갈라지는 두 변이 서로 다른 채널 짝을 갖도록 색을 정한다. */
export function paint(contour: Curve[]): Curve[] {
  const n = contour.length
  const corner = contour.map((e, i) => dot(slope(contour[(i + n - 1) % n]!, 1), slope(e, 0)) < 0.95)
  const first = corner.indexOf(true)
  if (first < 0) return contour
  const runs = corner.filter(Boolean).length
  const pairs = [3, 6, 5] // 두 채널씩
  let run = -1
  for (let k = 0; k < n; k++) {
    const i = (first + k) % n
    if (corner[i]) run++
    // 마지막 토막이 첫 토막과 같은 색이 되면 바꾼다
    contour[i]!.color = pairs[run === runs - 1 && run % 3 === 0 ? 1 : run % 3]!
  }
  return contour
}

/** 곡선에서 p 에 가장 가까운 곳. 거리의 제곱을 미분하면 3차 방정식이라 근이 셋까지 나온다. */
function nearest(e: Curve, p: P): { t: number; d: number } {
  const A = sub(e.b, e.a)
  const B: P = [e.a[0] - 2 * e.b[0] + e.c[0], e.a[1] - 2 * e.b[1] + e.c[1]]
  const D = sub(e.a, p)
  const bb = dot(B, B)
  const ts = [0, 1]
  if (bb < 1e-9) ts.push(-dot(A, D) / (2 * dot(A, A)))
  else {
    const kx = dot(A, B) / bb
    const q1 = (2 * dot(A, A) + dot(D, B)) / 3 / bb
    const q2 = dot(D, A) / bb
    const u = q1 - kx * kx
    const v = kx * (2 * kx * kx - 3 * q1) + q2
    const h = v * v + 4 * u * u * u
    if (h >= 0) {
      const s = Math.sqrt(h)
      ts.push(Math.cbrt((s - v) / 2) + Math.cbrt((-s - v) / 2) - kx)
    } else {
      const z = Math.sqrt(-u)
      const w = Math.acos(Math.max(-1, Math.min(1, v / (u * z * 2)))) / 3
      for (const k of [0, 1, 2]) ts.push(2 * z * Math.cos(w + (k * 2 * Math.PI) / 3) - kx)
    }
  }
  let best = { t: 0, d: Infinity }
  for (const t of ts) {
    if (t < 0 || t > 1) continue
    const d = Math.hypot(...sub(at(e, t), p))
    if (d < best.d) best = { t, d }
  }
  return best
}

/** 오른쪽으로 광선을 쏘아 만나는 곳들. 윤곽이 올라가며 지나면 -1, 내려가며 지나면 +1. */
export function crossings(curves: readonly Curve[], p: P): { x: number; turn: number }[] {
  const out: { x: number; turn: number }[] = []
  for (const e of curves) {
    const [y0, y1, y2] = [e.a[1] - p[1], e.b[1] - p[1], e.c[1] - p[1]]
    const a = y0 - 2 * y1 + y2
    const b = y0 - y1
    // 세 점이 위에 있는지 아래에 있는지만으로 근의 쓸모가 정해진다. 끝점을 두 번 세는 일이 없다.
    const code = (0x2e74 >> ((y0 > 0 ? 2 : 0) + (y1 > 0 ? 4 : 0) + (y2 > 0 ? 8 : 0))) & 3
    const s = Math.sqrt(Math.max(0, b * b - a * y0))
    const flat = Math.abs(a) < 1e-9
    if (code & 1) out.push({ x: at(e, flat ? y0 / (2 * b) : (b - s) / a)[0], turn: 1 })
    if (code & 2) out.push({ x: at(e, flat ? y0 / (2 * b) : (b + s) / a)[0], turn: -1 })
  }
  return out.filter((h) => h.x > p[0])
}
export const inside = (curves: readonly Curve[], p: P) => crossings(curves, p).reduce((s, h) => s + h.turn, 0) !== 0

/** 부호 있는 거리. 안이 양수다. */
export function distance(curves: readonly Curve[], p: P): number {
  const d = Math.min(...curves.map((e) => nearest(e, p).d))
  return inside(curves, p) ? d : -d
}
/** 채널 셋의 거리. 채널마다 자기 색의 변만 보고, 변의 끝을 넘으면 곧게 늘인 선까지의 거리를 쓴다. */
export function threeDistances(curves: readonly Curve[], p: P): [number, number, number] {
  return [1, 2, 4].map((bit) => {
    let [best, lean, found, t] = [Infinity, Infinity, curves[0]!, 0]
    for (const e of curves) {
      if (!(e.color & bit)) continue
      const n = nearest(e, p)
      const off = Math.abs(dot(slope(e, n.t), unit(sub(at(e, n.t), p)))) // 0 이면 수직으로 마주 본다
      if (n.d < best - 1e-7 || (n.d < best + 1e-7 && off < lean)) [best, lean, found, t] = [n.d, off, e, n.t]
    }
    const way = slope(found, t)
    const side = cross(way, sub(at(found, t), p)) // 윤곽은 시계 방향이라 오른쪽이 안이다
    if ((t === 0 && dot(sub(p, found.a), way) < 0) || (t === 1 && dot(sub(p, found.c), way) > 0)) return side
    return side > 0 ? best : -best
  }) as [number, number, number]
}
export const median = (a: number, b: number, c: number) => Math.max(Math.min(a, b), Math.min(Math.max(a, b), c))
