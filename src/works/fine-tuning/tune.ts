// 이미 배운 신경망을 조금만 고치는 두 가지: 얇은 덧댐(LoRA)과, 사람이 고른 것에서 점수 배우기.

import type { Model } from '../attention/transformer'

/** 표 하나에 덧댈 얇은 두 표. 곱하면 원래 표와 같은 크기가 된다. */
export interface Patch { a: Float64Array; b: Float64Array; rank: number; rows: number; cols: number }
/** 원래 숫자(base)는 그대로 두고, base + 세기 × a × b 를 신경망에 넣는다 */
export function wear(net: Model, base: readonly Float64Array[], patches: ReadonlyMap<number, Patch>, strength: number): void {
  net.knobs.forEach(({ v }, i) => {
    v.set(base[i]!)
    const p = patches.get(i)
    if (!p || !strength) return
    for (let y = 0; y < p.rows; y++) for (let k = 0; k < p.rank; k++) {
      const s = p.a[y * p.rank + k]! * strength
      for (let x = 0; x < p.cols; x++) v[y * p.cols + x]! += s * p.b[k * p.cols + x]!
    }
  })
}

/** 답 하나를 몇 가지 눈금으로 잰 것 */
export type Traits = readonly number[]
const dot = (w: Traits, t: Traits) => w.reduce((a, v, i) => a + v * t[i]!, 0)
/** 사람이 둘 가운데 win 을 골랐다. 고른 쪽의 점수가 더 높아지도록 무게를 조금 고친다. */
export function learnChoice(w: number[], win: Traits, lose: Traits, rate = 0.5): void {
  // 지금 점수로 볼 때 win 이 뽑힐 확률 (브래들리-테리)
  const p = 1 / (1 + Math.exp(dot(w, lose) - dot(w, win)))
  win.forEach((v, i) => (w[i]! += rate * (1 - p) * (v - lose[i]!) - 0.004 * w[i]!))
}
/** 점수가 높은 답을 더 자주 하게 고친다. leash 가 클수록 원래 버릇(before)에서 덜 벗어난다. */
export function reshape(before: readonly number[], w: Traits, answers: readonly Traits[], leash: number): number[] {
  const z = answers.map((t, i) => Math.log(before[i]!) + dot(w, t) / leash)
  const top = Math.max(...z)
  const e = z.map((v) => Math.exp(v - top))
  const sum = e.reduce((a, v) => a + v, 0)
  return e.map((v) => v / sum)
}
/** 원래 버릇에서 얼마나 멀어졌나 (KL 발산) */
export const drift = (after: readonly number[], before: readonly number[]): number => after.reduce((a, p, i) => a + (p > 1e-12 ? p * Math.log(p / before[i]!) : 0), 0)
