// 이 장의 세상: 떠 있는 섬들. 값은 재료의 번호다 (1 흙 · 2 풀 · 3 돌 · 4 줄기 · 5 잎 · 6 물 · 7 모래).

import { Bricks } from './bricks'

const hash = (x: number, y: number) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}
function noise(x: number, y: number): number {
  const [i, j] = [Math.floor(x), Math.floor(y)]
  const s = (t: number) => t * t * (3 - 2 * t)
  const [u, v] = [s(x - i), s(y - j)]
  return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v
}
const rough = (x: number, y: number) => noise(x, y) * 0.55 + noise(x * 2.1 + 7, y * 2.1) * 0.28 + noise(x * 4.3, y * 4.3 + 3) * 0.17

export function build(cells: number): { grid: Bricks; filled: number; tiles: number } {
  const grid = new Bricks(cells)
  const n = cells
  const isles = [[0.42, 0.45, 0.33, 0.42], [0.79, 0.76, 0.14, 0.62], [0.8, 0.24, 0.12, 0.34], [0.17, 0.82, 0.11, 0.7]] as const // 가운데 x z, 반지름, 높이
  let filled = 0
  const put = (x: number, y: number, z: number, v: number) => {
    if (x < 0 || y < 0 || z < 0 || x >= n || y >= n || z >= n) return
    if (grid.get(x, y, z) === 0) filled++
    grid.set(x, y, z, v)
  }
  isles.forEach(([cx, cz, r, level], k) => {
    const lake = level + 0.012
    for (let z = Math.floor((cz - r * 1.2) * n); z < (cz + r * 1.2) * n; z++)
      for (let x = Math.floor((cx - r * 1.2) * n); x < (cx + r * 1.2) * n; x++) {
        const [u, v] = [(x + 0.5) / n, (z + 0.5) / n]
        const far = Math.hypot(u - cx, v - cz) / r + (rough(u * 9 + k * 5, v * 9) - 0.5) * 0.5
        if (far >= 1) continue
        const hill = rough(u * 7 + k * 3, v * 7 + 1)
        const top = level + (hill - 0.42) * r * 0.95 * Math.min(1, (1 - far) * 3)
        const down = level - r * (0.1 + 0.95 * (1 - far) ** 0.8 * (0.55 + 0.6 * rough(u * 14, v * 14)))
        const [y0, y1] = [Math.max(0, Math.floor(down * n)), Math.floor(top * n)]
        const beach = top < lake + 0.006 && far < 0.8
        for (let y = y0; y <= y1; y++) put(x, y, z, y === y1 ? (beach ? 7 : 2) : y > y1 - Math.max(2, n * 0.012) ? 1 : 3)
        if (far < 0.72) for (let y = y1 + 1; y < lake * n; y++) put(x, y, z, 6)
      }
  })
  // 나무
  const step = 1 / 26
  for (let j = 0; j < 26; j++)
    for (let i = 0; i < 26; i++) {
      if (hash(i + 91, j) > 0.5) continue
      const [u, v] = [(i + 0.2 + 0.6 * hash(i, j + 50)) * step, (j + 0.2 + 0.6 * hash(i + 50, j)) * step]
      const [x, z] = [Math.floor(u * n), Math.floor(v * n)]
      let y = n - 1
      while (y > 0 && grid.get(x, y, z) === 0) y--
      if (y <= 0 || grid.get(x, y, z) !== 2) continue
      const tall = Math.max(2, Math.round(n * (0.025 + 0.02 * hash(i, j))))
      const r = tall * 0.62
      for (let k = 1; k <= tall; k++) put(x, y + k, z, 4)
      for (let c = -Math.ceil(r); c <= r; c++)
        for (let b = -Math.ceil(r); b <= r; b++)
          for (let a = -Math.ceil(r); a <= r; a++) if (Math.hypot(a, b * 0.85, c) < r) put(x + a, y + tall + b, z + c, 5)
    }
  const tiles = grid.prune()
  return { grid, filled, tiles }
}
