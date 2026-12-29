export type V3 = [number, number, number]
export type Q = [number, number, number, number] // x, y, z, w
/** 세 축을 이어 적은 것. m[0..2] 가 첫째 축. */
export type M3 = V3[]
export const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k]
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
export const len = (a: V3) => Math.hypot(a[0], a[1], a[2])
export const unit = (a: V3): V3 => mul(a, 1 / (len(a) || 1))
export const toWorld = (m: M3, v: V3): V3 => add(add(mul(m[0]!, v[0]), m[1]!, v[1]), m[2]!, v[2])
export const toLocal = (m: M3, v: V3): V3 => [dot(m[0]!, v), dot(m[1]!, v), dot(m[2]!, v)]
export const axes = ([x, y, z, w]: Q): M3 => [
  [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w)],
  [2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w)],
  [2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y)],
]
export const spin = (axis: V3, angle: number): Q => {
  const [a, s] = [unit(axis), Math.sin(angle / 2)]
  return [a[0] * s, a[1] * s, a[2] * s, Math.cos(angle / 2)]
}
export const times = (a: Q, b: Q): Q => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
]
