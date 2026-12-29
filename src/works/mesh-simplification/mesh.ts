// 반쪽 변으로 적은 삼각형 그물과, 변을 접어 줄이는 법.
//
// 삼각형마다 반쪽 변이 셋이고, 셋씩 붙여서 적는다. 그래서 "다음 변"은 따로 적지 않아도 번호로 안다.
//   from[h]  반쪽 변 h 가 떠나는 꼭짓점
//   twin[h]  맞은편 삼각형에 있는 짝. 없으면(테두리면) -1
//   some[v]  꼭짓점 v 를 떠나는 반쪽 변 아무거나 하나

export const next = (h: number) => (h % 3 === 2 ? h - 2 : h + 1)
export const prev = (h: number) => (h % 3 === 0 ? h + 2 : h - 1)

export class Mesh {
  points: Float64Array
  from: Int32Array
  twin: Int32Array
  some: Int32Array
  faces: number
  constructor(points: ArrayLike<number>, triangles: ArrayLike<number>) {
    this.points = Float64Array.from(points)
    this.from = Int32Array.from(triangles)
    this.twin = new Int32Array(this.from.length).fill(-1)
    this.some = new Int32Array(this.points.length / 3).fill(-1)
    this.faces = this.from.length / 3
    // a 에서 b 로 가는 반쪽 변의 짝은 b 에서 a 로 가는 반쪽 변이다
    const n = this.some.length
    const seen = new Map<number, number>()
    this.from.forEach((a, h) => {
      const b = this.from[next(h)]!
      const mate = seen.get(b * n + a)
      if (mate !== undefined) this.glue(h, mate)
      else seen.set(a * n + b, h)
      this.some[a] = h
    })
  }
  to(h: number): number {
    return this.from[next(h)]!
  }
  glue(a: number, b: number): void {
    if (a >= 0) this.twin[a] = b
    if (b >= 0) this.twin[b] = a
  }
  alive(h: number): boolean {
    return this.from[h]! >= 0
  }
  /** v 를 떠나는 반쪽 변을 한 바퀴. 테두리를 만나면 null. */
  around(v: number): number[] | null {
    const out: number[] = []
    let h = this.some[v]!
    do {
      out.push(h)
      h = this.twin[prev(h)]! // 앞 변의 짝도 v 를 떠난다
      if (h < 0) return null
    } while (h !== out[0])
    return out
  }

  /** 두 삼각형이 이루는 네모의 대각선을 반대쪽으로 바꾼다. */
  flip(h: number): boolean {
    const t = this.twin[h]!
    if (t < 0) return false
    const [hn, hp, tn, tp] = [next(h), prev(h), next(t), prev(t)]
    const [a, b, c, e] = [this.from[h]!, this.from[t]!, this.from[hp]!, this.from[tp]!]
    const outside = [this.twin[hn]!, this.twin[hp]!, this.twin[tn]!, this.twin[tp]!]
    // 새 삼각형은 (e, c, a) 와 (c, e, b)
    this.from[h] = e
    this.from[hn] = c
    this.from[hp] = a
    this.from[t] = c
    this.from[tn] = e
    this.from[tp] = b
    this.glue(hn, outside[1]!)
    this.glue(hp, outside[2]!)
    this.glue(tn, outside[3]!)
    this.glue(tp, outside[0]!)
    this.some[a] = hp
    this.some[b] = tp
    this.some[c] = hn
    this.some[e] = tn
    return true
  }

  /** 변 h 를 접어도 되는가. 되면 null, 안 되면 까닭. */
  blocked(h: number, place: readonly number[]): 'edge' | 'pinch' | 'fold' | null {
    const [a, b] = [this.from[h]!, this.to(h)]
    const [ra, rb] = [this.around(a), this.around(b)]
    if (!ra || !rb) return 'edge'
    // 두 끝의 공통 이웃은 접히는 두 삼각형의 끝 점 둘뿐이어야 한다. 더 있으면 살이 한 겹으로 맞붙는다
    const near = new Set(ra.map((x) => this.to(x)))
    if (rb.filter((x) => near.has(this.to(x))).length !== 2) return 'pinch'
    // 남을 삼각형이 뒤집히지 않아야 한다
    for (const [ring, v, other] of [[ra, a, b], [rb, b, a]] as const)
      for (const x of ring) {
        const [p, q] = [this.to(x), this.from[prev(x)]!]
        if (p === other || q === other) continue
        const [before, after] = [this.normal(this.at(v), this.at(p), this.at(q)), this.normal(place, this.at(p), this.at(q))]
        const s = before[0] * after[0] + before[1] * after[1] + before[2] * after[2]
        if (s <= 0.2 * Math.hypot(...before) * Math.hypot(...after)) return 'fold'
      }
    return null
  }
  /** 변 h 를 점 하나로 접는다. 떠나는 점은 사라지고 닿는 점이 남는다. 삼각형 둘이 없어진다. */
  collapse(h: number, place: readonly number[]): number {
    const t = this.twin[h]!
    const [a, b, c, e] = [this.from[h]!, this.from[t]!, this.from[prev(h)]!, this.from[prev(t)]!]
    for (const x of this.around(a)!) this.from[x] = b
    const [n0, p0, n1, p1] = [this.twin[next(h)]!, this.twin[prev(h)]!, this.twin[next(t)]!, this.twin[prev(t)]!]
    this.glue(n0, p0)
    this.glue(n1, p1)
    this.some[a] = -1
    this.some[b] = p0
    this.some[c] = n0
    this.some[e] = n1
    for (const x of [h, next(h), prev(h), t, next(t), prev(t)]) this.from[x] = -1
    this.points.set(place, b * 3)
    this.faces -= 2
    return b
  }

  at(v: number): [number, number, number] {
    return [this.points[v * 3]!, this.points[v * 3 + 1]!, this.points[v * 3 + 2]!]
  }
  /** 길이가 넓이의 두 배인 법선 */
  normal(p: readonly number[], q: readonly number[], r: readonly number[]): [number, number, number] {
    const [ux, uy, uz] = [q[0]! - p[0]!, q[1]! - p[1]!, q[2]! - p[2]!]
    const [vx, vy, vz] = [r[0]! - p[0]!, r[1]! - p[1]!, r[2]! - p[2]!]
    return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]
  }
}

/** 평면들까지의 거리 제곱을 넓이로 저울질해 더한 것. 평면이 몇 개든 숫자 10개면 된다. */
export class Quadric {
  k = new Float64Array(10)
  plane(n: readonly number[], d: number, weight: number): this {
    const p = [n[0]!, n[1]!, n[2]!, d]
    for (let i = 0, m = 0; i < 4; i++) for (let j = i; j < 4; j++) this.k[m++]! += weight * p[i]! * p[j]!
    return this
  }
  add(q: Quadric): this {
    for (let i = 0; i < 10; i++) this.k[i]! += q.k[i]!
    return this
  }
  at([x, y, z]: readonly number[]): number {
    const [xx, xy, xz, xd, yy, yz, yd, zz, zd, dd] = this.k as unknown as number[]
    return Math.max(0, xx! * x! * x! + yy! * y! * y! + zz! * z! * z! + 2 * (xy! * x! * y! + xz! * x! * z! + yz! * y! * z! + xd! * x! + yd! * y! + zd! * z!) + dd!)
  }
  /** 합이 가장 작은 자리. 평면들이 한 점을 정하지 못하면 null. */
  best(): [number, number, number] | null {
    const [a, b, c, p, e, f, q, i, r] = this.k as unknown as number[]
    const det = a! * (e! * i! - f! * f!) - b! * (b! * i! - f! * c!) + c! * (b! * f! - e! * c!)
    const size = (a! + e! + i!) / 3
    if (Math.abs(det) < 1e-3 * size ** 3) return null
    return [
      -(p! * (e! * i! - f! * f!) + q! * (c! * f! - b! * i!) + r! * (b! * f! - c! * e!)) / det,
      -(p! * (f! * c! - b! * i!) + q! * (a! * i! - c! * c!) + r! * (b! * c! - a! * f!)) / det,
      -(p! * (b! * f! - e! * c!) + q! * (b! * c! - a! * f!) + r! * (a! * e! - b! * b!)) / det,
    ]
  }
}

export type Rule = 'quadric' | 'short' | 'random'
/** 접은 순서. 셋씩: 반쪽 변의 번호와 놓은 자리. 처음부터 따라 접으면 어느 개수든 만들 수 있다. */
export interface Story {
  edges: number[]
  places: [number, number, number][]
}

export function simplify(mesh: Mesh, rule: Rule, target: number): Story {
  const story: Story = { edges: [], places: [] }
  const sums = Array.from(mesh.some, () => new Quadric())
  for (let f = 0; f < mesh.from.length; f += 3) {
    const [a, b, c] = [mesh.from[f]!, mesh.from[f + 1]!, mesh.from[f + 2]!]
    const n = mesh.normal(mesh.at(a), mesh.at(b), mesh.at(c))
    const area = Math.hypot(...n)
    if (area < 1e-14) continue
    const u = n.map((v) => v / area)
    const p = mesh.at(a)
    for (const v of [a, b, c]) sums[v]!.plane(u, -(u[0]! * p[0] + u[1]! * p[1] + u[2]! * p[2]), area)
  }
  // 값이 싼 변부터 꺼내는 더미. 낡은 것은 꺼낼 때 버린다
  interface Item { cost: number; h: number; stamp: number; place: [number, number, number] }
  const heap: Item[] = []
  const stamp = new Int32Array(mesh.some.length)
  const push = (x: Item) => {
    let i = heap.push(x) - 1
    while (i > 0) {
      const up = (i - 1) >> 1
      if (heap[up]!.cost <= x.cost) break
      heap[i] = heap[up]!
      i = up
    }
    heap[i] = x
  }
  const pop = (): Item => {
    const top = heap[0]!
    const x = heap.pop()!
    if (heap.length) {
      let i = 0
      for (;;) {
        let k = 2 * i + 1
        if (k >= heap.length) break
        if (k + 1 < heap.length && heap[k + 1]!.cost < heap[k]!.cost) k++
        if (heap[k]!.cost >= x.cost) break
        heap[i] = heap[k]!
        i = k
      }
      heap[i] = x
    }
    return top
  }
  let seed = 7
  const dice = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const consider = (h: number) => {
    const [a, b] = [mesh.from[h]!, mesh.to(h)]
    const [p, q] = [mesh.at(a), mesh.at(b)]
    const middle: [number, number, number] = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2]
    const length = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])
    let [place, cost] = [middle, rule === 'short' ? length : dice()]
    if (rule === 'quadric') {
      const sum = new Quadric().add(sums[a]!).add(sums[b]!)
      const best = sum.best()
      const far = best ? Math.hypot(best[0] - middle[0], best[1] - middle[1], best[2] - middle[2]) : Infinity
      for (const x of [p, q, ...(best && far < 2 * length ? [best] : [])]) if (sum.at(x) < sum.at(place)) place = x
      cost = sum.at(place) + 1e-9 * length // 평평한 곳에서는 짧은 것부터
    }
    push({ cost, h, stamp: stamp[a]! + stamp[b]!, place })
  }
  for (let h = 0; h < mesh.from.length; h++) if (h < mesh.twin[h]!) consider(h)
  while (mesh.faces > target && heap.length) {
    const { h, stamp: made, place } = pop()
    if (!mesh.alive(h)) continue
    const [a, b] = [mesh.from[h]!, mesh.to(h)]
    if (made !== stamp[a]! + stamp[b]! || mesh.blocked(h, place)) continue
    sums[b]!.add(sums[a]!)
    stamp[b] = stamp[a]! + stamp[b]! + 1
    mesh.collapse(h, place)
    story.edges.push(h)
    story.places.push(place)
    for (const x of mesh.around(b)!) consider(x)
  }
  return story
}
