// 삼각형 래스터화: 삼각형이 어느 픽셀을 덮는지 가린다.
// 좌표는 화면 좌표다. 왼쪽 위가 (0, 0), 아래로 갈수록 y 가 커지고, 픽셀 (i, j) 의 한가운데는 (i + 0.5, j + 0.5).

export type Vec2 = readonly [number, number]
export type Triangle = readonly [Vec2, Vec2, Vec2]

/** 변 함수: 변 a → b 를 기준으로 p 가 어느 쪽에 있는가. 2차원 외적이다. */
export const edge = (a: Vec2, b: Vec2, p: Vec2): number => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])

/** 꼭짓점의 순서를 맞춘다: 변 함수가 삼각형 안쪽에서 양수가 되게 (화면에서 시계 방향). */
export const oriented = (t: Triangle): Triangle => (edge(t[0], t[1], t[2]) < 0 ? [t[0], t[2], t[1]] : t)

/** 삼각형을 감싸는 가장 작은 픽셀 상자. 이 안의 픽셀만 검사하면 된다. */
export const boundingBox = (t: Triangle, cols: number, rows: number) => ({
  x0: Math.max(0, Math.floor(Math.min(t[0][0], t[1][0], t[2][0]))),
  y0: Math.max(0, Math.floor(Math.min(t[0][1], t[1][1], t[2][1]))),
  x1: Math.min(cols - 1, Math.floor(Math.max(t[0][0], t[1][0], t[2][0]))),
  y1: Math.min(rows - 1, Math.floor(Math.max(t[0][1], t[1][1], t[2][1]))),
})

/**
 * 왼쪽 위 규칙에서 "이 변 위의 점도 안으로 친다"고 할 변인가. (꼭짓점이 시계 방향으로 놓였을 때)
 *   위쪽 변: 가로로 누워 있고 오른쪽으로 가는 변
 *   왼쪽 변: 위로 올라가는 변
 */
export const isTopLeft = (a: Vec2, b: Vec2): boolean => (a[1] === b[1] && b[0] > a[0]) || b[1] < a[1]

/** 변 위의 점을 어떻게 칠 것인가. */
export type EdgeRule = 'include' | 'exclude' | 'top-left'

/** 점 p 가 삼각형에 덮이는가. 변 함수 셋이 모두 양수면 안이고, 정확히 0 인 (변 위의) 점은 규칙에 따른다. */
export const covers = (triangle: Triangle, p: Vec2, rule: EdgeRule = 'top-left'): boolean => {
  const t = oriented(triangle)
  for (let i = 0; i < 3; i++) {
    const a = t[i]!
    const b = t[(i + 1) % 3]!
    const e = edge(a, b, p)
    if (e < 0) return false
    if (e === 0) {
      if (rule === 'exclude') return false
      if (rule === 'top-left' && !isTopLeft(a, b)) return false
    }
  }
  return true
}

/** 4배 MSAA 의 표본 자리. 픽셀 한가운데에서 잰 값이고, 가로세로 어느 줄에도 둘이 겹치지 않게 비스듬히 놓는다. */
export const SAMPLES_4X: readonly Vec2[] = [
  [-0.125, -0.375],
  [0.375, -0.125],
  [-0.375, 0.125],
  [0.125, 0.375],
]

/** 픽셀 (i, j) 의 표본 가운데 삼각형에 덮인 것의 수. samples 가 1 이면 한가운데 하나만 본다. */
export const coverage = (triangle: Triangle, i: number, j: number, samples: 1 | 4): number => {
  if (samples === 1) return covers(triangle, [i + 0.5, j + 0.5]) ? 1 : 0
  let count = 0
  for (const [dx, dy] of SAMPLES_4X) if (covers(triangle, [i + 0.5 + dx, j + 0.5 + dy])) count++
  return count
}
