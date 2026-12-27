// 벡터의 기본 연산. 이 장의 그림은 전부 이 함수들로 계산한 값을 그린 것이다.

export type Vec2 = readonly [number, number]
export type Vec3 = readonly [number, number, number]

/** 길이: 피타고라스의 정리. */
export const length = (a: Vec2): number => Math.hypot(a[0], a[1])

/** 덧셈: 성분끼리 더한다. 그림으로는 a 의 끝에 b 를 이어 붙인 것. */
export const add = (a: Vec2, b: Vec2): Vec2 => [a[0] + b[0], a[1] + b[1]]

/** 실수배: 방향은 그대로 두고 길이만 바꾼다 (음수면 반대 방향). */
export const scale = (a: Vec2, s: number): Vec2 => [a[0] * s, a[1] * s]

/** 정규화: 방향은 그대로 두고 길이를 1 로 만든다. 길이가 0 이면 방향이 없으므로 그대로 돌려준다. */
export const normalize = (a: Vec2): Vec2 => {
  const len = length(a)
  return len > 0 ? scale(a, 1 / len) : a
}

/** 내적: 같은 성분끼리 곱해서 더한다. 결과는 수 하나이고, |a||b|cosθ 와 같다. */
export const dot = (a: Vec2, b: Vec2): number => a[0] * b[0] + a[1] * b[1]

/** 두 벡터 사이의 각 (라디안). 내적을 두 길이로 나누면 cosθ 가 남는다. */
export const angle = (a: Vec2, b: Vec2): number => {
  const d = length(a) * length(b)
  return d > 0 ? Math.acos(Math.max(-1, Math.min(1, dot(a, b) / d))) : 0
}

/** b 를 a 위에 내린 그림자 (정사영). a 방향의 단위 벡터에 "그림자의 길이"를 곱한 것. */
export const project = (b: Vec2, a: Vec2): Vec2 => {
  const unit = normalize(a)
  return scale(unit, dot(b, unit))
}

/** 2차원의 외적: 두 벡터가 만드는 평행사변형의 넓이에 부호를 붙인 값. b 가 a 의 왼쪽(반시계 쪽)에 있으면 양수. */
export const cross2 = (a: Vec2, b: Vec2): number => a[0] * b[1] - a[1] * b[0]

/** 3차원의 외적: 두 벡터에 모두 수직인 벡터. 길이는 두 벡터가 만드는 평행사변형의 넓이와 같다. */
export const cross3 = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]
