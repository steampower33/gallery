// 원근 보정 보간. 화면에서 구한 무게중심 좌표로 값을 그대로 섞으면 원근이 틀린다.
// 값을 w 로 나눈 것과 1/w 는 화면에서 일차식으로 변하므로, 그 둘을 섞은 다음 나눠서 되돌린다.
// (w 는 클립 좌표의 넷째 성분이고, 원근 투영에서는 카메라에서 잰 거리다.)

export type Vec2 = readonly [number, number]

/** 꼭짓점 하나: 화면 위의 자리, w (카메라에서의 거리), 텍스처 좌표. */
export interface Vertex {
  readonly screen: Vec2
  readonly w: number
  readonly uv: Vec2
}

const edge = (a: Vec2, b: Vec2, p: Vec2): number => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])

/** 화면에서의 무게중심 좌표. 삼각형 밖이면 null. */
export const screenWeights = (a: Vec2, b: Vec2, c: Vec2, p: Vec2): [number, number, number] | null => {
  const area = edge(a, b, c)
  if (area === 0) return null
  const u = edge(b, c, p) / area
  const v = edge(c, a, p) / area
  const w = edge(a, b, p) / area
  return u < 0 || v < 0 || w < 0 ? null : [u, v, w]
}

/** 틀린 방법: 화면의 무게중심 좌표로 텍스처 좌표를 그대로 섞는다 (아핀 보간). */
export const affine = (weights: readonly number[], a: Vertex, b: Vertex, c: Vertex): Vec2 => [
  weights[0]! * a.uv[0] + weights[1]! * b.uv[0] + weights[2]! * c.uv[0],
  weights[0]! * a.uv[1] + weights[1]! * b.uv[1] + weights[2]! * c.uv[1],
]

/**
 * 무게중심 좌표를 원근에 맞게 고친다: 각 값을 그 꼭짓점의 w 로 나누고, 합이 1 이 되게 다시 맞춘다.
 * 먼 꼭짓점일수록 (w 가 클수록) 몫이 줄어든다.
 */
export const correctWeights = (weights: readonly number[], a: Vertex, b: Vertex, c: Vertex): [number, number, number] => {
  const x = weights[0]! / a.w
  const y = weights[1]! / b.w
  const z = weights[2]! / c.w
  const sum = x + y + z // 이 값이 그 픽셀의 1/w 다
  return [x / sum, y / sum, z / sum]
}

/** 맞는 방법: 고친 무게중심 좌표로 섞는다. uv/w 와 1/w 를 따로 섞은 뒤 나누는 것과 같은 계산이다. */
export const perspective = (weights: readonly number[], a: Vertex, b: Vertex, c: Vertex): Vec2 => affine(correctWeights(weights, a, b, c), a, b, c)

/**
 * 선분에서의 같은 계산. 화면에서 t 만큼 간 점이 실제 표면에서는 얼마만큼 간 점인가.
 * 두 끝의 w 가 같으면 t 그대로고, 다르면 가까운 쪽으로 쏠린다.
 */
export const correctT = (t: number, wA: number, wB: number): number => t / wB / ((1 - t) / wA + t / wB)
