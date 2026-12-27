// 원근 투영과 직교 투영, 그리고 깊이값. 이 장의 그림은 이 함수들이 계산한 값을 그린 것이다.
// "거리"는 카메라 앞으로의 거리(양수)다. near 는 가까운 면, far 는 먼 면까지의 거리.

/** 원근 투영: 높이 y 인 점이 거리 distance 에 있을 때, 화면에서의 높이 (-1 ~ 1). 닮은 삼각형에서 나온다. */
export const perspectiveY = (y: number, distance: number, fovY: number): number => y / (distance * Math.tan(fovY / 2))

/** 직교 투영: 거리와 상관없이 높이만 본다. halfHeight 는 화면 절반에 담기는 높이. */
export const orthographicY = (y: number, halfHeight: number): number => y / halfHeight

/** 원근 투영의 깊이값 (0 ~ 1). 거리가 아니라 거리의 역수에 대해 직선이다. */
export const perspectiveDepth = (distance: number, near: number, far: number): number =>
  (far * (distance - near)) / (distance * (far - near))

/** 위의 역함수: 깊이값이 depth 인 곳까지의 거리. */
export const distanceAtDepth = (depth: number, near: number, far: number): number => (far * near) / (far - depth * (far - near))

/** 직교 투영의 깊이값: 거리에 비례한다. */
export const orthographicDepth = (distance: number, near: number, far: number): number => (distance - near) / (far - near)

/**
 * 원근 투영 행렬 (열 우선, 카메라는 -z 를 본다, 깊이 0 ~ 1).
 * 넷째 행이 (0, 0, -1, 0) 이라서 w 에 거리가 들어가고, GPU 가 w 로 나누면서 위의 식들이 된다.
 */
export const perspectiveMatrix = (fovY: number, aspect: number, near: number, far: number): number[] => {
  const f = 1 / Math.tan(fovY / 2)
  const q = far / (near - far)
  return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, q, -1, 0, 0, q * near, 0]
}

/** 직교 투영 행렬. 넷째 행이 (0, 0, 0, 1) 이라서 w 는 1 로 남고 나눗셈이 아무 일도 하지 않는다. */
export const orthographicMatrix = (halfWidth: number, halfHeight: number, near: number, far: number): number[] => [
  1 / halfWidth, 0, 0, 0,
  0, 1 / halfHeight, 0, 0,
  0, 0, 1 / (near - far), 0,
  0, 0, near / (near - far), 1,
]

/**
 * 깊이 버퍼에 적을 수 있는 값들을 흉내 낸다. 실제 버퍼는 수백만 단계지만 여기서는 눈에 보이게 쉰 단계쯤만 둔다.
 *   정수형: 0 ~ 1 을 같은 간격으로 나눈다.
 *   실수형: 0 에 가까울수록 촘촘하다 (값이 절반이 될 때마다 간격도 절반이 된다).
 */
export const representable = (float: boolean): number[] => {
  const out: number[] = []
  if (!float) {
    for (let i = 0; i <= 48; i++) out.push(i / 48)
    return out
  }
  for (let exponent = 0; exponent < 12; exponent++) {
    for (let step = 0; step < 4; step++) out.push(2 ** -exponent * (1 - step / 8))
  }
  out.push(0)
  return out
}
