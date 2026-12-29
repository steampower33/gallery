// 레벨셋: 칸마다 "빈 곳의 가장자리까지의 거리"를 적은 높이 판 하나로 모양을 들고 다닌다.
// 빈 곳은 음수, 재료 속은 양수, 0 인 곳이 표면이다. 빠르기가 양수면 빈 곳이 재료를 파고든다.

export interface Field {
  nx: number
  ny: number
  h: number // 칸 하나의 크기
  phi: Float64Array
}
type Shape = (x: number, y: number) => number

export function make(nx: number, ny: number, h: number, shape: Shape): Field {
  const f = { nx, ny, h, phi: new Float64Array(nx * ny) }
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) f.phi[j * nx + i] = shape(i * h, j * h)
  return f
}

/** 가로와 세로의 앞뒤 차이. 판의 끝에서는 바깥도 같은 값이라고 본다. */
function slopes({ nx, ny, h, phi }: Field, i: number, j: number): [number, number, number, number] {
  const k = j * nx + i
  const c = phi[k]!
  return [
    i > 0 ? (c - phi[k - 1]!) / h : 0,
    i < nx - 1 ? (phi[k + 1]! - c) / h : 0,
    j > 0 ? (c - phi[k - nx]!) / h : 0,
    j < ny - 1 ? (phi[k + nx]! - c) / h : 0,
  ]
}

const up = (v: number) => (v > 0 ? v * v : 0) // 양수일 때만
const dn = (v: number) => (v < 0 ? v * v : 0) // 음수일 때만

/** 기울기의 크기. 소식이 오는 쪽(이미 지나온 쪽)의 차이만 쓴다. speed 의 부호가 그 쪽을 정한다. */
export function steepness(f: Field, i: number, j: number, speed: number): number {
  const [xb, xf, yb, yf] = slopes(f, i, j)
  // 양쪽에서 함께 밀려오면 더 센 쪽 하나만 믿는다 (고두노프)
  return speed > 0
    ? Math.sqrt(Math.max(up(xb), dn(xf)) + Math.max(up(yb), dn(yf)))
    : Math.sqrt(Math.max(dn(xb), up(xf)) + Math.max(dn(yb), up(yf)))
}
/** 양쪽을 고르게 보는 기울기. 매끈한 곳에서는 더 정확하지만 꺾인 곳에서 무너진다. */
export function central(f: Field, i: number, j: number): number {
  const [xb, xf, yb, yf] = slopes(f, i, j)
  return Math.hypot((xb + xf) / 2, (yb + yf) / 2)
}

/** 그 자리의 빠르기 둘: 사방으로 깎는 몫, 위에서 곧게 내리꽂히는 몫. */
export type Speed = (x: number, y: number) => readonly [number, number]

/** 한 걸음. band 가 있으면 표면 근처만 고친다. 고친 칸의 수를 돌려준다. */
export function advance(f: Field, dt: number, speed: Speed, upwind = true, band = Infinity): number {
  const { nx, ny, h, phi } = f
  const next = phi.slice()
  let touched = 0
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i
      const d = phi[k]!
      if (Math.abs(d) >= band) continue
      touched++
      // 빠르기는 표면에서만 뜻이 있다. 가장 가파른 쪽으로 높이만큼 되짚어 가장 가까운 표면의 것을 쓴다
      const [xb, xf, yb, yf] = slopes(f, i, j)
      const [gx, gy] = [(xb + xf) / 2, (yb + yf) / 2]
      const g = Math.hypot(gx, gy) || 1
      const [around, down] = speed(i * h - (d * gx) / g, j * h - (d * gy) / g)
      if (around !== 0) next[k]! -= dt * around * (upwind ? steepness(f, i, j, around) : central(f, i, j))
      if (down !== 0) next[k]! -= dt * down * Math.max(0, yb)
    }
  phi.set(next)
  return touched
}

/** 흐름에 실어 나르기 (빙글 돌리기에 쓴다). 여기서도 바람이 불어오는 쪽의 차이를 쓴다. */
export function carry(f: Field, dt: number, flow: (x: number, y: number) => [number, number]): void {
  const next = f.phi.slice()
  for (let j = 0; j < f.ny; j++)
    for (let i = 0; i < f.nx; i++) {
      const [u, v] = flow(i * f.h, j * f.h)
      const [xb, xf, yb, yf] = slopes(f, i, j)
      next[j * f.nx + i]! -= dt * (u * (u > 0 ? xb : xf) + v * (v > 0 ? yb : yf))
    }
  f.phi.set(next)
}

/** 0 인 자리는 두고 나머지를 다시 거리로 고친다. 기울기가 1 이 될 때까지 표면에서 바깥으로 번져 간다. */
export function redistance(f: Field, turns: number, band = Infinity): void {
  const { nx, ny, h, phi } = f
  const sign = phi.map((v) => v / Math.sqrt(v * v + h * h))
  // 표면에 붙은 칸은 건드리지 않는다. 고치면 표면이 조금씩 밀린다
  const keep = new Uint8Array(nx * ny)
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i
      if (i < nx - 1 && phi[k]! > 0 !== phi[k + 1]! > 0) keep[k] = keep[k + 1] = 1
      if (j < ny - 1 && phi[k]! > 0 !== phi[k + nx]! > 0) keep[k] = keep[k + nx] = 1
    }
  for (let t = 0; t < turns; t++) {
    const next = phi.slice()
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i
        if (keep[k] || Math.abs(phi[k]!) > band) continue
        next[k]! -= 0.5 * h * sign[k]! * (steepness(f, i, j, sign[k]!) - 1)
      }
    phi.set(next)
  }
  if (band < Infinity) for (let k = 0; k < phi.length; k++) phi[k] = Math.max(-band, Math.min(band, phi[k]!))
}

/** 칸 하나에서 높이가 0 을 넘는 쪽(재료)의 모서리들. 표면이 지나가면 그 자리에서 자른다. */
export function solidPart(f: Field, i: number, j: number): [number, number][] {
  const { nx, phi } = f
  const corners: [number, number, number][] = [
    [i, j, phi[j * nx + i]!],
    [i + 1, j, phi[j * nx + i + 1]!],
    [i + 1, j + 1, phi[(j + 1) * nx + i + 1]!],
    [i, j + 1, phi[(j + 1) * nx + i]!],
  ]
  const out: [number, number][] = []
  corners.forEach(([x, y, v], k) => {
    const [x2, y2, v2] = corners[(k + 1) % 4]!
    if (v > 0) out.push([x, y])
    if (v > 0 !== v2 > 0) out.push([x + ((x2 - x) * v) / (v - v2), y + ((y2 - y) * v) / (v - v2)])
  })
  return out
}

/** 높이가 level 인 줄. 칸마다 짧은 선분 하나둘. */
export function contour(f: Field, level: number, draw: (x0: number, y0: number, x1: number, y1: number) => void): void {
  const { nx, ny, phi } = f
  for (let j = 0; j < ny - 1; j++)
    for (let i = 0; i < nx - 1; i++) {
      const v = [phi[j * nx + i]! - level, phi[j * nx + i + 1]! - level, phi[(j + 1) * nx + i + 1]! - level, phi[(j + 1) * nx + i]! - level]
      const at = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]] as const
      const cut: number[] = []
      for (let k = 0; k < 4; k++) {
        const [a, b] = [v[k]!, v[(k + 1) % 4]!]
        if (a > 0 === b > 0) continue
        const [p, q] = [at[k]!, at[(k + 1) % 4]!]
        const s = a / (a - b)
        cut.push(p[0] + (q[0] - p[0]) * s, p[1] + (q[1] - p[1]) * s)
      }
      for (let k = 0; k + 3 < cut.length; k += 4) draw(cut[k]!, cut[k + 1]!, cut[k + 2]!, cut[k + 3]!)
    }
}

/** 빈 곳의 넓이. 칸마다 재료가 차지한 다각형을 뺀다. */
export function hollow(f: Field): number {
  let solid = 0
  for (let j = 0; j < f.ny - 1; j++)
    for (let i = 0; i < f.nx - 1; i++) {
      const p = solidPart(f, i, j)
      let a = 0
      p.forEach(([x, y], k) => {
        const [x2, y2] = p[(k + 1) % p.length]!
        a += x * y2 - x2 * y
      })
      solid += Math.abs(a) / 2
    }
  return ((f.nx - 1) * (f.ny - 1) - solid) * f.h * f.h
}
