// 2차원 변환 행렬. 이동까지 담으려고 3×3 (동차 좌표) 으로 쓴다.
// 행렬은 [첫째 열, 둘째 열, 셋째 열] 순서로 숫자 아홉 개를 늘어놓은 배열이다 (WGSL, OpenGL 과 같은 열 우선).
//   | m[0] m[3] m[6] |      첫째 열 = x 축이 가는 곳
//   | m[1] m[4] m[7] |      둘째 열 = y 축이 가는 곳
//   | m[2] m[5] m[8] |      셋째 열 = 원점이 가는 곳 (이동)

export type Mat3 = readonly [number, number, number, number, number, number, number, number, number]
export type Vec2 = readonly [number, number]

export const identity: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1]

/** 크기: 축마다 다른 배율로 늘인다. */
export const scaling = (sx: number, sy: number): Mat3 => [sx, 0, 0, 0, sy, 0, 0, 0, 1]

/** 회전: 반시계 방향으로 angle 라디안. x 축은 (cos, sin) 으로, y 축은 (-sin, cos) 으로 간다. */
export const rotation = (angle: number): Mat3 => {
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  return [c, s, 0, -s, c, 0, 0, 0, 1]
}

/** 기울이기: 위로 갈수록 오른쪽으로 민다. x 축은 그대로고 y 축이 (k, 1) 로 눕는다. */
export const shearing = (k: number): Mat3 => [1, 0, 0, k, 1, 0, 0, 0, 1]

/** 이동: 셋째 열에 옮길 양을 넣는다. */
export const translation = (tx: number, ty: number): Mat3 => [1, 0, 0, 0, 1, 0, tx, ty, 1]

/** 곱: a · b. 점에 곱하면 b 가 먼저, a 가 나중에 적용된다. */
export const multiply = (a: Mat3, b: Mat3): Mat3 => {
  const out = new Array<number>(9)
  for (let col = 0; col < 3; col++) {
    for (let row = 0; row < 3; row++) {
      out[col * 3 + row] = a[row]! * b[col * 3]! + a[3 + row]! * b[col * 3 + 1]! + a[6 + row]! * b[col * 3 + 2]!
    }
  }
  return out as unknown as Mat3
}

/** 점을 옮긴다. 점은 (x, y, 1) 이므로 셋째 열(이동)이 더해진다. */
export const transformPoint = (m: Mat3, p: Vec2): Vec2 => [m[0] * p[0] + m[3] * p[1] + m[6], m[1] * p[0] + m[4] * p[1] + m[7]]

/** 방향을 옮긴다. 방향은 (x, y, 0) 이므로 이동의 영향을 받지 않는다. */
export const transformVector = (m: Mat3, v: Vec2): Vec2 => [m[0] * v[0] + m[3] * v[1], m[1] * v[0] + m[4] * v[1]]

/** 행렬식: 넓이가 몇 배가 되는가. 음수면 도형이 뒤집힌다. */
export const determinant = (m: Mat3): number => m[0] * m[4] - m[3] * m[1]

/** 역행렬: 변환을 되돌린다. 행렬식이 0 이면 (도형이 선으로 납작해졌으면) 되돌릴 수 없어서 null. */
export const inverse = (m: Mat3): Mat3 | null => {
  const det = determinant(m)
  if (Math.abs(det) < 1e-9) return null
  const a = m[4] / det
  const b = -m[1] / det
  const c = -m[3] / det
  const d = m[0] / det
  // 이동은 거꾸로 간 뒤에 같은 선형 변환을 거친 것.
  return [a, b, 0, c, d, 0, -(a * m[6] + c * m[7]), -(b * m[6] + d * m[7]), 1]
}
