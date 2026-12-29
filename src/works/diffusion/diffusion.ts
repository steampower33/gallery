// 디퓨전: 잡음 섞인 것을 보고 "맑은 모습은 이럴 것이다"를 맞히는 셈과, 그것을 되풀이해 잡음에서 만들어 내기.
// x = 맑은 것 + σ × 잡음. σ 는 잡음의 크기다.

/** 맑은 모습을 맞히는 것. 답은 x 와 같은 길이다. */
export type Cleaner = (x: Float64Array, sigma: number) => Float64Array

/** 잡음을 줄여 갈 크기들. 맑아질수록 촘촘해지고 마지막은 0 이다. */
export function schedule(steps: number, high = 10, low = 0.02): number[] {
  const [a, b] = [high ** (1 / 7), low ** (1 / 7)]
  return [...Array.from({ length: steps }, (_, i) => (a + (steps > 1 ? i / (steps - 1) : 0) * (b - a)) ** 7), 0]
}
/** 한 걸음: 맞힌 쪽으로, 잡음이 to 만큼만 남도록 옮긴다 */
export function stride(x: Float64Array, clean: Float64Array, from: number, to: number): Float64Array {
  return x.map((v, i) => clean[i]! + ((v - clean[i]!) * to) / from)
}

/** 배운 자료를 모두 들고 있다면 답은 셈으로 나온다: 가까운 자료일수록 무겁게 친 평균 */
export function ideal(data: readonly (readonly number[])[]): Cleaner {
  return (x, sigma) => {
    const far = data.map((p) => p.reduce((a, v, i) => a + (v - x[i]!) ** 2, 0) / (2 * sigma * sigma))
    const near = Math.min(...far)
    const out = new Float64Array(x.length)
    let all = 0
    data.forEach((p, k) => {
      const w = Math.exp(near - far[k]!)
      all += w
      for (let i = 0; i < out.length; i++) out[i]! += w * p[i]!
    })
    return out.map((v) => v / all)
  }
}

/** 작은 신경망. size 는 한 자료의 길이, kinds 는 갈래의 수 (마지막 하나는 "아무거나") */
export interface Net { size: number; wide: number; kinds: number; spread: number; knobs: { v: Float64Array }[] }
export function blank(size: number, wide: number, kinds: number, spread: number): Net {
  const c = 16 + kinds + 1
  const shape = [size * wide, c * wide, wide * wide, c * wide, wide * wide, c * wide, wide * size]
  return { size, wide, kinds, spread, knobs: shape.map((n) => ({ v: new Float64Array(n) })) }
}
const silu = (v: number) => v / (1 + Math.exp(-v))
function add(out: Float64Array, x: ArrayLike<number>, w: Float64Array): void {
  const b = out.length
  for (let i = 0; i < x.length; i++) {
    const v = x[i]!
    if (v) for (let j = 0; j < b; j++) out[j]! += v * w[i * b + j]!
  }
}
/** 신경망에게 맑은 모습을 묻는다. 잡음의 크기와 갈래를 함께 알려 준다. */
export function ask(net: Net, kind: number): Cleaner {
  return (x, sigma) => {
    const s = net.spread
    const r = Math.hypot(sigma, s)
    const t = Math.log(sigma) / 4
    const hint = new Float64Array(17 + net.kinds)
    for (let k = 0; k < 8; k++) [hint[k], hint[k + 8]] = [Math.sin(t * (k + 1) * 0.8), Math.cos(t * (k + 1) * 0.8)]
    hint[16 + kind] = 1
    const w = net.knobs.map((k) => k.v)
    let h = new Float64Array(net.wide)
    add(h, x.map((v) => v / r), w[0]!)
    add(h, hint, w[1]!)
    h = h.map(silu)
    for (const i of [2, 4]) {
      const a = new Float64Array(net.wide)
      add(a, h, w[i]!)
      add(a, hint, w[i + 1]!)
      h = h.map((v, j) => v + silu(a[j]!))
    }
    const out = new Float64Array(net.size)
    add(out, h, w[6]!)
    // 잡음이 작으면 들어온 것을 거의 그대로, 크면 신경망의 답을 쓴다
    return out.map((v, i) => (x[i]! * s * s) / (r * r) + (v * sigma * s) / r)
  }
}
/** 갈래를 알려 준 답에서 안 알려 준 답을 뺀 쪽으로 더 밀어붙인다 */
export const guided = (net: Net, kind: number, push: number): Cleaner => {
  const [any, only] = [ask(net, net.kinds), ask(net, kind)]
  return (x, sigma) => {
    const b = only(x, sigma)
    if (push === 1) return b
    const a = any(x, sigma)
    return a.map((v, i) => v + push * (b[i]! - v))
  }
}
