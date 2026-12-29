// 두 사진에서 같은 점 찾기: 모서리를 고르고, 둘레의 무늬를 비트로 적고, 닮은 것끼리 잇고, 틀린 짝을 골라낸다.

import { homography, warp, type M3, type V2 } from '../camera-model/camera'
import { bell, slopes, twice, type Picture } from '../edge-detection/filter'

/** 작은 창을 사방으로 밀 때 그림이 얼마나 달라지나. 가장 덜 달라지는 쪽의 값을 돌려준다 (구조 텐서의 작은 고윳값). */
export function cornerness(p: Picture, sigma = 1.5): Picture {
  const { gx, gy } = slopes(twice(p, bell(1)))
  const mix = (f: (i: number) => number): Float32Array => twice({ w: p.w, h: p.h, v: Float32Array.from(p.v, (_, i) => f(i)) }, bell(sigma)).v
  const xx = mix((i) => gx.v[i]! * gx.v[i]!)
  const yy = mix((i) => gy.v[i]! * gy.v[i]!)
  const xy = mix((i) => gx.v[i]! * gy.v[i]!)
  // 고윳값 둘은 가장 많이 달라지는 쪽과 가장 덜 달라지는 쪽의 크기다
  return { w: p.w, h: p.h, v: xx.map((a, i) => (a + yy[i]!) / 2 - Math.hypot((a - yy[i]!) / 2, xy[i]!)) }
}

export interface Corner { x: number; y: number; score: number; angle: number; bits: Uint32Array }
export const EDGE = 18

/** 둘레에서 가장 큰 자리만, 점수가 높은 차례로 고른다 */
export function peaks(c: Picture, count: number, apart = 4): { x: number; y: number; score: number }[] {
  const out: { x: number; y: number; score: number }[] = []
  for (let y = EDGE; y < c.h - EDGE; y++)
    for (let x = EDGE; x < c.w - EDGE; x++) {
      const s = c.v[y * c.w + x]!
      let top = s > 1e-6
      for (let j = -apart; j <= apart && top; j++) for (let i = -apart; i <= apart; i++) if (c.v[(y + j) * c.w + x + i]! > s) { top = false; break }
      if (top) out.push({ x, y, score: s })
    }
  return out.sort((a, b) => b.score - a.score).slice(0, count)
}

/** 무늬가 향한 쪽: 둘레 밝기의 무게중심이 어느 쪽에 있나 */
export function heading(p: Picture, x: number, y: number, r = 12): number {
  let [mx, my] = [0, 0]
  for (let j = -r; j <= r; j++)
    for (let i = -r; i <= r; i++) {
      if (i * i + j * j > r * r) continue
      const v = p.v[(y + j) * p.w + x + i]!
      mx += i * v
      my += j * v
    }
  return Math.atan2(my, mx)
}

/** 견줄 자리 256쌍. 한 번 뽑아 두고 언제나 같은 것을 쓴다. */
export const PAIRS: readonly (readonly [number, number, number, number])[] = (() => {
  let s = 7
  const dice = () => (s = (s * 48271) % 2147483647) / 2147483647
  const spot = (): [number, number] => {
    for (;;) {
      const [x, y] = [dice() + dice() + dice() - 1.5, dice() + dice() + dice() - 1.5].map((v) => v * 13) as [number, number]
      if (Math.hypot(x, y) < 12) return [x, y]
    }
  }
  return Array.from({ length: 256 }, () => [...spot(), ...spot()] as const)
})()

/** 둘레의 무늬를 비트 256개로: 쌍마다 "앞쪽이 더 어두운가"를 묻는다. angle 만큼 돌려서 물으면 사진이 돌아가도 답이 같다. */
export function describe(soft: Picture, x: number, y: number, angle: number): Uint32Array {
  const bits = new Uint32Array(8)
  const [c, s] = [Math.cos(angle), Math.sin(angle)]
  const at = (i: number, j: number) => soft.v[Math.round(y + s * i + c * j) * soft.w + Math.round(x + c * i - s * j)]!
  PAIRS.forEach(([a, b, u, v], k) => {
    if (at(a, b) < at(u, v)) bits[k >> 5]! |= 1 << (k & 31)
  })
  return bits
}

export function detect(p: Picture, count: number, turning = true): Corner[] {
  const soft = twice(p, bell(2))
  return peaks(cornerness(p), count).map((c) => {
    const angle = turning ? heading(soft, c.x, c.y) : 0
    return { ...c, angle, bits: describe(soft, c.x, c.y, angle) }
  })
}

/** 다른 비트의 수 */
export function apart(a: Uint32Array, b: Uint32Array): number {
  let n = 0
  for (let i = 0; i < 8; i++) {
    let v = a[i]! ^ b[i]!
    v -= (v >>> 1) & 0x55555555
    v = (v & 0x33333333) + ((v >>> 2) & 0x33333333)
    n += (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24
  }
  return n
}

export interface Pair { a: number; b: number; far: number }
/** 가장 닮은 것끼리 잇는다. 둘째로 닮은 것과 별 차이가 없으면 헷갈리는 짝이니 버린다. */
export function match(A: readonly Corner[], B: readonly Corner[], ratio: number): Pair[] {
  const out: Pair[] = []
  A.forEach((p, a) => {
    let [best, first, second] = [-1, 999, 999]
    B.forEach((q, b) => {
      const n = apart(p.bits, q.bits)
      if (n < first) [best, first, second] = [b, n, first]
      else if (n < second) second = n
    })
    if (best >= 0 && first <= ratio * second) out.push({ a, b: best, far: first })
  })
  return out
}

/** 조금만 뽑아서 정해 보고 몇이나 맞장구치는지 센다. 가장 많은 편을 든 답을 고른다. */
export function vote<T, M>(all: readonly T[], need: number, tries: number, fit: (some: T[]) => M, agrees: (m: M, one: T) => boolean, dice: () => number): { model: M; inside: T[] } | null {
  let best: { model: M; inside: T[] } | null = null
  if (all.length < need) return null
  for (let k = 0; k < tries; k++) {
    const some = new Set<T>()
    while (some.size < need) some.add(all[Math.floor(dice() * all.length)]!)
    const model = fit([...some])
    const inside = all.filter((one) => agrees(model, one))
    if (!best || inside.length > best.inside.length) best = { model, inside }
  }
  return best
}

export type Link = readonly [V2, V2]
/** 한자리에서 돌려 찍은 두 사진의 변환: 짝 넷으로 정해 보기를 되풀이하고, 편을 든 짝 모두로 다시 맞춘다 */
export function align(links: readonly Link[], tries: number, near: number, dice: () => number): { H: M3; inside: Link[] } | null {
  const fit = (s: readonly Link[]) => homography(s.map((l) => l[0]), s.map((l) => l[1]))
  const got = vote(links, 4, tries, fit, (H, [p, q]) => {
    const r = warp(H, p)
    return Math.hypot(r[0] - q[0], r[1] - q[1]) < near
  }, dice)
  return got && got.inside.length > 4 ? { H: fit(got.inside), inside: got.inside } : got && { H: got.model, inside: got.inside }
}
