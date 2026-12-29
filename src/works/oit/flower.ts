// 유리 꽃과 유리판의 삼각형. 정점마다: 자리 3, 법선 3, 색과 불투명도 4, 판 안에서의 자리 2

export const FLOATS = 12
type V3 = [number, number, number]

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (a: V3): V3 => {
  const l = Math.hypot(...a) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}

/** 두 숫자로 자리가 정해지는 곡면을 격자로 자른다. */
function sheet(f: (u: number, v: number) => V3, nu: number, nv: number, color: readonly number[]): number[] {
  const out: number[] = []
  const e = 1e-3
  const put = (u: number, v: number) => {
    const n = unit(cross(sub(f(u + e, v), f(u - e, v)), sub(f(u, v + e), f(u, v - e))))
    out.push(...f(u, v), ...n, ...color, u, v)
  }
  for (let i = 0; i < nu; i++)
    for (let j = 0; j < nv; j++) for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]] as const) put((i + a) / nu, (j + b) / nv)
  return out
}

export interface Model { data: Float32Array<ArrayBuffer>; parts: { first: number; count: number; center: V3 }[]; solid: number }

function pack(solid: number[], parts: number[][]): Model {
  const data = new Float32Array([...solid, ...parts.flat()])
  let first = solid.length / FLOATS
  return {
    data,
    solid: first,
    parts: parts.map((p) => {
      const count = p.length / FLOATS
      const c: V3 = [0, 0, 0]
      for (let i = 0; i < count; i++) for (let k = 0; k < 3; k++) c[k]! += p[i * FLOATS + k]! / count
      const made = { first, count, center: c }
      first += count
      return made
    }),
  }
}

const ball = (c: V3, r: number, color: number[]) =>
  sheet((u, v) => [c[0] + r * Math.sin(v * Math.PI) * Math.cos(-u * 6.28319), c[1] + r * Math.cos(v * Math.PI), c[2] + r * Math.sin(v * Math.PI) * Math.sin(-u * 6.28319)], 28, 16, color)

export function flower(): Model {
  const solid = [
    ...sheet((u, v) => [3.4 * v * Math.cos(-u * 6.28319), -1.3, 3.4 * v * Math.sin(-u * 6.28319)], 48, 10, [0.9, 0.87, 0.82, -1]),
    ...sheet((u, v) => [0.06 * Math.cos(u * 6.28319) + 0.08 * Math.sin(v * 2.4), -1.3 + v * 1.25, 0.06 * Math.sin(u * 6.28319)], 12, 8, [0.25, 0.55, 0.3, 1]),
    ...ball([0.05, 0.12, 0], 0.24, [0.98, 0.74, 0.25, 1]),
  ]
  const parts: number[][] = []
  const rows = [
    { n: 8, long: 1.75, wide: 0.62, lift: 0.18, color: [0.95, 0.32, 0.55, 0.5] },
    { n: 7, long: 1.4, wide: 0.55, lift: 0.62, color: [0.98, 0.6, 0.3, 0.5] },
    { n: 6, long: 1.0, wide: 0.46, lift: 1.05, color: [0.55, 0.45, 0.98, 0.5] },
  ]
  // 섞인 순서로 넣는다. 그리는 순서가 멀고 가까움과 상관없게
  rows.forEach((r, k) => {
    for (let q = 0; q < r.n; q++) {
      const i = (q * 5) % r.n
      const a = ((i + k * 0.37) / r.n) * Math.PI * 2
      const [c, s] = [Math.cos(a), Math.sin(a)]
      parts.push(
        sheet(
          (u, v) => {
            const x = (u - 0.5) * 2 * r.wide * Math.sqrt(Math.max(0.0001, Math.sin(Math.min(1, v * 0.96 + 0.04) * Math.PI) ** 1.1)) * (0.75 + 0.5 * v)
            const t = r.lift + v * 0.35
            const out = 0.14 + r.long * (Math.sin(t + v * 0.9) - Math.sin(r.lift)) * 0.2 + r.long * v * Math.cos(r.lift * 0.9) * 0.85
            const up = 0.02 + r.long * v * Math.sin(r.lift) * 0.95 - 0.5 * v * v * r.long * (0.55 - r.lift * 0.35) + 0.32 * x * x
            const twist = x * 0.28
            return [c * out - s * x, up + twist, s * out + c * x]
          },
          6,
          12,
          r.color,
        ),
      )
    }
  })
  return pack(solid, parts)
}

const FLOOR = sheet((u, v) => [(u - 0.5) * 7, (0.5 - v) * 4.4, -1], 14, 9, [0.9, 0.87, 0.82, -1])

const card = (c: V3, angle: number, tilt: number, long: number, wide: number, color: number[]) => {
  const [p, q] = [Math.cos(angle), Math.sin(angle)]
  return sheet((u, v) => {
    const [x, y] = [(u - 0.5) * long, (v - 0.5) * wide]
    return [c[0] + x * p - y * q, c[1] + x * q + y * p, c[2] + x * tilt]
  }, 1, 1, color)
}

/** 앞뒤로 놓인 유리판 둘. */
export const pair = (): Model => pack(FLOOR, [card([-0.35, 0.2, -0.3], 0, 0, 1.6, 1.6, [0.95, 0.2, 0.2, 0.6]), card([0.35, -0.2, 0.3], 0, 0, 1.6, 1.6, [0.15, 0.35, 0.95, 0.6])])

/** 서로 꼬리를 문 유리판 셋. 어느 것도 맨 뒤가 아니다. */
export const cycle = (): Model =>
  pack(FLOOR, [0, 1, 2].map((i) => {
    const a = (i / 3) * Math.PI * 2 + Math.PI / 2
    return card([Math.cos(a) * 0.55, Math.sin(a) * 0.55 - 0.05, 0], a + Math.PI / 2, 0.32, 2.7, 0.52, [[0.95, 0.25, 0.25, 0.65], [0.2, 0.75, 0.35, 0.65], [0.2, 0.4, 0.98, 0.65]][i]!)
  }))
