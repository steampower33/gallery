// 블록 압축: 가로세로 네 텍셀씩 묶어 8바이트나 16바이트로 줄인다. 만든 바이트는 그대로 GPU 에 올릴 수 있다.

export type Color = number[] // 채널 넷, 0..255
export type Block = Color[] // 텍셀 16개

// ---- 끝점 고르기 ----

const dot = (a: Color, b: Color, n: number) => {
  let s = 0
  for (let k = 0; k < n; k++) s += a[k]! * b[k]!
  return s
}
/** 색들이 가장 길게 늘어선 방향. 흩어진 정도를 적은 행렬을 거듭 곱하면 그쪽으로 모인다. */
function mainAxis(colors: Block, mean: Color, n: number): Color {
  const m = Array.from({ length: n * n }, () => 0)
  for (const c of colors) for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) m[i * n + j]! += (c[i]! - mean[i]!) * (c[j]! - mean[j]!)
  let v = [1, 0.9, 0.8, 0.7].slice(0, n)
  for (let k = 0; k < 8; k++) {
    const next = v.map((_, i) => v.reduce((s, x, j) => s + m[i * n + j]! * x, 0))
    const l = Math.hypot(...next)
    if (l < 1e-6) return v
    v = next.map((x) => x / l)
  }
  return v
}
/**
 * 블록의 색들을 두 끝점과 그 사이로 나타낸다. n 은 채널 수.
 * how: 0 채널마다 가장 작은 값과 큰 값, 1 늘어선 방향의 양 끝, 2 거기서 최소 제곱으로 다듬기
 */
export function endpoints(colors: Block, n: number, how: number, weights: readonly number[], snap: (c: Color, which: number) => Color): [Color, Color] {
  const low = Array.from({ length: n }, (_, k) => Math.min(...colors.map((c) => c[k]!)))
  const high = Array.from({ length: n }, (_, k) => Math.max(...colors.map((c) => c[k]!)))
  if (how === 0) return [high, low]
  const mean = low.map((_, k) => colors.reduce((s, c) => s + c[k]!, 0) / colors.length)
  const axis = mainAxis(colors, mean, n)
  const along = colors.map((c) => dot(c, axis, n))
  let a = [...colors[along.indexOf(Math.max(...along))]!]
  let b = [...colors[along.indexOf(Math.min(...along))]!]
  if (how === 1) return [a, b]
  let best: [Color, Color] = [a, b]
  let least = Infinity
  for (let pass = 0; pass < 5; pass++) {
    // 지금 끝점으로 번호를 매겨 보고,
    const steps = weights.map((w) => snap(a, 0).map((v, k) => v * (1 - w) + snap(b, 1)[k]! * w))
    let error = 0
    const w = colors.map((c) => {
      let [near, at] = [Infinity, 0]
      steps.forEach((s, i) => {
        let d = 0
        for (let k = 0; k < n; k++) d += (c[k]! - s[k]!) ** 2
        if (d < near) [near, at] = [d, i]
      })
      error += near
      return weights[at]!
    })
    if (error < least) [least, best] = [error, [a, b]]
    // 그 번호를 그대로 두었을 때 가장 덜 틀리는 끝점을 식으로 구한다
    let [aa, ab, bb] = [0, 0, 0]
    for (const t of w) (aa += (1 - t) ** 2), (ab += t * (1 - t)), (bb += t * t)
    const det = aa * bb - ab * ab
    if (Math.abs(det) < 1e-6) break
    const solve = (p: number, q: number) =>
      low.map((_, k) => Math.max(0, Math.min(255, colors.reduce((s, c, i) => s + c[k]! * (p * (1 - w[i]!) + q * w[i]!), 0) / det)))
    ;[a, b] = [solve(bb, -ab), solve(-ab, aa)]
  }
  return best
}
const pick = (c: Color, palette: Block, n: number) => {
  let [near, at] = [Infinity, 0]
  palette.forEach((p, i) => {
    let d = 0
    for (let k = 0; k < n; k++) d += (c[k]! - p[k]!) ** 2
    if (d < near) [near, at] = [d, i]
  })
  return at
}

// ---- BC1: 색 둘 (5·6·5비트) + 번호 16개 (2비트) = 8바이트 ----

export const to565 = (c: Color) => (Math.round((c[0]! * 31) / 255) << 11) | (Math.round((c[1]! * 63) / 255) << 5) | Math.round((c[2]! * 31) / 255)
export const from565 = (v: number): Color => {
  const [r, g, b] = [v >> 11, (v >> 5) & 63, v & 31]
  return [(r << 3) | (r >> 2), (g << 2) | (g >> 4), (b << 3) | (b >> 2), 255]
}
/** 두 색에서 나오는 네 색. 첫 수가 크면 사이를 셋으로 나누고, 아니면 한가운데 하나와 투명. */
export function palette1(c0: number, c1: number, always4 = false): Block {
  const [a, b] = [from565(c0), from565(c1)]
  const mix = (p: number, q: number, d: number): Color => a.map((v, k) => (v * p + b[k]! * q) / d)
  return c0 > c1 || always4 ? [a, b, mix(2, 1, 3), mix(1, 2, 3)] : [a, b, mix(1, 1, 2), [0, 0, 0, 0]]
}
export function encodeBC1(t: Block, how: number, holes = false): Uint8Array {
  const out = new Uint8Array(8)
  const view = new DataView(out.buffer)
  const clear = holes && t.some((c) => c[3]! < 128)
  const solid = clear ? t.filter((c) => c[3]! >= 128) : t
  let [c0, c1] = [0, 0]
  if (solid.length > 0) {
    const weights = clear ? [0, 0.5, 1] : [0, 1 / 3, 2 / 3, 1]
    const [a, b] = endpoints(solid, 3, how, weights, (c) => from565(to565(c)))
    ;[c0, c1] = [to565(a), to565(b)]
  }
  if (clear ? c0 > c1 : c0 < c1) [c0, c1] = [c1, c0] // 두 수의 순서가 곧 '투명이 있는가' 다
  const palette = palette1(c0, c1)
  const usable = c0 > c1 ? palette : palette.slice(0, 3)
  let bits = 0
  t.forEach((c, i) => (bits |= (clear && c[3]! < 128 ? 3 : pick(c, usable, 3)) << (i * 2)))
  view.setUint16(0, c0, true)
  view.setUint16(2, c1, true)
  view.setUint32(4, bits >>> 0, true)
  return out
}
export function decodeBC1(b: Uint8Array, always4 = false): Block {
  const v = new DataView(b.buffer, b.byteOffset)
  const palette = palette1(v.getUint16(0, true), v.getUint16(2, true), always4)
  const bits = v.getUint32(4, true)
  return Array.from({ length: 16 }, (_, i) => [...palette[(bits >>> (i * 2)) & 3]!])
}

// ---- BC4: 값 하나짜리. 끝점 둘 (8비트) + 번호 16개 (3비트) = 8바이트 ----

export const palette4 = (a: number, b: number) =>
  a > b ? [a, b, ...[1, 2, 3, 4, 5, 6].map((i) => (a * (7 - i) + b * i) / 7)] : [a, b, ...[1, 2, 3, 4].map((i) => (a * (5 - i) + b * i) / 5), 0, 255]
export function encodeBC4(values: number[]): Uint8Array {
  const [a, b] = [Math.max(...values), Math.min(...values)]
  const palette = palette4(a, b).map((v) => [v])
  const out = new Uint8Array(8)
  out[0] = a
  out[1] = b
  let bits = 0n
  values.forEach((v, i) => (bits |= BigInt(pick([v], a > b ? palette : palette.slice(0, 1), 1)) << BigInt(i * 3)))
  for (let k = 0; k < 6; k++) out[2 + k] = Number((bits >> BigInt(k * 8)) & 255n)
  return out
}
export function decodeBC4(b: Uint8Array): number[] {
  const palette = palette4(b[0]!, b[1]!)
  let bits = 0n
  for (let k = 0; k < 6; k++) bits |= BigInt(b[2 + k]!) << BigInt(k * 8)
  return Array.from({ length: 16 }, (_, i) => palette[Number((bits >> BigInt(i * 3)) & 7n)]!)
}

// ---- BC7 의 여섯째 방식: 끝점 둘 (채널마다 7비트 + 공통 1비트) + 번호 16개 (4비트) = 16바이트 ----

const W16 = [0, 4, 9, 13, 17, 21, 26, 30, 34, 38, 43, 47, 51, 55, 60, 64]
/** 7비트로 줄인다. 맨 아랫자리는 네 채널이 함께 쓴다. */
function seven(c: Color): { v: number[]; p: number } {
  const tries = [0, 1].map((p) => {
    const v = c.map((x) => Math.max(0, Math.min(127, Math.round((x - p) / 2))))
    return { v, p, e: v.reduce((s, x, k) => s + (x * 2 + p - c[k]!) ** 2, 0) }
  })
  return tries[0]!.e <= tries[1]!.e ? tries[0]! : tries[1]!
}
const wide = (s: { v: number[]; p: number }): Color => s.v.map((x) => x * 2 + s.p)
const palette7 = (a: Color, b: Color): Block => W16.map((w) => a.map((v, k) => (v * (64 - w) + b[k]! * w + 32) >> 6))
export function encodeBC7(t: Block): Uint8Array {
  const [x, y] = endpoints(t, 4, 2, W16.map((w) => w / 64), (c) => wide(seven(c)))
  let [a, b] = [seven(x), seven(y)]
  let index = t.map((c) => pick(c, palette7(wide(a), wide(b)), 4))
  if (index[0]! > 7) {
    // 첫 번호의 맨 윗자리는 언제나 0 으로 약속하고 적지 않는다. 그렇지 않으면 끝점을 맞바꾼다.
    ;[a, b] = [b, a]
    index = index.map((i) => 15 - i)
  }
  let bits = 1n << 6n // 여섯째 방식이라는 표시
  let at = 7n
  const put = (v: number, n: number) => {
    bits |= BigInt(v) << at
    at += BigInt(n)
  }
  for (let k = 0; k < 4; k++) put(a.v[k]!, 7), put(b.v[k]!, 7)
  put(a.p, 1)
  put(b.p, 1)
  index.forEach((i, k) => put(i, k === 0 ? 3 : 4))
  return Uint8Array.from({ length: 16 }, (_, k) => Number((bits >> BigInt(k * 8)) & 255n))
}
export function decodeBC7(b: Uint8Array): Block {
  let bits = 0n
  b.forEach((v, k) => (bits |= BigInt(v) << BigInt(k * 8)))
  let at = 7n
  const get = (n: number) => {
    const v = Number((bits >> at) & ((1n << BigInt(n)) - 1n))
    at += BigInt(n)
    return v
  }
  const [a, c]: [number[], number[]] = [[], []]
  for (let k = 0; k < 4; k++) a.push(get(7)), c.push(get(7))
  const [p, q] = [get(1), get(1)]
  const palette = palette7(wide({ v: a, p }), wide({ v: c, p: q }))
  return Array.from({ length: 16 }, (_, k) => [...palette[get(k === 0 ? 3 : 4)]!])
}
