// 어긋남의 제곱을 모두 더해 가장 작게 만든다. 곧은 식은 한 번에, 굽은 식은 조금씩 고쳐 가며 푼다.

/** 가우스 소거. A 는 정사각이고 b 를 함께 고친다. */
export function solve(A: number[][], b: number[]): number[] {
  const n = b.length
  const M = A.map((row, i) => [...row, b[i]!])
  for (let c = 0; c < n; c++) {
    let best = c
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r]![c]!) > Math.abs(M[best]![c]!)) best = r
    ;[M[c], M[best]] = [M[best]!, M[c]!]
    for (let r = c + 1; r < n; r++) {
      const k = M[r]![c]! / M[c]![c]!
      for (let j = c; j <= n; j++) M[r]![j]! -= k * M[c]![j]!
    }
  }
  const x = new Array<number>(n).fill(0)
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r]![n]!
    for (let j = r + 1; j < n; j++) s -= M[r]![j]! * x[j]!
    x[r] = s / M[r]![r]!
  }
  return x
}

/** 정규방정식: AᵀA x = Aᵀy. weight 는 점마다의 무게, ridge 는 x 가 커지는 데 매기는 벌이다. */
export function normal(A: number[][], y: number[], ridge = 0, weight?: number[]): number[] {
  const n = A[0]!.length
  const AtA = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => A.reduce((s, row, k) => s + (weight?.[k] ?? 1) * row[i]! * row[j]!, i === j ? ridge : 0)))
  const Aty = Array.from({ length: n }, (_, i) => A.reduce((s, row, k) => s + (weight?.[k] ?? 1) * row[i]! * y[k]!, 0))
  return solve(AtA, Aty)
}

/** 같은 문제를 QR 로: 기둥들을 서로 직각으로 고쳐 가며 푼다. AᵀA 를 만들지 않아서 자릿수를 덜 잃는다. */
export function qr(A: number[][], y: number[]): number[] {
  const n = A[0]!.length
  const Q = Array.from({ length: n }, (_, j) => A.map((row) => row[j]!))
  const R = Array.from({ length: n }, () => new Array<number>(n).fill(0))
  const dot = (a: number[], b: number[]) => a.reduce((s, v, i) => s + v * b[i]!, 0)
  const rest = [...y]
  const right: number[] = []
  for (let j = 0; j < n; j++) {
    const length = Math.sqrt(dot(Q[j]!, Q[j]!))
    R[j]![j] = length
    Q[j] = Q[j]!.map((v) => v / length)
    for (let k = j + 1; k < n; k++) {
      const s = dot(Q[j]!, Q[k]!)
      R[j]![k] = s
      Q[k] = Q[k]!.map((v, i) => v - s * Q[j]![i]!)
    }
    const s = dot(Q[j]!, rest)
    right.push(s)
    for (let i = 0; i < rest.length; i++) rest[i]! -= s * Q[j]![i]!
  }
  return solve(R, right)
}

/** 튀는 점에 끌려가지 않기: 멀리 벗어난 점의 무게를 줄여 가며 되풀이해 푼다 (후버). */
export function robust(A: number[][], y: number[], limit: number, rounds = 30): { x: number[]; weight: number[] } {
  let weight = y.map(() => 1)
  let x = normal(A, y)
  for (let i = 0; i < rounds; i++) {
    weight = A.map((row, k) => limit / Math.max(limit, Math.abs(row.reduce((s, v, j) => s + v * x[j]!, 0) - y[k]!)))
    x = normal(A, y, 0, weight)
  }
  return { x, weight }
}

export type Point = readonly [number, number]
/** 세 곳까지의 거리로 내 자리를 찾는 문제: 어긋난 만큼 r 과, 자리를 옮길 때 r 이 변하는 만큼 J */
export function ranges(at: Point, posts: readonly Point[], heard: readonly number[]): { r: number[]; J: number[][] } {
  const far = posts.map((p) => Math.max(1e-9, Math.hypot(at[0] - p[0], at[1] - p[1])))
  return { r: far.map((v, i) => v - heard[i]!), J: posts.map((p, i) => [(at[0] - p[0]) / far[i]!, (at[1] - p[1]) / far[i]!]) }
}
export const cost = (at: Point, posts: readonly Point[], heard: readonly number[]): number => ranges(at, posts, heard).r.reduce((s, v) => s + v * v, 0) / 2

/** 경사하강: 가장 가파른 쪽으로 정해진 만큼 간다. */
export function descend(at: Point, posts: readonly Point[], heard: readonly number[], rate: number): Point {
  const { r, J } = ranges(at, posts, heard)
  return [at[0] - rate * r.reduce((s, v, i) => s + v * J[i]![0]!, 0), at[1] - rate * r.reduce((s, v, i) => s + v * J[i]![1]!, 0)]
}
/** 가우스-뉴턴: 어긋남을 곧은 식으로 어림하고 최소제곱으로 단번에 푼다. damp > 0 이면 레벤버그-마쿼트. */
export function gauss(at: Point, posts: readonly Point[], heard: readonly number[], damp = 0): Point {
  const { r, J } = ranges(at, posts, heard)
  const [dx, dy] = normal(J, r.map((v) => -v), damp)
  return [at[0] + dx!, at[1] + dy!]
}
/** 레벤버그-마쿼트: 나아졌으면 과감하게, 나빠졌으면 되돌아와 조심스럽게. */
export function careful(at: Point, posts: readonly Point[], heard: readonly number[], damp: number): { at: Point; damp: number } {
  const next = gauss(at, posts, heard, damp)
  return cost(next, posts, heard) < cost(at, posts, heard) ? { at: next, damp: damp / 5 } : { at, damp: damp * 5 }
}

/** 짝을 아는 두 점 무리를 겹치는 돌리기와 옮기기. 평면에서는 각도 하나라 한 번에 나온다. */
export function align(a: readonly Point[], b: readonly Point[]): { angle: number; from: Point; to: Point } {
  const mean = (l: readonly Point[]): Point => [l.reduce((s, p) => s + p[0], 0) / l.length, l.reduce((s, p) => s + p[1], 0) / l.length]
  const [from, to] = [mean(a), mean(b)]
  let [dot, cross] = [0, 0]
  a.forEach((p, i) => {
    const [x, y, u, v] = [p[0] - from[0], p[1] - from[1], b[i]![0] - to[0], b[i]![1] - to[1]]
    dot += x * u + y * v
    cross += x * v - y * u
  })
  return { angle: Math.atan2(cross, dot), from, to }
}
export const place = (p: Point, m: { angle: number; from: Point; to: Point }): Point => {
  const [c, s, x, y] = [Math.cos(m.angle), Math.sin(m.angle), p[0] - m.from[0], p[1] - m.from[1]]
  return [m.to[0] + c * x - s * y, m.to[1] + s * x + c * y]
}
/** 짝을 모르면 가장 가까운 점을 짝으로 치고, 겹치고, 다시 짝을 찾는다 (ICP). */
export const nearest = (p: Point, list: readonly Point[]): number => {
  let [best, far] = [0, Infinity]
  list.forEach((q, i) => {
    const v = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2
    if (v < far) [best, far] = [i, v]
  })
  return best
}
