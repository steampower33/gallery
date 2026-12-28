// 마칭 큐브. 칸의 여덟 모서리에서 잰 값만 보고, 칸 안을 지나는 표면을 삼각형으로 만든다.

export type V = [number, number, number]

/** 모서리 i 의 자리: 비트 셋이 x, y, z 다. */
export const corner = (i: number): V => [i & 1, (i >> 1) & 1, (i >> 2) & 1]
/** 변 열둘. 비트 하나만 다른 모서리끼리 잇는다. */
export const EDGES: [number, number][] = []
for (let a = 0; a < 8; a++) for (const bit of [1, 2, 4]) if (!(a & bit)) EDGES.push([a, a | bit])
const edgeOf = (a: number, b: number) => EDGES.findIndex(([p, q]) => (p === a && q === b) || (p === b && q === a))

/** 면 여섯. 둘레를 따라 도는 모서리 넷. */
const FACES = [
  [0, 4, 6, 2], [1, 3, 7, 5],
  [0, 1, 5, 4], [2, 6, 7, 3],
  [0, 2, 3, 1], [4, 5, 7, 6],
]

/**
 * 256 가지 경우의 표. 경우마다 "변 셋" 의 목록이 삼각형이다.
 * 면마다 안과 밖을 가르는 선을 긋고, 그 선들을 이어 고리를 만든 다음, 고리를 부채꼴로 나눈다.
 * 이웃한 두 칸은 맞닿은 면에서 같은 선을 긋게 되므로 틈이 생기지 않는다.
 */
export const TABLE: number[][] = Array.from({ length: 256 }, (_, bits) => {
  const inside = (c: number) => (bits >> c) & 1
  const next = new Map<number, number>() // 선의 시작 변 → 끝 변
  for (const face of FACES)
    for (let k = 0; k < 4; k++) {
      // 바깥에서 안으로 들어서는 변에서 선을 시작해, 안쪽 모서리들을 감싸고 다시 나가는 변에서 끝낸다.
      // 안쪽 모서리 둘이 대각선으로 마주 보면 따로따로 감싼다.
      if (inside(face[k]!) || !inside(face[(k + 1) % 4]!)) continue
      let j = (k + 1) % 4
      while (inside(face[(j + 1) % 4]!)) j = (j + 1) % 4
      next.set(edgeOf(face[j]!, face[(j + 1) % 4]!), edgeOf(face[k]!, face[(k + 1) % 4]!))
    }
  const triangles: number[] = []
  while (next.size) {
    const loop: number[] = []
    let e = next.keys().next().value as number
    while (next.has(e)) {
      loop.push(e)
      const to = next.get(e)!
      next.delete(e)
      e = to
    }
    for (let i = 1; i + 1 < loop.length; i++) triangles.push(loop[0]!, loop[i + 1]!, loop[i]!)
  }
  return triangles
})

/** 칸 하나의 모서리 값에서 경우의 번호를 만든다. 값이 0 보다 작으면 안쪽이다. */
export const caseOf = (values: ArrayLike<number>) => {
  let bits = 0
  for (let c = 0; c < 8; c++) if (values[c]! < 0) bits |= 1 << c
  return bits
}

export interface Surface {
  /** 삼각형마다 꼭짓점 셋의 자리. */
  points: Float32Array
  triangles: number
  /** 표면이 지나는 칸의 수. */
  cells: number
}

/** f 를 n × n × n 칸의 격자에서 재어 f = 0 인 면을 만든다. 격자는 -size..size 를 덮는다. */
export function polygonize(f: (x: number, y: number, z: number) => number, n: number, size: number, interpolate: boolean): Surface {
  const m = n + 1
  const step = (2 * size) / n
  const at = (i: number) => -size + i * step
  const field = new Float32Array(m * m * m)
  for (let z = 0; z < m; z++) for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) field[x + m * (y + m * z)] = f(at(x), at(y), at(z))

  let points = new Float32Array(9 * 4096)
  let count = 0
  let cells = 0
  const values = new Float32Array(8)
  for (let z = 0; z < n; z++)
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        for (let c = 0; c < 8; c++) values[c] = field[x + (c & 1) + m * (y + ((c >> 1) & 1) + m * (z + (c >> 2)))]!
        const list = TABLE[caseOf(values)]!
        if (!list.length) continue
        cells++
        if (count + list.length * 3 > points.length) {
          const bigger = new Float32Array(points.length * 2)
          bigger.set(points)
          points = bigger
        }
        for (const e of list) {
          const [a, b] = EDGES[e]!
          // 두 끝의 값이 0 을 지나는 자리. 값이 곧게 변한다고 보고 비례로 구한다.
          const t = interpolate ? values[a]! / (values[a]! - values[b]!) : 0.5
          const p = corner(a)
          const q = corner(b)
          points[count++] = at(x + p[0] + (q[0] - p[0]) * t)
          points[count++] = at(y + p[1] + (q[1] - p[1]) * t)
          points[count++] = at(z + p[2] + (q[2] - p[2]) * t)
        }
      }
  return { points: points.subarray(0, count), triangles: count / 9, cells }
}
