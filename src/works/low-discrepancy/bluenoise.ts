// void-and-cluster 방법(Ulichney 1993)으로 블루 노이즈 텍스처를 만든다.
// 결과는 size × size 칸에 0..size²-1 의 순위가 하나씩 들어간 배열이다. 순위가 가까운 칸끼리는 서로 멀리 떨어져 있다.
//
// 생각: 점들이 놓인 판에서 "가장 뭉친 자리"와 "가장 빈 자리"를 찾을 수 있으면 된다.
// 점마다 가우시안 모양의 언덕을 쌓아 두면(에너지), 에너지가 가장 높은 점이 가장 뭉친 자리이고
// 에너지가 가장 낮은 빈칸이 가장 빈 자리다. 판은 가로세로가 이어진 것으로 본다 (텍스처를 반복해 쓰므로).

const SIGMA = 1.5 // 가우시안의 폭. 논문이 권하는 값
const RADIUS = 7 // 이보다 먼 칸에는 영향이 거의 없다

export function makeBlueNoise(size: number, seed = 1): Uint16Array {
  const count = size * size
  const energy = new Float32Array(count)
  const filled = new Uint8Array(count)

  // 가우시안 한 장을 미리 만들어 둔다.
  const span = RADIUS * 2 + 1
  const kernel = new Float32Array(span * span)
  for (let y = -RADIUS; y <= RADIUS; y++) {
    for (let x = -RADIUS; x <= RADIUS; x++) {
      kernel[(y + RADIUS) * span + (x + RADIUS)] = Math.exp(-(x * x + y * y) / (2 * SIGMA * SIGMA))
    }
  }

  /** index 칸에 점을 놓거나(sign 1) 뺀다(sign -1). 주변 칸의 에너지를 그만큼 고친다. */
  const put = (index: number, sign: number) => {
    filled[index] = sign > 0 ? 1 : 0
    const cx = index % size
    const cy = (index - cx) / size
    for (let dy = -RADIUS; dy <= RADIUS; dy++) {
      const row = ((cy + dy + size) % size) * size
      const krow = (dy + RADIUS) * span + RADIUS
      for (let dx = -RADIUS; dx <= RADIUS; dx++) {
        energy[row + ((cx + dx + size) % size)]! += sign * kernel[krow + dx]!
      }
    }
  }
  /** 점이 있는 칸 중 에너지가 가장 높은 곳: 가장 뭉친 자리. */
  const tightestCluster = () => {
    let best = -1
    let max = -Infinity
    for (let i = 0; i < count; i++) {
      if (filled[i] && energy[i]! > max) {
        max = energy[i]!
        best = i
      }
    }
    return best
  }
  /** 빈칸 중 에너지가 가장 낮은 곳: 가장 빈 자리. */
  const largestVoid = () => {
    let best = -1
    let min = Infinity
    for (let i = 0; i < count; i++) {
      if (!filled[i] && energy[i]! < min) {
        min = energy[i]!
        best = i
      }
    }
    return best
  }

  // 1. 처음 무늬: 칸의 10% 쯤에 무작위로 점을 놓는다.
  let state = seed >>> 0
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
  const initial = Math.max(1, Math.floor(count / 10))
  for (let placed = 0; placed < initial; ) {
    const i = Math.floor(random() * count)
    if (!filled[i]) {
      put(i, 1)
      placed++
    }
  }

  // 2. 고르게 펴기: 가장 뭉친 점을 빼서 가장 빈 자리로 옮긴다. 뺀 자리가 곧 가장 빈 자리가 되면 다 편 것이다.
  for (;;) {
    const cluster = tightestCluster()
    put(cluster, -1)
    const hole = largestVoid()
    if (hole === cluster) {
      put(cluster, 1)
      break
    }
    put(hole, 1)
  }

  // 3. 순위 매기기.
  const rank = new Uint16Array(count)
  const start = filled.slice()

  // 3-1. 처음 무늬의 점들: 가장 뭉친 점부터 하나씩 빼면서 높은 순위에서 낮은 순위로 매긴다.
  for (let r = initial - 1; r >= 0; r--) {
    const cluster = tightestCluster()
    put(cluster, -1)
    rank[cluster] = r
  }
  // 처음 무늬로 되돌린다.
  for (let i = 0; i < count; i++) if (start[i]) put(i, 1)

  // 3-2. 나머지 칸: 가장 빈 자리에 하나씩 채우면서 순위를 올려 간다.
  // (논문은 절반을 넘으면 "빈칸들 중 가장 뭉친 자리"를 찾으라고 하는데, 판이 이어져 있으면 두 기준이 같은 칸을 고른다.)
  for (let r = initial; r < count; r++) {
    const hole = largestVoid()
    put(hole, 1)
    rank[hole] = r
  }
  return rank
}
