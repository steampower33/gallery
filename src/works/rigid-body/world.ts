// 강체의 세계. 상자와 공을 위아래와 좌우로만 움직이고, 닿은 자리마다 충격량으로 풀어 간다.

export interface Body {
  x: number; y: number; a: number // 자리와 각도
  vx: number; vy: number; w: number // 빠르기와 도는 빠르기
  round: boolean
  hx: number; hy: number // 상자의 반쪽 크기, 공이면 hx 가 반지름
  im: number; ii: number // 질량과 회전 관성의 역수. 0 이면 꿈쩍하지 않는다
  mu: number; e: number // 마찰과 튀는 정도
  color: number
}
export interface Contact {
  a: Body; b: Body
  id: string
  x: number; y: number // 닿은 자리
  nx: number; ny: number // a 에서 b 로 향하는 법선
  gap: number // 벌어진 거리. 음수면 파고든 깊이
  pn: number; pt: number // 지금까지 준 충격량
  hit: number // 닿기 직전의 빠르기
}
export interface Rules { gravity: number; turns: number; parts: number; warm: boolean; clamp: boolean; push: number; look: boolean }

export function make(x: number, y: number, hx: number, hy: number, color: number, more: Partial<Body> & { density?: number } = {}): Body {
  const round = more.round ?? false
  const density = more.density ?? 1
  const m = density * (round ? Math.PI * hx * hx : 4 * hx * hy)
  const inertia = round ? (m * hx * hx) / 2 : (m * (hx * hx + hy * hy)) / 3
  return { x, y, a: 0, vx: 0, vy: 0, w: 0, round, hx, hy, im: m ? 1 / m : 0, ii: m ? 1 / inertia : 0, mu: 0.5, e: 0, color, ...more }
}

type Hit = Pick<Contact, 'id' | 'x' | 'y' | 'nx' | 'ny' | 'gap'>

/** 두 상자를 네 방향에서 비춰 본다. 가장 많이 벌어진 방향의 값과 그 방향의 번호. */
export function separate(a: Body, b: Body): { gap: number; axis: number; all: number[] } {
  const all: number[] = []
  for (const [p, q] of [[a, b], [b, a]] as const) {
    const [c, s] = [Math.cos(p.a), Math.sin(p.a)]
    const [dx, dy] = [q.x - p.x, q.y - p.y]
    const [cc, ss] = [Math.abs(Math.cos(q.a - p.a)), Math.abs(Math.sin(q.a - p.a))]
    all.push(Math.abs(dx * c + dy * s) - p.hx - (cc * q.hx + ss * q.hy), Math.abs(-dx * s + dy * c) - p.hy - (ss * q.hx + cc * q.hy))
  }
  // 값이 비슷하면 앞의 것을 고른다. 프레임마다 이리저리 바뀌지 않게
  let axis = 0
  for (let i = 1; i < 4; i++) if (all[i]! > all[axis]! + 0.005) axis = i
  return { gap: all[axis]!, axis, all }
}

function boxes(a: Body, b: Body, margin: number): Hit[] {
  const { gap, axis } = separate(a, b)
  if (gap > margin) return []
  // 기준이 되는 면을 가진 상자 p 와, 거기에 닿는 상자 q
  const [p, q] = axis < 2 ? [a, b] : [b, a]
  const along = axis % 2
  const [c, s] = [Math.cos(p.a), Math.sin(p.a)]
  let [nx, ny] = along === 0 ? [c, s] : [-s, c]
  if ((q.x - p.x) * nx + (q.y - p.y) * ny < 0) [nx, ny] = [-nx, -ny]
  const [tx, ty] = [-ny, nx]
  const [far, half] = along === 0 ? [p.hx, p.hy] : [p.hy, p.hx]
  // q 에서 기준 면을 가장 마주 보는 변
  const [qc, qs] = [Math.cos(q.a), Math.sin(q.a)]
  const [lx, ly] = [-(nx * qc + ny * qs), -(-nx * qs + ny * qc)]
  const sideways = Math.abs(lx) > Math.abs(ly)
  const sign = Math.sign(sideways ? lx : ly) || 1
  const local = sideways ? [[sign * q.hx, -q.hy], [sign * q.hx, q.hy]] : [[-q.hx, sign * q.hy], [q.hx, sign * q.hy]]
  let ends = local.map(([x, y], i) => {
    const [wx, wy] = [q.x + x! * qc - y! * qs - p.x, q.y + x! * qs + y! * qc - p.y]
    return { t: wx * tx + wy * ty, d: wx * nx + wy * ny - far, id: i }
  })
  // 그 변을 기준 면의 너비만큼으로 자른다
  for (const side of [-1, 1]) {
    const out = ends.map((e) => e.t * side > half)
    if (out[0] && out[1]) return []
    if (out[0] || out[1]) {
      const [e, f] = ends as [(typeof ends)[0], (typeof ends)[0]]
      const k = (side * half - e.t) / (f.t - e.t)
      const cut = { t: side * half, d: e.d + (f.d - e.d) * k, id: 4 + side }
      ends = out[0] ? [cut, f] : [e, cut]
    }
  }
  const flip = p === a ? 1 : -1
  return ends
    .filter((e) => e.d <= margin)
    .map((e) => ({
      id: `${axis}${sideways ? 'x' : 'y'}${sign}${e.id}`,
      x: p.x + tx * e.t + nx * (far + e.d / 2), y: p.y + ty * e.t + ny * (far + e.d / 2),
      nx: nx * flip, ny: ny * flip, gap: e.d,
    }))
}

function ballBox(ball: Body, box: Body, margin: number, flip: number): Hit[] {
  const [c, s] = [Math.cos(box.a), Math.sin(box.a)]
  const [dx, dy] = [ball.x - box.x, ball.y - box.y]
  const [x, y] = [dx * c + dy * s, -dx * s + dy * c]
  let px = Math.max(-box.hx, Math.min(box.hx, x))
  let py = Math.max(-box.hy, Math.min(box.hy, y))
  let [nx, ny] = [x - px, y - py]
  let d = Math.hypot(nx, ny)
  if (d > 1e-9) [nx, ny] = [nx / d, ny / d]
  else {
    // 공의 가운데가 상자 안에 들어갔다: 가장 가까운 면으로 내보낸다
    const [ox, oy] = [box.hx - Math.abs(x), box.hy - Math.abs(y)]
    if (ox < oy) [nx, ny, px, d] = [Math.sign(x) || 1, 0, (Math.sign(x) || 1) * box.hx, -ox]
    else [nx, ny, py, d] = [0, Math.sign(y) || 1, (Math.sign(y) || 1) * box.hy, -oy]
  }
  const gap = d - ball.hx
  if (gap > margin) return []
  return [{ id: 'b', x: box.x + px * c - py * s, y: box.y + px * s + py * c, nx: (nx * c - ny * s) * flip, ny: (nx * s + ny * c) * flip, gap }]
}

export function touch(a: Body, b: Body, margin: number): Hit[] {
  if (!a.round && !b.round) return boxes(a, b, margin)
  if (a.round && b.round) {
    const [dx, dy] = [b.x - a.x, b.y - a.y]
    const d = Math.hypot(dx, dy) || 1e-9
    const gap = d - a.hx - b.hx
    return gap > margin ? [] : [{ id: 'c', x: a.x + (dx / d) * (a.hx + gap / 2), y: a.y + (dy / d) * (a.hx + gap / 2), nx: dx / d, ny: dy / d, gap }]
  }
  return a.round ? ballBox(a, b, margin, -1) : ballBox(b, a, margin, 1)
}

const reach = (b: Body) => (b.round ? b.hx : Math.hypot(b.hx, b.hy))

/** 닿은 자리 c 에서 b 가 a 에 대해 움직이는 빠르기. */
function relative(c: Contact): [number, number] {
  const { a, b } = c
  return [b.vx - b.w * (c.y - b.y) - (a.vx - a.w * (c.y - a.y)), b.vy + b.w * (c.x - b.x) - (a.vy + a.w * (c.x - a.x))]
}
/** 그 자리에 충격량을 준다: 빠르기와 회전이 함께 바뀐다. */
function strike(c: Contact, px: number, py: number): void {
  const { a, b } = c
  a.vx -= px * a.im
  a.vy -= py * a.im
  a.w -= ((c.x - a.x) * py - (c.y - a.y) * px) * a.ii
  b.vx += px * b.im
  b.vy += py * b.im
  b.w += ((c.x - b.x) * py - (c.y - b.y) * px) * b.ii
}
/** 그 자리를 그 방향으로 밀 때 느껴지는 무게. */
function heft(c: Contact, nx: number, ny: number): number {
  const { a, b } = c
  const ra = (c.x - a.x) * ny - (c.y - a.y) * nx
  const rb = (c.x - b.x) * ny - (c.y - b.y) * nx
  return 1 / (a.im + b.im + a.ii * ra * ra + b.ii * rb * rb)
}

export function advance(bodies: Body[], old: Contact[], dt: number, rules: Rules, extra?: (h: number) => void): Contact[] {
  const h = dt / rules.parts
  let contacts = old
  for (let part = 0; part < rules.parts; part++) {
    for (const b of bodies) if (b.im) b.vy -= rules.gravity * h
    extra?.(h)

    // 1. 어디가 닿았나
    const memory = new Map<Body, Map<Body, Contact[]>>()
    for (const c of contacts) {
      const m = memory.get(c.a) ?? memory.set(c.a, new Map()).get(c.a)!
      const list = m.get(c.b)
      if (list) list.push(c)
      else m.set(c.b, [c])
    }
    contacts = []
    for (let i = 0; i < bodies.length; i++)
      for (let j = i + 1; j < bodies.length; j++) {
        const [a, b] = [bodies[i]!, bodies[j]!]
        if (a.im + b.im === 0) continue
        const margin = rules.look ? Math.hypot(b.vx - a.vx, b.vy - a.vy) * h + 0.01 : 0
        if (Math.abs(a.x - b.x) > reach(a) + reach(b) + margin || Math.abs(a.y - b.y) > reach(a) + reach(b) + margin) continue
        for (const hit of touch(a, b, margin)) {
          const c: Contact = { a, b, ...hit, pn: 0, pt: 0, hit: 0 }
          const v = relative(c)
          c.hit = v[0] * c.nx + v[1] * c.ny
          const was = rules.warm ? memory.get(a)?.get(b)?.find((o) => o.id === c.id) : undefined
          if (was) [c.pn, c.pt] = [was.pn, was.pt]
          contacts.push(c)
        }
      }
    // 지난번의 답에서 시작한다
    for (const c of contacts) if (c.pn || c.pt) strike(c, c.nx * c.pn - c.ny * c.pt, c.ny * c.pn + c.nx * c.pt)

    // 2. 닿은 자리를 하나씩, 여러 바퀴 돌며 고친다
    for (let turn = 0; turn < rules.turns; turn++)
      for (const c of contacts) {
        const limit = Math.sqrt(c.a.mu * c.b.mu) * c.pn
        let v = relative(c)
        const [tx, ty] = [-c.ny, c.nx]
        const slide = -(v[0] * tx + v[1] * ty) * heft(c, tx, ty)
        const pt = Math.max(-limit, Math.min(limit, c.pt + slide)) // 마찰은 누르는 힘에 비례하는 데까지만
        strike(c, tx * (pt - c.pt), ty * (pt - c.pt))
        c.pt = pt

        v = relative(c)
        const vn = v[0] * c.nx + v[1] * c.ny
        const want = c.gap > 0 ? -c.gap / h : Math.min((rules.push / h) * Math.max(0, -c.gap - 0.004), 4)
        const more = (want - vn) * heft(c, c.nx, c.ny)
        const pn = rules.clamp ? Math.max(0, c.pn + more) : c.pn + Math.max(0, more) // 밀 수만 있고 당길 수는 없다
        strike(c, c.nx * (pn - c.pn), c.ny * (pn - c.pn))
        c.pn = pn
      }
    // 3. 튀어 오르기
    for (const c of contacts) {
      const e = Math.max(c.a.e, c.b.e)
      if (!e || c.hit > -0.7 || c.pn === 0) continue
      const v = relative(c)
      const more = Math.max(0, (-e * c.hit - (v[0] * c.nx + v[1] * c.ny)) * heft(c, c.nx, c.ny))
      strike(c, c.nx * more, c.ny * more)
      c.pn += more
    }
    for (const b of bodies) {
      b.x += b.vx * h
      b.y += b.vy * h
      b.a += b.w * h
    }
  }
  return contacts
}
