// 고양이와 선물 상자의 삼각형. 고양이는 거리 함수로 빚어 겉면을 잘라 내고, 상자는 각진 채로 만든다.
// 정점마다: 자리 3, 법선 3, 이웃한 면의 법선을 평균 낸 것 3, 물체 안에서의 자리 3, 물체 번호 1

export const FLOATS = 13
type V3 = [number, number, number]

export const egg = (x: number, y: number, z: number, a: number, b: number, c: number) => {
  const k = Math.hypot(x / a, y / b, z / c)
  return (k * (k - 1)) / Math.max(1e-6, Math.hypot(x / (a * a), y / (b * b), z / (c * c)))
}
/** 끝마다 굵기가 다른 막대. */
export const limb = (p: V3, a: V3, b: V3, ra: number, rb: number) => {
  const [x, y, z] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * x + (p[1] - a[1]) * y + (p[2] - a[2]) * z) / (x * x + y * y + z * z)))
  return Math.hypot(p[0] - a[0] - x * t, p[1] - a[1] - y * t, p[2] - a[2] - z * t) - (ra + (rb - ra) * t)
}
export const join = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k
  return Math.min(a, b) - h * h * k * 0.25
}

const TAIL: V3[] = [[0, 0.14, -0.35], [0.45, 0.12, -0.62], [0.88, 0.16, -0.5], [1.04, 0.45, -0.38], [0.95, 0.78, -0.4], [1.06, 1.02, -0.42]]

function cat(x: number, y: number, z: number): number {
  const p: V3 = [Math.abs(x), y, z]
  let d = egg(x, y - 0.6, z + 0.05, 0.47, 0.62, 0.44)
  d = join(d, egg(p[0] - 0.36, y - 0.24, z - 0.02, 0.22, 0.27, 0.36), 0.08)
  d = join(d, limb(p, [0.19, 0.55, 0.26], [0.19, 0.12, 0.36], 0.14, 0.11), 0.06)
  d = join(d, egg(p[0] - 0.19, y - 0.09, z - 0.44, 0.13, 0.1, 0.16), 0.04)
  d = join(d, egg(p[0] - 0.4, y - 0.08, z - 0.36, 0.13, 0.09, 0.17), 0.04)
  d = join(d, egg(x, y - 1.42, z - 0.1, 0.58, 0.46, 0.47), 0.05)
  d = join(d, limb([p[0], y, (z - 0.06) * 1.7], [0.34, 1.68, 0], [0.46, 2.03, 0], 0.2, 0.035), 0.05)
  d = join(d, egg(x, y - 1.28, z - 0.5, 0.19, 0.11, 0.12), 0.07)
  if (z < 0.1 && y < 1.4) for (let i = 0; i + 1 < TAIL.length; i++) d = join(d, limb([x, y, z], TAIL[i]!, TAIL[i + 1]!, 0.105, 0.105), 0.05)
  return Math.max(d, 0.005 - y)
}

/** 거리 함수의 겉면을 칸마다 점 하나로 잇는다 (서피스 넷). */
export function skin(f: (x: number, y: number, z: number) => number, lo: V3, hi: V3, step: number): number[] {
  const n = lo.map((v, i) => Math.ceil((hi[i]! - v) / step) + 1) as V3
  const at = (i: number, j: number, k: number) => (k * n[1] + j) * n[0] + i
  const d = new Float32Array(n[0] * n[1] * n[2])
  for (let k = 0; k < n[2]; k++) for (let j = 0; j < n[1]; j++) for (let i = 0; i < n[0]; i++) d[at(i, j, k)] = f(lo[0] + i * step, lo[1] + j * step, lo[2] + k * step)
  const points = new Map<number, V3>()
  for (let k = 0; k + 1 < n[2]; k++)
    for (let j = 0; j + 1 < n[1]; j++)
      for (let i = 0; i + 1 < n[0]; i++) {
        const v = [0, 1, 2, 3, 4, 5, 6, 7].map((c) => d[at(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))]!)
        const inside = v.filter((x) => x < 0).length
        if (inside === 0 || inside === 8) continue
        const s: V3 = [0, 0, 0]
        let count = 0
        for (let a = 0; a < 8; a++)
          for (const bit of [1, 2, 4]) {
            const b = a | bit
            if (b === a || v[a]! < 0 === v[b]! < 0) continue
            const t = v[a]! / (v[a]! - v[b]!)
            s[0] += (a & 1) + (bit === 1 ? t : 0)
            s[1] += ((a >> 1) & 1) + (bit === 2 ? t : 0)
            s[2] += (a >> 2) + (bit === 4 ? t : 0)
            count++
          }
        points.set(at(i, j, k), [lo[0] + (i + s[0] / count) * step, lo[1] + (j + s[1] / count) * step, lo[2] + (k + s[2] / count) * step])
      }
  const out: number[] = []
  const e = 0.004
  const normal = (p: V3): V3 => {
    const g: V3 = [f(p[0] + e, p[1], p[2]) - f(p[0] - e, p[1], p[2]), f(p[0], p[1] + e, p[2]) - f(p[0], p[1] - e, p[2]), f(p[0], p[1], p[2] + e) - f(p[0], p[1], p[2] - e)]
    const l = Math.hypot(...g)
    return [g[0] / l, g[1] / l, g[2] / l]
  }
  const normals = new Map<number, V3>()
  for (const [key, p] of points) normals.set(key, normal(p))
  const quad = (a: number, b: number, c: number, q: number, flip: boolean) => {
    for (const key of flip ? [a, c, b, a, q, c] : [a, b, c, a, c, q]) {
      const p = points.get(key)
      const m = normals.get(key)
      if (!p || !m) return
      out.push(...p, ...m, ...m, ...p, 1)
    }
  }
  for (let k = 1; k + 1 < n[2]; k++)
    for (let j = 1; j + 1 < n[1]; j++)
      for (let i = 1; i + 1 < n[0]; i++) {
        const v = d[at(i, j, k)]! < 0
        if (v !== d[at(i + 1, j, k)]! < 0) quad(at(i, j - 1, k - 1), at(i, j, k - 1), at(i, j, k), at(i, j - 1, k), !v)
        if (v !== d[at(i, j + 1, k)]! < 0) quad(at(i - 1, j, k - 1), at(i - 1, j, k), at(i, j, k), at(i, j, k - 1), !v)
        if (v !== d[at(i, j, k + 1)]! < 0) quad(at(i - 1, j - 1, k), at(i, j - 1, k), at(i, j, k), at(i - 1, j, k), !v)
      }
  return out
}

/** 각진 상자. 법선은 면마다 하나씩이라 모서리에서 뚝 끊긴다. */
function box(at: V3, half: V3, turn: number, id: number): number[] {
  const out: number[] = []
  const [c, s] = [Math.cos(turn), Math.sin(turn)]
  const spin = (p: V3): V3 => [p[0] * c + p[2] * s, p[1], -p[0] * s + p[2] * c]
  for (let axis = 0; axis < 3; axis++)
    for (const side of [-1, 1]) {
      const [u, v] = [(axis + 1) % 3, (axis + 2) % 3]
      const order = side > 0 ? [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]] : [[-1, -1], [1, 1], [1, -1], [-1, -1], [-1, 1], [1, 1]]
      for (const [a, b] of order) {
        const p: V3 = [0, 0, 0]
        p[axis] = side
        p[u] = a!
        p[v] = b!
        const n: V3 = [0, 0, 0]
        n[axis] = side
        const local: V3 = [p[0] * half[0], p[1] * half[1], p[2] * half[2]]
        const w = spin(local)
        const l = Math.sqrt(3)
        out.push(w[0] + at[0], w[1] + at[1], w[2] + at[2], ...spin(n), ...spin([p[0] / l, p[1] / l, p[2] / l]), ...local, id)
      }
    }
  return out
}

export function build(step: number): { data: Float32Array<ArrayBuffer>; cat: number; all: number } {
  const body = skin(cat, [-0.85, -0.05, -0.85], [1.3, 2.2, 0.8], step)
  const gift = [...box([-1.12, 0.3, 0.12], [0.32, 0.27, 0.32], 0.45, 2), ...box([-1.12, 0.6, 0.12], [0.35, 0.05, 0.35], 0.45, 3)]
  const data = new Float32Array([...body, ...gift])
  return { data, cat: body.length / FLOATS, all: data.length / FLOATS }
}
