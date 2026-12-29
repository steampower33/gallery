// 동작 섞기: 자세는 뼈마다의 회전이다. 섞기, 더하기, 관성으로 잇기, 가장 가까운 순간 찾기.
// 뼈대와 자세의 기본 (between, mix, mul) 은 스키닝 장의 skeleton.ts 를 쓴다.

import { add, mix, mul, type Pose, type Quat, type Vec } from '../skinning/skeleton'

const back = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]]

/** 회전을 '축 x 각' 으로 편다. 그러면 보통의 수처럼 빼고 줄일 수 있다. */
export function flat(q: Quat): Vec {
  const s = q[3] < 0 ? -1 : 1 // 짧은 쪽
  const l = Math.hypot(q[0], q[1], q[2])
  const k = l < 1e-8 ? 2 : (2 * Math.atan2(l, q[3] * s)) / l
  return [q[0] * k * s, q[1] * k * s, q[2] * k * s]
}
/** 다시 회전으로 만다. */
export function curl(v: Vec): Quat {
  const a = Math.hypot(...v)
  const k = a < 1e-8 ? 0.5 : Math.sin(a / 2) / a
  return [v[0] * k, v[1] * k, v[2] * k, Math.cos(a / 2)]
}

// ---- 관성으로 잇기 ----

/** 값 x 와 빠르기 v 를 0 으로 돌려보낸다. 흔들리지 않는 가장 빠른 용수철의 식이라 dt 가 커도 터지지 않는다. */
export function settle(x: Vec, v: Vec, half: number, dt: number): [Vec, Vec] {
  const y = (2 * Math.LN2) / half
  const fall = Math.exp(-y * dt)
  const j = add(v, x, y)
  return [add(x, j, dt).map((a) => a * fall) as Vec, add(v, j, -y * dt).map((a) => a * fall) as Vec]
}

export interface Leftover {
  turn: Vec[] // 뼈마다 남은 차이
  spin: Vec[] // 그 차이가 변하던 빠르기
  shift: Vec
  slide: Vec
}
export const nothing = (n: number): Leftover => {
  const zero = (): Vec => [0, 0, 0]
  return { turn: Array.from({ length: n }, zero), spin: Array.from({ length: n }, zero), shift: zero(), slide: zero() }
}

/**
 * 동작을 갈아탈 때 한 번 부른다. 화면에 있던 자세에서 새 동작의 자세를 뺀 것을 적어 둔다.
 * 자세마다 한 프레임 앞의 것도 받아 빠르기의 차이까지 적는다.
 */
export function remember(shown: Pose, shownBefore: Pose, next: Pose, nextBefore: Pose, dt: number): Leftover {
  const out = nothing(shown.turns.length)
  const speed = (now: Quat, before: Quat): Vec => flat(mul(now, back(before)))
  shown.turns.forEach((q, i) => {
    out.turn[i] = flat(mul(q, back(next.turns[i]!)))
    out.spin[i] = add(speed(q, shownBefore.turns[i]!), speed(next.turns[i]!, nextBefore.turns[i]!), -1).map((a) => a / dt) as Vec
  })
  out.shift = add(shown.root, next.root, -1)
  out.slide = add(add(shown.root, shownBefore.root, -1), add(next.root, nextBefore.root, -1), -1).map((a) => a / dt) as Vec
  return out
}
/** 매 프레임: 남은 차이를 줄이고, 새 동작에 얹는다. 옛 동작은 이제 필요 없다. */
export function carry(pose: Pose, left: Leftover, half: number, dt: number): Pose {
  ;[left.shift, left.slide] = settle(left.shift, left.slide, half, dt)
  return {
    root: add(pose.root, left.shift),
    turns: pose.turns.map((q, i) => {
      ;[left.turn[i], left.spin[i]] = settle(left.turn[i]!, left.spin[i]!, half, dt)
      return mul(curl(left.turn[i]!), q)
    }),
  }
}

// ---- 더하기와 가리기 ----

/** 기준 자세에서 얼마나 달라졌는지만 떼어 내, 다른 동작 위에 얹는다. */
export function layer(base: Pose, clip: Pose, reference: Pose, amount: number): Pose {
  return {
    root: add(base.root, add(clip.root, reference.root, -1), amount),
    turns: base.turns.map((q, i) => mul(q, curl(flat(mul(back(reference.turns[i]!), clip.turns[i]!)).map((a) => a * amount) as Vec))),
  }
}
/** 뼈마다 섞는 정도를 달리한다. */
export const masked = (a: Pose, b: Pose, weights: readonly number[]): Pose => {
  const whole = weights.map((w) => mix(a, b, w))
  return { root: a.root, turns: a.turns.map((_, i) => whole[i]!.turns[i]!) }
}

// ---- 가장 가까운 순간 찾기 ----

export interface Library {
  rows: Float32Array[] // 순간마다의 특징. 고르게 만든 값
  mean: number[]
  scale: number[]
}
/** 특징마다 평균을 빼고 퍼진 정도로 나누어, 단위가 다른 것들을 견줄 수 있게 한다. */
export function catalog(features: readonly number[][], weights: readonly number[]): Library {
  const n = features.length
  const mean = weights.map((_, k) => features.reduce((s, f) => s + f[k]!, 0) / n)
  const scale = weights.map((w, k) => w / (Math.sqrt(features.reduce((s, f) => s + (f[k]! - mean[k]!) ** 2, 0) / n) || 1))
  return { rows: features.map((f) => Float32Array.from(f, (v, k) => (v - mean[k]!) * scale[k]!)), mean, scale }
}
/** 원하는 것과 가장 비슷한 순간의 번호. */
export function closest(lib: Library, wanted: readonly number[]): { index: number; cost: number } {
  const q = wanted.map((v, k) => (v - lib.mean[k]!) * lib.scale[k]!)
  let [index, cost] = [0, Infinity]
  lib.rows.forEach((row, i) => {
    let sum = 0
    for (let k = 0; k < q.length && sum < cost; k++) sum += (row[k]! - q[k]!) ** 2
    if (sum < cost) [index, cost] = [i, sum]
  })
  return { index, cost }
}
