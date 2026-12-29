// 이웃 픽셀을 섞는 셈(합성곱)과 그것으로 만드는 에지 검출기. 사진은 밝기 0~1 의 줄이다.

export interface Picture { w: number; h: number; v: Float32Array }
export interface Kernel { size: number; k: readonly number[] }

/** 커널을 사진 위로 밀고 다니며, 겹친 픽셀끼리 곱해서 더한다. 사진 밖은 가장자리 픽셀이 이어진다고 본다.
 *  (엄밀한 합성곱은 커널을 뒤집어서 곱한다. 여기처럼 뒤집지 않는 것은 상관이라고 부르는데, 신경망에서도 이쪽을 합성곱이라고 한다.) */
export function convolve({ w, h, v }: Picture, { size, k }: Kernel): Picture {
  const out = new Float32Array(w * h)
  const half = (size - 1) / 2
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let sum = 0
      for (let j = 0; j < size; j++)
        for (let i = 0; i < size; i++) {
          const px = Math.max(0, Math.min(w - 1, x + i - half))
          const py = Math.max(0, Math.min(h - 1, y + j - half))
          sum += k[j * size + i]! * v[py * w + px]!
        }
      out[y * w + x] = sum
    }
  return { w, h, v: out }
}

/** 한 줄짜리 커널을 가로로 한 번, 세로로 한 번. 같은 결과를 훨씬 적은 곱셈으로 얻는다. */
export function twice({ w, h, v }: Picture, line: readonly number[]): Picture {
  const half = (line.length - 1) / 2
  const pass = (from: Float32Array, dx: number, dy: number) =>
    from.map((_, i) => {
      const [x, y] = [i % w, Math.floor(i / w)]
      return line.reduce((s, k, j) => s + k * from[Math.max(0, Math.min(h - 1, y + (j - half) * dy)) * w + Math.max(0, Math.min(w - 1, x + (j - half) * dx))]!, 0)
    })
  return { w, h, v: pass(pass(v, 1, 0), 0, 1) }
}
/** 종 모양의 한 줄. 합이 1이라 밝기가 그대로다. */
export function bell(sigma: number): number[] {
  const half = Math.max(1, Math.ceil(sigma * 2.6))
  const line = Array.from({ length: half * 2 + 1 }, (_, i) => Math.exp(-((i - half) ** 2) / (2 * sigma * sigma)))
  const sum = line.reduce((a, b) => a + b, 0)
  return line.map((v) => v / sum)
}

/** 소벨: 가로로는 양옆의 차이, 세로로는 1:2:1 로 섞기. 8로 나누면 한 픽셀에 밝기가 얼마나 변하는지가 된다. */
export const SOBEL_X: Kernel = { size: 3, k: [-1, 0, 1, -2, 0, 2, -1, 0, 1].map((v) => v / 8) }
export const SOBEL_Y: Kernel = { size: 3, k: [-1, -2, -1, 0, 0, 0, 1, 2, 1].map((v) => v / 8) }

export interface Slopes { gx: Picture; gy: Picture; size: Picture }
/** 밝기가 가장 빨리 변하는 쪽과 그 빠르기 */
export function slopes(p: Picture): Slopes {
  const [gx, gy] = [convolve(p, SOBEL_X), convolve(p, SOBEL_Y)]
  return { gx, gy, size: { ...p, v: gx.v.map((v, i) => Math.hypot(v, gy.v[i]!)) } }
}

/** 능선만 남기기: 변하는 방향으로 앞뒤 픽셀과 견줘 내가 가장 크지 않으면 지운다. */
export function ridge({ gx, gy, size }: Slopes): Picture {
  const { w, h, v } = size
  const out = new Float32Array(w * h)
  // 픽셀 사이의 값은 네 이웃을 섞어서 읽는다
  const read = (x: number, y: number) => {
    const [i, j] = [Math.floor(x), Math.floor(y)]
    const [a, b] = [x - i, y - j]
    const at = (s: number, t: number) => v[t * w + s] ?? 0
    return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b
  }
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x
      const m = v[i]!
      if (m < 1e-6) continue
      const [dx, dy] = [gx.v[i]! / m, gy.v[i]! / m]
      if (m >= read(x + dx, y + dy) && m > read(x - dx, y - dy)) out[i] = m
    }
  return { w, h, v: out }
}

/** 두 문턱: high 를 넘으면 에지. low 와 high 사이면 에지에 이어져 있을 때만 에지다. 0 아님, 1 약한 채로 버려짐, 2 이어져서 살아남음, 3 강함 */
export function link({ w, h, v }: Picture, low: number, high: number): Uint8Array {
  const out = new Uint8Array(w * h)
  const queue: number[] = []
  v.forEach((m, i) => {
    if (m >= high) {
      out[i] = 3
      queue.push(i)
    } else if (m >= low) out[i] = 1
  })
  while (queue.length) {
    const i = queue.pop()!
    for (const [dx, dy] of [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]] as const) {
      const [x, y] = [(i % w) + dx, Math.floor(i / w) + dy]
      if (x < 0 || y < 0 || x >= w || y >= h || out[y * w + x] !== 1) continue
      out[y * w + x] = 2
      queue.push(y * w + x)
    }
  }
  return out
}

/** 캐니: 뭉개고, 기울기를 재고, 능선만 남기고, 두 문턱으로 잇는다. */
export function canny(p: Picture, sigma: number, low: number, high: number): Uint8Array {
  return link(ridge(slopes(twice(p, bell(sigma)))), low, high)
}
