// 골목: 상자와 드럼통과 공. 그리고 거기 붙이는 데칼들.
export type V3 = [number, number, number]
export type Q = [number, number, number, number]
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
export const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
export const unit = (a: V3): V3 => {
  const l = Math.hypot(...a) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}

export interface Solid {
  shape: 0 | 1 | 2 // 상자, 세운 원기둥, 공
  at: V3
  half: V3
  yaw: number
  material: number // 0 벽돌, 1 바닥, 2 나무, 3 쇠, 4 공, 5 회벽
}
export const SOLIDS: Solid[] = [
  { shape: 0, at: [0, 1.6, -0.15], half: [4.2, 1.6, 0.15], yaw: 0, material: 0 },
  { shape: 0, at: [-3.2, 1.35, 1.7], half: [0.15, 1.35, 1.8], yaw: 0, material: 5 },
  { shape: 0, at: [0, -0.1, 2.5], half: [6, 0.1, 4], yaw: 0, material: 1 },
  { shape: 0, at: [2.15, 0.5, 0.75], half: [0.5, 0.5, 0.5], yaw: 0.18, material: 2 },
  { shape: 0, at: [2.05, 1.35, 0.68], half: [0.35, 0.35, 0.35], yaw: -0.3, material: 2 },
  { shape: 0, at: [2.95, 0.4, 1.25], half: [0.4, 0.4, 0.4], yaw: 0.6, material: 2 },
  { shape: 1, at: [-2.45, 0.55, 0.65], half: [0.36, 0.55, 0.36], yaw: 0, material: 3 },
  { shape: 0, at: [-0.2, 3.28, -0.1], half: [4.3, 0.08, 0.28], yaw: 0, material: 5 },
]

export interface Decal {
  at: V3
  half: V3 // 가로, 세로, 파고드는 깊이
  x: V3
  y: V3
  z: V3 // 붙는 면에서 바깥으로 나오는 쪽
  layer: number
  tint: V3
}
/** 면의 자리와 법선에 맞춰 데칼을 하나 놓는다. */
export function stick(at: V3, normal: V3, layer: number, size: number, tint: V3 = [1, 1, 1], spin = 0, depth = 0.25): Decal {
  const z = unit(normal)
  const side = unit(cross(Math.abs(z[1]) > 0.8 ? [0, 0, -1] : [0, 1, 0], z))
  const up = cross(z, side)
  const [c, s] = [Math.cos(spin), Math.sin(spin)]
  return { at, half: [size, size, depth], x: add([side[0] * c, side[1] * c, side[2] * c], up, s), y: add([up[0] * c, up[1] * c, up[2] * c], side, -s), z, layer, tint }
}
export const COLORS: V3[] = [[0.95, 0.3, 0.25], [0.2, 0.6, 0.95], [0.98, 0.78, 0.2], [0.35, 0.8, 0.45], [0.75, 0.4, 0.95]]

export function scatter(): Decal[] {
  const wall: V3 = [0, 0, 1]
  const floor: V3 = [0, 1, 0]
  const out = [
    stick([-1.35, 1.75, 0], wall, 6, 0.85, [1, 1, 1], 0.12),
    stick([0.35, 1.72, 0], wall, 3, 0.62, [1, 1, 1], -0.05),
    stick([1.35, 2.35, 0], wall, 2, 0.8, [1, 1, 1], 0.5),
    stick([-3.05, 1.5, 1.6], [1, 0, 0], 2, 0.75, [1, 1, 1], -0.3),
    stick([-3.05, 1.2, 2.6], [1, 0, 0], 0, 0.5, COLORS[1]!, 2),
    stick([0.1, 0, 1.9], floor, 5, 1.15, [1, 1, 1], 0.4, 1.2),
    stick([-1.6, 0, 2.7], floor, 4, 0.75, [1, 1, 1], -0.5, 1.2),
    stick([1.35, 0.7, 0], wall, 0, 0.55, COLORS[2]!, 1),
    stick([2.2, 0.62, 1.25], [0.18, 0, 0.98], 0, 0.3, COLORS[0]!, 0.7),
    stick([-2.3, 0.7, 1.0], [0.3, 0, 0.95], 6, 0.3, [1, 1, 1], 0),
  ]
  for (let i = 0; i < 6; i++) out.push(stick([-0.55 + i * 0.36 + 0.05 * Math.sin(i * 5), 0.85 + 0.07 * Math.sin(i * 3.1), 0], wall, 1, 0.1 + 0.025 * Math.sin(i * 7), [1, 1, 1], i))
  return out
}

/** 광선이 처음 만나는 면. */
export function hit(eye: V3, ray: V3): { at: V3; normal: V3 } | null {
  let best: { t: number; normal: V3 } | null = null
  for (const s of SOLIDS) {
    const [c, n] = [Math.cos(s.yaw), Math.sin(s.yaw)]
    const local = (v: V3): V3 => [v[0] * c - v[2] * n, v[1], v[0] * n + v[2] * c]
    const [o, d] = [local(add(eye, s.at, -1)), local(ray)]
    let [near, far, axis] = [-1e9, 1e9, 0]
    let normal: V3 = [0, 0, 0]
    if (s.shape === 0) {
      for (let k = 0; k < 3; k++) {
        const [a, b] = [(-s.half[k]! - o[k]!) / d[k]!, (s.half[k]! - o[k]!) / d[k]!]
        if (Math.min(a, b) > near) [near, axis] = [Math.min(a, b), k]
        far = Math.min(far, Math.max(a, b))
      }
      if (near > far || near < 0.01) continue
      normal[axis] = -Math.sign(d[axis]!)
    } else {
      const [a, b, q] = [d[0] ** 2 + d[2] ** 2, o[0] * d[0] + o[2] * d[2], o[0] ** 2 + o[2] ** 2 - s.half[0] ** 2]
      const e = b * b - a * q
      if (e < 0) continue
      near = (-b - Math.sqrt(e)) / a
      if (near < 0.01 || Math.abs(o[1] + d[1] * near) > s.half[1]) continue
      normal = unit([o[0] + d[0] * near, 0, o[2] + d[2] * near])
    }
    if (!best || near < best.t) best = { t: near, normal: [normal[0] * c + normal[2] * n, normal[1], -normal[0] * n + normal[2] * c] }
  }
  return best && { at: add(eye, ray, best.t), normal: best.normal }
}
