// 흐릿한 타원들로 그림 한 장을 흉내 내는 법을 배운다 (2차원, 겹친 것은 더한다).
// 그려 보고, 목표와 견주고, 모든 숫자를 "차이가 줄어드는 쪽"으로 조금씩 옮긴다.

export const W = 96
export const H = 64
/** 타원 하나의 숫자 여덟 개: 자리 x y, 폭의 로그 a b, 기운 각, 색 r g b */
export const FIELDS = 8

export interface Fit {
  count: number
  data: Float32Array
  image: Float32Array // 지금 그림 (rgb)
  error: number // 평균 제곱 오차
  rounds: number
}

const RATE = [0.12, 0.12, 0.02, 0.02, 0.02, 0.012, 0.012, 0.012]

export function createFit(target: Float32Array, limit: number, start: number, seed: () => number) {
  const data = new Float32Array(limit * FIELDS)
  const m = new Float32Array(limit * FIELDS) // 아담(Adam): 기울기의 평균과
  const v = new Float32Array(limit * FIELDS) // 제곱의 평균
  const grad = new Float32Array(limit * FIELDS)
  const pull = new Float32Array(limit) // 자리를 옮기라는 힘을 얼마나 받았는가
  const born = (i: number, x: number, y: number, size: number) => {
    const at = (Math.min(H - 1, Math.max(0, Math.floor(y))) * W + Math.min(W - 1, Math.max(0, Math.floor(x)))) * 3
    data.set([x, y, Math.log(size), Math.log(size), seed() * 3, target[at]! * 0.5, target[at + 1]! * 0.5, target[at + 2]! * 0.5], i * FIELDS)
    m.fill(0, i * FIELDS, (i + 1) * FIELDS)
    v.fill(0, i * FIELDS, (i + 1) * FIELDS)
  }
  const size = Math.sqrt((W * H) / start) * 0.45
  for (let i = 0; i < start; i++) born(i, seed() * W, seed() * H, size)
  const fit: Fit = { count: start, data, image: new Float32Array(W * H * 3), error: 1, rounds: 0 }

  /** 타원 i 가 덮는 픽셀마다 f 를 부른다. */
  const cover = (i: number, f: (at: number, e: number, u: number, w: number, p: number, q: number) => void) => {
    const o = i * FIELDS
    const [x, y] = [data[o]!, data[o + 1]!]
    const p = Math.exp(-2 * data[o + 2]!)
    const q = Math.exp(-2 * data[o + 3]!)
    const c = Math.cos(data[o + 4]!)
    const s = Math.sin(data[o + 4]!)
    const rx = 3 * Math.sqrt((c * c) / p + (s * s) / q)
    const ry = 3 * Math.sqrt((s * s) / p + (c * c) / q)
    const x1 = Math.min(W - 1, Math.ceil(x + rx))
    const y1 = Math.min(H - 1, Math.ceil(y + ry))
    for (let j = Math.max(0, Math.floor(y - ry)); j <= y1; j++)
      for (let k = Math.max(0, Math.floor(x - rx)); k <= x1; k++) {
        const dx = k + 0.5 - x
        const dy = j + 0.5 - y
        const u = c * dx + s * dy
        const w = c * dy - s * dx
        const z = u * u * p + w * w * q
        if (z < 9) f((j * W + k) * 3, Math.exp(-0.5 * z), u, w, p, q)
      }
  }

  const render = () => {
    const { image } = fit
    image.fill(0)
    for (let i = 0; i < fit.count; i++) {
      const o = i * FIELDS
      const [r, g, b] = [data[o + 5]!, data[o + 6]!, data[o + 7]!]
      cover(i, (at, e) => {
        image[at]! += r * e
        image[at + 1]! += g * e
        image[at + 2]! += b * e
      })
    }
    let sum = 0
    for (let i = 0; i < image.length; i++) sum += (image[i]! - target[i]!) ** 2
    fit.error = sum / image.length
  }

  const step = (round: boolean) => {
    fit.rounds++
    grad.fill(0)
    const { image } = fit
    for (let i = 0; i < fit.count; i++) {
      const o = i * FIELDS
      const [r, g, b] = [data[o + 5]!, data[o + 6]!, data[o + 7]!]
      const c = Math.cos(data[o + 4]!)
      const s = Math.sin(data[o + 4]!)
      cover(i, (at, e, u, w, p, q) => {
        const [dr, dg, db] = [image[at]! - target[at]!, image[at + 1]! - target[at + 1]!, image[at + 2]! - target[at + 2]!]
        const k = (dr * r + dg * g + db * b) * e // 이 타원이 진해지면 차이가 얼마나 느는가
        grad[o]! += k * (c * u * p - s * w * q)
        grad[o + 1]! += k * (s * u * p + c * w * q)
        grad[o + 2]! += k * u * u * p
        grad[o + 3]! += k * w * w * q
        grad[o + 4]! += k * u * w * (q - p)
        grad[o + 5]! += dr * e
        grad[o + 6]! += dg * e
        grad[o + 7]! += db * e
      })
      pull[i]! += Math.hypot(grad[o]!, grad[o + 1]!)
      if (round) {
        const mean = (grad[o + 2]! + grad[o + 3]!) / 2
        grad[o + 2] = grad[o + 3] = mean
        grad[o + 4] = 0
      }
    }
    const slow = Math.max(0.15, 1 - fit.rounds / 3000)
    for (let i = 0; i < fit.count * FIELDS; i++) {
      m[i] = 0.9 * m[i]! + 0.1 * grad[i]!
      v[i] = 0.99 * v[i]! + 0.01 * grad[i]! * grad[i]!
      const age = Math.min(fit.rounds, 500)
      data[i]! -= (RATE[i % FIELDS]! * slow * (m[i]! / (1 - 0.9 ** age))) / (Math.sqrt(v[i]! / (1 - 0.99 ** age)) + 1e-8)
    }
    for (let i = 0; i < fit.count; i++) for (const k of [2, 3]) data[i * FIELDS + k] = Math.max(-0.7, Math.min(3.4, data[i * FIELDS + k]!))
    render()
  }

  /** 가장 세게 끌려다닌 타원들을 둘로 나눈다. 한 타원으로는 모자란 곳이라는 뜻이다. */
  const split = () => {
    const more = Math.min(limit - fit.count, Math.ceil(fit.count * 0.5))
    const order = Array.from({ length: fit.count }, (_, i) => i).sort((a, b) => pull[b]! - pull[a]!)
    for (const i of order.slice(0, more)) {
      const o = i * FIELDS
      const n = fit.count++ * FIELDS
      const wide = data[o + 2]! > data[o + 3]! ? 0 : 1
      const a = data[o + 4]! + wide * (Math.PI / 2)
      const r = Math.exp(data[o + 2 + wide]!) * 0.6
      data[o + 2 + wide]! -= Math.log(1.6)
      data.copyWithin(n, o, o + FIELDS)
      data[n]! += Math.cos(a) * r
      data[n + 1]! += Math.sin(a) * r
      data[o]! -= Math.cos(a) * r
      data[o + 1]! -= Math.sin(a) * r
      m.fill(0, n, n + FIELDS)
      v.copyWithin(n, o, o + FIELDS)
    }
    pull.fill(0)
    render()
  }
  render()
  return { fit, step, split }
}

/** 목표 그림: 해 지는 호수. */
export function picture(): Float32Array {
  const out = new Float32Array(W * H * 3)
  const mix = (a: number[], b: number[], t: number) => a.map((v, i) => v + (b[i]! - v) * Math.max(0, Math.min(1, t)))
  const S = 4
  for (let y = 0; y < H * S; y++)
    for (let x = 0; x < W * S; x++) {
      const [u, v] = [(x + 0.5) / S, (y + 0.5) / S]
      const ridge = 34 - 9 * Math.abs(Math.sin(u * 0.055 + 0.4)) - 3 * Math.abs(Math.sin(u * 0.21))
      let c = mix([0.16, 0.24, 0.5], [0.98, 0.62, 0.34], v / 36)
      if (Math.hypot(u - 62, v - 20) < 7) c = [1, 0.93, 0.68]
      if (v > ridge) c = mix([0.3, 0.2, 0.36], [0.45, 0.27, 0.36], (v - ridge) / 10)
      if (v > 38) {
        c = mix([0.8, 0.46, 0.34], [0.1, 0.14, 0.3], (v - 38) / 24)
        if (Math.abs(u - 62) < 3 + (v - 38) * 0.22 && Math.sin(v * 1.9) > -0.1) c = [1, 0.84, 0.56]
      }
      // 나무 한 그루
      const trunk = 17 + Math.sin(v * 0.12) * 1.2
      if (v > 26 && v < 58 && Math.abs(u - trunk) < 0.8 + (v - 26) * 0.035) c = [0.07, 0.05, 0.08]
      for (const [a, b, r] of [[14, 18, 8], [23, 21, 6.5], [17, 11, 6], [8, 24, 5]] as const) if (Math.hypot(u - a, (v - b) * 1.2) < r + Math.sin(Math.atan2(v - b, u - a) * 7) * 0.7) c = [0.09, 0.13, 0.1]
      if (v > 56 + Math.sin(u * 0.1) * 2) c = [0.06, 0.07, 0.09]
      const at = (Math.floor(y / S) * W + Math.floor(x / S)) * 3
      for (let k = 0; k < 3; k++) out[at + k]! += c[k]! / (S * S)
    }
  return out
}
