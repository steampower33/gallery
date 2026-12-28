// 곡선과 서브디비전의 계산. 점은 [x, y] 이고 곡면의 꼭짓점은 [x, y, z] 다.

export type P = [number, number]
export type V = [number, number, number]

const mix = (a: P, b: P, t: number): P => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]

/** 드 카스텔조: 이웃한 점 사이를 t 만큼 간 점들을 구하고, 하나가 남을 때까지 되풀이한다. 중간 단계를 모두 돌려준다. */
export function deCasteljau(points: P[], t: number): P[][] {
  const rows = [points]
  while (rows[rows.length - 1]!.length > 1) {
    const row = rows[rows.length - 1]!
    rows.push(row.slice(1).map((p, i) => mix(row[i]!, p, t)))
  }
  return rows
}
export const bezier = (points: P[], t: number): P => deCasteljau(points, t).pop()![0]!

/** 베지어의 i 번째 점이 t 에서 받는 무게 (번슈타인 다항식). */
export function bernstein(n: number, i: number, t: number): number {
  let choose = 1
  for (let k = 0; k < i; k++) choose = (choose * (n - k)) / (k + 1)
  return choose * t ** i * (1 - t) ** (n - i)
}

/** 한 토막에 관여하는 점 넷의 무게. */
export const bspline4 = (t: number) => [
  (1 - t) ** 3 / 6,
  (3 * t ** 3 - 6 * t ** 2 + 4) / 6,
  (-3 * t ** 3 + 3 * t ** 2 + 3 * t + 1) / 6,
  t ** 3 / 6,
]
export const catmullRom4 = (t: number) => [
  (-(t ** 3) + 2 * t ** 2 - t) / 2,
  (3 * t ** 3 - 5 * t ** 2 + 2) / 2,
  (-3 * t ** 3 + 4 * t ** 2 + t) / 2,
  (t ** 3 - t ** 2) / 2,
]

/** 토막을 이어 만든 곡선. s 는 0 부터 토막의 수까지. */
export function piecewise(points: P[], s: number, weights: (t: number) => number[]): P {
  const k = Math.min(Math.floor(s), points.length - 4)
  const w = weights(s - k)
  let x = 0
  let y = 0
  for (let i = 0; i < 4; i++) {
    x += w[i]! * points[k + i]![0]
    y += w[i]! * points[k + i]![1]
  }
  return [x, y]
}

/** 차이킨: 변마다 1/4 과 3/4 자리에 점을 찍고 원래 모서리는 버린다. */
export function chaikin(points: P[]): P[] {
  return points.flatMap((p, i) => {
    const q = points[(i + 1) % points.length]!
    return [mix(p, q, 0.25), mix(p, q, 0.75)]
  })
}

export interface Mesh {
  points: V[]
  faces: number[][]
}

/** 캣멀-클라크: 면마다 한 점, 변마다 한 점을 새로 두고 원래 점은 옮긴다. 면은 모두 사각형이 된다. */
export function catmullClark({ points, faces }: Mesh): Mesh {
  const sum = (list: V[]): V => list.reduce<V>((a, p) => [a[0] + p[0], a[1] + p[1], a[2] + p[2]], [0, 0, 0])
  const average = (list: V[]): V => sum(list).map((x) => x / list.length) as V
  // 면의 점: 꼭짓점들의 평균
  const centers = faces.map((f) => average(f.map((i) => points[i]!)))
  const edges = new Map<string, { ends: [number, number]; faces: number[]; id: number }>()
  const around = points.map(() => ({ faces: new Set<number>(), middles: [] as V[] }))
  faces.forEach((f, fi) =>
    f.forEach((a, k) => {
      const b = f[(k + 1) % f.length]!
      const key = a < b ? `${a},${b}` : `${b},${a}`
      const edge = edges.get(key)
      if (edge) edge.faces.push(fi)
      else {
        edges.set(key, { ends: [a, b], faces: [fi], id: 0 })
        const middle = average([points[a]!, points[b]!])
        around[a]!.middles.push(middle)
        around[b]!.middles.push(middle)
      }
      around[a]!.faces.add(fi)
    }),
  )
  // 원래 점: n 은 모인 변의 수. (면의 점 평균 + 2 × 변의 가운데 평균 + (n - 3) × 원래 자리) / n
  const next: V[] = points.map((p, i) => {
    const n = around[i]!.middles.length
    const f = average([...around[i]!.faces].map((k) => centers[k]!))
    const m = average(around[i]!.middles)
    return [0, 1, 2].map((c) => (f[c]! + 2 * m[c]! + (n - 3) * p[c]!) / n) as V
  })
  const centerStart = next.length
  next.push(...centers)
  // 변의 점: 양 끝과 양쪽 면의 점의 평균
  for (const edge of edges.values()) {
    edge.id = next.length
    next.push(average([points[edge.ends[0]]!, points[edge.ends[1]]!, ...edge.faces.map((k) => centers[k]!)]))
  }
  const middle = (a: number, b: number) => edges.get(a < b ? `${a},${b}` : `${b},${a}`)!.id
  return {
    points: next,
    faces: faces.flatMap((f, fi) =>
      f.map((a, k) => [a, middle(a, f[(k + 1) % f.length]!), centerStart + fi, middle(f[(k + f.length - 1) % f.length]!, a)]),
    ),
  }
}
