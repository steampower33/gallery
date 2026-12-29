// 이 장에서 쓰는 글자 셋의 윤곽 (직접 그렸다) 과, 거리장 텍스처 만들기.
import { distance, paint, threeDistances, trace, type Curve, type Outline } from './glyph'

const GA: Outline[] = [
  [[0.1, 0.59, 1], [0.1, 0.685, 1], [0.5, 0.685, 1], [0.5, 0.3, 0], [0.12, 0.1, 1], [0.07, 0.19, 1], [0.37, 0.35, 0], [0.385, 0.59, 1]],
  [[0.64, -0.06, 1], [0.64, 0.78, 1], [0.75, 0.78, 1], [0.75, 0.43, 1], [0.9, 0.43, 1], [0.9, 0.335, 1], [0.75, 0.335, 1], [0.75, -0.06, 1]],
]
const R: Outline[] = [
  [[0.16, 0, 1], [0.16, 0.72, 1], [0.44, 0.72, 1], [0.66, 0.72, 0], [0.66, 0.51, 1], [0.66, 0.34, 0], [0.5, 0.31, 1], [0.7, 0, 1], [0.57, 0, 1], [0.385, 0.295, 1], [0.275, 0.295, 1], [0.275, 0, 1]],
  [[0.275, 0.395, 1], [0.43, 0.395, 1], [0.545, 0.395, 0], [0.545, 0.51, 1], [0.545, 0.62, 0], [0.43, 0.62, 1], [0.275, 0.62, 1]],
]
const E: Outline[] = [
  [[0.72, 0.25, 1], [0.27, 0.25, 1], [0.29, 0.09, 0], [0.46, 0.09, 1], [0.56, 0.09, 0], [0.63, 0.17, 1], [0.71, 0.1, 1], [0.61, -0.01, 0], [0.45, -0.01, 1], [0.16, -0.01, 0], [0.16, 0.29, 1], [0.16, 0.59, 0], [0.44, 0.59, 1], [0.72, 0.59, 0], [0.72, 0.29, 1]],
  [[0.275, 0.34, 1], [0.605, 0.34, 1], [0.59, 0.49, 0], [0.44, 0.49, 1], [0.295, 0.49, 0]],
]
export const GLYPHS: Curve[][] = [GA, R, E].map((g) => g.flatMap((c) => paint(trace(c))))
export const RANGE = 0.25 // 텍스처의 0 에서 1 이 덮는 거리 (글자 크기에 대한 비율)
/** 글자 칸: 가로 0..1, 세로 -0.14..0.86 */
export const LOW = -0.14

/** size x size 텍셀. rgb 는 채널 셋의 거리, a 는 보통의 거리. bitmap 은 텍셀이 덮인 정도. */
export function bake(curves: readonly Curve[], size: number): { field: Uint8Array; bitmap: Uint8Array } {
  const field = new Uint8Array(size * size * 4)
  const bitmap = new Uint8Array(size * size * 4)
  const store = (d: number) => Math.round(Math.max(0, Math.min(1, d / RANGE + 0.5)) * 255)
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const p: [number, number] = [(x + 0.5) / size, LOW + (y + 0.5) / size]
      const i = (y * size + x) * 4
      const d = distance(curves, p)
      const three = threeDistances(curves, p)
      field.set([...three.map(store), store(d)], i)
      bitmap[i] = Math.round(Math.max(0, Math.min(1, d * size + 0.5)) * 255)
    }
  return { field, bitmap }
}
/** 이중 선형으로 읽어 덮인 정도를 구한다. 표를 만들 때만 쓴다. */
export function read(tex: Uint8Array, size: number, x: number, y: number): number[] {
  const [u, v] = [x * size - 0.5, (y - LOW) * size - 0.5]
  const [i, j] = [Math.floor(u), Math.floor(v)]
  const c = (a: number) => Math.max(0, Math.min(size - 1, a))
  return [0, 1, 2, 3].map((k) => {
    const g = (a: number, b: number) => tex[(c(b) * size + c(a)) * 4 + k]! / 255
    return (g(i, j) * (1 - u + i) + g(i + 1, j) * (u - i)) * (1 - v + j) + (g(i, j + 1) * (1 - u + i) + g(i + 1, j + 1) * (u - i)) * (v - j)
  })
}


// ---- 화면의 글꼴로 그린 그림에서 거리장 만들기 ----

/** 한 줄에서, 저마다 높이가 다른 포물선들의 아래쪽 테두리. 거리의 제곱이 선형 시간에 나온다. */
function sweep(f: Float32Array, n: number, start: number, step: number, d: Float32Array, v: Int32Array, z: Float32Array): void {
  let k = 0
  v[0] = 0
  z[0] = -Infinity
  z[1] = Infinity
  for (let q = 1; q < n; q++) {
    const fq = f[start + q * step]! + q * q
    let s = 0
    for (;;) {
      const p = v[k]!
      s = (fq - f[start + p * step]! - p * p) / (2 * q - 2 * p)
      if (s > z[k]!) break
      k--
    }
    v[++k] = q
    z[k] = s
    z[k + 1] = Infinity
  }
  k = 0
  for (let q = 0; q < n; q++) {
    while (z[k + 1]! < q) k++
    d[q] = (q - v[k]!) ** 2 + f[start + v[k]! * step]!
  }
  for (let q = 0; q < n; q++) f[start + q * step] = d[q]!
}
/** 글줄을 크게 그려 거리장으로 줄인다. shrink 배 작은 텍스처가 나온다. */
export function bakeLines(w: number, h: number, shrink: number, spread: number, paintText: (c: CanvasRenderingContext2D) => void): { data: Uint8Array; w: number; h: number } {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const c = canvas.getContext('2d', { willReadFrequently: true })!
  paintText(c)
  const px = c.getImageData(0, 0, w, h).data
  const field = (want: boolean) => {
    const f = new Float32Array(w * h)
    for (let i = 0; i < f.length; i++) f[i] = px[i * 4 + 3]! > 127 === want ? 0 : 1e9
    const n = Math.max(w, h)
    const [d, v, z] = [new Float32Array(n), new Int32Array(n), new Float32Array(n + 1)]
    for (let x = 0; x < w; x++) sweep(f, h, x, w, d, v, z)
    for (let y = 0; y < h; y++) sweep(f, w, y * w, 1, d, v, z)
    return f
  }
  const [out, inn] = [field(true), field(false)]
  const [W, H] = [w / shrink, h / shrink]
  const data = new Uint8Array(W * H * 4)
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let [d, cover] = [0, 0]
      for (let j = 0; j < shrink; j++)
        for (let i = 0; i < shrink; i++) {
          const k = (y * shrink + j) * w + x * shrink + i
          d += Math.sqrt(inn[k]!) - Math.sqrt(out[k]!)
          cover += px[k * 4 + 3]!
        }
      const s = shrink * shrink
      const i = (y * W + x) * 4
      data[i] = cover / s
      data[i + 3] = Math.round(Math.max(0, Math.min(1, d / s / spread + 0.5)) * 255)
    }
  return { data, w: W, h: H }
}
