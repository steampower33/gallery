// 물질점법: 알갱이가 재료를 들고 다니고, 힘과 부딪힘은 격자에서 셈한다. (MLS-MPM, 평면)
// 자리는 가로 오른쪽, 세로 아래쪽이 양수다. 2×2 표는 [a b; c d] 를 a, b, c, d 차례로 적는다.

export const JELLY = 0
export const SNOW = 1
export const WATER = 2
export const SAND = 3

export interface World {
  nx: number
  ny: number
  /** 격자 한 칸의 크기 */
  dx: number
  count: number
  // 알갱이가 들고 다니는 것
  kind: Uint8Array
  x: Float64Array // 자리
  v: Float64Array // 빠르기
  C: Float64Array // 둘레의 빠르기가 자리에 따라 변하는 비탈 (2×2)
  F: Float64Array // 처음 모양에서 얼마나 달라졌나 (2×2)
  J: Float64Array // 눈: 되돌아오지 않게 눌린 정도. 물: 지금 차지하는 넓이의 비
  // 걸음마다 지우고 새로 쓰는 격자
  gm: Float64Array // 무게
  gv: Float64Array // 빠르기
  /** 알갱이 하나의 처음 넓이. 무게도 이 값이다 (촘촘함이 1) */
  size: number
  gravity: number
  /** 뻣뻣함 */
  E: number
  /** 눈이 눌릴수록 단단해지는 정도 */
  harden: number
  /** false 면 C 를 버린다 (PIC) */
  affine: boolean
}

export function world(nx: number, ny: number, dx: number, max = 6000): World {
  const n = (nx + 1) * (ny + 1)
  return {
    nx, ny, dx, count: 0,
    kind: new Uint8Array(max), x: new Float64Array(max * 2), v: new Float64Array(max * 2), C: new Float64Array(max * 4), F: new Float64Array(max * 4), J: new Float64Array(max),
    gm: new Float64Array(n), gv: new Float64Array(n * 2),
    size: (dx * dx) / 4, gravity: 3, E: 120, harden: 10, affine: true,
  }
}

/** inside 가 참인 곳에 알갱이를 칸마다 2×2 개씩 놓는다. */
export function put(w: World, kind: number, [x0, y0, x1, y1]: readonly number[], inside: (x: number, y: number) => boolean = () => true, vx = 0, vy = 0): void {
  const gap = Math.sqrt(w.size)
  for (let y = y0! + gap / 2; y < y1!; y += gap)
    for (let x = x0! + gap / 2; x < x1!; x += gap) {
      if (!inside(x, y) || w.count >= w.kind.length) continue
      const p = w.count++
      w.kind[p] = kind
      w.x.set([x, y], p * 2)
      w.v.set([vx, vy], p * 2)
      w.C.fill(0, p * 4, p * 4 + 4)
      w.F.set([1, 0, 0, 1], p * 4)
      w.J[p] = 1
    }
}

/** 표 F 를 돌리기 · 늘리기 · 돌리기로 나눈다: F = U · diag(s0, s1) · Vᵀ. [cos, sin] of U, s0, s1, [cos, sin] of V */
export function svd(a: number, b: number, c: number, d: number): [number, number, number, number, number, number] {
  const [e, f, g, h] = [(a + d) / 2, (a - d) / 2, (c + b) / 2, (c - b) / 2]
  const [q, r] = [Math.hypot(e, h), Math.hypot(f, g)]
  const [p, m] = [Math.atan2(g, f), Math.atan2(h, e)]
  const [u, t] = [(m + p) / 2, (m - p) / 2] // U 는 u 만큼, Vᵀ 는 t 만큼 돈다
  return [Math.cos(u), Math.sin(u), q + r, q - r, Math.cos(t), -Math.sin(t)]
}

const wx = new Float64Array(3)
const wy = new Float64Array(3)
/** 둘레 세 칸의 몫. f 는 첫 칸에서 잰 거리(0.5..1.5, 칸 단위) */
export function weights(f: number, out: Float64Array): void {
  out[0] = 0.5 * (1.5 - f) ** 2
  out[1] = 0.75 - (f - 1) ** 2
  out[2] = 0.5 * (f - 0.5) ** 2
}

const pull = new Float64Array(3) // 재료가 되돌아가려는 힘: 대칭인 표의 xx, xy, yy
function answer(w: World, p: number): void {
  const nu = 0.25
  let mu = w.E / (2 * (1 + nu))
  let la = (w.E * nu) / ((1 + nu) * (1 - 2 * nu))
  const a = w.F[p * 4]!
  const b = w.F[p * 4 + 1]!
  const c = w.F[p * 4 + 2]!
  const d = w.F[p * 4 + 3]!
  const kind = w.kind[p]!
  if (kind === WATER) {
    // 눌렸을 때만 밀어낸다
    const press = w.E * Math.min(0, w.J[p]! - 1)
    pull[0] = pull[2] = press
    pull[1] = 0
    return
  }
  if (kind === SAND) {
    const [uc, us, s0, s1] = svd(a, b, c, d)
    const [e0, e1] = [Math.log(s0), Math.log(s1)]
    const [t0, t1] = [2 * mu * e0 + la * (e0 + e1), 2 * mu * e1 + la * (e0 + e1)]
    pull.set([uc * uc * t0 + us * us * t1, uc * us * (t0 - t1), us * us * t0 + uc * uc * t1])
    return
  }
  if (kind === SNOW) {
    const hard = Math.min(4, Math.exp(w.harden * (1 - w.J[p]!))) // 너무 뻣뻣하면 터지므로 네 배까지만
    mu *= hard
    la *= hard
  }
  // 돌기만 한 몫 R 을 빼고 남은 것에만 버틴다
  const len = Math.hypot(a + d, c - b) || 1
  const rc = (a + d) / len
  const rs = (c - b) / len
  const j = a * d - b * c
  const side = la * (j - 1) * j
  pull[0] = 2 * mu * ((a - rc) * a + (b + rs) * b) + side
  pull[1] = 2 * mu * ((a - rc) * c + (b + rs) * d)
  pull[2] = 2 * mu * ((c - rs) * c + (d - rc) * d) + side
}

/** 되돌아오지 않는 변화. 눈은 조금만 늘거나 눌려도 그대로 굳고, 모래는 비탈이 가파르면 미끄러진다. */
function settleShape(w: World, p: number): void {
  const at = p * 4
  const [uc, us, s0, s1, vc, vs] = svd(w.F[at]!, w.F[at + 1]!, w.F[at + 2]!, w.F[at + 3]!)
  let [n0, n1] = [s0, s1]
  if (w.kind[p] === SNOW) {
    n0 = Math.max(0.975, Math.min(1.0075, s0))
    n1 = Math.max(0.975, Math.min(1.0075, s1))
    w.J[p] = Math.max(0.6, Math.min(20, (w.J[p]! * s0 * s1) / (n0 * n1)))
  } else {
    // 모래: 서로 누르는 힘에 견주어 옆으로 미는 힘이 크면 그만큼 놓아 준다
    const [e0, e1] = [Math.log(Math.max(1e-6, s0)), Math.log(Math.max(1e-6, s1))]
    const mean = (e0 + e1) / 2 + w.J[p]! - 1 // J - 1: 벌어졌던 몫. 다시 모일 때 먼저 갚는다
    if (mean >= 0) {
      w.J[p] = 1 + mean
      n0 = n1 = 1
    } else {
      const away = (e0 - e1) / 2
      // 마찰각 35도. 뻣뻣함의 비 (λ + μ) / μ = 2 (ν = 0.25)
      const most = -mean * 2 * Math.sin((35 * Math.PI) / 180)
      const keep = Math.max(-most, Math.min(most, away))
      w.J[p] = 1
      n0 = Math.exp(mean + keep)
      n1 = Math.exp(mean - keep)
    }
  }
  w.F[at] = uc * n0 * vc + us * n1 * vs
  w.F[at + 1] = uc * n0 * vs - us * n1 * vc
  w.F[at + 2] = us * n0 * vc - uc * n1 * vs
  w.F[at + 3] = us * n0 * vs + uc * n1 * vc
}

/** 1. 알갱이에서 격자로: 무게와 운동량, 그리고 되돌아가려는 힘을 둘레 아홉 칸에 나눠 싣는다. */
export function toGrid(w: World, dt: number): void {
  const { dx, size } = w
  const row = w.nx + 1
  const k = (-4 * dt * size) / (dx * dx)
  const m = w.affine ? size : 0
  w.gm.fill(0)
  w.gv.fill(0)
  for (let p = 0; p < w.count; p++) {
    const px = w.x[p * 2]! / dx
    const py = w.x[p * 2 + 1]! / dx
    const i = Math.floor(px - 0.5)
    const j = Math.floor(py - 0.5)
    weights(px - i, wx)
    weights(py - j, wy)
    answer(w, p)
    const a = k * pull[0]! + m * w.C[p * 4]!
    const b = k * pull[1]! + m * w.C[p * 4 + 1]!
    const c = k * pull[1]! + m * w.C[p * 4 + 2]!
    const d = k * pull[2]! + m * w.C[p * 4 + 3]!
    const mx = size * w.v[p * 2]!
    const my = size * w.v[p * 2 + 1]!
    for (let r = 0; r < 3; r++)
      for (let q = 0; q < 3; q++) {
        const s = wx[q]! * wy[r]!
        const ox = (i + q - px) * dx
        const oy = (j + r - py) * dx
        const g = (j + r) * row + i + q
        w.gm[g]! += s * size
        w.gv[g * 2]! += s * (mx + a * ox + b * oy)
        w.gv[g * 2 + 1]! += s * (my + c * ox + d * oy)
      }
  }
}

export const EDGE = 3 // 벽의 두께 (칸)
/** 2. 격자에서: 운동량을 무게로 나눠 빠르기로 바꾸고, 중력과 벽을 셈한다. */
export function onGrid(w: World, dt: number, hand?: (x: number, y: number, v: Float64Array, at: number) => void): void {
  for (let j = 0; j <= w.ny; j++)
    for (let i = 0; i <= w.nx; i++) {
      const g = j * (w.nx + 1) + i
      if (w.gm[g]! <= 0) continue
      let vx = w.gv[g * 2]! / w.gm[g]!
      let vy = w.gv[g * 2 + 1]! / w.gm[g]! + dt * w.gravity
      if ((i <= EDGE && vx < 0) || (i >= w.nx - EDGE && vx > 0)) vx = 0
      if (j <= EDGE && vy < 0) vy = 0
      if (j >= w.ny - EDGE && vy > 0) {
        // 바닥: 누르는 만큼 옆으로도 붙잡는다
        vx -= Math.sign(vx) * Math.min(Math.abs(vx), 0.5 * vy)
        vy = 0
      }
      w.gv[g * 2] = vx
      w.gv[g * 2 + 1] = vy
      hand?.(i * w.dx, j * w.dx, w.gv, g * 2)
    }
}

/** 3. 격자에서 알갱이로: 둘레의 빠르기를 모아 오고, 그만큼 옮기고, 모양의 변화를 적는다. */
export function toParticles(w: World, dt: number): void {
  const { dx } = w
  const row = w.nx + 1
  const [lo, hiX, hiY] = [dx * 1.01, (w.nx - 1.01) * dx, (w.ny - 1.01) * dx]
  for (let p = 0; p < w.count; p++) {
    const px = w.x[p * 2]! / dx
    const py = w.x[p * 2 + 1]! / dx
    const i = Math.floor(px - 0.5)
    const j = Math.floor(py - 0.5)
    weights(px - i, wx)
    weights(py - j, wy)
    let vx = 0, vy = 0, a = 0, b = 0, c = 0, d = 0, mass = 0
    for (let r = 0; r < 3; r++)
      for (let q = 0; q < 3; q++) {
        const s = wx[q]! * wy[r]!
        const g = (j + r) * row + i + q
        const sx = s * w.gv[g * 2]!
        const sy = s * w.gv[g * 2 + 1]!
        vx += sx
        vy += sy
        a += sx * (i + q - px)
        b += sx * (j + r - py)
        c += sy * (i + q - px)
        d += sy * (j + r - py)
        mass += s * w.gm[g]!
      }
    const k = 4 / dx
    const at = p * 4
    w.C[at] = a * k
    w.C[at + 1] = b * k
    w.C[at + 2] = c * k
    w.C[at + 3] = d * k
    w.v[p * 2] = vx
    w.v[p * 2 + 1] = vy
    w.x[p * 2] = Math.max(lo, Math.min(hiX, w.x[p * 2]! + dt * vx))
    w.x[p * 2 + 1] = Math.max(lo, Math.min(hiY, w.x[p * 2 + 1]! + dt * vy))
    if (w.kind[p] === WATER) {
      w.J[p] = Math.min(1, (dx * dx) / mass) // 둘레가 얼마나 빽빽한가
      continue
    }
    // F ← (1 + dt·C) F
    const fa = w.F[at]!
    const fb = w.F[at + 1]!
    const fc = w.F[at + 2]!
    const fd = w.F[at + 3]!
    w.F[at] = fa + dt * k * (a * fa + b * fc)
    w.F[at + 1] = fb + dt * k * (a * fb + b * fd)
    w.F[at + 2] = fc + dt * k * (c * fa + d * fc)
    w.F[at + 3] = fd + dt * k * (c * fb + d * fd)
    if (w.kind[p] !== JELLY) settleShape(w, p)
  }
}

export function step(w: World, dt: number, hand?: Parameters<typeof onGrid>[2]): void {
  toGrid(w, dt)
  onGrid(w, dt, hand)
  toParticles(w, dt)
}
