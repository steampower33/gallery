// 큐브맵 만들기. 방향마다 색이 정해진 풍경을, 정육면체의 여섯 면에 나눠 그린다.

export type Vec3 = readonly [number, number, number]

/** WebGPU 가 정한 면의 순서. */
export const FACES = ['+X', '-X', '+Y', '-Y', '+Z', '-Z'] as const

/**
 * 면 번호와 그 면 위의 자리 (s, t: -1 ~ 1, t 는 아래로 커진다) 가 가리키는 방향.
 * 면마다 한 축이 ±1 로 고정되고 나머지 두 축이 s 와 t 로 정해진다.
 */
export function faceDirection(face: number, s: number, t: number): Vec3 {
  switch (face) {
    case 0:
      return [1, -t, -s]
    case 1:
      return [-1, -t, s]
    case 2:
      return [s, 1, t]
    case 3:
      return [s, -1, -t]
    case 4:
      return [s, -t, 1]
    default:
      return [-s, -t, -1]
  }
}

/**
 * 거꾸로: 방향이 주어졌을 때 어느 면의 어디를 읽는가. GPU 가 큐브맵을 읽을 때 하는 일이다.
 * 절댓값이 가장 큰 성분이 면을 고르고, 나머지 두 성분을 그 값으로 나누면 면 위의 자리가 된다.
 */
export function directionToFace(d: Vec3): { face: number; s: number; t: number } {
  const ax = Math.abs(d[0])
  const ay = Math.abs(d[1])
  const az = Math.abs(d[2])
  if (az >= ax && az >= ay) return d[2] > 0 ? { face: 4, s: d[0] / az, t: -d[1] / az } : { face: 5, s: -d[0] / az, t: -d[1] / az }
  if (ay >= ax) return d[1] > 0 ? { face: 2, s: d[0] / ay, t: d[2] / ay } : { face: 3, s: d[0] / ay, t: -d[2] / ay }
  return d[0] > 0 ? { face: 0, s: -d[2] / ax, t: -d[1] / ax } : { face: 1, s: d[2] / ax, t: -d[1] / ax }
}

/** 한 면의 그림 (RGBA 8비트). color 는 방향을 받아 색(0 ~ 1)을 돌려준다. */
export function renderFace(face: number, size: number, color: (d: Vec3) => Vec3): Uint8Array {
  const data = new Uint8Array(size * size * 4)
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      // 텍셀의 한가운데를 -1 ~ 1 로.
      const c = color(faceDirection(face, ((i + 0.5) / size) * 2 - 1, ((j + 0.5) / size) * 2 - 1))
      data.set([c[0] * 255, c[1] * 255, c[2] * 255, 255].map((v) => Math.max(0, Math.min(255, Math.round(v)))), (j * size + i) * 4)
    }
  }
  return data
}

/** 반으로 줄인다 (2 × 2 평균). 거친 반사에 쓸 흐린 단계들을 만든다. */
export function halve(data: Uint8Array, size: number): Uint8Array {
  const half = size >> 1
  const out = new Uint8Array(half * half * 4)
  for (let j = 0; j < half; j++) {
    for (let i = 0; i < half; i++) {
      for (let c = 0; c < 4; c++) {
        const a = (j * 2 * size + i * 2) * 4 + c
        out[(j * half + i) * 4 + c] = Math.round((data[a]! + data[a + 4]! + data[a + size * 4]! + data[a + size * 4 + 4]!) / 4)
      }
    }
  }
  return out
}
