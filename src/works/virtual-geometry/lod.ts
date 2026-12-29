// 조각 나무 만들기. 이웃한 조각 넷을 한 무리로 묶고, 무리의 테두리는 그대로 둔 채 속을 반으로 줄이고, 다시 조각으로 나눈다.
// 이것을 되풀이한다. 무리의 안쪽 경계는 다음 판에서 줄어들 수 있으므로 테두리가 영영 남지 않는다.

export const TRIANGLES = 128

export interface Sphere { x: number; y: number; z: number; r: number }
export interface Cluster {
  index: Uint32Array // 꼭짓점 번호 셋씩
  level: number
  /** 나를 만든 무리의 오차와 공 (맨 처음 조각은 오차 0) */
  error: number
  sphere: Sphere
  /** 나를 넘겨받은 무리의 오차와 공 (맨 꼭대기는 끝없이 크다) */
  parentError: number
  parentSphere: Sphere
}

const edge = (a: number, b: number) => (a < b ? a * 2 ** 26 + b : b * 2 ** 26 + a)

function around(points: Float32Array, index: Uint32Array): Sphere {
  let [x0, y0, z0, x1, y1, z1] = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]
  for (const i of index) {
    const [x, y, z] = [points[i * 3]!, points[i * 3 + 1]!, points[i * 3 + 2]!]
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); z0 = Math.min(z0, z)
    x1 = Math.max(x1, x); y1 = Math.max(y1, y); z1 = Math.max(z1, z)
  }
  const c = { x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: (z0 + z1) / 2, r: 0 }
  for (const i of index) c.r = Math.max(c.r, Math.hypot(points[i * 3]! - c.x, points[i * 3 + 1]! - c.y, points[i * 3 + 2]! - c.z))
  return c
}
/** 여러 공을 모두 품는 공. 자식의 공을 품어야 멀어질 때 부모와 자식의 판정이 엇갈리지 않는다. */
function merge(list: Sphere[]): Sphere {
  const n = list.length
  const c = { x: 0, y: 0, z: 0, r: 0 }
  for (const s of list) { c.x += s.x / n; c.y += s.y / n; c.z += s.z / n }
  for (const s of list) c.r = Math.max(c.r, Math.hypot(s.x - c.x, s.y - c.y, s.z - c.z) + s.r)
  return c
}

/** 테두리를 나누는 이웃끼리 넷씩 묶는다. */
function gather(clusters: Cluster[]): Cluster[][] {
  const owner = new Map<number, number[]>()
  clusters.forEach((c, k) => {
    for (let t = 0; t < c.index.length; t += 3)
      for (let e = 0; e < 3; e++) {
        const key = edge(c.index[t + e]!, c.index[t + ((e + 1) % 3)]!)
        const list = owner.get(key)
        if (!list) owner.set(key, [k])
        else if (!list.includes(k)) list.push(k)
      }
  })
  const near = clusters.map(() => new Map<number, number>())
  for (const list of owner.values()) for (const a of list) for (const b of list) if (a !== b) near[a]!.set(b, (near[a]!.get(b) ?? 0) + 1)
  const done = new Uint8Array(clusters.length)
  const groups: Cluster[][] = []
  for (let k = 0; k < clusters.length; k++) {
    if (done[k]) continue
    const group = [k]
    done[k] = 1
    while (group.length < 4) {
      const score = new Map<number, number>()
      for (const g of group) for (const [b, n] of near[g]!) if (!done[b]) score.set(b, (score.get(b) ?? 0) + n)
      let best = -1
      let most = 0
      for (const [b, n] of score) if (n > most) [best, most] = [b, n]
      if (best < 0) break
      group.push(best)
      done[best] = 1
    }
    groups.push(group.map((i) => clusters[i]!))
  }
  return groups
}

/** 변을 하나씩 접어 삼각형을 줄인다. locked 인 꼭짓점은 움직이지 않는다. 겉면에서 벗어난 거리의 어림을 함께 돌려준다. */
export function simplify(points: Float32Array, source: Uint32Array, locked: (v: number) => boolean, target: number): { index: Uint32Array; error: number } {
  let tris: number[] = [...source]
  // 꼭짓점마다 둘레 삼각형의 평면들까지의 거리 제곱을 재는 식 (10개의 숫자)과 넓이의 합
  const quads = new Map<number, Float64Array>()
  const plane = (a: number, b: number, c: number) => {
    const ux = points[b * 3]! - points[a * 3]!, uy = points[b * 3 + 1]! - points[a * 3 + 1]!, uz = points[b * 3 + 2]! - points[a * 3 + 2]!
    const vx = points[c * 3]! - points[a * 3]!, vy = points[c * 3 + 1]! - points[a * 3 + 1]!, vz = points[c * 3 + 2]! - points[a * 3 + 2]!
    return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx] as const
  }
  for (let t = 0; t < tris.length; t += 3) {
    const [a, b, c] = [tris[t]!, tris[t + 1]!, tris[t + 2]!]
    const n = plane(a, b, c)
    const l = Math.hypot(...n)
    if (l < 1e-14) continue
    const [x, y, z] = n.map((q) => q / l) as [number, number, number]
    const d = -(x * points[a * 3]! + y * points[a * 3 + 1]! + z * points[a * 3 + 2]!)
    for (const v of [a, b, c]) {
      let q = quads.get(v)
      if (!q) quads.set(v, (q = new Float64Array(11)))
      const k = [x * x, x * y, x * z, x * d, y * y, y * z, y * d, z * z, z * d, d * d, 1]
      for (let i = 0; i < 11; i++) q[i]! += k[i]! * l
    }
  }
  const cost = (q: Float64Array, r: Float64Array, v: number) => {
    const [x, y, z] = [points[v * 3]!, points[v * 3 + 1]!, points[v * 3 + 2]!]
    const s = (i: number) => q[i]! + r[i]!
    const e = s(0) * x * x + 2 * s(1) * x * y + 2 * s(2) * x * z + 2 * s(3) * x + s(4) * y * y + 2 * s(5) * y * z + 2 * s(6) * y + s(7) * z * z + 2 * s(8) * z + s(9)
    return Math.max(0, e) / s(10)
  }
  let worst = 0
  while (tris.length / 3 > target) {
    const fans = new Map<number, number[]>()
    for (let t = 0; t < tris.length; t += 3) for (let e = 0; e < 3; e++) {
      const v = tris[t + e]!
      const f = fans.get(v)
      if (f) f.push(t)
      else fans.set(v, [t])
    }
    // 접을 만한 변을 값이 싼 순서로
    const picks: [number, number, number][] = []
    for (let t = 0; t < tris.length; t += 3)
      for (let e = 0; e < 3; e++) {
        const [a, b] = [tris[t + e]!, tris[t + ((e + 1) % 3)]!]
        for (const [from, to] of [[a, b], [b, a]] as const) if (!locked(from)) picks.push([cost(quads.get(from)!, quads.get(to)!, to), from, to])
      }
    picks.sort((p, q) => p[0] - q[0])
    const touched = new Set<number>()
    const move = new Map<number, number>()
    let left = tris.length / 3
    for (const [c, from, to] of picks) {
      if (left <= target) break
      if (touched.has(from) || touched.has(to)) continue
      // 접으면 뒤집히거나 겹치는 삼각형이 있는가
      let ok = true
      let gone = 0
      const ringTo = new Set<number>()
      for (const t of fans.get(to)!) for (let e = 0; e < 3; e++) ringTo.add(tris[t + e]!)
      const shared = new Set<number>()
      for (const t of fans.get(from)!) {
        const v = [tris[t]!, tris[t + 1]!, tris[t + 2]!]
        for (const w of v) if (w !== from && w !== to && ringTo.has(w)) shared.add(w)
        if (v.includes(to)) { gone++; continue }
        const before = plane(v[0]!, v[1]!, v[2]!)
        const [p, q, r] = v.map((w) => (w === from ? to : w))
        const after = plane(p!, q!, r!)
        if (before[0] * after[0] + before[1] * after[1] + before[2] * after[2] < 0.3 * Math.hypot(...before) * Math.hypot(...after)) { ok = false; break }
      }
      if (!ok || shared.size !== gone) continue
      for (const t of fans.get(from)!) for (let e = 0; e < 3; e++) touched.add(tris[t + e]!)
      touched.add(to)
      move.set(from, to)
      const [q, r] = [quads.get(from)!, quads.get(to)!]
      for (let i = 0; i < 11; i++) r[i]! += q[i]!
      left -= gone
      worst = Math.max(worst, c)
    }
    if (move.size === 0) break
    const next: number[] = []
    for (let t = 0; t < tris.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((e) => move.get(tris[t + e]!) ?? tris[t + e]!) as [number, number, number]
      if (a !== b && b !== c && c !== a) next.push(a, b, c)
    }
    tris = next
  }
  return { index: new Uint32Array(tris), error: Math.sqrt(worst) }
}

/** 긴 쪽으로 갈라 조각으로 나눈다. */
function split(points: Float32Array, index: Uint32Array): Uint32Array[] {
  const n = index.length / 3
  if (n <= TRIANGLES) return [index]
  const mid = Array.from({ length: n }, (_, t) => [0, 1, 2].map((q) => (points[index[t * 3]! * 3 + q]! + points[index[t * 3 + 1]! * 3 + q]! + points[index[t * 3 + 2]! * 3 + q]!) / 3))
  let axis = 0
  let long = 0
  for (let q = 0; q < 3; q++) {
    const size = Math.max(...mid.map((m) => m[q]!)) - Math.min(...mid.map((m) => m[q]!))
    if (size > long) [axis, long] = [q, size]
  }
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => mid[a]![axis]! - mid[b]![axis]!)
  const half = Math.ceil(n / 2 / TRIANGLES) * TRIANGLES >= n ? Math.floor(n / 2) : Math.ceil(n / 2 / TRIANGLES) * TRIANGLES
  const take = (list: number[]) => new Uint32Array(list.flatMap((t) => [index[t * 3]!, index[t * 3 + 1]!, index[t * 3 + 2]!]))
  return [...split(points, take(order.slice(0, half))), ...split(points, take(order.slice(half)))]
}

export function buildLod(points: Float32Array, first: Uint32Array[]): Cluster[] {
  const FAR = { x: 0, y: 0, z: 0, r: 0 }
  const make = (index: Uint32Array, level: number, error: number, sphere: Sphere): Cluster => ({ index, level, error, sphere, parentError: 1e9, parentSphere: FAR })
  let now = first.map((index) => make(index, 0, 0, around(points, index)))
  const all = [...now]
  for (let level = 1; now.length > 1; level++) {
    const groups = gather(now)
    // 두 무리 이상이 쓰는 꼭짓점은 묶어 둔다
    const user = new Map<number, number>()
    groups.forEach((g, k) => {
      for (const c of g) for (const v of c.index) user.set(v, user.has(v) && user.get(v) !== k ? -1 : k)
    })
    const next: Cluster[] = []
    let shrunk = false
    for (const g of groups) {
      const index = new Uint32Array(g.reduce((s, c) => s + c.index.length, 0))
      let o = 0
      for (const c of g) { index.set(c.index, o); o += c.index.length }
      const small = simplify(points, index, (v) => user.get(v) === -1, Math.max(8, Math.floor(index.length / 6)))
      if (small.index.length > index.length * 0.85) { next.push(...g); continue } // 줄지 않으면 다음 판에 다른 이웃과 묶는다
      shrunk = true
      const sphere = merge(g.map((c) => c.sphere))
      const error = Math.max(...g.map((c) => c.error)) + small.error
      for (const c of g) { c.parentError = error; c.parentSphere = sphere }
      for (const part of split(points, small.index)) {
        const c = make(part, level, error, sphere)
        next.push(c)
        all.push(c)
      }
    }
    now = next
    if (!shrunk) break
  }
  return all
}
