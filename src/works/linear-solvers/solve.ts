// 이웃과 얽힌 큰 방정식을 조금씩 고쳐 가며 푼다. 칸마다의 식: 4·나 - (이웃 넷의 합) = b. 가장자리 바깥은 0이다.

export interface Grid { nx: number; ny: number }
export type Field = Float64Array

const around = (u: Field, { nx, ny }: Grid, i: number, j: number): number => {
  const k = j * nx + i
  return (i > 0 ? u[k - 1]! : 0) + (i < nx - 1 ? u[k + 1]! : 0) + (j > 0 ? u[k - nx]! : 0) + (j < ny - 1 ? u[k + nx]! : 0)
}

/** A·u. 행렬은 어디에도 없다: 칸마다 이웃을 읽으면 그것이 행렬을 곱한 것이다. */
export function apply(u: Field, g: Grid): Field {
  const out = new Float64Array(u.length)
  for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) out[j * g.nx + i] = 4 * u[j * g.nx + i]! - around(u, g, i, j)
  return out
}
/** 남은 것: b - A·u. 0이면 다 푼 것이다. */
export const residual = (u: Field, b: Field, g: Grid): Field => apply(u, g).map((v, k) => b[k]! - v)
export const size = (r: Field): number => Math.sqrt(r.reduce((a, v) => a + v * v, 0))

/** 야코비: 모두가 이웃의 옛 값을 보고 한꺼번에 고친다. mix < 1 이면 덜 고친다. */
export function jacobi(u: Field, b: Field, g: Grid, mix = 1): Field {
  const out = new Float64Array(u.length)
  for (let j = 0; j < g.ny; j++)
    for (let i = 0; i < g.nx; i++) {
      const k = j * g.nx + i
      out[k] = u[k]! + mix * ((b[k]! + around(u, g, i, j)) / 4 - u[k]!)
    }
  return out
}

/** 가우스-자이델: 고친 값을 그 자리에 바로 쓴다. over > 1 이면 더 간다 (SOR).
 *  바둑판의 검은 칸을 먼저, 흰 칸을 나중에 고친다. 같은 색끼리는 이웃이 아니라서 한꺼번에 셈해도 된다. */
export function seidel(u: Field, b: Field, g: Grid, over = 1): void {
  for (const color of [0, 1])
    for (let j = 0; j < g.ny; j++)
      for (let i = (j + color) & 1; i < g.nx; i += 2) {
        const k = j * g.nx + i
        u[k] = u[k]! + over * ((b[k]! + around(u, g, i, j)) / 4 - u[k]!)
      }
}
/** 이 식에 가장 좋은 over. 칸이 많을수록 2에 다가간다. */
export const bestOver = (g: Grid): number => {
  const mu = (Math.cos(Math.PI / (g.nx + 1)) + Math.cos(Math.PI / (g.ny + 1))) / 2
  return 2 / (1 + Math.sqrt(1 - mu * mu))
}

const dot = (a: Field, b: Field) => a.reduce((s, v, k) => s + v * b[k]!, 0)
export interface Walk { u: Field; r: Field; p: Field; rr: number }
export const startWalk = (u: Field, b: Field, g: Grid): Walk => {
  const r = residual(u, b, g)
  return { u, r, p: r.slice(), rr: dot(r, r) }
}
/** 켤레기울기의 한 걸음: 갈 방향 p 로 가장 낮은 곳까지 가고, 지난 방향을 망치지 않는 새 방향을 고른다. */
export function conjugate(w: Walk, g: Grid): Walk {
  if (w.rr < 1e-28) return w
  const Ap = apply(w.p, g)
  const far = w.rr / dot(w.p, Ap)
  const u = w.u.map((v, k) => v + far * w.p[k]!)
  const r = w.r.map((v, k) => v - far * Ap[k]!)
  const rr = dot(r, r)
  return { u, r, p: r.map((v, k) => v + (rr / w.rr) * w.p[k]!), rr }
}

/** 다중격자의 한 바퀴. 칸 수는 2의 거듭제곱 빼기 1 이라야 반씩 줄일 수 있다. watch 는 그림을 그리려고 엿보는 곳이다. */
export function vcycle(u: Field, b: Field, g: Grid, watch?: (field: Field, g: Grid) => void): Field {
  watch?.(b, g)
  if (Math.min(g.nx, g.ny) <= 3) {
    for (let k = 0; k < 40; k++) seidel(u, b, g)
    return u
  }
  for (let k = 0; k < 2; k++) seidel(u, b, g) // 자잘한 오차를 먼저 편다
  const r = residual(u, b, g)
  // 성긴 칸으로: 둘레 아홉 칸을 4:2:1 로 섞는다. 칸이 두 배로 커졌으니 오른쪽 값은 네 배가 된다
  const c: Grid = { nx: (g.nx - 1) / 2, ny: (g.ny - 1) / 2 }
  const small = new Float64Array(c.nx * c.ny)
  for (let j = 0; j < c.ny; j++)
    for (let i = 0; i < c.nx; i++) {
      let sum = 0
      for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) sum += r[(2 * j + 1 + y) * g.nx + 2 * i + 1 + x]! * (2 - Math.abs(x)) * (2 - Math.abs(y))
      small[j * c.nx + i] = sum / 4
    }
  const e = vcycle(new Float64Array(small.length), small, c, watch) // 성긴 칸에서는 느긋한 오차도 자잘해 보인다
  watch?.(e, c)
  // 고칠 값을 다시 촘촘한 칸으로 펴서 더한다
  const at = (i: number, j: number) => (i < 0 || j < 0 || i >= c.nx || j >= c.ny ? 0 : e[j * c.nx + i]!)
  for (let j = 0; j < g.ny; j++)
    for (let i = 0; i < g.nx; i++) {
      const [x, y] = [(i - 1) / 2, (j - 1) / 2]
      const [x0, y0, x1, y1] = [Math.floor(x), Math.floor(y), Math.ceil(x), Math.ceil(y)]
      u[j * g.nx + i]! += (at(x0, y0) + at(x1, y0) + at(x0, y1) + at(x1, y1)) / 4
    }
  for (let k = 0; k < 2; k++) seidel(u, b, g)
  return u
}

/** 식 둘짜리: 두 직선이 만나는 점을 찾는 야코비와 가우스-자이델. m 은 [a, b, p, c, d, q]: ax + by = p, cx + dy = q */
export function pair(m: readonly number[], x: number, y: number, now: boolean): [number, number] {
  const nx = (m[2]! - m[1]! * y) / m[0]!
  return [nx, (m[5]! - m[3]! * (now ? nx : x)) / m[4]!]
}
