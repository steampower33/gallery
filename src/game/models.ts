// 오리와 보스 다섯. 거리 함수로 빚어 겉면을 잘라 낸다. 보스는 +z 를 보고, 오리는 -z 를 본다.
// 정점마다: 자리 3, 법선 3, 색 3, 스스로 빛나는 정도 1, 흔들리는 정도 1

import { egg, join, limb, skin } from '../works/toon/cat'

type V3 = [number, number, number]
type Paint = [number, number, number, number, number]
interface Model { f: (x: number, y: number, z: number) => number; lo: V3; hi: V3; paint: (x: number, y: number, z: number, n: V3) => Paint }

export const VERTEX = 11
const near = (x: number, y: number, z: number, a: number, b: number, c: number) => Math.hypot(x - a, y - b, z - c)
/** 눈: 가운데는 까맣고 둘레는 희다. 보스의 눈은 빛난다. */
const eye = (x: number, y: number, z: number, at: V3, r: number, look: V3, white: Paint = [1, 0.97, 0.85, 0.35, 0]): Paint | null => {
  const [dx, dy, dz] = [Math.abs(x) - at[0], y - at[1], z - at[2]]
  const l = Math.hypot(dx, dy, dz)
  if (l > r) return null
  const m = Math.hypot(...look)
  return (dx * look[0] + dy * look[1] + dz * look[2]) / (l * m) > 0.82 ? [0.02, 0.02, 0.04, 0, 0] : white
}

const duck: Model = {
  lo: [-0.75, -0.1, -1.1], hi: [0.75, 1.45, 1.05],
  f: (x, y, wz) => {
    const z = -wz
    let d = egg(x, y - 0.35, z, 0.5, 0.36, 0.68)
    d = join(d, limb([x, y, z], [0, 0.45, -0.45], [0, 0.78, -0.82], 0.24, 0.05), 0.15)
    d = join(d, egg(Math.abs(x) - 0.44, y - 0.43, z + 0.08, 0.1, 0.19, 0.38), 0.04)
    d = join(d, Math.hypot(x, y - 0.96, z - 0.36) - 0.33, 0.12)
    return join(d, egg(x, y - 0.88, z - 0.7, 0.17, 0.065, 0.19), 0.03)
  },
  paint: (x, y, wz) => {
    const z = -wz
    if (z > 0.665 && y > 0.7 && y < 1) return [1, 0.36, 0.06, 0.1, 0]
    if (Math.hypot((Math.abs(x) - 0.17) / 0.06, (y - 1.04) / 0.075) < 1 && z > 0.4) return [0.02, 0.02, 0.03, 0, 0]
    // 싸우는 오리: 빨간 머리띠
    if (y > 1.08 && y < 1.19) return [0.95, 0.08, 0.12, 0.25, 0]
    return [1, 0.74, 0.08, 0.08, 0]
  },
}

const crab: Model = {
  lo: [-2.4, -0.7, -1.5], hi: [2.4, 1.75, 2.1],
  f: (wx, y, z) => {
    const x = Math.abs(wx)
    let d = egg(x, y - 0.3, z, 1.2, 0.62, 0.88)
    d = join(d, egg(x - 0.45, y - 0.72, z + 0.1, 0.3, 0.2, 0.3), 0.12)
    d = join(d, limb([x, y, z], [0.36, 0.6, 0.5], [0.42, 1.2, 0.72], 0.1, 0.09), 0.08)
    d = join(d, near(x, y, z, 0.43, 1.32, 0.76) - 0.22, 0.04)
    d = join(d, limb([x, y, z], [0.95, 0.3, 0.4], [1.6, 0.45, 0.85], 0.2, 0.17), 0.08)
    const claw = Math.max(egg(x - 1.62, y - 0.55, z - 1.35, 0.5, 0.36, 0.62), -limb([x, y, z], [1.45, 0.55, 1.45], [1.3, 0.55, 2.1], 0.03, 0.26))
    d = join(d, claw, 0.06)
    for (let i = 0; i < 3; i++) {
      const s = i * 0.45
      d = join(d, limb([x, y, z], [0.9, 0.25, 0.1 - s], [1.75, 0.35, 0.05 - s * 1.5], 0.13, 0.1), 0.05)
      d = join(d, limb([x, y, z], [1.75, 0.35, 0.05 - s * 1.5], [2.2, -0.4, 0.1 - s * 1.8], 0.1, 0.04), 0.03)
    }
    return d
  },
  paint: (x, y, z) => {
    const e = eye(x, y, z, [0.43, 1.32, 0.76], 0.25, [-0.15, 0.3, 1])
    if (e) return e
    if (near(Math.abs(x), y, z, 0.42, 0.42, 0.88) < 0.12) return [1, 0.8, 0.5, 0.2, 0]
    const belly = Math.max(0, Math.min(1, 0.6 - y * 1.5))
    const spots = Math.sin(x * 9) * Math.sin(z * 9 + 1) > 0.55 && y > 0.6 ? 0.5 : 0
    return [0.95, 0.16 + belly * 0.35 + spots * 0.35, 0.08 + belly * 0.2, 0.05, Math.abs(x) > 1.7 && z < 0.4 ? 0.3 : 0]
  },
}

const thorns: V3[] = Array.from({ length: 46 }, (_, i) => {
  const y = 1 - ((i + 0.5) / 46) * 1.7
  const r = Math.sqrt(Math.max(0, 1 - y * y))
  return [Math.cos(i * 2.39996) * r, y, Math.sin(i * 2.39996) * r] as V3
}).filter((p) => !(p[2] > 0.75 && p[1] < 0.6))
const puffer: Model = {
  lo: [-1.95, -0.9, -2.2], hi: [1.95, 2.3, 1.75],
  f: (x, wy, z) => {
    const y = wy - 0.6
    const l = Math.hypot(x, y, z)
    let d = l - 1.22
    if (d < 0.55) for (const t of thorns) if ((x * t[0] + y * t[1] + z * t[2]) / l > 0.88) d = join(d, limb([x, y, z], [t[0] * 1.15, t[1] * 1.15, t[2] * 1.15], [t[0] * 1.58, t[1] * 1.58, t[2] * 1.58], 0.13, 0.015), 0.06)
    d = join(d, near(Math.abs(x), y, z, 0.62, 0.42, 0.88) - 0.33, 0.05)
    d = join(d, egg(x, y + 0.12, z - 1.2, 0.3, 0.17, 0.2), 0.08)
    d = join(d, egg(Math.abs(x) - 1.4, y, z, 0.45, 0.1, 0.32), 0.1)
    return join(d, egg(x, y, z + 1.6, 0.12, 0.42, 0.5), 0.15)
  },
  paint: (x, wy, z) => {
    const y = wy - 0.6
    const e = eye(x, y, z, [0.62, 0.42, 0.88], 0.36, [-0.1, 0.25, 1])
    if (e) return e
    if (z > 1.12 && y < 0.1 && y > -0.35 && Math.abs(x) < 0.32) return y > -0.16 && y < -0.08 ? [0.15, 0.02, 0.05, 0, 0] : [1, 0.45, 0.5, 0.1, 0]
    const l = Math.hypot(x, y, z)
    if (l > 1.32 && Math.abs(x) < 1.36 && z > -1.3) return [1, 0.95, 0.7, 0.25, 0]
    const back = Math.max(0, Math.min(1, y * 1.3 + 0.3))
    const spots = Math.sin(x * 7 + 1) * Math.sin(z * 7) > 0.45 ? 0.45 : 1
    return [(0.98 - back * 0.25) * (back > 0.4 ? spots : 1), (0.85 - back * 0.3) * (back > 0.4 ? spots : 1), 0.5 - back * 0.35, 0.04, l > 1.35 ? 0.5 : 0]
  },
}

const jelly: Model = {
  lo: [-2.5, -0.6, -2.5], hi: [2.5, 2.05, 2.5],
  f: (x, y, z) => {
    const r = Math.hypot(x, z)
    const a = Math.atan2(z, x)
    const frill = 0.07 * Math.cos(a * 12) * Math.min(1, r)
    let d = Math.max(egg(x, y - 0.5, z, 1.4 + frill, 1.35, 1.4 + frill), 0.42 - y)
    d = join(d, Math.hypot(r - 1.32 - frill, (y - 0.5) * 1.1) - 0.15, 0.1)
    d = join(d, near(Math.abs(x), y, z, 0.48, 1.12, 1.0) - 0.24, 0.05)
    // 여덟 갈래의 촉수
    const w = Math.PI / 4
    const b = ((a % w) + w) % w - w / 2
    const [u, v] = [Math.cos(b) * r, Math.sin(b) * r]
    d = join(d, limb([u, y, v], [1.1, 0.35, 0], [1.8, 0.25, 0.12], 0.13, 0.1), 0.06)
    return join(d, limb([u, y, v], [1.8, 0.25, 0.12], [2.35, 0.1, -0.1], 0.1, 0.03), 0.05)
  },
  paint: (x, y, z) => {
    const e = eye(x, y, z, [0.48, 1.12, 1.0], 0.27, [-0.1, 0.35, 1])
    if (e) return e
    const r = Math.hypot(x, z)
    if (r > 1.5) return [0.5, 0.85, 1, 0.45, (r - 1.4) * 1.6]
    const stripe = Math.cos(Math.atan2(z, x) * 6) > 0.6 ? 1 : 0
    return [0.62 + stripe * 0.3, 0.3 + stripe * 0.35, 1, 0.14 + stripe * 0.22, 0.12]
  },
}

const octopus: Model = {
  lo: [-2.9, -0.5, -2.9], hi: [2.9, 2.35, 2.9],
  f: (x, y, z) => {
    let d = egg(x, y - 1.15, z + 0.35, 1.0, 1.1, 1.05)
    d = join(d, egg(x, y - 0.45, z, 0.95, 0.55, 0.95), 0.3)
    d = join(d, near(Math.abs(x), y, z, 0.5, 0.95, 0.62) - 0.27, 0.05)
    d = join(d, limb([x, y, z], [0, 0.5, 0.8], [0, 0.45, 1.15], 0.2, 0.13), 0.08)
    // 찌푸린 눈썹
    d = join(d, limb([Math.abs(x), y, z], [0.2, 1.12, 0.86], [0.78, 1.36, 0.62], 0.09, 0.09), 0.05)
    const r = Math.hypot(x, z)
    const w = Math.PI / 4
    const b = ((Math.atan2(z, x) % w) + w) % w - w / 2
    const p: V3 = [Math.cos(b) * r, y, Math.sin(b) * r]
    d = join(d, limb(p, [0.7, 0.3, 0], [1.5, 0.12, 0.2], 0.3, 0.22), 0.16)
    d = join(d, limb(p, [1.5, 0.12, 0.2], [2.2, 0.22, -0.05], 0.22, 0.14), 0.1)
    return join(d, limb(p, [2.2, 0.22, -0.05], [2.65, 0.6, 0.15], 0.14, 0.05), 0.06)
  },
  paint: (x, y, z, n) => {
    const e = eye(x, y, z, [0.5, 0.95, 0.62], 0.3, [-0.15, 0.15, 1], [1, 0.9, 0.2, 0.6, 0])
    if (e) return e
    const r = Math.hypot(x, z)
    if (n[1] < -0.2) return [1, 0.65, 0.75, 0.05, Math.max(0, r - 1) * 0.6]
    const spots = Math.sin(x * 6) * Math.sin(y * 6 + z * 4) > 0.5 ? 0.25 : 0
    return [0.62 + spots, 0.1 + spots, 0.42 + spots * 0.6, 0.05, Math.max(0, r - 1) * 0.6]
  },
}

const angler: Model = {
  lo: [-2.1, -0.7, -2.6], hi: [2.1, 2.9, 2.3],
  f: (x, y, z) => {
    const s = Math.abs(x)
    let d = egg(x, y - 0.6, z, 1.5, 1.15, 1.5)
    d = join(d, egg(x, y - 0.6, z + 1.9, 0.16, 0.75, 0.6), 0.25)
    d = join(d, egg(s - 1.6, y - 0.5, z + 0.2, 0.5, 0.1, 0.4), 0.12)
    d = join(d, near(s, y, z, 0.78, 1.45, 0.72) - 0.22, 0.05)
    d = join(d, limb([x, y, z], [0, 0.05, 1.35], [0, 0.1, 1.6], 0.75, 0.3), 0.3)
    d = Math.max(d, -egg(x, y - 0.62, z - 1.55, 1.1, 0.42, 0.95)) // 벌린 입
    for (let i = 0; i < 5; i++) {
      const t = i * 0.23
      const back = Math.sqrt(Math.max(0, 1 - t * t * 0.75))
      d = Math.min(d, limb([s, y, z], [t, 1.12, 0.62 + back * 0.6], [t, 0.62, 0.75 + back * 0.68], 0.09, 0.012))
      d = Math.min(d, limb([s, y, z], [t + 0.1, 0.12, 0.85 + back * 0.68], [t + 0.1, 0.66, 0.95 + back * 0.72], 0.085, 0.012))
    }
    d = join(d, limb([x, y, z], [0, 1.6, 0.1], [0, 2.4, 0.6], 0.09, 0.05), 0.08)
    d = join(d, limb([x, y, z], [0, 2.4, 0.6], [0, 2.3, 1.35], 0.05, 0.04), 0.03)
    return Math.min(d, near(x, y, z, 0, 2.2, 1.5) - 0.24)
  },
  paint: (x, y, z) => {
    const s = Math.abs(x)
    if (near(x, y, z, 0, 2.2, 1.5) < 0.3) return [0.55, 1, 0.75, 1, 0]
    const e = eye(x, y, z, [0.78, 1.45, 0.72], 0.25, [-0.1, 0.4, 1], [1, 0.25, 0.15, 0.9, 0])
    if (e) return e
    const mouth = egg(x, y - 0.62, z - 1.55, 1.1, 0.42, 0.95)
    if (mouth < -0.03) return [1, 0.98, 0.85, 0.4, 0]
    if (mouth < 0.02 && z > 0.5) return [0.45, 0.02, 0.06, 0.15, 0]
    const line = Math.sin(y * 10 + s * 3) > 0.8 ? 0.12 : 0
    return [0.13 + line, 0.2 + line, 0.3 + line * 1.5, 0.04, z < -1.7 || s > 1.6 ? 0.6 : 0]
  },
}

export const MODELS = [duck, crab, puffer, jelly, octopus, angler]

export function build(model: Model, step: number): Float32Array<ArrayBuffer> {
  const raw = skin(model.f, model.lo, model.hi, step)
  const count = raw.length / 13
  const out = new Float32Array(count * VERTEX)
  for (let i = 0; i < count; i++) {
    const p = raw.slice(i * 13, i * 13 + 6)
    out.set(p, i * VERTEX)
    out.set(model.paint(p[0]!, p[1]!, p[2]!, [p[3]!, p[4]!, p[5]!]), i * VERTEX + 6)
  }
  return out
}
