// CSG 와 메시 불리언. 앞쪽은 평면의 다각형, 뒤쪽은 입체의 면을 다룬다.

export type P = readonly [number, number]
export type Op = 'union' | 'minus' | 'both'

/** 점 c 가 a 에서 b 로 가는 길의 왼쪽이면 양수, 오른쪽이면 음수, 한 줄이면 0. 모든 판단이 이 부호 하나에 달려 있다. */
export const side = (a: P, b: P, c: P) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])

/** 감은 수: p 에서 볼 때 닫힌 길이 몇 바퀴 도는가. 0 이면 밖이다. */
export function winding(loop: readonly P[], p: P): number {
  let turns = 0
  loop.forEach((a, i) => {
    const b = loop[(i + 1) % loop.length]!
    // p 의 높이를 위로 지나면 한 바퀴, 아래로 지나면 되감기. p 의 오른쪽에서 지나는 것만 센다
    if (a[1] <= p[1] && b[1] > p[1] && side(a, b, p) > 0) turns++
    if (a[1] > p[1] && b[1] <= p[1] && side(a, b, p) < 0) turns--
  })
  return turns
}

export interface Piece {
  a: P
  b: P
  from: 0 | 1 // 어느 도형의 변이었나
  inside: boolean // 상대 도형의 속인가
}
/** 두 도형의 변을 서로 만나는 자리마다 자르고, 조각마다 상대의 안인지 밖인지 적는다. */
export function pieces(A: readonly P[], B: readonly P[]): Piece[] {
  const out: Piece[] = []
  const cut = (own: readonly P[], other: readonly P[], from: 0 | 1) =>
    own.forEach((a, i) => {
      const b = own[(i + 1) % own.length]!
      const at = [0, 1]
      other.forEach((c, j) => {
        const e = other[(j + 1) % other.length]!
        const [s, t] = [side(c, e, a), side(c, e, b)] // 이 변의 두 끝이 상대 변의 어느 쪽인가
        const [u, v] = [side(a, b, c), side(a, b, e)]
        if (s > 0 !== t > 0 && u > 0 !== v > 0) at.push(s / (s - t))
      })
      at.sort((x, y) => x - y)
      for (let k = 0; k + 1 < at.length; k++) {
        if (at[k + 1]! - at[k]! < 1e-12) continue
        const on = (t: number): P => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
        out.push({ a: on(at[k]!), b: on(at[k + 1]!), from, inside: winding(other, on((at[k]! + at[k + 1]!) / 2)) !== 0 })
      }
    })
  cut(A, B, 0)
  cut(B, A, 1)
  return out
}
/** 연산마다 어떤 조각을 남기나. 뺄 때는 B 의 조각을 뒤집어서 남긴다. */
export function keep(p: Piece, op: Op): 'yes' | 'no' | 'flip' {
  if (op === 'union') return p.inside ? 'no' : 'yes'
  if (op === 'both') return p.inside ? 'yes' : 'no'
  if (p.from === 0) return p.inside ? 'no' : 'yes'
  return p.inside ? 'flip' : 'no'
}

// ---- 입체 ----

export type V = readonly [number, number, number]
export interface Face {
  points: V[] // 밖에서 볼 때 반시계 방향
  color: number
}
interface Plane {
  n: V
  w: number
}
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export function normal([a, b, c]: readonly V[]): V {
  const [u, v] = [sub(b!, a!), sub(c!, a!)]
  const n: V = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
  const l = Math.hypot(...n) || 1
  return [n[0] / l, n[1] / l, n[2] / l]
}
const planeOf = (f: Face): Plane => {
  const n = normal(f.points)
  return { n, w: dot(n, f.points[0]!) }
}
const flipped = (f: Face): Face => ({ ...f, points: [...f.points].reverse() })

const THIN = 1e-7 // 평면 위라고 봐 줄 두께

/** 면 하나를 평면으로 가른다. 걸치면 두 조각이 된다. */
function divide(f: Face, p: Plane, same: Face[], opposite: Face[], front: Face[], back: Face[]): void {
  const far = f.points.map((q) => dot(p.n, q) - p.w)
  const some = [far.some((d) => d > THIN), far.some((d) => d < -THIN)]
  if (!some[0] && !some[1]) (dot(p.n, normal(f.points)) > 0 ? same : opposite).push(f)
  else if (!some[1]) front.push(f)
  else if (!some[0]) back.push(f)
  else {
    const [F, B]: [V[], V[]] = [[], []]
    f.points.forEach((q, i) => {
      const j = (i + 1) % f.points.length
      const r = f.points[j]!
      if (far[i]! >= -THIN) F.push(q)
      if (far[i]! <= THIN) B.push(q)
      if ((far[i]! > THIN && far[j]! < -THIN) || (far[i]! < -THIN && far[j]! > THIN)) {
        const t = far[i]! / (far[i]! - far[j]!)
        const m: V = [q[0] + (r[0] - q[0]) * t, q[1] + (r[1] - q[1]) * t, q[2] + (r[2] - q[2]) * t]
        F.push(m)
        B.push(m)
      }
    })
    if (F.length > 2) front.push({ ...f, points: F })
    if (B.length > 2) back.push({ ...f, points: B })
  }
}

/** 면 하나를 골라 공간을 앞뒤로 가르기를 되풀이한 나무. 맨 끝의 앞은 빈 곳, 뒤는 속이다. */
export class Bsp {
  plane: Plane | null = null
  front: Bsp | null = null
  back: Bsp | null = null
  faces: Face[] = []
  constructor(faces: Face[] = []) {
    if (faces.length) this.add(faces)
  }
  add(faces: Face[]): void {
    this.plane ??= planeOf(faces[0]!)
    const [front, back]: [Face[], Face[]] = [[], []]
    for (const f of faces) divide(f, this.plane, this.faces, this.faces, front, back)
    if (front.length) (this.front ??= new Bsp()).add(front)
    if (back.length) (this.back ??= new Bsp()).add(back)
  }
  /** 이 나무가 나타내는 물체의 속에 든 조각을 잘라 버린다. */
  outside(faces: Face[]): Face[] {
    if (!this.plane) return faces
    const [front, back]: [Face[], Face[]] = [[], []]
    for (const f of faces) divide(f, this.plane, front, back, front, back)
    return [...(this.front ? this.front.outside(front) : front), ...(this.back ? this.back.outside(back) : [])]
  }
  all(): Face[] {
    return [...this.faces, ...(this.front?.all() ?? []), ...(this.back?.all() ?? [])]
  }
  /** 눈에서 먼 면부터 차례로. 정렬하지 않아도 뒤에서 앞으로 나온다. */
  farFirst(eye: V, visit: (f: Face) => void): void {
    if (!this.plane) return
    const near = dot(this.plane.n, eye) > this.plane.w
    const [first, second] = near ? [this.back, this.front] : [this.front, this.back]
    first?.farFirst(eye, visit)
    this.faces.forEach(visit)
    second?.farFirst(eye, visit)
  }
}

export function boolean(A: Face[], B: Face[], op: Op): Face[] {
  // 속과 겉을 바꾸면 세 연산이 모두 합치기가 된다: A - B = 뒤집기(뒤집은 A + B), 겹친 곳 = 뒤집기(뒤집은 A + 뒤집은 B)
  const a = op === 'union' ? A : A.map(flipped)
  const b = op === 'both' ? B.map(flipped) : B
  const [ta, tb] = [new Bsp(a), new Bsp(b)]
  const left = tb.outside(a)
  // B 는 두 번 거른다. 뒤집어 한 번 더 거르면 A 와 딱 포개진 면이 한 장만 남는다
  const right = ta.outside(ta.outside(b).map(flipped)).map(flipped)
  const all = [...left, ...right]
  return op === 'union' ? all : all.map(flipped)
}

/** 변마다 몇 면이 쓰는지 센다. 닫힌 물체라면 모든 변을 꼭 두 면이 반대 방향으로 쓴다. */
export function badEdges(faces: Face[]): { a: V; b: V; uses: number }[] {
  const key = (v: V) => v.map((x) => Math.round(x * 1e5)).join()
  const edges = new Map<string, { a: V; b: V; uses: number }>()
  for (const f of faces)
    f.points.forEach((a, i) => {
      const b = f.points[(i + 1) % f.points.length]!
      const [s, t] = [key(a), key(b)]
      const k = s < t ? `${s}/${t}` : `${t}/${s}`
      const e = edges.get(k)
      if (e) e.uses++
      else edges.set(k, { a, b, uses: 1 })
    })
  return [...edges.values()].filter((e) => e.uses !== 2)
}

// 재료가 되는 물체들
export function box(c: V, r: V, color: number): Face[] {
  const out: Face[] = []
  for (let k = 0; k < 3; k++)
    for (const s of [-1, 1]) {
      const [u, v] = [(k + 1) % 3, (k + 2) % 3]
      const points = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => {
        const p = [...c] as [number, number, number]
        p[k]! += s * r[k]!
        p[u]! += a! * r[u]!
        p[v]! += b! * r[v]!
        return p as V
      })
      out.push({ points: s > 0 ? points : points.reverse(), color })
    }
  return out
}
export function ball(c: V, r: number, n: number, color: number): Face[] {
  const at = (i: number, j: number): V => {
    const [a, b] = [(i / n) * 2 * Math.PI, (j / (n / 2)) * Math.PI]
    return [c[0] + r * Math.sin(b) * Math.cos(a), c[1] + r * Math.cos(b), c[2] + r * Math.sin(b) * Math.sin(a)]
  }
  const out: Face[] = []
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n / 2; j++) {
      const points = [at(i, j)]
      if (j > 0) points.push(at(i + 1, j))
      if (j < n / 2 - 1) points.push(at(i + 1, j + 1))
      points.push(at(i, j + 1))
      out.push({ points, color })
    }
  return out
}
export function rod(axis: number, r: number, half: number, n: number, color: number): Face[] {
  const at = (i: number, s: number): V => {
    const a = ((i % n) / n) * 2 * Math.PI
    const p = [0, 0, 0] as [number, number, number]
    p[axis] = s * half
    p[(axis + 1) % 3] = r * Math.cos(a)
    p[(axis + 2) % 3] = r * Math.sin(a)
    return p
  }
  const ring = (s: number) => Array.from({ length: n }, (_, i) => at(i, s))
  const out: Face[] = [{ points: ring(1), color }, { points: ring(-1).reverse(), color }]
  for (let i = 0; i < n; i++) out.push({ points: [at(i, -1), at(i + 1, -1), at(i + 1, 1), at(i, 1)], color })
  return out
}
