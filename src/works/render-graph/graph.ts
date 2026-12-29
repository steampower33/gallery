// 렌더 그래프: 패스들이 무엇을 읽고 쓰는지만 적어 두면, 나머지는 여기서 정한다.

export interface Resource {
  name: string
  bytes: number
  /** 밖에서 받아 온 것(화면 등). 그래프가 메모리를 마련하지 않는다. */
  outside?: boolean
}
export interface Pass {
  name: string
  reads: string[]
  writes: string[]
  /** 계산 큐에서 따로 돌려도 되는가 */
  aside?: boolean
  ms: number
}
export interface Plan {
  order: Pass[] // 살아남은 패스를 돌릴 차례대로
  dropped: Pass[] // 결과를 아무도 안 쓰는 패스
  life: Map<string, { first: number; last: number }> // 자원을 처음과 마지막으로 쓰는 차례
  place: Map<string, number> // 자원을 놓을 자리 (바이트)
  separate: number // 저마다 따로 가질 때의 메모리
  peak: number // 겹쳐 쓸 때의 메모리
  barriers: { before: number; resource: string; what: string }[]
}

/** 1. 화면에서부터 거꾸로 거슬러 올라가며, 쓰이는 패스만 남긴다. */
export function cull(passes: Pass[], resources: Map<string, Resource>): { alive: Pass[]; dropped: Pass[] } {
  const needed = new Set([...resources.values()].filter((r) => r.outside).map((r) => r.name))
  const alive: Pass[] = []
  for (const pass of [...passes].reverse()) {
    if (!pass.writes.some((r) => needed.has(r))) continue
    alive.unshift(pass)
    pass.reads.forEach((r) => needed.add(r))
  }
  return { alive, dropped: passes.filter((p) => !alive.includes(p)) }
}

/** b 가 a 다음에 와야 하는가: a 가 쓴 것을 b 가 읽거나 쓰고, a 가 읽은 것을 b 가 고쳐 쓴다. */
const after = (a: Pass, b: Pass) => a.writes.some((r) => b.reads.includes(r) || b.writes.includes(r)) || a.reads.some((r) => b.writes.includes(r))

/** 2. 자원마다 처음 쓰는 때와 마지막으로 쓰는 때. */
export function lifetimes(order: Pass[], aside: boolean): Plan['life'] {
  const life: Plan['life'] = new Map()
  order.forEach((pass, i) => {
    for (const r of [...pass.reads, ...pass.writes]) {
      const l = life.get(r)
      if (l) l.last = i
      else life.set(r, { first: i, last: i })
    }
  })
  // 옆에서 함께 도는 패스가 쓰는 것은, 그 결과를 처음 기다리는 때까지 살려 둬야 한다
  if (aside)
    order.forEach((pass, i) => {
      if (!pass.aside) return
      const wait = order.findIndex((q, k) => k > i && !q.aside && after(pass, q))
      if (wait > 0) for (const r of [...pass.reads, ...pass.writes]) life.get(r)!.last = Math.max(life.get(r)!.last, wait)
    })
  return life
}

/** 3. 큰 것부터, 때가 겹치지 않는 자리 가운데 가장 낮은 곳에 놓는다. */
export function pack(life: Plan['life'], resources: Map<string, Resource>, share: boolean): { place: Plan['place']; peak: number; separate: number } {
  const mine = [...life.keys()].map((r) => resources.get(r)!).filter((r) => !r.outside)
  const separate = mine.reduce((s, r) => s + r.bytes, 0)
  const place: Plan['place'] = new Map()
  let peak = 0
  for (const r of mine.sort((a, b) => b.bytes - a.bytes)) {
    const l = life.get(r.name)!
    const busy = [...place]
      .filter(([o]) => !share || (life.get(o)!.first <= l.last && l.first <= life.get(o)!.last))
      .map(([o, at]) => [at, at + resources.get(o)!.bytes] as const)
      .sort((a, b) => a[0] - b[0])
    let at = 0
    for (const [from, to] of busy) if (from < at + r.bytes && to > at) at = to
    place.set(r.name, at)
    peak = Math.max(peak, at + r.bytes)
  }
  return { place, peak, separate }
}

/** 4. 쓰던 것을 읽게 되거나 읽던 것을 쓰게 될 때, 그리고 같은 자리를 다른 자원에 넘길 때 장벽을 친다. */
export function barriers(order: Pass[], life: Plan['life'], place: Plan['place'], resources: Map<string, Resource>, share: boolean): Plan['barriers'] {
  const out: Plan['barriers'] = []
  const state = new Map<string, 'read' | 'write'>()
  order.forEach((pass, i) => {
    for (const r of new Set([...pass.writes, ...pass.reads])) {
      const next = pass.writes.includes(r) ? 'write' : 'read'
      const now = state.get(r)
      if (now === undefined && share && place.has(r)) {
        const [a, n] = [place.get(r)!, resources.get(r)!.bytes]
        const old = [...place].filter(([o, at]) => o !== r && life.get(o)!.last < i && at < a + n && a < at + resources.get(o)!.bytes)
        if (old.length > 0) out.push({ before: i, resource: r, what: '자리 넘기기' })
      }
      if (now !== undefined && (now !== next || next === 'write')) out.push({ before: i, resource: r, what: next === 'read' ? '쓰기 → 읽기' : now === 'read' ? '읽기 → 쓰기' : '쓰기 → 쓰기' })
      state.set(r, next)
    }
  })
  return out
}

/** 5. 앞뒤 관계를 지키는 차례를 여러 가지로 짜 본다. 큐가 하나면 메모리가 가장 적은 것을, 둘이면 가장 빨리 끝나는 것을 고른다. */
export function reorder(alive: Pass[], resources: Map<string, Resource>, aside: boolean, tries = 600): Pass[] {
  let seed = 7
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
  let best = alive
  const cost = (order: Pass[]) => pack(lifetimes(order, aside), resources, true).peak + (aside ? schedule(order, true).total * 1e12 : 0)
  let least = cost(alive)
  for (let k = 0; k < tries; k++) {
    const left = [...alive]
    const order: Pass[] = []
    while (left.length > 0) {
      const ready = left.filter((p, i) => !left.slice(0, i).some((q) => after(q, p)))
      const p = ready[Math.floor(random() * ready.length)]!
      order.push(p)
      left.splice(left.indexOf(p), 1)
    }
    const now = cost(order)
    if (now < least) [least, best] = [now, order]
  }
  return best
}

export function compile(passes: Pass[], resources: Map<string, Resource>, options: { cull: boolean; share: boolean; reorder: boolean; aside: boolean }): Plan {
  const { alive, dropped } = options.cull ? cull(passes, resources) : { alive: passes, dropped: [] }
  const order = options.reorder ? reorder(alive, resources, options.aside) : alive
  const life = lifetimes(order, options.aside)
  const { place, peak, separate } = pack(life, resources, options.share)
  return { order, dropped, life, place, separate, peak, barriers: barriers(order, life, place, resources, options.share) }
}

/** 두 큐에서 돌린다면 저마다 언제 시작하는가 (ms). 앞의 일이 끝나야 시작한다. */
export function schedule(order: Pass[], aside: boolean): { start: number[]; total: number } {
  const start: number[] = []
  const free = [0, 0]
  order.forEach((p, i) => {
    const lane = aside && p.aside ? 1 : 0
    let at = free[lane]!
    for (let k = 0; k < i; k++) if (after(order[k]!, p)) at = Math.max(at, start[k]! + order[k]!.ms)
    start.push(at)
    free[lane] = at + p.ms
  })
  return { start, total: Math.max(...order.map((p, i) => start[i]! + p.ms)) }
}
