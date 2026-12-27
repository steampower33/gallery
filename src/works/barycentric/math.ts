// 무게중심 좌표. 삼각형 안의 점을 "세 꼭짓점을 얼마씩 섞었는가"로 적는다.

export type Vec2 = readonly [number, number]

/**
 * 변 함수: 선분 a → b 를 기준으로 p 가 어느 쪽에 있는지. 2차원 외적이고, 값은 삼각형 a, b, p 넓이의 두 배에 부호를 붙인 것이다.
 * 양수면 왼쪽(반시계 쪽), 0 이면 선 위, 음수면 오른쪽.
 */
export const edge = (a: Vec2, b: Vec2, p: Vec2): number => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])

/**
 * 점 p 의 무게중심 좌표 [u, v, w]. p = u·a + v·b + w·c 이고 u + v + w = 1 이다.
 * 각 값은 "맞은편 작은 삼각형의 넓이 ÷ 전체 넓이" 다. u 는 a 의 몫이므로 a 의 맞은편인 삼각형 p, b, c 로 구한다.
 */
export const barycentric = (a: Vec2, b: Vec2, c: Vec2, p: Vec2): [number, number, number] => {
  const area = edge(a, b, c)
  return [edge(b, c, p) / area, edge(c, a, p) / area, edge(a, b, p) / area]
}

/** 삼각형 안(변 위 포함)에 있는가: 세 값이 모두 0 이상이면 안이다. */
export const inside = (weights: readonly number[]): boolean => weights.every((w) => w >= 0)

/** 꼭짓점마다 주어진 값을 무게중심 좌표로 섞는다. 색, 텍스처 좌표, 법선, 깊이가 다 이렇게 보간된다. */
export const interpolate = <T extends readonly number[]>(weights: readonly number[], a: T, b: T, c: T): number[] =>
  a.map((_, i) => weights[0]! * a[i]! + weights[1]! * b[i]! + weights[2]! * c[i]!)

/** 두 점 사이의 보간. 무게중심 좌표의 선분 판이다: p = (1 - t)·a + t·b. */
export const lerp = (a: Vec2, b: Vec2, t: number): Vec2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
