// 가상 그림자 맵의 관리인: 어느 페이지가 필요한지 듣고, 자리를 내주고, 다시 그릴 것을 고른다.
// 페이지의 이름은 (단계, x, y) 이다. x 와 y 는 빛에서 본 바닥을 단계마다 일정한 크기로 자른 칸의 번호라서,
// 카메라가 움직여도 같은 땅은 같은 이름을 갖는다. 그래서 한번 그린 페이지를 계속 쓸 수 있다.

export const LEVELS = 8
export const SIDE = 32 // 단계마다 한 변의 페이지 수
export const PAGE = 128 // 페이지 한 변의 텍셀 수
export const FINEST = 0.002 // 0단계 텍셀 하나의 크기 (미터). 단계마다 두 배
export const pageSize = (level: number) => FINEST * PAGE * 2 ** level

export interface Page {
  level: number
  x: number
  y: number
  slot: number // 저장소의 몇째 칸에 있는가
  used: number // 마지막으로 필요했던 프레임
  drawn: number // 마지막으로 그린 프레임. -1 이면 아직 안 그렸다
  dirty: boolean
}
/** 빛에서 본 네모: x0, y0, x1, y1 */
export type Box2 = readonly [number, number, number, number]

const mod = (a: number) => ((a % SIDE) + SIDE) % SIDE

export class PageCache {
  /** 셰이더가 읽는 페이지 표. 0 이면 없음, 아니면 칸 번호 + 1 과 (위쪽 비트에) 그린 지 몇 프레임 지났는지. */
  readonly table = new Uint32Array(LEVELS * SIDE * SIDE)
  readonly origins = new Int32Array(LEVELS * 2) // 단계마다, 창의 왼쪽 아래 페이지
  private pages = new Map<number, Page>() // 표의 자리마다 하나
  private free: number[] = []
  private limit = 0
  frame = 0
  missed = 0 // 자리가 없어 못 준 요청의 수

  resize(limit: number): void {
    if (limit === this.limit) return
    this.limit = limit
    this.clear()
  }
  /** 빛이 움직이면 모두 쓸모없어진다. */
  clear(): void {
    this.pages.clear()
    this.free = Array.from({ length: this.limit }, (_, i) => this.limit - 1 - i)
  }
  get mapped(): Iterable<Page> {
    return this.pages.values()
  }
  get count(): number {
    return this.pages.size
  }

  /** 카메라 아래로 단계마다의 창을 옮긴다. 창을 벗어난 페이지는 버린다. */
  follow(x: number, y: number): void {
    this.frame++
    for (let k = 0; k < LEVELS; k++) {
      this.origins[k * 2] = Math.floor(x / pageSize(k)) - SIDE / 2
      this.origins[k * 2 + 1] = Math.floor(y / pageSize(k)) - SIDE / 2
    }
    for (const [key, p] of this.pages) if (!this.within(p.level, p.x, p.y)) this.drop(key, p)
  }
  private within(k: number, x: number, y: number): boolean {
    const [i, j] = [x - this.origins[k * 2]!, y - this.origins[k * 2 + 1]!]
    return i >= 0 && j >= 0 && i < SIDE && j < SIDE
  }
  private drop(key: number, p: Page): void {
    this.pages.delete(key)
    this.free.push(p.slot)
  }

  /** GPU 가 표시한 요청을 받는다. 거친 단계부터 자리를 주어, 모자라도 거친 그림자는 남게 한다. */
  request(marks: Uint32Array): void {
    this.missed = 0
    let old: [number, Page][] | null = null
    for (let k = LEVELS - 1; k >= 0; k--)
      for (let j = 0; j < SIDE; j++)
        for (let i = 0; i < SIDE; i++) {
          // 표의 자리는 페이지 번호를 SIDE 로 나눈 나머지다. 창이 움직여도 자리가 바뀌지 않는다.
          const [x, y] = [this.origins[k * 2]! + i, this.origins[k * 2 + 1]! + j]
          const key = k * SIDE * SIDE + mod(y) * SIDE + mod(x)
          if (marks[key] === 0) continue
          const have = this.pages.get(key)
          if (have) {
            have.used = this.frame
            continue
          }
          if (this.free.length === 0) {
            // 가장 오래 안 쓴 것부터 비운다. 지금 쓰는 것은 건드리지 않는다.
            old ??= [...this.pages].filter(([, p]) => this.frame - p.used > 8).sort((a, b) => b[1].used - a[1].used)
            const last = old.pop()
            if (last) this.drop(...last)
          }
          const slot = this.free.pop()
          if (slot === undefined) {
            this.missed++
            continue
          }
          this.pages.set(key, { level: k, x, y, slot, used: this.frame, drawn: -1, dirty: true })
        }
  }

  /** 움직인 물체가 덮는 페이지를 다시 그리게 한다. */
  invalidate(b: Box2): void {
    for (const p of this.pages.values()) {
      const s = pageSize(p.level)
      if (p.x * s < b[2] && (p.x + 1) * s > b[0] && p.y * s < b[3] && (p.y + 1) * s > b[1]) p.dirty = true
    }
  }
  invalidateAll(): void {
    for (const p of this.pages.values()) p.dirty = true
  }

  /** 이번 프레임에 그릴 페이지. 아직 한 번도 안 그린 것, 거친 것부터. */
  toDraw(budget: number): Page[] {
    const list = [...this.pages.values()].filter((p) => p.dirty)
    list.sort((a, b) => Number(a.drawn >= 0) - Number(b.drawn >= 0) || b.level - a.level || a.drawn - b.drawn)
    const now = list.slice(0, budget)
    for (const p of now) [p.dirty, p.drawn] = [false, this.frame]
    return now
  }

  /** 페이지 표를 적는다. */
  write(): Uint32Array {
    this.table.fill(0)
    for (const [key, p] of this.pages) if (p.drawn >= 0) this.table[key] = (p.slot + 1) | (Math.min(255, this.frame - p.drawn) << 16)
    return this.table
  }
}
