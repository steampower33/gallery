// 이 장의 모델: 가운데에서 바깥으로 광선을 쏘아 만든 짐승. 바닥은 평평하게 잘랐다.

type V = readonly [number, number, number]
const unit = (a: V): V => {
  const l = Math.hypot(...a)
  return [a[0] / l, a[1] / l, a[2] / l]
}
/** 선분 a-b 까지의 거리에서 굵기를 뺀 것 */
function limb(p: V, a: V, b: V, ra: number, rb: number): number {
  const [bx, by, bz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * bx + (p[1] - a[1]) * by + (p[2] - a[2]) * bz) / (bx * bx + by * by + bz * bz)))
  return Math.hypot(p[0] - a[0] - bx * t, p[1] - a[1] - by * t, p[2] - a[2] - bz * t) - (ra + (rb - ra) * t)
}
const blend = (a: number, b: number, k: number) => {
  const h = Math.max(0, k - Math.abs(a - b)) / k
  return Math.min(a, b) - (h * h * k) / 4
}
function shape(p: V): number {
  let d = Math.hypot(p[0], p[1] * 1.08, p[2]) - 0.72
  for (const s of [-1, 1]) {
    d = blend(d, limb(p, [0.12 * s, 0.4, -0.05], [0.42 * s, 1.35, -0.16], 0.2, 0.1), 0.1) // 귀
    d = blend(d, limb(p, [0.2 * s, -0.4, 0.2], [0.42 * s, -0.7, 0.6], 0.2, 0.2), 0.08) // 발
    d = blend(d, Math.hypot(p[0] - 0.26 * s, p[1] - 0.2, p[2] - 0.64) - 0.09, 0.03) // 눈
  }
  d = blend(d, Math.hypot(p[0], p[1] + 0.02, p[2] - 0.76) - 0.1, 0.05) // 코
  d = blend(d, Math.hypot(p[0], p[1] + 0.35, p[2] + 0.72) - 0.18, 0.05) // 꼬리
  return Math.max(d, -0.72 - p[1])
}

/** 정이십면체를 쪼갠 공을 모양에 맞춰 부풀린다. */
export function animal(level: number): { points: number[]; triangles: number[] } {
  const g = (1 + Math.sqrt(5)) / 2
  const dirs: V[] = ([[-1, g, 0], [1, g, 0], [-1, -g, 0], [1, -g, 0], [0, -1, g], [0, 1, g], [0, -1, -g], [0, 1, -g], [g, 0, -1], [g, 0, 1], [-g, 0, -1], [-g, 0, 1]] as V[]).map(unit)
  let tris = [0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8, 3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1]
  for (let l = 0; l < level; l++) {
    const made = new Map<string, number>()
    const half = (a: number, b: number) => {
      const key = a < b ? `${a},${b}` : `${b},${a}`
      let m = made.get(key)
      if (m === undefined) {
        const [p, q] = [dirs[a]!, dirs[b]!]
        made.set(key, (m = dirs.push(unit([p[0] + q[0], p[1] + q[1], p[2] + q[2]])) - 1))
      }
      return m
    }
    const out: number[] = []
    for (let i = 0; i < tris.length; i += 3) {
      const [a, b, c] = [tris[i]!, tris[i + 1]!, tris[i + 2]!]
      const [x, y, z] = [half(a, b), half(b, c), half(c, a)]
      out.push(a, x, z, b, y, x, c, z, y, x, y, z)
    }
    tris = out
  }
  // 바깥에서 안으로 좁히며 표면을 찾는다
  const points = dirs.flatMap((v) => {
    let [lo, hi] = [0, 0]
    for (let r = 1.7; r > 0; ) {
      const d = shape([v[0] * r, v[1] * r, v[2] * r])
      if (d < 0) {
        lo = r
        break
      }
      hi = r
      r -= Math.max(0.01, d * 0.7) // 표면까지의 거리만큼은 건너뛰어도 된다
    }
    for (let i = 0; i < 14; i++) {
      const m = (lo + hi) / 2
      if (shape([v[0] * m, v[1] * m, v[2] * m]) < 0) lo = m
      else hi = m
    }
    return [v[0] * lo, v[1] * lo, v[2] * lo]
  })
  return { points, triangles: tris }
}
