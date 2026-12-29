// 가를 점들: 두 빛깔이 섞인 모양 몇 가지

import type { Dot } from './net'

export const dicer = (seed: number) => {
  let s = seed
  return () => (s = (s * 48271) % 2147483647) / 2147483647
}
/** kind: 0 동그라미, 1 엇갈림, 2 소용돌이. messy 는 점이 흔들린 정도다. */
export function scatter(kind: number, count: number, messy: number, seed: number): Dot[] {
  const dice = dicer(seed)
  const bell = () => Math.sqrt(-2 * Math.log(dice() + 1e-12)) * Math.cos(2 * Math.PI * dice())
  return Array.from({ length: count }, (_, i): Dot => {
    const y = (i % 2) as 0 | 1
    const shake = () => bell() * messy
    if (kind === 0) {
      const [a, r] = [dice() * 2 * Math.PI, y ? dice() * 0.42 : 0.62 + dice() * 0.33]
      return { x: [r * Math.cos(a) + shake(), r * Math.sin(a) + shake()], y }
    }
    if (kind === 1) {
      const [u, v] = [0.08 + dice() * 0.85, 0.08 + dice() * 0.85]
      const s = dice() < 0.5 ? -1 : 1
      return { x: [s * u + shake(), (y ? s : -s) * v + shake()], y }
    }
    const t = Math.sqrt(dice()) * 0.95 + 0.05
    const a = t * 7.2 + (y ? Math.PI : 0)
    return { x: [t * 0.95 * Math.cos(a) + shake(), t * 0.95 * Math.sin(a) + shake()], y }
  })
}
