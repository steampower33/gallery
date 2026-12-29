// 손글씨 비슷한 숫자를 붓질로 만들어 낸다. 비뚤어지고 굵기가 다른 숫자가 끝없이 나온다.

export const N = 20
export type Stroke = [number, number][]
const arc = (cx: number, cy: number, rx: number, ry: number, a: number, b: number, n = 14): Stroke => Array.from({ length: n + 1 }, (_, i) => {
  const t = ((a + ((b - a) * i) / n) * Math.PI) / 180
  return [cx + rx * Math.cos(t), cy + ry * Math.sin(t)]
})
/** 0 에서 1 사이의 네모에 적은 붓길. y 는 아래로 간다 */
const SHAPES: Stroke[][][] = [
  [[arc(0.5, 0.5, 0.3, 0.44, -90, 270, 24)]],
  [[[[0.52, 0.06], [0.52, 0.94]]], [[[0.32, 0.26], [0.54, 0.06], [0.54, 0.94]]]],
  [[[...arc(0.48, 0.3, 0.28, 0.24, -170, 30), [0.2, 0.92], [0.8, 0.92]]]],
  [[[...arc(0.44, 0.28, 0.28, 0.21, -140, 90), ...arc(0.44, 0.71, 0.32, 0.23, -90, 140)]]],
  [[[[0.6, 0.06], [0.16, 0.64], [0.84, 0.64]], [[0.64, 0.36], [0.64, 0.95]]], [[[0.26, 0.08], [0.22, 0.52], [0.76, 0.52]], [[0.74, 0.08], [0.72, 0.95]]]],
  [[[[0.76, 0.08], [0.3, 0.08], [0.25, 0.46], ...arc(0.47, 0.66, 0.31, 0.26, -130, 140)]]],
  [[[[0.66, 0.06], [0.38, 0.32], ...arc(0.5, 0.68, 0.28, 0.25, -170, 190, 20)]]],
  [[[[0.18, 0.08], [0.82, 0.08], [0.42, 0.95]]], [[[0.18, 0.08], [0.82, 0.08], [0.42, 0.95]], [[0.32, 0.5], [0.72, 0.5]]]],
  [[[...arc(0.5, 0.28, 0.24, 0.21, 90, 450, 20)], [...arc(0.5, 0.71, 0.29, 0.23, -90, 270, 20)]]],
  [[[...arc(0.48, 0.3, 0.26, 0.23, 0, 360, 20), [0.74, 0.3], [0.7, 0.62], [0.56, 0.95]]]],
]

/** 붓길에서 떨어진 거리로 칠한다 */
export function ink(strokes: readonly Stroke[], thick: number): Float64Array {
  const out = new Float64Array(N * N)
  for (const s of strokes)
    for (let k = 0; k < Math.max(1, s.length - 1); k++) {
      const [a, b] = [s[k]!, s[Math.min(k + 1, s.length - 1)]!]
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]]
      const l = dx * dx + dy * dy || 1e-9
      for (let y = Math.max(0, Math.floor(Math.min(a[1], b[1]) - thick - 1)); y <= Math.min(N - 1, Math.max(a[1], b[1]) + thick + 1); y++)
        for (let x = Math.max(0, Math.floor(Math.min(a[0], b[0]) - thick - 1)); x <= Math.min(N - 1, Math.max(a[0], b[0]) + thick + 1); x++) {
          const t = Math.max(0, Math.min(1, ((x + 0.5 - a[0]) * dx + (y + 0.5 - a[1]) * dy) / l))
          const v = Math.max(0, Math.min(1, thick + 0.5 - Math.hypot(x + 0.5 - a[0] - dx * t, y + 0.5 - a[1] - dy * t)))
          if (v > out[y * N + x]!) out[y * N + x] = v
        }
    }
  return out
}

/** 숫자 하나를 쓴다. wild 는 얼마나 제멋대로 쓰는지, (sx, sy) 는 한가운데에서 옮긴 픽셀 수다. */
export function write(digit: number, dice: () => number, wild = 1, sx = 0, sy = 0): Float64Array {
  const kinds = SHAPES[digit]!
  const shape = kinds[Math.floor(dice() * kinds.length)]!
  const u = () => (dice() * 2 - 1) * wild
  const [turn, lean, wide, tall] = [u() * 0.24, u() * 0.28, 11.5 + u() * 2.4, 14 + u() * 1.8]
  const [bx, by, p, q, ox, oy] = [u() * 0.07, u() * 0.07, dice() * 6.3, dice() * 6.3, u() * 1.3, u() * 1.1]
  const [c, s] = [Math.cos(turn), Math.sin(turn)]
  const put = ([x, y]: [number, number]): [number, number] => {
    const a = (x - 0.5 + bx * Math.sin(y * 5 + p) + lean * (0.5 - y)) * wide
    const b = (y - 0.5 + by * Math.sin(x * 5 + q)) * tall
    return [N / 2 + c * a - s * b + sx + ox, N / 2 + s * a + c * b + sy + oy]
  }
  return ink(shape.map((k) => k.map(put)), 0.75 + dice() * 0.65 * wild)
}

/** 화면에 그은 붓길을 한가운데로 옮기고 크기를 맞춘다 */
export function tidy(strokes: readonly Stroke[]): Float64Array {
  const all = strokes.flat()
  if (!all.length) return new Float64Array(N * N)
  const [x0, x1, y0, y1] = [Math.min(...all.map((p) => p[0])), Math.max(...all.map((p) => p[0])), Math.min(...all.map((p) => p[1])), Math.max(...all.map((p) => p[1]))]
  const k = Math.min(14 / Math.max(1e-3, y1 - y0), 13 / Math.max(1e-3, x1 - x0))
  return ink(strokes.map((s) => s.map(([x, y]): [number, number] => [N / 2 + (x - (x0 + x1) / 2) * k, N / 2 + (y - (y0 + y1) / 2) * k])), 1.1)
}
