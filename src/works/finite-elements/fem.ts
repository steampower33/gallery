// 유한요소법: 물체를 세모로 나누고, 세모마다의 뻣뻣함을 한 표에 더한 다음, 힘의 균형을 푼다. 평면만 다룬다.

export interface Mesh {
  /** 꼭짓점의 원래 자리 x, y, x, y … */
  rest: Float64Array
  /** 세모마다 꼭짓점 번호 셋 */
  tris: number[][]
  /** 번호 차이의 가장 큰 값. 표에서 0 이 아닌 띠의 폭을 정한다 */
  reach: number
}

export function mesh(rest: Float64Array, tris: number[][]): Mesh {
  const reach = tris.reduce((a, t) => Math.max(a, Math.max(...t) - Math.min(...t)), 0)
  return { rest, tris, reach }
}

/** 가로 nx, 세로 ny 칸의 그물. 칸마다 세모 둘. to 가 칸의 번호를 자리로 바꾼다. same 이면 빗금을 모두 한 방향으로 긋는다. */
export function sheet(nx: number, ny: number, to: (i: number, j: number) => readonly [number, number], same = false): Mesh {
  const rest = new Float64Array((nx + 1) * (ny + 1) * 2)
  const id = (i: number, j: number) => i * (ny + 1) + j
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) rest.set(to(i, j), id(i, j) * 2)
  const tris: number[][] = []
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < ny; j++) {
      const [a, b, c, d] = [id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1)]
      if (same || (i + j) % 2) tris.push([a, b, c], [a, c, d])
      else tris.push([a, b, d], [b, c, d])
    }
  return mesh(rest, tris)
}

/** 재료. E 는 뻣뻣함, nu 는 눌렀을 때 옆으로 불룩해지는 정도. thick 이면 앞뒤로 못 움직이는 두꺼운 물체. */
export interface Stuff {
  E: number
  nu: number
  thick?: boolean
}
/** 늘어난 정도 셋(가로, 세로, 비스듬히)을 당기는 힘 셋으로 바꾸는 3×3 표 */
export function stiffness({ E, nu, thick }: Stuff): number[] {
  if (thick) {
    const s = E / ((1 + nu) * (1 - 2 * nu))
    return [s * (1 - nu), s * nu, 0, s * nu, s * (1 - nu), 0, 0, 0, (s * (1 - 2 * nu)) / 2]
  }
  const s = E / (1 - nu * nu)
  return [s, s * nu, 0, s * nu, s, 0, 0, 0, (s * (1 - nu)) / 2]
}

/** 세모 하나의 넓이와, 꼭짓점마다의 몫이 자리에 따라 변하는 비탈 */
export function slopes(m: Mesh, t: readonly number[]): { area: number; gx: number[]; gy: number[] } {
  const [ax, ay, bx, by, cx, cy] = t.flatMap((k) => [m.rest[k * 2]!, m.rest[k * 2 + 1]!]) as [number, number, number, number, number, number]
  const two = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay)
  return { area: two / 2, gx: [(by - cy) / two, (cy - ay) / two, (ay - by) / two], gy: [(cx - bx) / two, (ax - cx) / two, (bx - ax) / two] }
}

/** 세모 하나의 6×6 표. 꼭짓점 q 를 움직이면 꼭짓점 p 에 어떤 힘이 생기는가. */
export function element(m: Mesh, t: readonly number[], D: readonly number[]): number[] {
  const { area, gx, gy } = slopes(m, t)
  const K = new Array<number>(36).fill(0)
  // 꼭짓점 하나를 가로나 세로로 1 움직였을 때 늘어나는 정도 셋
  const B = [0, 1, 2, 3, 4, 5].map((k) => (k % 2 ? [0, gy[k >> 1]!, gx[k >> 1]!] : [gx[k >> 1]!, 0, gy[k >> 1]!]))
  for (let p = 0; p < 6; p++)
    for (let q = 0; q < 6; q++) {
      let v = 0
      for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) v += B[p]![a]! * D[a * 3 + b]! * B[q]![b]!
      K[p * 6 + q] = v * area
    }
  return K
}

/** 세모가 지금 얼마나 돌아 있나 (라디안) */
export function turned(m: Mesh, t: readonly number[], x: ArrayLike<number>): number {
  const { gx, gy } = slopes(m, t)
  let [a, b, c, d] = [0, 0, 0, 0]
  t.forEach((k, n) => {
    a += x[k * 2]! * gx[n]!
    b += x[k * 2]! * gy[n]!
    c += x[k * 2 + 1]! * gx[n]!
    d += x[k * 2 + 1]! * gy[n]!
  })
  return Math.atan2(c - b, a + d)
}

/** 대각선 근처에만 값이 있는 표. 줄마다 대각선부터 왼쪽으로 band 칸을 적는다. */
export interface Table {
  n: number
  band: number
  v: Float64Array
}

/** 세모마다의 표를 큰 표 하나에 더하고, 지금 모양이 되돌아가려는 힘도 함께 셈한다. */
export function assemble(m: Mesh, D: readonly number[], x: ArrayLike<number>, follow: boolean): { K: Table; back: Float64Array } {
  const n = m.rest.length
  const band = m.reach * 2 + 2
  const K: Table = { n, band, v: new Float64Array(n * band) }
  const back = new Float64Array(n)
  for (const t of m.tris) {
    const k = element(m, t, D)
    // follow: 세모와 함께 돈 자리에서 본다. 그러면 돌기만 한 것은 늘어난 것으로 치지 않는다
    const angle = follow ? turned(m, t, x) : 0
    const [c, s] = [Math.cos(angle), Math.sin(angle)]
    const u = t.flatMap((q) => {
      const [px, py] = [x[q * 2]!, x[q * 2 + 1]!]
      return [c * px + s * py - m.rest[q * 2]!, -s * px + c * py - m.rest[q * 2 + 1]!]
    })
    const f = [0, 1, 2, 3, 4, 5].map((p) => u.reduce((a, v, q) => a + k[p * 6 + q]! * v, 0))
    for (let p = 0; p < 3; p++) {
      const row = t[p]! * 2
      back[row]! += c * f[p * 2]! - s * f[p * 2 + 1]!
      back[row + 1]! += s * f[p * 2]! + c * f[p * 2 + 1]!
      for (let q = 0; q < 3; q++) {
        const col = t[q]! * 2
        const [a, b, d, e] = [k[p * 12 + q * 2]!, k[p * 12 + q * 2 + 1]!, k[p * 12 + 6 + q * 2]!, k[p * 12 + 7 + q * 2]!]
        // R k Rᵀ
        const [a1, b1, d1, e1] = [c * a - s * d, c * b - s * e, s * a + c * d, s * b + c * e]
        const put = (r: number, w: number, v: number) => w <= r && (K.v[r * band + r - w]! += v)
        put(row, col, a1 * c - b1 * s)
        put(row, col + 1, a1 * s + b1 * c)
        put(row + 1, col, d1 * c - e1 * s)
        put(row + 1, col + 1, d1 * s + e1 * c)
      }
    }
  }
  return { K, back }
}

/** 움직이지 못하는 칸을 표에서 떼어 낸다: 그 줄은 "내 값은 0" 이라는 식이 된다. */
export function pin(K: Table, f: Float64Array, held: Iterable<number>): void {
  for (const h of held) {
    for (let j = 0; j < K.band; j++) {
      K.v[h * K.band + j] = 0
      if (h + j < K.n) K.v[(h + j) * K.band + j] = 0
    }
    K.v[h * K.band] = 1
    f[h] = 0
  }
}

/** K u = f 를 바로 푼다 (촐레스키 분해). K 는 덮어쓴다. */
export function solve({ n, band, v }: Table, f: Float64Array): Float64Array {
  for (let i = 0; i < n; i++) {
    for (let j = Math.max(0, i - band + 1); j <= i; j++) {
      let s = v[i * band + i - j]!
      for (let k = Math.max(0, i - band + 1); k < j; k++) s -= v[i * band + i - k]! * v[j * band + j - k]!
      v[i * band + i - j] = i === j ? Math.sqrt(s) : s / v[j * band]!
    }
  }
  const u = Float64Array.from(f)
  for (let i = 0; i < n; i++) {
    for (let k = Math.max(0, i - band + 1); k < i; k++) u[i]! -= v[i * band + i - k]! * u[k]!
    u[i]! /= v[i * band]!
  }
  for (let i = n - 1; i >= 0; i--) {
    u[i]! /= v[i * band]!
    for (let k = Math.max(0, i - band + 1); k < i; k++) u[k]! -= v[i * band + i - k]! * u[i]!
  }
  return u
}

/** 힘 f 를 받고 가만히 멈춘 모양. follow 면 세모가 돈 만큼 표를 고쳐 가며 여러 번 푼다. */
export function settle(m: Mesh, stuff: Stuff, held: readonly number[], f: Float64Array, follow = false, rounds = 40): Float64Array {
  const D = stiffness(stuff)
  const x = Float64Array.from(m.rest)
  for (let n = 0; n < (follow ? rounds : 1); n++) {
    const { K, back } = assemble(m, D, x, follow)
    const load = follow ? Math.min(1, (n + 1) / (rounds * 0.6)) : 1 // 힘을 조금씩 늘려 간다
    const left = f.map((v, k) => v * load - back[k]!)
    pin(K, left, held)
    solve(K, left).forEach((v, k) => (x[k]! += v))
  }
  return x
}

/** 세모마다의 당기는 힘 셋 [가로, 세로, 비스듬히]. 세모와 함께 돈 자리에서 본 값. */
export function stress(m: Mesh, stuff: Stuff, x: ArrayLike<number>, follow = false): number[][] {
  const D = stiffness(stuff)
  return m.tris.map((t) => {
    const { gx, gy } = slopes(m, t)
    const angle = follow ? turned(m, t, x) : 0
    const [c, s] = [Math.cos(angle), Math.sin(angle)]
    const e = [0, 0, 0]
    t.forEach((q, n) => {
      const [px, py] = [x[q * 2]!, x[q * 2 + 1]!]
      const [ux, uy] = [c * px + s * py - m.rest[q * 2]!, -s * px + c * py - m.rest[q * 2 + 1]!]
      e[0]! += ux * gx[n]!
      e[1]! += uy * gy[n]!
      e[2]! += ux * gy[n]! + uy * gx[n]!
    })
    return [0, 1, 2].map((r) => D[r * 3]! * e[0]! + D[r * 3 + 1]! * e[1]! + D[r * 3 + 2]! * e[2]!)
  })
}

/** 한 순간 뒤의 모양. 힘을 "옮긴 뒤의 자리"에서 셈하므로 뻣뻣해도 터지지 않는다. */
export function moveOn(m: Mesh, stuff: Stuff, held: readonly number[], x: Float64Array, v: Float64Array, f: Float64Array, mass: number, dt: number): void {
  const { K, back } = assemble(m, stiffness(stuff), x, true)
  for (let k = 0; k < K.v.length; k++) K.v[k]! *= dt * dt
  const right = f.map((p, k) => mass * v[k]! + dt * (p - back[k]!))
  for (let i = 0; i < K.n; i++) K.v[i * K.band]! += mass
  pin(K, right, held)
  solve(K, right).forEach((w, k) => {
    v[k] = w
    x[k]! += dt * w
  })
}

/** 한쪽을 벽에 붙인 막대가 끝을 누를 때 처지는 정도 (굽힘과 밀림을 더한 막대 이론) */
export function barTheory(L: number, H: number, push: number, { E, nu, thick }: Stuff): number {
  const e = thick ? E / (1 - nu * nu) : E
  const I = H ** 3 / 12
  const G = E / (2 * (1 + nu))
  return (push * L ** 3) / (3 * e * I) + (push * L) / ((5 / 6) * G * H)
}
