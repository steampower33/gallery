// 컬러맵: 숫자 하나를 색 하나로 바꾸는 표와, 그 표가 좋은지 재는 자.

export type RGB = [number, number, number]
/** 0~1 을 받아 색을 돌려주는 표. */
export type Ramp = (t: number) => RGB

const clamp = (v: number) => Math.max(0, Math.min(1, v))

// ── 색을 눈에 맞춰 재기 ──────────────────────────────────
/** 화면에 적는 값(sRGB)을 빛의 세기로, 또 거꾸로. */
export const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
export const toScreen = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055)

/** 화면의 색을 Oklab 으로: [밝기, 초록↔빨강, 파랑↔노랑]. 여기서는 두 색의 거리가 눈에 보이는 차이와 비슷하다. */
export function oklab(c: RGB): RGB {
  const [r, g, b] = [toLinear(c[0]), toLinear(c[1]), toLinear(c[2])]
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]
}
export function fromOklab(c: RGB): RGB {
  const l = (c[0] + 0.3963377774 * c[1] + 0.2158037573 * c[2]) ** 3
  const m = (c[0] - 0.1055613458 * c[1] - 0.0638541728 * c[2]) ** 3
  const s = (c[0] - 0.0894841775 * c[1] - 1.291485548 * c[2]) ** 3
  const out = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s]
  return out.map((v) => clamp(toScreen(clamp(v)))) as RGB
}
/** 눈에 보이는 밝기 (0 검정 ~ 1 하양). */
export const lightness = (c: RGB) => oklab(c)[0]
/** 두 색이 눈에 얼마나 달라 보이나. */
export function apart(a: RGB, b: RGB): number {
  const [p, q] = [oklab(a), oklab(b)]
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])
}

// ── 표 ───────────────────────────────────────────────────
/** 색 몇 개를 고른 간격으로 놓고 그 사이를 곧게 잇는다. */
export function table(hex: readonly string[]): Ramp {
  const stops = hex.map((h) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16) / 255) as RGB)
  return (t) => {
    const x = clamp(t) * (stops.length - 1)
    const i = Math.min(stops.length - 2, Math.floor(x))
    const [a, b] = [stops[i]!, stops[i + 1]!]
    return [0, 1, 2].map((k) => a[k]! + (b[k]! - a[k]!) * (x - i)) as RGB
  }
}
/** 무지개 (jet). 세 빛깔이 차례로 켜졌다 꺼진다. */
export const rainbow: Ramp = (t) => [clamp(1.5 - Math.abs(4 * t - 3)), clamp(1.5 - Math.abs(4 * t - 2)), clamp(1.5 - Math.abs(4 * t - 1))]
/** 회색. 적는 값이 아니라 눈에 보이는 밝기를 고르게 올린다. */
export const gray: Ramp = (t) => fromOklab([clamp(t), 0, 0])
/** 달군 쇠: 검정, 빨강, 노랑, 하양. */
export const fire: Ramp = (t) => [clamp((t * 8) / 3), clamp((t * 8) / 3 - 1), clamp(t * 4 - 3)]
/** viridis 의 표에서 고른 간격으로 아홉 점을 뽑았다. */
export const viridis = table(['#440154', '#472d7b', '#3b528b', '#2c728e', '#21918c', '#28ae80', '#5ec962', '#addc30', '#fde725'])
/** 가운데가 밝고 양 끝이 다른 빛깔이다 (ColorBrewer 의 RdBu 를 뒤집은 것). */
export const split = table(['#053061', '#2166ac', '#4393c3', '#92c5de', '#d1e5f0', '#f7f7f7', '#fddbc7', '#f4a582', '#d6604d', '#b2182b', '#67001f'])
/** 빨강과 초록으로 가른 표 (ColorBrewer 의 RdYlGn 을 뒤집은 것). 8절에서 쓴다. */
export const traffic = table(['#006837', '#1a9850', '#66bd63', '#a6d96a', '#d9ef8b', '#ffffbf', '#fee08b', '#fdae61', '#f46d43', '#d73027', '#a50026'])
/** 끝이 처음과 이어지는 표. 밝기와 진하기는 그대로 두고 빛깔만 한 바퀴 돈다. */
export const wheel: Ramp = (t) => fromOklab([0.74, 0.1 * Math.cos(t * 2 * Math.PI), 0.1 * Math.sin(t * 2 * Math.PI)])

// ── 표를 재기 ────────────────────────────────────────────
/** 표를 n 걸음으로 똑같이 나눴을 때, 걸음마다 색이 얼마나 달라 보이나. */
export function strides(map: Ramp, n: number): number[] {
  return Array.from({ length: n }, (_, i) => apart(map(i / n), map((i + 1) / n)))
}
/** 밝기가 오르다 내리거나 내리다 오르는 곳의 수. 0이면 한쪽으로만 간다. */
export function turns(map: Ramp, n = 200): number {
  let [count, way] = [0, 0]
  for (let i = 0; i < n; i++) {
    const step = lightness(map((i + 1) / n)) - lightness(map(i / n))
    if (Math.abs(step) < 1e-4) continue
    if (way && Math.sign(step) !== way) count++
    way = Math.sign(step)
  }
  return count
}

// ── 숫자를 0과 1 사이로 ──────────────────────────────────
/** lo 를 0으로, hi 를 1로. 넘치는 값은 끝에 붙인다. log 면 몇 배인지로 잰다 (값이 모두 0보다 커야 한다). */
export function place(v: number, lo: number, hi: number, log = false): number {
  return clamp(log ? Math.log(Math.max(v, lo) / lo) / Math.log(hi / lo) : (v - lo) / (hi - lo))
}
/** 작은 것부터 세워 p(0~1)째에 있는 값. */
export function rank(values: ArrayLike<number>, p: number): number {
  const sorted = Float64Array.from(values).sort()
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]!
}
/** 0~1 을 n 개의 띠로 끊는다. 띠마다 한가운데의 색을 쓴다. */
export const band = (t: number, n: number) => (n ? (Math.min(n - 1, Math.floor(t * n)) + 0.5) / n : t)

// ── 칸 사이를 잇기 ───────────────────────────────────────
/** 네 귀퉁이의 값을 자리에 따라 섞는다. 숫자에도 색에도 쓴다. */
export function blend<T extends number[]>(grid: readonly T[], nx: number, x: number, y: number): T {
  const [i, j] = [Math.floor(x), Math.floor(y)]
  const [u, v] = [x - i, y - j]
  const [a, b, c, e] = [grid[j * nx + i]!, grid[j * nx + i + 1]!, grid[(j + 1) * nx + i]!, grid[(j + 1) * nx + i + 1]!]
  return a.map((_, k) => (a[k]! * (1 - u) + b[k]! * u) * (1 - v) + (c[k]! * (1 - u) + e[k]! * u) * v) as T
}

// ── 다르게 보는 눈 ───────────────────────────────────────
/** 초록을 느끼는 세포가 없는 눈에 보이는 색 (Machado 외, 2009). 빛의 세기에서 셈한다. */
export function greenless(c: RGB): RGB {
  const [r, g, b] = [toLinear(c[0]), toLinear(c[1]), toLinear(c[2])]
  return [
    toScreen(clamp(0.367322 * r + 0.860646 * g - 0.227968 * b)),
    toScreen(clamp(0.280085 * r + 0.672501 * g + 0.047413 * b)),
    toScreen(clamp(-0.01182 * r + 0.04294 * g + 0.968881 * b)),
  ]
}
/** 값이 gap 넘게 떨어져 있는데도 가장 비슷해 보이는 두 자리. [차이, 값, 값] */
export function twins(map: Ramp, gap = 0.3, n = 64): [number, number, number] {
  let best: [number, number, number] = [Infinity, 0, 0]
  for (let i = 0; i <= n; i++)
    for (let j = i; j <= n; j++) {
      if ((j - i) / n < gap) continue
      const far = apart(map(i / n), map(j / n))
      if (far < best[0]) best = [far, i / n, j / n]
    }
  return best
}
