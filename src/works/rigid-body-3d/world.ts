// 3차원 강체: 상자들이 돌고, 부딪히고, 쌓인다.
import { add, axes, cross, dot, len, mul, sub, toLocal, toWorld, unit, type M3, type Q, type V3 } from './math'

export interface Body {
  x: V3 // 무게중심
  v: V3
  q: Q // 방향
  w: V3 // 돌기. 방향이 축, 길이가 빠르기
  half: V3
  mass: number // 0 이면 꿈쩍도 하지 않는다
  inertia: V3 // 제 몸의 세 축을 기준으로 한 관성
  r: M3 // 방향을 세 축으로
  tint: V3
}
export function box(x: V3, half: V3, density = 1, q: Q = [0, 0, 0, 1], tint: V3 = [0.8, 0.6, 0.4]): Body {
  const [a, b, c] = half
  const mass = 8 * a * b * c * density
  return { x: [...x], v: [0, 0, 0], q: [...q], w: [0, 0, 0], half, mass, inertia: [(mass * (b * b + c * c)) / 3, (mass * (a * a + c * c)) / 3, (mass * (a * a + b * b)) / 3], r: axes(q), tint }
}

// ---- 1. 돌기 ----

/** 관성은 몸에 붙어 돈다. 그래서 힘이 없어도 도는 축은 바뀐다. how: 0 무시, 1 바로 셈하기, 2 다음 순간을 미리 풀기 */
export function gyro(b: Body, h: number, how: number): void {
  if (how === 0 || b.mass === 0) return
  const w = toLocal(b.r, b.w)
  const I = b.inertia
  const Iw: V3 = [I[0] * w[0], I[1] * w[1], I[2] * w[2]]
  const f = mul(cross(w, Iw), h)
  if (how === 1) {
    b.w = toWorld(b.r, [w[0] - f[0] / I[0], w[1] - f[1] / I[1], w[2] - f[2] / I[2]])
    return
  }
  // 다음 순간의 w 로 셈해도 맞아떨어지게 뉴턴의 방법을 한 번. J = I + h (w 를 곱하는 행렬 · I - Iw 를 곱하는 행렬)
  const c0: V3 = [I[0], h * (w[2] * I[0] - Iw[2]), h * (-w[1] * I[0] + Iw[1])]
  const c1: V3 = [h * (-w[2] * I[1] + Iw[2]), I[1], h * (w[0] * I[1] - Iw[0])]
  const c2: V3 = [h * (w[1] * I[2] - Iw[1]), h * (-w[0] * I[2] + Iw[0]), I[2]]
  const det = dot(c0, cross(c1, c2))
  b.w = toWorld(b.r, sub(w, [dot(f, cross(c1, c2)) / det, dot(c0, cross(f, c2)) / det, dot(c0, cross(c1, f)) / det]))
}
/** 자리와 방향을 옮긴다. 방향은 q' = w q / 2 를 따라가고 길이를 다시 1 로 맞춘다. */
export function move(b: Body, h: number): void {
  b.x = add(b.x, b.v, h)
  const [[x, y, z], [a, c, d, w]] = [b.w, b.q]
  const k = h / 2
  const q: Q = [a + k * (x * w + y * d - z * c), c + k * (y * w + z * a - x * d), d + k * (z * w + x * c - y * a), w - k * (x * a + y * c + z * d)]
  const l = Math.hypot(...q)
  b.q = [q[0] / l, q[1] / l, q[2] / l, q[3] / l]
  b.r = axes(b.q)
}
/** 돌리는 힘을 받으면 얼마나 돌기 시작하나. 몸의 축으로 바꿔 나누고 되돌린다. */
const turnBy = (b: Body, t: V3): V3 => {
  if (b.mass === 0) return [0, 0, 0]
  const l = toLocal(b.r, t)
  return toWorld(b.r, [l[0] / b.inertia[0], l[1] / b.inertia[1], l[2] / b.inertia[2]])
}

// ---- 2. 닿았는가: 열다섯 축 ----

export interface Axis {
  n: V3
  gap: number // 이 축에서 본 틈. 음수면 겹친 깊이
  kind: number // 0 a 의 면, 1 b 의 면, 2 모서리와 모서리
  i: number
  j: number
}
/**
 * 열다섯 축을 살펴 틈이 가장 큰 축을 고른다. 하나라도 틈이 보이면 떨어진 것이니 바로 끝낸다 (null).
 * all 을 주면 끝까지 살펴 적어 준다. 축마다 두 상자를 비춘 길이와 두 가운데 사이의 거리를 견준다.
 */
export function findAxis(a: Body, b: Body, all?: number[]): Axis | null {
  const d = sub(b.x, a.x)
  const c = a.r.map((u) => b.r.map((v) => dot(u, v))) // 두 상자의 축들이 이루는 각
  const e = c.map((r) => r.map(Math.abs))
  const [ta, tb, ha, hb] = [toLocal(a.r, d), toLocal(b.r, d), a.half, b.half]
  let [most, kind, bi, bj] = [-Infinity, 0, 0, 0]
  const see = (gap: number, k: number, i: number, j: number) => {
    all?.push(gap)
    if (gap > most + (k === kind ? 0 : 0.004)) [most, kind, bi, bj] = [gap, k, i, j] // 비슷하면 먼저 본 면을 고른다
    return gap > 0 && !all
  }
  for (let i = 0; i < 3; i++) if (see(Math.abs(ta[i]!) - ha[i]! - hb[0] * e[i]![0]! - hb[1] * e[i]![1]! - hb[2] * e[i]![2]!, 0, i, 0)) return null
  for (let j = 0; j < 3; j++) if (see(Math.abs(tb[j]!) - hb[j]! - ha[0] * e[0]![j]! - ha[1] * e[1]![j]! - ha[2] * e[2]![j]!, 1, 0, j)) return null
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++) {
      const long = Math.sqrt(Math.max(0, 1 - c[i]![j]! ** 2))
      if (long < 1e-3) continue // 나란한 모서리끼리는 새 축이 나오지 않는다
      const [i1, i2, j1, j2] = [(i + 1) % 3, (i + 2) % 3, (j + 1) % 3, (j + 2) % 3]
      const far = Math.abs(ta[i2]! * c[i1]![j]! - ta[i1]! * c[i2]![j]!)
      if (see((far - ha[i1]! * e[i2]![j]! - ha[i2]! * e[i1]![j]! - hb[j1]! * e[i]![j2]! - hb[j2]! * e[i]![j1]!) / long, 2, i, j)) return null
    }
  const n = kind === 0 ? a.r[bi]! : kind === 1 ? b.r[bj]! : unit(cross(a.r[bi]!, b.r[bj]!))
  return { n: dot(n, d) < 0 ? mul(n, -1) : n, gap: most, kind, i: bi, j: bj }
}

// ---- 3. 닿은 점: 면을 면으로 잘라 내기 ----

export interface Point {
  at: V3
  deep: number
}
/** 다각형을 평면의 안쪽만 남기고 자른다. */
function clip(poly: V3[], n: V3, d: number): V3[] {
  const out: V3[] = []
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length]!
    const [s, t] = [dot(p, n) - d, dot(q, n) - d]
    if (s <= 0) out.push(p)
    if (s * t < 0) out.push(add(p, sub(q, p), s / (s - t)))
  })
  return out
}
export function touch(a: Body, b: Body, axis: Axis, most = 4): Point[] {
  if (axis.kind === 2) {
    // 모서리와 모서리: 두 직선이 가장 가까워지는 곳
    const edge = (o: Body, k: number, side: number) => [0, 1, 2].reduce<V3>((p, m) => (m === k ? p : add(p, o.r[m]!, o.half[m]! * Math.sign(dot(o.r[m]!, axis.n)) * side)), o.x)
    const [p, q] = [edge(a, axis.i, 1), edge(b, axis.j, -1)]
    const [u, v] = [a.r[axis.i]!, b.r[axis.j]!]
    const [r, c] = [sub(p, q), dot(u, v)]
    const k = 1 - c * c
    const s = (c * dot(v, r) - dot(u, r)) / k
    const t = (dot(v, r) - c * dot(u, r)) / k
    return [{ at: mul(add(add(p, u, s), add(q, v, t)), 0.5), deep: -axis.gap }]
  }
  const [ref, other, n, k] = axis.kind === 0 ? [a, b, axis.n, axis.i] : [b, a, mul(axis.n, -1), axis.j]
  // 상대의 여섯 면 가운데 이쪽을 가장 마주 보는 면
  let [m, low] = [0, 0]
  for (let i = 0; i < 3; i++) if (Math.abs(dot(other.r[i]!, n)) > low) [low, m] = [Math.abs(dot(other.r[i]!, n)), i]
  const [e, f] = [(m + 1) % 3, (m + 2) % 3]
  const center = add(other.x, other.r[m]!, -Math.sign(dot(other.r[m]!, n)) * other.half[m]!)
  let poly = ([[1, 1], [-1, 1], [-1, -1], [1, -1]] as const).map(([s, t]) => add(add(center, other.r[e]!, s * other.half[e]!), other.r[f]!, t * other.half[f]!))
  // 기준이 되는 면의 네 옆면으로 자른다
  for (const g of [(k + 1) % 3, (k + 2) % 3])
    for (const s of [1, -1]) {
      const side = mul(ref.r[g]!, s)
      poly = clip(poly, side, dot(side, ref.x) + ref.half[g]!)
    }
  const top = dot(n, ref.x) + ref.half[k]!
  const points = poly.map((p) => ({ at: p, deep: top - dot(p, n) })).filter((p) => p.deep > -0.004)
  points.forEach((p) => (p.at = add(p.at, n, p.deep / 2)))
  return few(points, n, most)
}
/** 많아야 네 점만 남긴다. 가장 깊은 점, 거기서 가장 먼 점, 그리고 양쪽으로 가장 넓게 벌어지는 두 점. */
function few(points: Point[], n: V3, most: number): Point[] {
  if (points.length <= most) return points
  const top = (score: (p: Point) => number) => points.reduce((b, p) => (score(p) > score(b) ? p : b))
  const a = top((p) => p.deep)
  if (most === 1) return [a]
  const b = top((p) => len(sub(p.at, a.at)))
  const area = (p: Point) => dot(n, cross(sub(b.at, a.at), sub(p.at, a.at)))
  return [...new Set([a, b, top(area), top((p) => -area(p))])]
}

// ---- 4. 충격량 ----

/** 한 방향으로 주고받는 충격량. 미리 곱해 둘 수 있는 것은 여기 적어 둔다. */
interface Row {
  n: V3
  ra: V3
  rb: V3
  ta: V3
  tb: V3
  mass: number
  sum: number // 지금까지 주고받은 양
}
export interface Contact {
  a: number
  b: number
  n: V3
  at: V3
  deep: number
  local: V3 // a 의 몸에서 본 자리. 지난번의 같은 점을 찾을 때 쓴다
  rows: Row[] // 법선, 그리고 미끄러지는 두 방향
  back: number // 튀어 나갈 빠르기
}
function row(a: Body, b: Body, at: V3, n: V3): Row {
  const [ra, rb] = [cross(sub(at, a.x), n), cross(sub(at, b.x), n)]
  const [ta, tb] = [turnBy(a, ra), turnBy(b, rb)]
  const k = (a.mass ? 1 / a.mass : 0) + (b.mass ? 1 / b.mass : 0) + dot(ra, ta) + dot(rb, tb)
  return { n, ra, rb, ta, tb, mass: 1 / k, sum: 0 }
}
const speed = (a: Body, b: Body, r: Row) => dot(r.n, b.v) - dot(r.n, a.v) + dot(r.rb, b.w) - dot(r.ra, a.w)
function push(a: Body, b: Body, r: Row, j: number): void {
  const [p, q] = [a.mass ? j / a.mass : 0, b.mass ? j / b.mass : 0]
  for (let k = 0; k < 3; k++) {
    a.v[k]! -= r.n[k]! * p
    b.v[k]! += r.n[k]! * q
    a.w[k]! -= r.ta[k]! * j
    b.w[k]! += r.tb[k]! * j
  }
}

export interface Rules {
  gravity: number
  parts: number // 한 프레임을 몇 조각으로
  turns: number // 조각마다 몇 바퀴
  warm: boolean
  mu: number
  bounce: number
  gyro: number
  points: number
  relax: boolean // 밀어낸 빠르기 버리기
}
export interface World {
  bodies: Body[]
  contacts: Contact[]
}

export function step(world: World, dt: number, rule: Rules): void {
  const h = dt / rule.parts
  for (let part = 0; part < rule.parts; part++) {
    const { bodies } = world
    for (const b of bodies) {
      if (b.mass === 0) continue
      b.v[1] -= rule.gravity * h
      gyro(b, h, rule.gyro)
    }
    // 닿은 곳을 모두 찾는다
    const old = new Map<number, Contact[]>()
    for (const c of world.contacts) {
      const id = c.a * 4096 + c.b
      const list = old.get(id)
      if (list) list.push(c)
      else old.set(id, [c])
    }
    const found: Contact[] = []
    for (let i = 0; i < bodies.length; i++)
      for (let j = i + 1; j < bodies.length; j++) {
        const [a, b] = [bodies[i]!, bodies[j]!]
        if (a.mass === 0 && b.mass === 0) continue
        if (apart(a, b)) continue
        const best = findAxis(a, b)
        if (!best) continue
        for (const p of touch(a, b, best, rule.points)) {
          const side = unit(Math.abs(best.n[1]) > 0.7 ? cross(best.n, [1, 0, 0]) : cross(best.n, [0, 1, 0]))
          const c: Contact = { a: i, b: j, n: best.n, at: p.at, deep: p.deep, local: toLocal(a.r, sub(p.at, a.x)), rows: [row(a, b, p.at, best.n), row(a, b, p.at, side), row(a, b, p.at, cross(best.n, side))], back: 0 }
          const v = speed(a, b, c.rows[0]!)
          if (v < -1) c.back = -v * rule.bounce
          found.push(c)
        }
      }
    world.contacts = found
    // 지난번에 거의 같은 자리에서 주고받은 만큼 먼저 준다. 부딪힌 빠르기를 다 잰 뒤에 해야 한다
    if (rule.warm)
      for (const c of found) {
        const same = old.get(c.a * 4096 + c.b)?.find((o) => len(sub(o.local, c.local)) < 0.04 && dot(o.n, c.n) > 0.95)
        if (same) c.rows.forEach((r, k) => push(bodies[c.a]!, bodies[c.b]!, r, (r.sum = same.rows[k]!.sum)))
      }
    for (let turn = 0; turn < rule.turns; turn++) solve(bodies, found, rule.mu, h, true)
    for (const b of bodies) if (b.mass > 0) move(b, h)
    // 파고든 만큼 밀어낸 빠르기는 옮기는 데만 쓰고 버린다. 남겨 두면 쌓인 것이 들썩인다
    if (rule.relax) solve(bodies, found, rule.mu, h, false)
  }
}
/** 한 바퀴: 닿은 점마다 하나씩 고친다. fix 가 참이면 파고든 만큼 조금 더 민다. */
function solve(bodies: Body[], contacts: Contact[], mu: number, h: number, fix: boolean): void {
  for (const c of contacts) {
    const [a, b] = [bodies[c.a]!, bodies[c.b]!]
    const [n, s, t] = c.rows as [Row, Row, Row]
    // 마찰: 두 방향을 하나씩 멈춰 세우고, 합친 것이 누르는 힘의 mu 배를 넘으면 그만큼으로 줄인다
    for (const r of [s, t]) {
      const j = -speed(a, b, r) * r.mass
      push(a, b, r, j)
      r.sum += j
    }
    const k = (mu * n.sum) / (Math.hypot(s.sum, t.sum) || 1)
    if (k < 1)
      for (const r of [s, t]) {
        push(a, b, r, r.sum * (k - 1))
        r.sum *= k
      }
    // 법선: 밀기만 하고 당기지는 않는다. 아직 떠 있으면 그 틈만큼은 다가가도 된다
    let goal = c.back
    if (goal === 0 && c.deep < 0) goal = c.deep / h
    else if (fix) goal = Math.max(goal, Math.min(2, (0.15 / h) * Math.max(0, c.deep - 0.003)))
    const sum = Math.max(0, n.sum + (goal - speed(a, b, n)) * n.mass)
    push(a, b, n, sum - n.sum)
    n.sum = sum
  }
}
/** 둘러싼 공끼리도 떨어져 있으면 자세히 볼 것도 없다. 넓은 바닥은 세로만 본다. */
function apart(a: Body, b: Body): boolean {
  const big = Math.max(...a.half) > 5 ? a : Math.max(...b.half) > 5 ? b : null
  if (big) {
    const o = big === a ? b : a
    return o.x[1] - len(o.half) > big.x[1] + big.half[1] + big.half[0] * Math.abs(big.r[0]![1])
  }
  return len(sub(a.x, b.x)) > len(a.half) + len(b.half)
}
export const energy = (b: Body) => {
  const w = toLocal(b.r, b.w)
  return 0.5 * (b.inertia[0] * w[0] ** 2 + b.inertia[1] * w[1] ** 2 + b.inertia[2] * w[2] ** 2)
}
export const momentum = (b: Body): V3 => {
  const w = toLocal(b.r, b.w)
  return toWorld(b.r, [w[0] * b.inertia[0], w[1] * b.inertia[1], w[2] * b.inertia[2]])
}
