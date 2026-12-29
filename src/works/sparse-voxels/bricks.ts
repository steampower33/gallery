// 비어 있는 곳은 적지 않는 격자. 칸 8개짜리 벽돌로 묶고, 표에는 벽돌의 번호만 적는다.

export const SIZE = 8 // 벽돌의 한 변
const SHIFT = 3 // 2의 3제곱이 8

/** 벽돌이 통째로 비었으면 0, 통째로 같은 값이면 그 값을 표에 바로 적는다 (타일). */
export const EMPTY = 0
export const TILE = 0x80000000

export class Bricks {
  readonly side: number // 한 변에 벽돌이 몇 개인가
  readonly table: Uint32Array // 벽돌 자리마다 숫자 하나
  pool: Uint8Array // 벽돌들의 속. 하나에 8×8×8칸
  count = 1 // 0번은 "비었다"는 뜻으로 비워 둔다
  readonly cells: number
  constructor(cells: number) {
    this.cells = cells
    this.side = cells / SIZE
    this.table = new Uint32Array(this.side ** 3)
    this.pool = new Uint8Array(64 * SIZE ** 3)
  }
  /** 자리를 벽돌의 자리와 벽돌 속의 자리로 가른다. 나눗셈 대신 비트를 자른다. */
  private slot(x: number, y: number, z: number): number {
    return ((z >> SHIFT) * this.side + (y >> SHIFT)) * this.side + (x >> SHIFT)
  }
  private static inside(x: number, y: number, z: number): number {
    return (((z & 7) << SHIFT) | (y & 7)) << SHIFT | (x & 7)
  }
  get(x: number, y: number, z: number): number {
    const e = this.table[this.slot(x, y, z)]!
    if (e >= TILE) return e - TILE
    return e === EMPTY ? 0 : this.pool[e * SIZE ** 3 + Bricks.inside(x, y, z)]!
  }
  /** 처음 건드리는 벽돌이면 그때 만든다. */
  set(x: number, y: number, z: number, value: number): void {
    const s = this.slot(x, y, z)
    let e = this.table[s]!
    if (e === EMPTY) {
      if (value === 0) return
      e = this.table[s] = this.count++
      if (this.count * SIZE ** 3 > this.pool.length) {
        const more = new Uint8Array(this.pool.length * 2)
        more.set(this.pool)
        this.pool = more
      }
    }
    this.pool[e * SIZE ** 3 + Bricks.inside(x, y, z)] = value
  }
  /** 속이 모두 같은 벽돌을 숫자 하나로 바꾸고, 남은 벽돌을 앞으로 당긴다. */
  prune(): number {
    const N = SIZE ** 3
    let kept = 1
    let tiles = 0
    // 벽돌 번호 순서로 옮겨야 아직 옮기지 않은 것을 덮어쓰지 않는다
    const owner = new Uint32Array(this.count)
    this.table.forEach((e, s) => {
      if (e !== EMPTY && e < TILE) owner[e] = s
    })
    for (let e = 1; e < this.count; e++) {
      const first = this.pool[e * N]!
      let same = true
      for (let i = 1; i < N && same; i++) same = this.pool[e * N + i] === first
      if (same) {
        this.table[owner[e]!] = first === 0 ? EMPTY : TILE + first
        tiles++
      } else {
        this.pool.copyWithin(kept * N, e * N, (e + 1) * N)
        this.table[owner[e]!] = kept++
      }
    }
    this.count = kept
    return tiles
  }
  get bytes(): number {
    return this.table.length * 4 + (this.count - 1) * SIZE ** 3
  }
}

/** 표마저 크면 벽돌의 자리를 섞어서 작은 표의 번호를 만든다. 부딪히면 다음 칸을 본다. */
export class HashTable {
  keys: Int32Array
  used = 0
  readonly size: number
  constructor(size: number) {
    this.size = size
    this.keys = new Int32Array(size * 2).fill(-1)
  }
  static mix(x: number, y: number): number {
    return (Math.imul(x, 73856093) ^ Math.imul(y, 19349663)) >>> 0
  }
  /** 찾은 칸과 몇 칸을 보았는지. make 면 없을 때 만든다. */
  find(x: number, y: number, make = false): { at: number; looked: number } {
    let at = HashTable.mix(x, y) % this.size
    for (let looked = 1; looked <= this.size; looked++) {
      if (this.keys[at * 2] === x && this.keys[at * 2 + 1] === y) return { at, looked }
      if (this.keys[at * 2] === -1) {
        if (!make) return { at: -1, looked }
        this.keys[at * 2] = x
        this.keys[at * 2 + 1] = y
        this.used++
        return { at, looked }
      }
      at = (at + 1) % this.size
    }
    return { at: -1, looked: this.size }
  }
}

/** 비트 가면에서 n 번째 앞에 켜진 비트가 몇 개인가. 그 수가 곧 빽빽하게 모아 둔 줄에서의 번호다. */
export function rank(low: number, high: number, n: number): number {
  const bits = (v: number) => {
    v -= (v >>> 1) & 0x55555555
    v = (v & 0x33333333) + ((v >>> 2) & 0x33333333)
    return Math.imul((v + (v >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24
  }
  if (n < 32) return bits(low & ((1 << n) - 1))
  return bits(low) + bits(high & (n === 32 ? 0 : (1 << (n - 32)) - 1))
}

export interface Visit {
  x: number
  y: number
  size: number // 한 번에 건너뛴 네모의 한 변
  t: number // 들어온 때
}
/** 광선이 지나는 칸을 차례로 찾는다. empty 가 참이라고 한 벽돌은 통째로 건너뛴다. */
export function march(ox: number, oy: number, dx: number, dy: number, cells: number, full: (x: number, y: number) => boolean, empty: (bx: number, by: number) => boolean): Visit[] {
  const out: Visit[] = []
  let [x, y, t] = [Math.floor(ox), Math.floor(oy), 0]
  while (x >= 0 && y >= 0 && x < cells && y < cells && out.length < 400) {
    const size = empty(x >> SHIFT, y >> SHIFT) ? SIZE : 1
    const [lx, ly] = [x & -size, y & -size] // 지금 든 네모의 왼쪽 아래
    out.push({ x: lx, y: ly, size, t })
    if (size === 1 && full(x, y)) break
    // 가로 벽과 세로 벽 가운데 먼저 닿는 쪽으로 나간다
    const tx = dx === 0 ? Infinity : ((dx > 0 ? lx + size : lx) - ox) / dx
    const ty = dy === 0 ? Infinity : ((dy > 0 ? ly + size : ly) - oy) / dy
    t = Math.min(tx, ty)
    const clamp = (v: number, lo: number) => Math.max(lo, Math.min(lo + size - 1, Math.floor(v)))
    if (tx < ty) [x, y] = [dx > 0 ? lx + size : lx - 1, clamp(oy + dy * t, ly)]
    else [x, y] = [clamp(ox + dx * t, lx), dy > 0 ? ly + size : ly - 1]
  }
  return out
}
