// 데칼 그림 여덟 장. 저마다 색과 가림 (rgba), 그리고 법선과 거칠기 (rgba) 를 셈으로 만든다.
export const SIZE = 256
export const LAYERS = 8
export const NAMES = ['페인트', '총알 자국', '금', '포스터', '화살표', '웅덩이', '별 낙서', '바둑판'] as const

const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
const hash = (x: number, y: number) => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453
  return s - Math.floor(s)
}
const noise = (x: number, y: number) => {
  const [i, j] = [Math.floor(x), Math.floor(y)]
  const [u, v] = [smooth(0, 1, x - i), smooth(0, 1, y - j)]
  return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v
}
const cloud = (x: number, y: number) => noise(x, y) * 0.5 + noise(x * 2.1, y * 2.1) * 0.3 + noise(x * 4.3, y * 4.3) * 0.2

interface Spot { a: number; h: number; c: [number, number, number]; r: number }
/** 가운데가 0 인 자리 (-1..1) 에서의 가림, 높이, 색, 거칠기. */
function spot(layer: number, x: number, y: number): Spot {
  const d = Math.hypot(x, y)
  const t = Math.atan2(y, x)
  if (layer === 0) {
    // 튄 페인트: 울퉁불퉁한 둥근 자리와 둘레의 방울
    let f = 0.5 + 0.13 * Math.sin(t * 5 + 1) + 0.09 * Math.sin(t * 9 + 2.3) + 0.07 * Math.sin(t * 17) - d
    for (let i = 0; i < 22; i++) {
      const [q, r] = [i * 2.39996 + hash(i, 3), 0.62 + hash(i, 1) * 0.32]
      f = Math.max(f, 0.02 + hash(i, 2) * 0.055 - Math.hypot(x - Math.cos(q) * r, y - Math.sin(q) * r))
    }
    return { a: smooth(-0.004, 0.012, f), h: 0.5 * smooth(0, 0.09, f), c: [1, 1, 1], r: 0.25 }
  }
  if (layer === 1) {
    const e = d + 0.07 * Math.sin(t * 7) + 0.05 * Math.sin(t * 13 + 1)
    const hole = smooth(0.3, 0.12, e)
    const chip = smooth(0.78, 0.6, e)
    const g = 0.62 - 0.55 * hole + 0.16 * noise(x * 9, y * 9)
    return { a: chip, h: -0.9 * hole - 0.35 * chip * smooth(0.8, 0.35, e), c: [g, g * 0.96, g * 0.9], r: 0.9 }
  }
  if (layer === 2) {
    // 금: 구불구불한 줄기와 가지
    const line = (px: number, py: number, w: number) => smooth(w, w * 0.25, Math.abs(px + 0.16 * (cloud(py * 2.3 + 5, 1) - 0.5) * 4 * 0.5))
    const main = line(x, y, 0.05 * (1.05 - Math.abs(y))) * smooth(1, 0.8, Math.abs(y))
    const [bx, by] = [x * 0.75 - y * 0.66 - 0.05, x * 0.66 + y * 0.75]
    const side = line(bx, by, 0.035 * (1 - by)) * smooth(0, 0.08, by) * smooth(0.9, 0.6, by)
    const [cx, cy] = [x * 0.7 + y * 0.71 + 0.12, -x * 0.71 + y * 0.7]
    const other = line(cx, cy, 0.03 * (1 - cy)) * smooth(0.02, 0.1, cy) * smooth(0.8, 0.5, cy)
    const f = Math.max(main, side, other)
    return { a: f, h: -f, c: [0.09, 0.08, 0.08], r: 1 }
  }
  if (layer === 4) {
    const head = y > 0.05 ? smooth(0.02, 0, Math.abs(x) - (0.9 - y) * 0.72) : 0
    const tail = y <= 0.12 && y > -0.9 && Math.abs(x) < 0.2 ? 1 : 0
    const worn = smooth(0.28, 0.44, cloud(x * 5 + 9, y * 5))
    return { a: Math.max(head, tail) * worn, h: 0.12, c: [0.95, 0.94, 0.88], r: 0.6 }
  }
  if (layer === 5) {
    const f = 0.86 - d + 0.5 * (cloud(x * 2.2 + 3, y * 2.2) - 0.5)
    return { a: 0.82 * smooth(0.02, 0.14, f), h: 0, c: [0.3, 0.31, 0.33], r: 0.03 }
  }
  if (layer === 6) {
    const k = ((t + Math.PI / 2 + Math.PI * 2) % ((Math.PI * 2) / 5)) - Math.PI / 5
    const r = 0.38 / Math.cos(Math.abs(Math.abs(k) - Math.PI / 5) - 0.0) // 별의 안쪽 마디까지의 거리에서 출발
    const star = 0.92 - d * (1 + 1.35 * (1 - Math.abs(k) / (Math.PI / 5))) + r * 0.02
    const spray = smooth(-0.05, 0.07, star + 0.16 * (noise(x * 26, y * 26) - 0.5) * smooth(0.12, -0.05, star))
    const inner = smooth(0.17, 0.23, star)
    return { a: spray, h: 0.05, c: inner > 0.5 ? [1, 0.84, 0.25] : [0.9, 0.2, 0.36], r: 0.5 }
  }
  const on = (Math.floor((x + 1) * 8) + Math.floor((y + 1) * 8)) & 1
  return { a: Math.max(Math.abs(x), Math.abs(y)) < 0.97 ? 1 : 0, h: 0, c: on ? [0.95, 0.95, 0.95] : [0.08, 0.1, 0.16], r: 0.5 }
}

function poster(): Uint8ClampedArray {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = SIZE
  const c = canvas.getContext('2d')!
  c.fillStyle = '#efe3c4'
  c.fillRect(30, 6, 196, 244)
  c.fillStyle = '#d8442f'
  c.beginPath()
  c.arc(128, 98, 62, 0, 7)
  c.fill()
  c.fillStyle = '#20304e'
  for (let i = 0; i < 6; i++) c.fillRect(44, 104 + i * 11, 168, 5)
  c.textAlign = 'center'
  c.font = '800 44px Pretendard, "Malgun Gothic", sans-serif'
  c.fillText('그래픽스', 128, 214)
  c.font = '700 16px Pretendard, "Malgun Gothic", sans-serif'
  c.fillText('데칼 전시회', 128, 239)
  return c.getImageData(0, 0, SIZE, SIZE).data
}

/** 밉 단계를 모두 만든다. out[mip] 은 여덟 장을 이어 붙인 것이다. */
function chain(base: Uint8Array): Uint8Array[] {
  const out = [base]
  for (let n = SIZE / 2; n >= 1; n /= 2) {
    const from = out.at(-1)!
    const to = new Uint8Array(n * n * 4 * LAYERS)
    const m = n * 2
    for (let z = 0; z < LAYERS; z++)
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++)
          for (let k = 0; k < 4; k++) {
            const at = (i: number, j: number) => from[(z * m * m + (y * 2 + j) * m + x * 2 + i) * 4 + k]!
            to[(z * n * n + y * n + x) * 4 + k] = (at(0, 0) + at(1, 0) + at(0, 1) + at(1, 1) + 2) >> 2
          }
    out.push(to)
  }
  return out
}

export function makeStickers(): { color: Uint8Array[]; bump: Uint8Array[] } {
  const color = new Uint8Array(SIZE * SIZE * 4 * LAYERS)
  const bump = new Uint8Array(SIZE * SIZE * 4 * LAYERS)
  const print = poster()
  for (let z = 0; z < LAYERS; z++) {
    const height = new Float32Array(SIZE * SIZE)
    for (let j = 0; j < SIZE; j++)
      for (let i = 0; i < SIZE; i++) {
        const k = j * SIZE + i
        const o = (z * SIZE * SIZE + k) * 4
        if (z === 3) {
          const fold = 0.06 * Math.abs(Math.sin((i / SIZE) * 9.4)) + 0.05 * Math.abs(Math.sin((j / SIZE) * 6.3))
          height[k] = fold
          color.set([print[k * 4]!, print[k * 4 + 1]!, print[k * 4 + 2]!, print[k * 4 + 3]!], o)
          bump[o + 3] = 200
          continue
        }
        const s = spot(z, ((i + 0.5) / SIZE) * 2 - 1, 1 - ((j + 0.5) / SIZE) * 2)
        height[k] = s.h
        color.set([...s.c.map((v) => Math.max(0, Math.min(255, v * 255))), s.a * 255], o)
        bump[o + 3] = s.r * 255
      }
    for (let j = 0; j < SIZE; j++)
      for (let i = 0; i < SIZE; i++) {
        const at = (x: number, y: number) => height[Math.max(0, Math.min(SIZE - 1, y)) * SIZE + Math.max(0, Math.min(SIZE - 1, x))]!
        const [dx, dy] = [(at(i + 1, j) - at(i - 1, j)) * 9, (at(i, j - 1) - at(i, j + 1)) * 9]
        const l = Math.hypot(dx, dy, 1)
        bump.set([(-dx / l) * 127 + 128, (-dy / l) * 127 + 128, 127 / l + 128], (z * SIZE * SIZE + j * SIZE + i) * 4)
      }
  }
  return { color: chain(color), bump: chain(bump) }
}
