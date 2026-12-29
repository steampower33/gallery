// 흐릿한 타원체 수만 개로 된 정물. 사진에서 배운 것이 아니라 모양의 식에서 골고루 뽑아 만든다.

type Vec = [number, number, number]
/** 하나에 숫자 20개: 자리 3, 진하기, 크기 3, 반짝임, 회전(사원수) 4, 색 3, 빈칸, 되비치는 쪽 3, 빈칸 */
export const FLOATS = 20

const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const add = (a: Vec, b: Vec, k = 1): Vec => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (a: Vec): Vec => {
  const l = Math.hypot(...a) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}
const LIGHT = unit([0.55, 0.8, 0.45])

/** 세 축이 가리키는 쪽으로 돌리는 사원수. */
function turnTo(x: Vec, y: Vec, z: Vec): number[] {
  const t = x[0] + y[1] + z[2]
  if (t > 0) {
    const s = Math.sqrt(t + 1) * 2
    return [(y[2] - z[1]) / s, (z[0] - x[2]) / s, (x[1] - y[0]) / s, s / 4]
  }
  if (x[0] > y[1] && x[0] > z[2]) {
    const s = Math.sqrt(1 + x[0] - y[1] - z[2]) * 2
    return [s / 4, (y[0] + x[1]) / s, (z[0] + x[2]) / s, (y[2] - z[1]) / s]
  }
  if (y[1] > z[2]) {
    const s = Math.sqrt(1 + y[1] - x[0] - z[2]) * 2
    return [(y[0] + x[1]) / s, s / 4, (z[1] + y[2]) / s, (z[0] - x[2]) / s]
  }
  const s = Math.sqrt(1 + z[2] - x[0] - y[1]) * 2
  return [(z[0] + x[2]) / s, (z[1] + y[2]) / s, s / 4, (x[1] - y[0]) / s]
}

/** 겉면의 한 점. along 이 있으면 그쪽으로 길쭉하다. */
interface Spot { pos: Vec; normal: Vec; color: Vec; shine?: number; along?: Vec; long?: number }
interface Thing { share: number; size: number; at: (r: () => number) => Spot }

// 그늘을 어림할 공들
const BALLS: [number, number, number, number][] = [[0, 0.32, 0, 0.27], [0, 1.0, 0, 0.36], [0.62, 0.17, 0.28, 0.17], [-0.55, 0.12, 0.36, 0.13]]
function lit(p: Vec, n: Vec, color: Vec): Vec {
  let sun = 1
  let sky = 1
  for (const [x, y, z, r] of BALLS) {
    const d = sub([x, y, z], p)
    const far = Math.hypot(...d)
    if (far > r * 1.03) {
      const t = dot(d, LIGHT)
      if (t > 0) sun *= Math.min(1, Math.max(0, (Math.sqrt(Math.max(0, far * far - t * t)) / r - 0.75) / 0.5))
      sky *= 1 - 0.75 * Math.max(0, dot(n, d) / far) * (r / far) ** 2
    }
  }
  const k = Math.max(0, dot(n, LIGHT)) * sun * 1.05
  const a = (0.34 + 0.16 * n[1]) * sky
  return [color[0] * (k * 1.05 + a * 0.85), color[1] * (k + a * 0.95), color[2] * (k * 0.9 + a * 1.15)]
}

const TAU = Math.PI * 2
const profile = (t: number) => 0.13 + 0.17 * Math.sin(Math.min(1, t * 1.12) * Math.PI) ** 0.8 * (1 - 0.25 * t) + 0.05 * t ** 6 // 꽃병의 옆모습
const sphere = (r: () => number): Vec => {
  const y = r() * 2 - 1
  const a = r() * TAU
  const s = Math.sqrt(1 - y * y)
  return [Math.cos(a) * s, y, Math.sin(a) * s]
}

interface Flower { at: Vec; up: Vec; size: number; color: Vec; heart: Vec; petals: number }
const FLOWERS: Flower[] = (
  [
    [[0.02, 1.2, 0.05], 0.21, [0.93, 0.28, 0.24], 9],
    [[0.32, 1.05, 0.12], 0.17, [0.97, 0.72, 0.2], 11],
    [[-0.28, 1.08, 0.14], 0.18, [0.9, 0.42, 0.62], 8],
    [[0.12, 1.02, -0.3], 0.17, [0.95, 0.9, 0.86], 12],
    [[-0.2, 1.26, -0.16], 0.15, [0.62, 0.42, 0.88], 10],
    [[0.1, 0.93, 0.33], 0.15, [0.96, 0.92, 0.88], 12],
  ] as [Vec, number, Vec, number][]
).map(([at, size, color, petals]) => ({ at, size, color, petals, heart: [0.85, 0.6, 0.15], up: unit(sub(at, [0, 0.72, -0.12])) }))

const frame = (up: Vec): [Vec, Vec] => {
  const x = unit(cross(up, Math.abs(up[1]) > 0.95 ? [1, 0, 0] : [0, 1, 0]))
  return [x, cross(up, x)]
}

const THINGS: Thing[] = [
  {
    // 나무 식탁
    share: 0.2, size: 0.021,
    at: (r) => {
      const d = Math.sqrt(r()) * 1.35
      const a = r() * TAU
      const p: Vec = [Math.cos(a) * d, 0, Math.sin(a) * d]
      const plank = Math.floor((p[2] + 2) / 0.24)
      const grain = 0.5 + 0.5 * Math.sin((p[2] + 0.03 * Math.sin(p[0] * 5 + plank * 9)) * 170 + plank * 3)
      const gap = Math.abs(((p[2] + 2) / 0.24) % 1) < 0.045 ? 0.45 : 1
      const k = (0.78 + 0.22 * grain) * gap * (0.88 + 0.12 * Math.sin(plank * 12.9))
      return { pos: p, normal: [0, 1, 0], color: [0.56 * k, 0.36 * k, 0.21 * k], along: [1, 0, 0], long: 3.2, shine: 0.05 }
    },
  },
  {
    // 꽃병
    share: 0.17, size: 0.0145,
    at: (r) => {
      const t = r()
      const a = r() * TAU
      const R = profile(t)
      const slope = (profile(Math.min(1, t + 0.01)) - profile(Math.max(0, t - 0.01))) / 0.02 / 0.66
      const n = unit([Math.cos(a), -slope, Math.sin(a)])
      const wave = Math.sin(a * 8 + t * 4) * 0.035
      const band = t > 0.36 + wave && t < 0.62 + wave
      const dots = band && Math.hypot(((a * 8) / TAU) % 1 - 0.5, (t - 0.49 - wave) * 5) < 0.27
      const color: Vec = dots ? [0.95, 0.76, 0.36] : band ? [0.07, 0.2, 0.42] : [0.6, 0.61, 0.6]
      return { pos: [Math.cos(a) * R, t * 0.66, Math.sin(a) * R], normal: n, color, shine: 1.3 }
    },
  },
  {
    // 꽃잎과 꽃술
    share: 0.3, size: 0.0115,
    at: (r) => {
      const f = FLOWERS[Math.floor(r() * FLOWERS.length)]!
      const [x, z] = frame(f.up)
      if (r() < 0.12) {
        const s = sphere(r)
        const n = unit(add(add([s[0] * 0, 0, 0], x, s[0]), add([0, 0, 0], z, s[2]), 1))
        const up = Math.abs(s[1])
        const p = add(add(add(f.at, x, s[0] * f.size * 0.24), z, s[2] * f.size * 0.24), f.up, up * f.size * 0.2)
        const k = 0.6 + 0.6 * r()
        return { pos: p, normal: unit(add(n, f.up, up * 2)), color: [f.heart[0] * k, f.heart[1] * k, f.heart[2] * k] }
      }
      const i = Math.floor(r() * f.petals)
      const layer = i % 2
      const mid = (i / f.petals) * TAU + layer * 0.2
      const t = Math.sqrt(r())
      const w = (r() * 2 - 1) * Math.sin(Math.min(1, t * 1.05) * Math.PI * 0.86) ** 0.7 * 0.34
      const a = mid + w / (0.35 + t)
      const lift = 0.1 + layer * 0.16 + 0.42 * t * t - 0.5 * t ** 4 - 0.9 * w * w // 가장자리로 갈수록 젖혀진다
      const out = add(add([0, 0, 0], x, Math.cos(a)), z, Math.sin(a))
      const p = add(add(f.at, out, t * f.size), f.up, lift * f.size)
      const n = unit(add(add(f.up, out, -0.5 * t + 1.1 * t ** 3), cross(f.up, out), w * 1.6))
      const k = 0.62 + 0.42 * t + 0.1 * Math.sin(w * 60)
      return { pos: p, normal: n, color: [f.color[0] * k, f.color[1] * k, f.color[2] * k], along: out, long: 2 }
    },
  },
  {
    // 줄기와 잎
    share: 0.13, size: 0.0105,
    at: (r) => {
      const i = Math.floor(r() * FLOWERS.length)
      const f = FLOWERS[i]!
      const t = r()
      const bend = (s: number): Vec => {
        const foot: Vec = [Math.cos(i * 2.1) * 0.05, 0.55, Math.sin(i * 2.1) * 0.05]
        const p = add(foot, sub(f.at, foot), s)
        return add(p, [0, 1, 0], Math.sin(s * Math.PI) * 0.05)
      }
      const p = bend(t)
      const dir = unit(sub(bend(t + 0.01), p))
      const [x, z] = frame(dir)
      if (r() < 0.3) {
        const a = r() * TAU
        const n = unit(add(add([0, 0, 0], x, Math.cos(a)), z, Math.sin(a)))
        return { pos: add(p, n, 0.011), normal: n, color: [0.2, 0.42, 0.16], along: dir, long: 4 }
      }
      const leaf = Math.floor(r() * 3)
      const root = bend(0.35 + leaf * 0.17)
      const a = i * 1.7 + leaf * 2.4
      const out = unit([Math.cos(a), 0.35, Math.sin(a)])
      const side = unit(cross(out, [0, 1, 0]))
      const s = r()
      const w = (r() * 2 - 1) * Math.sin(s ** 0.8 * Math.PI) * 0.055
      const q = add(add(add(root, out, s * 0.27), side, w), [0, 1, 0], -s * s * 0.13 + Math.abs(w) * 0.5)
      const vein = Math.abs(w) < 0.004 ? 1.5 : 0.85 + 0.15 * Math.sin(s * 70 + Math.abs(w) * 300)
      return { pos: q, normal: unit(add([0, 1, 0], out, s * 0.7)), color: [0.17 * vein, 0.42 * vein, 0.15 * vein], along: out, long: 2, shine: 0.25 }
    },
  },
  {
    // 사과
    share: 0.08, size: 0.0125,
    at: (r) => {
      const s = sphere(r)
      const dip = 1 - 0.35 * Math.exp(-((1 - Math.abs(s[1])) * 9)) * (s[1] > 0 ? 1 : 0.6)
      const p: Vec = [0.62 + s[0] * 0.17, 0.155 + s[1] * 0.16 * dip, 0.28 + s[2] * 0.17]
      const k = 0.5 + 0.5 * Math.sin(Math.atan2(s[2], s[0]) * 23 + s[1] * 4)
      const green = Math.max(0, Math.min(1, s[1] * 1.6 - 0.75 + 0.25 * k))
      return { pos: p, normal: s, color: [0.72 + 0.08 * green - 0.1 * k, 0.09 + 0.55 * green + 0.05 * k, 0.07 + 0.08 * green], shine: 0.9 }
    },
  },
  {
    // 털공
    share: 0.12, size: 0.0045,
    at: (r) => {
      const s = sphere(r)
      const t = r() ** 0.7
      const sag = [0, -0.35 * t * t, 0] as Vec
      const d = unit(add(s, sag))
      const k = 0.45 + 0.55 * t
      return { pos: add([-0.55, 0.135, 0.36], d, 0.075 + 0.085 * t), normal: d, color: [0.25 * k, 0.72 * k, 0.72 * k], along: unit(add(d, [Math.sin(s[2] * 40) * 0.25, 0, Math.sin(s[0] * 40) * 0.25])), long: 6 }
    },
  },
]

/** n 개를 뽑는다. 적게 뽑으면 하나하나를 크게 해서 빈틈을 메운다. */
export function still(n: number, r: () => number): Float32Array {
  const out = new Float32Array(n * FLOATS)
  const grow = Math.sqrt(90000 / n)
  let i = 0
  THINGS.forEach((thing, k) => {
    const end = k === THINGS.length - 1 ? n : Math.min(n, i + Math.round(n * thing.share))
    for (; i < end; i++) {
      const s = thing.at(r)
      const n1 = s.normal
      let x = s.along ? add(s.along, n1, -dot(s.along, n1)) : frame(n1)[0]
      const hair = thing.size < 0.005
      if (hair) x = s.along! // 털은 겉면에서 바깥으로 뻗는다
      x = unit(x)
      let y = unit(cross(n1, x))
      if (!Number.isFinite(y[0]) || Math.hypot(...cross(n1, x)) < 1e-3) y = frame(x)[0]
      const z = unit(cross(x, y))
      const long = Math.sqrt(s.long ?? 1)
      const size = thing.size * grow * (0.8 + 0.4 * r())
      const shape = hair ? [size * 3.2, size * 0.42, size * 0.42] : [size * long, size / long, size * 0.12]
      const c = lit(s.pos, n1, s.color)
      const mirror = sub([2 * dot(n1, LIGHT) * n1[0], 2 * dot(n1, LIGHT) * n1[1], 2 * dot(n1, LIGHT) * n1[2]], LIGHT)
      out.set([...s.pos, hair ? 0.7 : 0.92, ...shape, s.shine ?? 0, ...turnTo(x, y, z), ...c, 0, ...mirror, 0], i * FLOATS)
    }
  })
  return out
}
