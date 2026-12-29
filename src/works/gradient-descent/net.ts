// 작은 신경망과 역전파. 라이브러리 없이 곱하기와 더하기만으로 배운다.

export type Bend = 'tanh' | 'relu' | 'sigmoid'
/** 꺾는 함수와, 그 값에서 구한 기울기 */
const BEND: Record<Bend, { f: (x: number) => number; slope: (y: number) => number }> = {
  tanh: { f: Math.tanh, slope: (y) => 1 - y * y },
  relu: { f: (x) => Math.max(0, x), slope: (y) => (y > 0 ? 1 : 0) },
  sigmoid: { f: (x) => 1 / (1 + Math.exp(-x)), slope: (y) => y * (1 - y) },
}
/** 층 하나: 들어온 수마다 무게 w 를 곱해 더하고 b 를 보탠다. dw, db 는 손실의 기울기다. */
export interface Layer { from: number; to: number; w: Float64Array; b: Float64Array; dw: Float64Array; db: Float64Array; out: Float64Array; back: Float64Array }
export interface Net { layers: Layer[]; bend: Bend }

export function network(sizes: readonly number[], bend: Bend, dice: () => number): Net {
  const bell = () => Math.sqrt(-2 * Math.log(dice() + 1e-12)) * Math.cos(2 * Math.PI * dice())
  const layers = sizes.slice(1).map((to, i): Layer => {
    const from = sizes[i]!
    // 층을 지나도 수의 크기가 비슷하게 유지되도록 처음 무게를 고른다
    const size = Math.sqrt((bend === 'relu' ? 2 : 1) / from)
    return { from, to, w: Float64Array.from({ length: from * to }, () => bell() * size), b: new Float64Array(to), dw: new Float64Array(from * to), db: new Float64Array(to), out: new Float64Array(to), back: new Float64Array(to) }
  })
  return { layers, bend }
}

/** 앞으로: 층마다 셈한 값을 남겨 둔다. 뒤로 갈 때 쓴다. */
export function forward(net: Net, x: ArrayLike<number>): number {
  let from = x
  net.layers.forEach((l, k) => {
    const end = k === net.layers.length - 1
    for (let j = 0; j < l.to; j++) {
      let sum = l.b[j]!
      for (let i = 0; i < l.from; i++) sum += l.w[j * l.from + i]! * from[i]!
      l.out[j] = end ? sum : BEND[net.bend].f(sum)
    }
    from = l.out
  })
  return from[0]!
}

/** 뒤로: 답이 조금 달라질 때 손실이 얼마나 달라지나(d)에서 출발해 층을 거슬러 가며 곱한다. 기울기는 쌓아 둔다. */
export function backward(net: Net, x: ArrayLike<number>, d: number): void {
  const n = net.layers.length
  net.layers[n - 1]!.back[0] = d
  for (let k = n - 1; k >= 0; k--) {
    const l = net.layers[k]!
    const from = k ? net.layers[k - 1]!.out : x
    for (let j = 0; j < l.to; j++) {
      l.db[j]! += l.back[j]!
      for (let i = 0; i < l.from; i++) l.dw[j * l.from + i]! += l.back[j]! * from[i]!
    }
    if (!k) continue
    const before = net.layers[k - 1]!
    for (let i = 0; i < l.from; i++) {
      let sum = 0
      for (let j = 0; j < l.to; j++) sum += l.w[j * l.from + i]! * l.back[j]!
      before.back[i] = sum * BEND[net.bend].slope(before.out[i]!)
    }
  }
}

/** 손실: 답 y (0 또는 1)일 확률을 낮게 부를수록 크다. 기울기는 놀랍게 간단해서 (확률 − 답)이다. */
export const chance = (z: number): number => 1 / (1 + Math.exp(-z))
export const loss = (z: number, y: number): number => Math.max(z, 0) - z * y + Math.log1p(Math.exp(-Math.abs(z)))

export interface Dot { x: readonly [number, number]; y: 0 | 1 }
/** 몇 개를 보고 기울기의 평균을 구한다 */
export function gradient(net: Net, dots: readonly Dot[]): number {
  for (const l of net.layers) {
    l.dw.fill(0)
    l.db.fill(0)
  }
  let sum = 0
  for (const { x, y } of dots) {
    const z = forward(net, x)
    sum += loss(z, y)
    backward(net, x, (chance(z) - y) / dots.length)
  }
  return sum / dots.length
}

export type Way = 'sgd' | 'momentum' | 'adam'
/** 기울기를 받아 한 걸음. m 은 지난 기울기들의 평균, v 는 제곱의 평균이다. */
export class Walker {
  private m = new Map<Float64Array, Float64Array>()
  private v = new Map<Float64Array, Float64Array>()
  private t = 0
  private way: Way
  rate: number
  constructor(way: Way, rate: number) {
    this.way = way
    this.rate = rate
  }
  tick(): void {
    this.t++
  }
  step(p: Float64Array, g: Float64Array): void {
    const room = (s: Map<Float64Array, Float64Array>) => {
      if (!s.has(p)) s.set(p, new Float64Array(p.length))
      return s.get(p)!
    }
    const [m, v] = [room(this.m), room(this.v)]
    for (let i = 0; i < p.length; i++) {
      if (this.way === 'sgd') p[i]! -= this.rate * g[i]!
      else if (this.way === 'momentum') {
        m[i] = 0.9 * m[i]! + g[i]!
        p[i]! -= this.rate * m[i]!
      } else {
        m[i] = 0.9 * m[i]! + 0.1 * g[i]!
        v[i] = 0.999 * v[i]! + 0.001 * g[i]! * g[i]!
        p[i]! -= (this.rate * (m[i]! / (1 - 0.9 ** this.t))) / (Math.sqrt(v[i]! / (1 - 0.999 ** this.t)) + 1e-8)
      }
    }
  }
}
export function learn(net: Net, dots: readonly Dot[], walker: Walker): number {
  const l = gradient(net, dots)
  walker.tick()
  for (const y of net.layers) {
    walker.step(y.w, y.dw)
    walker.step(y.b, y.db)
  }
  return l
}
