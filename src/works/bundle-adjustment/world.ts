// 연습용 물체와 그 둘레를 도는 카메라. 그리고 사진을 한 장씩 보태며 되찾는 차례.

import { eye } from '../_shared/picture'
import type { V2, V3 } from '../camera-model/camera'
import { bundle, centre, essential, fourAnswers, meet, rms, seenFrom, type Cam, type Seen } from './sfm'

export const [W, H, F] = [640, 480, 620]
export interface World { cams: Cam[]; points: V3[]; paint: number[]; seen: Seen[] }

/** 받침 위의 공. 점마다 겉면이 향한 쪽이 있어서, 등진 카메라에는 안 보인다. */
export function world(count: number, noise: number, seed = 5): World {
  let s = seed
  const dice = () => (s = (s * 48271) % 2147483647) / 2147483647
  const bell = () => Math.sqrt(-2 * Math.log(dice() + 1e-9)) * Math.cos(2 * Math.PI * dice())
  const spots: { p: V3; n: V3; c: number }[] = []
  for (let side = 0; side < 4; side++)
    for (let i = 0; i < 26; i++) {
      const a = (side * Math.PI) / 2
      const [u, v] = [dice() * 1.4 - 0.7, dice() * 0.9]
      spots.push({ p: [Math.cos(a) * 0.7 - Math.sin(a) * u, v, Math.sin(a) * 0.7 + Math.cos(a) * u], n: [Math.cos(a), 0, Math.sin(a)], c: side % 2 })
    }
  for (let i = 0; i < 90; i++) {
    const y = dice() * 1.7 - 0.7
    const a = dice() * 2 * Math.PI
    const r = Math.sqrt(1 - y * y)
    const n: V3 = [r * Math.cos(a), y, r * Math.sin(a)]
    spots.push({ p: [n[0] * 0.55, 1.4 + n[1] * 0.55, n[2] * 0.55], n, c: Math.abs(y - 0.1) < 0.2 ? 2 : 3 })
  }
  const cams = Array.from({ length: count }, (_, i): Cam => {
    const a = (i / 16) * 2 * Math.PI
    const at: V3 = [Math.sin(a) * 3.6, 1.35 + 0.35 * Math.sin(a * 2 + 0.5), -Math.cos(a) * 3.6]
    const e = eye(at, -a, Math.atan2(at[1] - 0.95, 3.6))
    const R = e.rows.flat() as unknown as Cam['R']
    const c = seenFrom({ R, t: [0, 0, 0] }, at)
    return { R, t: [-c[0], -c[1], -c[2]] }
  })
  const seen: Seen[] = []
  cams.forEach((c, cam) => {
    const o = centre(c)
    spots.forEach(({ p, n }, point) => {
      const d: V3 = [o[0] - p[0], o[1] - p[1], o[2] - p[2]]
      if ((d[0] * n[0] + d[1] * n[1] + d[2] * n[2]) / Math.hypot(...d) < 0.25) return
      const q = seenFrom(c, p)
      const at: V2 = [q[0] / q[2] + (bell() * noise) / F, q[1] / q[2] + (bell() * noise) / F]
      if (Math.abs(at[0]) * F < W / 2 && Math.abs(at[1]) * F < H / 2) seen.push({ cam, point, at })
    })
  })
  return { cams, points: spots.map((q) => q.p), paint: spots.map((q) => q.c), seen }
}

export interface Built { cams: Cam[]; points: V3[]; ids: number[]; seen: Seen[]; error: number }
/** 두 장에서 시작해 한 장씩 보탠다. tidy 면 한 장 보탤 때마다 모두 함께 다듬는다. */
export function grow(w: World, count: number, tidy: boolean): Built {
  const views = w.cams.map((_, i) => new Map(w.seen.filter((s) => s.cam === i).map((s) => [s.point, s.at])))
  const first = w.cams[0]!
  const both = [...views[0]!].filter(([p]) => views[1]!.has(p))
  const home: Cam = { R: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] }
  // 네 답 가운데 점이 두 카메라 모두의 앞에 놓이는 것
  const inFront = (c: Cam) => both.filter(([p, at]) => {
    const X = meet([{ cam: home, at }, { cam: c, at: views[1]!.get(p)! }])
    return X[2] > 0 && seenFrom(c, X)[2] > 0
  }).length
  const guess = fourAnswers(essential(both.map(([p, at]) => [at, views[1]!.get(p)!] as const))).reduce((a, b) => (inFront(b) > inFront(a) ? b : a))
  // 두 장만으로 먼저 한 번 다듬는다
  const pair = both.flatMap(([p, at], point): Seen[] => [{ cam: 0, point, at }, { cam: 1, point, at: views[1]!.get(p)! }])
  const start = both.map(([p, at]) => meet([{ cam: home, at }, { cam: guess, at: views[1]!.get(p)! }]))
  const tuned = bundle([home, guess], start, pair, 10, 1).pop()!.cams[1]!
  const l = Math.hypot(...tuned.t)
  const rel: Cam = { R: tuned.R, t: [tuned.t[0] / l, tuned.t[1] / l, tuned.t[2] / l] }
  // 크기와 자리는 사진만으로 알 수 없다. 견주기 쉽게 첫 카메라와 첫 간격을 진짜에 맞춘다
  const gap = distance(centre(w.cams[0]!), centre(w.cams[1]!))
  const second: Cam = {
    R: product(rel.R, first.R),
    t: seenFrom({ R: rel.R, t: [rel.t[0] * gap, rel.t[1] * gap, rel.t[2] * gap] }, first.t),
  }
  let cams = [first, second]
  const found = new Map<number, V3>()
  const extend = () => {
    w.points.forEach((_, p) => {
      if (found.has(p)) return
      const list = cams.flatMap((cam, i) => (views[i]!.has(p) ? [{ cam, at: views[i]!.get(p)! }] : []))
      if (list.length >= 2) found.set(p, meet(list))
    })
  }
  const pack = () => {
    const ids = [...found.keys()]
    const seen = cams.flatMap((_, cam) => ids.flatMap((p, point) => (views[cam]!.has(p) ? [{ cam, point, at: views[cam]!.get(p)! }] : [])))
    return { ids, points: ids.map((p) => found.get(p)!), seen }
  }
  extend()
  while (cams.length < count) {
    // 이미 아는 점이 새 사진의 어디에 찍혔는지로 카메라의 자리를 구한다 (바로 앞 카메라에서 출발해 다듬기)
    const k = cams.length
    const known = [...found].filter(([p]) => views[k]!.has(p))
    const only = known.map(([p], point) => ({ cam: 0, point, at: views[k]!.get(p)! }))
    const log = bundle([cams[k - 1]!], known.map(([, X]) => X), only, 12, 0, true)
    cams.push(log[log.length - 1]!.cams[0]!)
    extend()
    if (tidy) {
      const { ids, points, seen } = pack()
      const best = bundle(cams, points, seen, 4, 1).pop()!
      cams = best.cams
      ids.forEach((p, i) => found.set(p, best.points[i]!))
    }
  }
  const { ids, points, seen } = pack()
  return rescale({ cams, points, ids, seen, error: rms(cams, points, seen) }, w)
}
const distance = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
const product = (A: Cam['R'], B: Cam['R']): Cam['R'] => [0, 1, 2].flatMap((i) => [0, 1, 2].map((j) => A[i * 3]! * B[j]! + A[i * 3 + 1]! * B[j + 3]! + A[i * 3 + 2]! * B[j + 6]!)) as unknown as Cam['R']

/** 첫 카메라를 가운데 두고, 카메라들이 놓인 크기를 진짜에 맞춘다 (사진만으로는 크기를 알 수 없으니 견주기 위해서) */
export function rescale<T extends { cams: Cam[]; points: V3[] }>(r: T, w: World): T {
  const o = centre(w.cams[0]!)
  const spread = (cs: Cam[]) => cs.reduce((a, c) => a + distance(centre(c), o), 0)
  const k = spread(w.cams.slice(0, r.cams.length)) / spread(r.cams)
  const grown = (p: V3): V3 => [o[0] + (p[0] - o[0]) * k, o[1] + (p[1] - o[1]) * k, o[2] + (p[2] - o[2]) * k]
  return {
    ...r,
    points: r.points.map(grown),
    cams: r.cams.map((c) => {
      const p = seenFrom({ R: c.R, t: [0, 0, 0] }, grown(centre(c)))
      return { R: c.R, t: [-p[0], -p[1], -p[2]] }
    }),
  }
}
