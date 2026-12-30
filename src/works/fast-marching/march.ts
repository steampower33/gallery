// "언제 닿나"를 칸마다 한 번씩만 셈한다. 빠른 행진법, 견줄 다익스트라, 되풀이해 훑는 방법, 길 되짚기.

export interface Land {
  nx: number
  ny: number
  h: number
  /** 칸마다의 빠르기. 0 은 벽이다. */
  speed: Float32Array
}

/** 두 방향의 이웃이 a 와 b 에 닿았고 이 칸을 지나는 데 step 이 걸릴 때, 이 칸에 닿는 때. */
export function arrive(a: number, b: number, step: number): number {
  // 두 이웃의 때가 너무 벌어지면 늦은 쪽은 도움이 안 된다
  if (Math.abs(a - b) >= step) return Math.min(a, b) + step
  return (a + b + Math.sqrt(2 * step * step - (a - b) ** 2)) / 2
}

/** 칸 k 에 닿는 때를 이웃에서 셈한다. 가로와 세로에서 저마다 먼저 닿은 쪽만 본다. */
export function fromNeighbours(land: Land, time: Float64Array, k: number): number {
  const { nx, ny, h, speed } = land
  if (speed[k]! <= 0) return Infinity
  const i = k % nx
  const j = (k - i) / nx
  const a = Math.min(i > 0 ? time[k - 1]! : Infinity, i < nx - 1 ? time[k + 1]! : Infinity)
  const b = Math.min(j > 0 ? time[k - nx]! : Infinity, j < ny - 1 ? time[k + nx]! : Infinity)
  return a === Infinity && b === Infinity ? Infinity : arrive(a, b, h / speed[k]!)
}

export const FAR = 0 // 아직 소식이 없다
export const FRONT = 1 // 어림한 때가 있다
export const DONE = 2 // 굳었다

export interface March {
  land: Land
  time: Float64Array
  state: Uint8Array
  /** 어림한 칸들. 가장 이른 것이 맨 앞에 오는 힙이다. */
  heap: number[]
  done: number
}

function push(m: March, k: number): void {
  const { heap, time } = m
  let at = heap.length
  heap.push(k)
  while (at > 0) {
    const up = (at - 1) >> 1
    if (time[heap[up]!]! <= time[k]!) break
    heap[at] = heap[up]!
    at = up
  }
  heap[at] = k
}
function pop(m: March): number {
  const { heap, time } = m
  const first = heap[0]!
  const k = heap.pop()!
  if (heap.length) {
    let at = 0
    for (;;) {
      let down = at * 2 + 1
      if (down >= heap.length) break
      if (down + 1 < heap.length && time[heap[down + 1]!]! < time[heap[down]!]!) down++
      if (time[heap[down]!]! >= time[k]!) break
      heap[at] = heap[down]!
      at = down
    }
    heap[at] = k
  }
  return first
}

export function begin(land: Land, seeds: readonly (readonly [cell: number, time: number])[]): March {
  const n = land.nx * land.ny
  const m: March = { land, time: new Float64Array(n).fill(Infinity), state: new Uint8Array(n), heap: [], done: 0 }
  for (const [k, t] of seeds) {
    if (t >= m.time[k]!) continue
    m.time[k] = t
    m.state[k] = FRONT
    push(m, k)
  }
  return m
}

/** 어림한 칸 가운데 가장 이른 것 하나를 굳히고, 그 이웃을 다시 어림한다. 굳힌 칸을 돌려준다. */
export function advance(m: March, update = fromNeighbours): number {
  const { nx, ny } = m.land
  while (m.heap.length) {
    const k = pop(m)
    if (m.state[k] === DONE) continue // 때가 앞당겨져 두 번 들어간 칸
    m.state[k] = DONE
    m.done++
    const i = k % nx
    const around = [i > 0 ? k - 1 : -1, i < nx - 1 ? k + 1 : -1, k - nx, k + nx < nx * ny ? k + nx : -1]
    for (const q of around) {
      if (q < 0 || m.state[q] === DONE) continue
      const t = update(m.land, m.time, q)
      if (t >= m.time[q]!) continue
      m.time[q] = t
      m.state[q] = FRONT
      push(m, q)
    }
    return k
  }
  return -1
}
export function marchAll(land: Land, seeds: readonly (readonly [number, number])[], update = fromNeighbours): March {
  const m = begin(land, seeds)
  while (advance(m, update) >= 0);
  return m
}

/** 다익스트라: 이웃 하나에서 바로 건너온다. 네 방향으로만 걷는 셈이다. */
export function alongEdges(land: Land, time: Float64Array, k: number): number {
  const { nx, ny, h, speed } = land
  if (speed[k]! <= 0) return Infinity
  const i = k % nx
  const best = Math.min(i > 0 ? time[k - 1]! : Infinity, i < nx - 1 ? time[k + 1]! : Infinity, k >= nx ? time[k - nx]! : Infinity, k + nx < nx * ny ? time[k + nx]! : Infinity)
  return best + h / speed[k]!
}

/** 줄 세우지 않고 정해진 차례로 판 전체를 한 번 훑는다. 바뀐 칸의 수를 돌려준다. way 0..3 은 네 방향. */
export function sweep(land: Land, time: Float64Array, way: number): number {
  const { nx, ny } = land
  let changed = 0
  for (let q = 0; q < ny; q++) {
    const j = way & 2 ? ny - 1 - q : q
    for (let p = 0; p < nx; p++) {
      const k = j * nx + ((way & 1) === ((way >> 1) & 1) ? p : nx - 1 - p)
      const t = fromNeighbours(land, time, k)
      if (t < time[k]! - 1e-9) {
        time[k] = t
        changed++
      }
    }
  }
  return changed
}

/** 닿은 때의 비탈을 거꾸로 내려가 출발한 곳까지의 길을 찾는다. 자리는 칸 단위. */
export function trace(land: Land, time: Float64Array, x: number, y: number): [number, number][] {
  const { nx, ny } = land
  const at = (i: number, j: number) => time[Math.max(0, Math.min(ny - 1, j)) * nx + Math.max(0, Math.min(nx - 1, i))]!
  const path: [number, number][] = [[x, y]]
  for (let n = 0; n < 4000; n++) {
    const [i, j] = [Math.round(x), Math.round(y)]
    const here = at(i, j)
    if (!Number.isFinite(here) || here < land.h * 0.8) break
    // 먼저 닿은 쪽과의 차이로 비탈을 잰다. 벽(무한대) 쪽은 저절로 빠진다
    const side = (a: number, b: number) => (Math.min(a, b) >= here ? 0 : a < b ? a - here : here - b)
    let gx = side(at(i - 1, j), at(i + 1, j))
    let gy = side(at(i, j - 1), at(i, j + 1))
    const len = Math.hypot(gx, gy)
    if (len === 0) break
    gx /= len
    gy /= len
    x += gx * 0.5
    y += gy * 0.5
    path.push([x, y])
  }
  return path
}
