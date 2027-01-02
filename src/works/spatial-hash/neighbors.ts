// 공간 해시와 모턴 순서: 가까운 점만 골라 견주고, 가까운 것끼리 메모리에서도 가깝게 놓는다.

export interface Points {
  x: Float32Array
  y: Float32Array
  n: number
}
export interface Tally {
  /** 반지름 안에 든 쌍의 수. */
  pairs: number
  /** 거리를 셈해 본 횟수. */
  tests: number
}

/** 모두와 견주기. n(n-1)/2 번 견준다. */
export function brute(p: Points, r: number): Tally {
  let pairs = 0
  for (let i = 0; i < p.n; i++)
    for (let j = i + 1; j < p.n; j++) {
      const dx = p.x[i]! - p.x[j]!
      const dy = p.y[i]! - p.y[j]!
      if (dx * dx + dy * dy < r * r) pairs++
    }
  return { pairs, tests: (p.n * (p.n - 1)) / 2 }
}

// ── 세어서 줄 세우기 ─────────────────────────────────────
export interface Bins {
  /** 통 c 에 든 것은 order[start[c]] 부터 order[start[c + 1]] 앞까지다. */
  start: Int32Array
  order: Int32Array
}
/**
 * 통의 번호(keys)대로 줄을 세운다. 크기를 견주지 않는다.
 * 통마다 몇 개인지 세고, 앞에서부터 더해 각 통의 첫 자리를 정하고, 그 자리에 차례로 넣는다.
 */
export function bin(keys: Int32Array, buckets: number): Bins {
  const start = new Int32Array(buckets + 1)
  for (let i = 0; i < keys.length; i++) start[keys[i]! + 1]!++
  for (let c = 0; c < buckets; c++) start[c + 1]! += start[c]!
  const next = start.slice(0, buckets)
  const order = new Int32Array(keys.length)
  for (let i = 0; i < keys.length; i++) order[next[keys[i]!]!++] = i
  return { start, order }
}

// ── 칸에 담기 ────────────────────────────────────────────
export interface Grid extends Bins {
  cell: number
  nx: number
  ny: number
}
const clamp = (v: number, hi: number) => (v < 0 ? 0 : v > hi ? hi : v)
/** 가로 w, 세로 h 인 판을 한 변이 cell 인 칸으로 나누고 점을 칸에 담는다. */
export function grid(p: Points, cell: number, w: number, h: number): Grid {
  const [nx, ny] = [Math.max(1, Math.ceil(w / cell)), Math.max(1, Math.ceil(h / cell))]
  const keys = new Int32Array(p.n)
  for (let i = 0; i < p.n; i++) keys[i] = clamp(Math.floor(p.y[i]! / cell), ny - 1) * nx + clamp(Math.floor(p.x[i]! / cell), nx - 1)
  return { cell, nx, ny, ...bin(keys, nx * ny) }
}
/** (x, y) 에서 r 안에 있는 점을 찾는다. 둘레의 칸만 본다. 돌려주는 값은 거리를 셈해 본 횟수. */
export function near(g: Grid, p: Points, x: number, y: number, r: number, found: (i: number) => void, tried?: (i: number) => void): number {
  const reach = Math.ceil(r / g.cell) // cell 이 r 보다 작으면 더 멀리까지 봐야 한다
  const [cx, cy] = [clamp(Math.floor(x / g.cell), g.nx - 1), clamp(Math.floor(y / g.cell), g.ny - 1)]
  let tests = 0
  for (let iy = Math.max(0, cy - reach); iy <= Math.min(g.ny - 1, cy + reach); iy++)
    for (let ix = Math.max(0, cx - reach); ix <= Math.min(g.nx - 1, cx + reach); ix++) {
      const c = iy * g.nx + ix
      for (let k = g.start[c]!; k < g.start[c + 1]!; k++) {
        const i = g.order[k]!
        const dx = p.x[i]! - x
        const dy = p.y[i]! - y
        tests++
        tried?.(i)
        if (dx * dx + dy * dy < r * r) found(i)
      }
    }
  return tests
}
const AHEAD_X = [0, 1, -1, 0, 1]
const AHEAD_Y = [0, 0, 1, 1, 1]
/** 반지름 안의 모든 쌍을 센다. 쌍마다 한 번씩만. 칸의 한 변은 r 이상이어야 한다. */
export function pairs(g: Grid, p: Points, r: number): Tally {
  let count = 0
  let tests = 0
  for (let c = 0; c < g.nx * g.ny; c++) {
    const cx = c % g.nx
    const cy = (c - cx) / g.nx
    for (let a = g.start[c]!; a < g.start[c + 1]!; a++) {
      const i = g.order[a]!
      const x = p.x[i]!
      const y = p.y[i]!
      // 자기 칸, 그리고 아직 지나지 않은 쪽의 이웃 넷 (오른쪽, 아래 셋)
      for (let d = 0; d < 5; d++) {
        const ix = cx + AHEAD_X[d]!
        const iy = cy + AHEAD_Y[d]!
        if (ix < 0 || ix >= g.nx || iy >= g.ny) continue
        const o = iy * g.nx + ix
        for (let b = d ? g.start[o]! : a + 1; b < g.start[o + 1]!; b++) {
          const j = g.order[b]!
          const dx = p.x[j]! - x
          const dy = p.y[j]! - y
          tests++
          if (dx * dx + dy * dy < r * r) count++
        }
      }
    }
  }
  return { pairs: count, tests }
}

// ── 해시: 칸의 수를 정해 두지 않는다 ─────────────────────
/** 칸의 좌표를 표의 자리 하나로 바꾼다. 곱하는 두 수는 Teschner 외 2003 의 것이다. */
export const hash = (ix: number, iy: number, size: number) => ((Math.imul(ix, 73856093) ^ Math.imul(iy, 19349663)) >>> 0) % size
export interface Table extends Bins {
  cell: number
  size: number
}
/** 판의 크기를 모른 채로 담는다. 서로 먼 칸이 같은 자리에 들어갈 수 있다. */
export function table(p: Points, cell: number, size: number): Table {
  const keys = new Int32Array(p.n)
  for (let i = 0; i < p.n; i++) keys[i] = hash(Math.floor(p.x[i]! / cell), Math.floor(p.y[i]! / cell), size)
  return { cell, size, ...bin(keys, size) }
}
/** 해시 표에서 이웃 찾기. 둘레 아홉 칸이 가리키는 자리를 본다. 같은 자리를 두 번 보지 않는다. */
export function nearHashed(t: Table, p: Points, x: number, y: number, r: number, found: (i: number) => void, tried?: (i: number) => void): number {
  const [cx, cy] = [Math.floor(x / t.cell), Math.floor(y / t.cell)]
  const seen: number[] = []
  let tests = 0
  for (let iy = cy - 1; iy <= cy + 1; iy++)
    for (let ix = cx - 1; ix <= cx + 1; ix++) {
      const slot = hash(ix, iy, t.size)
      if (seen.includes(slot)) continue // 이웃한 두 칸이 같은 자리에 들었다
      seen.push(slot)
      for (let k = t.start[slot]!; k < t.start[slot + 1]!; k++) {
        const i = t.order[k]!
        const dx = p.x[i]! - x
        const dy = p.y[i]! - y
        tests++
        tried?.(i)
        if (dx * dx + dy * dy < r * r) found(i) // 먼 칸의 점이 섞여 있어도 여기서 걸러진다
      }
    }
  return tests
}

// ── 모턴 순서: 두 좌표의 비트를 번갈아 끼운다 ────────────
/** 16비트 수의 비트 사이사이에 0을 하나씩 넣는다. abcd → 0a0b0c0d */
export function spread(v: number): number {
  v &= 0xffff
  v = (v | (v << 8)) & 0x00ff00ff
  v = (v | (v << 4)) & 0x0f0f0f0f
  v = (v | (v << 2)) & 0x33333333
  v = (v | (v << 1)) & 0x55555555
  return v
}
/** 가로의 비트는 짝수 자리에, 세로의 비트는 홀수 자리에. */
export const morton = (ix: number, iy: number) => (spread(ix) | (spread(iy) << 1)) >>> 0
/** spread 를 되돌린다. */
export function squeeze(v: number): number {
  v &= 0x55555555
  v = (v | (v >> 1)) & 0x33333333
  v = (v | (v >> 2)) & 0x0f0f0f0f
  v = (v | (v >> 4)) & 0x00ff00ff
  v = (v | (v >> 8)) & 0x0000ffff
  return v
}
/** 힐베르트 곡선에서의 차례. side 는 한 변의 칸 수 (2의 거듭제곱). */
export function hilbert(side: number, ix: number, iy: number): number {
  let d = 0
  for (let s = side >> 1; s > 0; s >>= 1) {
    const [rx, ry] = [(ix & s) > 0 ? 1 : 0, (iy & s) > 0 ? 1 : 0]
    d += s * s * ((3 * rx) ^ ry)
    if (!ry) {
      if (rx) [ix, iy] = [s - 1 - ix, s - 1 - iy]
      ;[ix, iy] = [iy, ix]
    }
  }
  return d
}
export type Curve = 0 | 1 | 2
/** 칸 (ix, iy) 가 몇 번째인가. 0 한 줄씩 · 1 모턴 · 2 힐베르트 */
export const rank = (curve: Curve, side: number, ix: number, iy: number) => (curve === 0 ? iy * side + ix : curve === 1 ? morton(ix, iy) : hilbert(side, ix, iy))
/** 차례대로 늘어놓은 칸의 좌표. */
export function path(curve: Curve, side: number): Int32Array {
  const out = new Int32Array(side * side * 2)
  for (let iy = 0; iy < side; iy++)
    for (let ix = 0; ix < side; ix++) {
      const k = rank(curve, side, ix, iy)
      out[2 * k] = ix
      out[2 * k + 1] = iy
    }
  return out
}
/** 차례에서 이웃한 두 칸이 판 위에서 얼마나 떨어져 있나: 평균과 가장 먼 것. */
export function jumps(curve: Curve, side: number): { mean: number; max: number } {
  const p = path(curve, side)
  let [sum, max] = [0, 0]
  for (let k = 1; k < side * side; k++) {
    const d = Math.hypot(p[2 * k]! - p[2 * k - 2]!, p[2 * k + 1]! - p[2 * k - 1]!)
    sum += d
    max = Math.max(max, d)
  }
  return { mean: sum / (side * side - 1), max }
}
/** 차례를 block 칸씩 토막 냈을 때, 둘레 3×3 칸이 평균 몇 토막에 걸치나. 적을수록 메모리에서 가깝다. */
export function spans(curve: Curve, side: number, block: number): number {
  let sum = 0
  for (let iy = 1; iy < side - 1; iy++)
    for (let ix = 1; ix < side - 1; ix++) {
      const seen = new Set<number>()
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) seen.add(Math.floor(rank(curve, side, ix + dx, iy + dy) / block))
      sum += seen.size
    }
  return sum / ((side - 2) * (side - 2))
}
/** 점들을 칸의 모턴 순서대로 다시 놓은 새 배열. 가까운 점이 메모리에서도 가까워진다. */
export function reorder(p: Points, cell: number): Points {
  const keys = new Int32Array(p.n)
  let top = 0
  for (let i = 0; i < p.n; i++) top = Math.max(top, (keys[i] = morton(Math.floor(p.x[i]! / cell), Math.floor(p.y[i]! / cell))))
  const { order } = bin(keys, top + 1)
  const out = { x: new Float32Array(p.n), y: new Float32Array(p.n), n: p.n }
  for (let k = 0; k < p.n; k++) {
    out.x[k] = p.x[order[k]!]!
    out.y[k] = p.y[order[k]!]!
  }
  return out
}
