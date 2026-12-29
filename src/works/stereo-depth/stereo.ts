// 나란한 두 사진에서 깊이 재기: 픽셀마다 오른쪽 사진에서 얼마나 옆으로 갔는지 찾는다.
// 표(값비싼 정도)는 vol[(y * w + x) * D + d] 로 담는다. d 는 옆으로 간 픽셀 수(시차), 작을수록 잘 맞는다.

import type { Picture } from '../edge-detection/filter'

/** 시차 → 깊이. f 는 초점거리(픽셀), base 는 두 카메라의 사이 */
export const depthOf = (disparity: number, f: number, base: number): number => (f * base) / disparity

/** 왼쪽 픽셀 둘레의 창을 오른쪽에서 d 만큼 옆의 창과 견준다: 밝기 차이의 평균 */
export function compare(L: Picture, R: Picture, D: number, r: number): Float32Array {
  const { w, h } = L
  const vol = new Float32Array(w * h * D)
  const sum = new Float64Array((w + 1) * (h + 1)) // 네모 안의 합을 뺄셈 세 번으로 얻는 표
  for (let d = 0; d < D; d++) {
    for (let y = 0; y < h; y++) {
      let row = 0
      for (let x = 0; x < w; x++) {
        // 오른쪽 사진 밖이면 넉넉히 비싸게 친다. 너무 큰 차이는 자른다
        const e = x >= d ? Math.min(0.25, Math.abs(L.v[y * w + x]! - R.v[y * w + x - d]!)) : 0.25
        row += e
        sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1]! + row
      }
    }
    for (let y = 0; y < h; y++) {
      const [t, b] = [Math.max(0, y - r) * (w + 1), Math.min(h, y + r + 1) * (w + 1)]
      for (let x = 0; x < w; x++) {
        const [i, j] = [Math.max(0, x - r), Math.min(w, x + r + 1)]
        vol[(y * w + x) * D + d] = (sum[b + j]! - sum[b + i]! - sum[t + j]! + sum[t + i]!) / ((j - i) * ((b - t) / (w + 1)))
      }
    }
  }
  return vol
}

/** 이웃과 말을 맞추기 (반전역 정합): 여덟 방향으로 훑으며 시차가 바뀔 때마다 벌금을 물린다. 한 칸이면 p1, 그보다 크면 p2. */
export function agree(vol: Float32Array, w: number, h: number, D: number, p1: number, p2: number): Float32Array {
  const out = new Float32Array(vol.length)
  const ways = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]] as const
  const path = new Float32Array(vol.length)
  for (const [dx, dy] of ways) {
    for (let j = 0; j < h; j++) {
      const y = dy < 0 ? h - 1 - j : j
      for (let i = 0; i < w; i++) {
        const x = dx < 0 ? w - 1 - i : i
        const at = (y * w + x) * D
        const [px, py] = [x - dx, y - dy]
        if (px < 0 || py < 0 || px >= w || py >= h) {
          for (let d = 0; d < D; d++) path[at + d] = vol[at + d]!
        } else {
          const q = (py * w + px) * D
          let low = Infinity
          for (let d = 0; d < D; d++) if (path[q + d]! < low) low = path[q + d]!
          for (let d = 0; d < D; d++) {
            let best = Math.min(path[q + d]!, low + p2)
            if (d > 0) best = Math.min(best, path[q + d - 1]! + p1)
            if (d < D - 1) best = Math.min(best, path[q + d + 1]! + p1)
            path[at + d] = vol[at + d]! + best - low
          }
        }
        for (let d = 0; d < D; d++) out[at + d]! += path[at + d]!
      }
    }
  }
  return out
}

/** 픽셀마다 가장 싼 시차. 양옆 값에 포물선을 대어 한 픽셀보다 잘게 읽는다. */
export function pick(vol: Float32Array, w: number, h: number, D: number): Float32Array {
  const out = new Float32Array(w * h)
  for (let i = 0; i < w * h; i++) {
    let best = 0
    for (let d = 1; d < D; d++) if (vol[i * D + d]! < vol[i * D + best]!) best = d
    const [a, b, c] = [vol[i * D + best - 1]!, vol[i * D + best]!, vol[i * D + best + 1]!]
    const bend = a + c - 2 * b
    out[i] = best > 0 && best < D - 1 && bend > 1e-9 ? best + (a - c) / (2 * bend) : best
  }
  return out
}

/** 오른쪽에서 거꾸로 찾아도 같은 답이 나오는가. 한쪽 눈에만 보이는 곳은 여기서 걸린다 (NaN 으로 비운다). */
export function crossCheck(vol: Float32Array, left: Float32Array, w: number, h: number, D: number, slack = 1): Float32Array {
  const back = new Float32Array(vol.length).fill(1e9)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let d = 0; d < D && x + d < w; d++) back[(y * w + x) * D + d] = vol[(y * w + x + d) * D + d]!
  const right = pick(back, w, h, D)
  return left.map((d, i) => {
    const x = (i % w) - Math.round(d)
    return x >= 0 && Math.abs(right[Math.floor(i / w) * w + x]! - d) <= slack ? d : NaN
  })
}
