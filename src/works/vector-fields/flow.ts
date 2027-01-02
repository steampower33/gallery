// 벡터장 보기: 자리마다 화살표 하나가 있는 판을 줄과 무늬로 바꾼다.
// 화면 좌표를 그대로 쓴다. x 는 오른쪽, y 는 아래쪽이다.

export type V2 = [number, number]
/** 자리 (x, y) 와 때 t 에서의 빠르기. */
export type Field = (x: number, y: number, t?: number) => V2
export interface Box {
  x0: number
  y0: number
  x1: number
  y1: number
}
const inside = (b: Box, x: number, y: number) => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1

// ── 판 ───────────────────────────────────────────────────
/** 소용돌이(spin, 화면에서 시계 반대쪽이 +)와 샘(push, 내뿜으면 +). 가운데에서 세기가 터지지 않게 core 로 누른다. */
export interface Swirl {
  x: number
  y: number
  spin: number
  push: number
  core: number
}
export const flow =
  (parts: readonly Swirl[], wind: V2 = [0, 0]): Field =>
  (x, y) => {
    let [u, v] = wind
    for (const p of parts) {
      const [dx, dy] = [x - p.x, y - p.y]
      const k = 1 / (dx * dx + dy * dy + p.core * p.core)
      u += (p.push * dx + p.spin * dy) * k
      v += (p.push * dy - p.spin * dx) * k
    }
    return [u, v]
  }

// ── 줄 하나 ──────────────────────────────────────────────
/** 한 걸음 간다. order: 1 오일러, 2 중점, 4 룽게-쿠타. */
export function stride(f: Field, [x, y]: V2, h: number, order = 4, t = 0): V2 {
  const a = f(x, y, t)
  if (order === 1) return [x + h * a[0], y + h * a[1]]
  const b = f(x + (h / 2) * a[0], y + (h / 2) * a[1], t + h / 2)
  if (order === 2) return [x + h * b[0], y + h * b[1]]
  const c = f(x + (h / 2) * b[0], y + (h / 2) * b[1], t + h / 2)
  const e = f(x + h * c[0], y + h * c[1], t + h)
  return [x + (h / 6) * (a[0] + 2 * b[0] + 2 * c[0] + e[0]), y + (h / 6) * (a[1] + 2 * b[1] + 2 * c[1] + e[1])]
}
/** 빠르기와 상관없이 길이 1인 방향만 남긴다. 줄의 모양만 볼 때 쓴다 (걸음마다 같은 거리를 간다). */
export const heading =
  (f: Field): Field =>
  (x, y, t) => {
    const [u, v] = f(x, y, t)
    const n = Math.hypot(u, v)
    return n < 1e-9 ? [0, 0] : [u / n, v / n]
  }
/** seed 에서 한쪽으로 줄을 긋는다. way 가 -1 이면 거슬러 간다. go 가 false 를 돌려주면 멈춘다. */
export function trace(f: Field, seed: V2, h: number, max: number, way: 1 | -1, go: (p: V2, n: number) => boolean): V2[] {
  const dir = heading(f)
  const line: V2[] = [seed]
  for (let n = 1; n <= max; n++) {
    const p = stride(dir, line.at(-1)!, h * way)
    const moved = Math.hypot(p[0] - line.at(-1)![0], p[1] - line.at(-1)![1])
    if (moved < h * 0.2 || !go(p, n)) break // 멈춘 자리(빠르기 0)에 닿았거나 그만 가라고 했다
    line.push(p)
  }
  return line
}

// ── 줄을 고르게 깔기 (Jobard, Lefer 1997) ────────────────
/** 줄과 줄 사이가 gap 쯤 되도록 판을 채운다. 새 줄은 이미 그은 줄에서 gap 만큼 옆에서 출발하고, 다른 줄에 gap/2 보다 다가가면 멈춘다. */
export function evenly(f: Field, box: Box, gap: number, first: V2, h = gap / 4): V2[][] {
  const cell = gap
  const cols = Math.ceil((box.x1 - box.x0) / cell)
  const rows = Math.ceil((box.y1 - box.y0) / cell)
  const bins: V2[][] = Array.from({ length: cols * rows }, () => [])
  const bin = (x: number, y: number) => Math.min(rows - 1, Math.floor((y - box.y0) / cell)) * cols + Math.min(cols - 1, Math.floor((x - box.x0) / cell))
  /** 이미 그은 점 가운데 d 보다 가까운 것이 있나. */
  const near = (x: number, y: number, d: number) => {
    const [ci, cj] = [Math.floor((x - box.x0) / cell), Math.floor((y - box.y0) / cell)]
    for (let j = Math.max(0, cj - 1); j <= Math.min(rows - 1, cj + 1); j++)
      for (let i = Math.max(0, ci - 1); i <= Math.min(cols - 1, ci + 1); i++) for (const q of bins[j * cols + i]!) if (Math.hypot(q[0] - x, q[1] - y) < d) return true
    return false
  }
  const lines: V2[][] = []
  const grow = (seed: V2): boolean => {
    if (!inside(box, seed[0], seed[1]) || near(seed[0], seed[1], gap)) return false
    const max = Math.ceil((4 * (box.x1 - box.x0 + box.y1 - box.y0)) / h)
    const own: V2[] = []
    // 제 꼬리를 무는지도 본다 (고리). 방금 지나온 몇 걸음은 빼고 견준다
    const go = (p: V2, n: number) => inside(box, p[0], p[1]) && !near(p[0], p[1], gap / 2) && !(n > 8 && own.length > 8 && own.slice(0, -8).some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < gap / 2)) && !!own.push(p)
    own.push(seed)
    const ahead = trace(f, seed, h, max, 1, go)
    const back = trace(f, seed, h, max, -1, go)
    const line = [...back.reverse(), ...ahead.slice(1)]
    if (line.length < 4) return false
    for (const p of line) bins[bin(p[0], p[1])]!.push(p)
    lines.push(line)
    return true
  }
  grow(first)
  // 그은 차례대로, 줄의 양옆에서 새 출발점을 찾는다
  for (let n = 0; n < lines.length; n++) {
    const line = lines[n]!
    for (let k = 0; k + 1 < line.length; k += 2) {
      const [a, b] = [line[k]!, line[k + 1]!]
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
      const [nx, ny] = [(-(b[1] - a[1]) / len) * gap, ((b[0] - a[0]) / len) * gap]
      grow([a[0] + nx, a[1] + ny])
      grow([a[0] - nx, a[1] - ny])
    }
  }
  return lines
}

// ── 무늬로 보기: 선 적분 합성곱 (Cabral, Leedom 1993) ────
/** 잡음 그림을 흐름을 따라 문지른다. 픽셀마다 앞뒤로 reach 걸음씩 줄을 따라가며 잡음을 평균한다. */
export function smear(f: Field, noise: Float32Array, w: number, h: number, box: Box, reach: number): Float32Array {
  const dir = heading(f)
  const px = (box.x1 - box.x0) / w // 픽셀 하나의 크기
  const out = new Float32Array(w * h)
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      let [sum, count] = [noise[j * w + i]!, 1]
      for (const way of [1, -1]) {
        let p: V2 = [box.x0 + (i + 0.5) * px, box.y0 + (j + 0.5) * px]
        for (let n = 0; n < reach; n++) {
          p = stride(dir, p, px * way, 2)
          const [a, b] = [Math.floor((p[0] - box.x0) / px), Math.floor((p[1] - box.y0) / px)]
          if (a < 0 || b < 0 || a >= w || b >= h) break
          sum += noise[b * w + a]!
          count++
        }
      }
      // 평균하면 밋밋해지므로 가운데(0.5)에서 벌려 준다
      out[j * w + i] = Math.max(0, Math.min(1, 0.5 + (sum / count - 0.5) * Math.sqrt(count) * 0.55))
    }
  return out
}

// ── 화살표가 자리에 따라 달라지는 정도 ───────────────────
/** 이웃 자리와의 차이로 만든 2×2 표: [∂u/∂x, ∂u/∂y, ∂v/∂x, ∂v/∂y] */
export function jacobian(f: Field, x: number, y: number, e = 1e-4): [number, number, number, number] {
  const [r, l, d, u] = [f(x + e, y), f(x - e, y), f(x, y + e), f(x, y - e)]
  return [(r[0] - l[0]) / (2 * e), (d[0] - u[0]) / (2 * e), (r[1] - l[1]) / (2 * e), (d[1] - u[1]) / (2 * e)]
}
/** 나가는 양에서 들어오는 양을 뺀 것. 샘이면 +, 빠져나가는 곳이면 -. */
export const divergence = (f: Field, x: number, y: number) => {
  const j = jacobian(f, x, y)
  return j[0] + j[3]
}
/** 그 자리에 놓은 바람개비가 도는 빠르기. 화면에서 시계 반대쪽이 + (y 가 아래라서 부호를 뒤집는다). */
export const curl = (f: Field, x: number, y: number) => {
  const j = jacobian(f, x, y)
  return -(j[2] - j[1])
}

// ── 멈춘 자리와 그 둘레의 생김새 ─────────────────────────
export type Kind = '안장' | '샘' | '빠지는 곳' | '풀리는 나선' | '감기는 나선' | '맴돌이'
/** 2×2 표의 고윳값으로 멈춘 자리의 갈래를 정한다. */
export function classify([a, b, c, d]: readonly number[]): { kind: Kind; real: [number, number]; turn: number } {
  const [half, det] = [(a! + d!) / 2, a! * d! - b! * c!]
  const disc = half * half - det
  if (disc >= 0) {
    const root = Math.sqrt(disc)
    const real: [number, number] = [half + root, half - root]
    return { kind: real[0] * real[1] < 0 ? '안장' : half > 0 ? '샘' : '빠지는 곳', real, turn: 0 }
  }
  const turn = Math.sqrt(-disc)
  const still = Math.abs(half) < 0.02 * turn
  return { kind: still ? '맴돌이' : half > 0 ? '풀리는 나선' : '감기는 나선', real: [half, half], turn }
}
/** 고윳값 k 에 딸린 방향 (길이 1). 이 방향의 점은 곧게 밀려나거나 곧게 끌려온다. */
export function axis([a, b, c, d]: readonly number[], k: number): V2 {
  // (표 - k) 의 두 줄 가운데 더 또렷한 줄에 수직인 방향
  const v: V2 = Math.hypot(a! - k, b!) > Math.hypot(c!, d! - k) ? [b!, k - a!] : [k - d!, c!]
  const n = Math.hypot(v[0], v[1])
  return n < 1e-12 ? [1, 0] : [v[0] / n, v[1] / n]
}
/** 빠르기가 0인 자리를 모두 찾는다. 성긴 칸마다 두 성분의 부호가 바뀌는지 보고, 거기서 뉴턴법으로 좁힌다. */
export function stops(f: Field, box: Box, n = 40): V2[] {
  const found: V2[] = []
  const [sx, sy] = [(box.x1 - box.x0) / n, (box.y1 - box.y0) / n]
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const corners = [0, 1, 2, 3].map((k) => f(box.x0 + (i + (k & 1)) * sx, box.y0 + (j + (k >> 1)) * sy))
      if ([0, 1].some((c) => corners.every((v) => v[c]! > 0) || corners.every((v) => v[c]! < 0))) continue
      let [x, y] = [box.x0 + (i + 0.5) * sx, box.y0 + (j + 0.5) * sy]
      for (let k = 0; k < 20; k++) {
        const [u, v] = f(x, y)
        const [a, b, c, d] = jacobian(f, x, y)
        const det = a * d - b * c
        if (Math.abs(det) < 1e-12) break
        x -= (d * u - b * v) / det
        y -= (a * v - c * u) / det
      }
      const [u, v] = f(x, y)
      if (Math.hypot(u, v) > 1e-6 || !inside(box, x, y) || found.some((q) => Math.hypot(q[0] - x, q[1] - y) < 1e-3)) continue
      found.push([x, y])
    }
  return found
}
/** 안장에서 뻗는 네 줄. 판을 서로 다른 흐름의 구역으로 가르는 경계다. */
export function dividers(f: Field, at: V2, box: Box, h: number): V2[][] {
  const j = jacobian(f, at[0], at[1])
  const { real } = classify(j)
  const go = (p: V2) => inside(box, p[0], p[1])
  return real.flatMap((k) => {
    const [ex, ey] = axis(j, k)
    // 밀려나는 방향은 흐름을 따라, 끌려오는 방향은 흐름을 거슬러 긋는다
    return [1, -1].map((side) => {
      const line = trace(f, [at[0] + ex * h * side, at[1] + ey * h * side], h, 1500, k > 0 ? 1 : -1, go)
      return k > 0 ? line : line.reverse() // 어느 줄이든 흐르는 쪽으로 적는다
    })
  })
}

// ── 시간에 따라 바뀌는 판 ────────────────────────────────
/** 때 t0 에 p 를 떠난 알갱이가 t1 까지 지나간 길 (유적선). */
export function pathline(f: Field, p: V2, t0: number, t1: number, h: number): V2[] {
  const line: V2[] = [p]
  for (let t = t0; t < t1 - 1e-9; t += h) line.push(stride(f, line.at(-1)!, Math.min(h, t1 - t), 4, t))
  return line
}
/** 지금(t) 이 순간, p 에서 이제까지 차례로 떠난 알갱이들이 있는 자리를 이은 줄 (유맥선). 굴뚝의 연기다. */
export function streakline(f: Field, p: V2, t: number, span: number, count: number, h: number): V2[] {
  return Array.from({ length: count + 1 }, (_, k) => pathline(f, p, t - (span * k) / count, t, h).at(-1)!)
}
