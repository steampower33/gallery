// 클리핑과 백페이스 컬링. 클리핑은 보이는 영역 밖으로 나간 부분을 잘라 내고, 컬링은 삼각형을 통째로 버린다.

/** 점 하나. 자리뿐 아니라 꼭짓점에 딸린 값들(색, 텍스처 좌표 ...)을 숫자 배열 하나에 함께 담는다. */
export type Point = readonly number[]

/**
 * 다각형을 면 하나로 자른다 (Sutherland–Hodgman).
 * inside 는 "면에서 안쪽으로 얼마나 들어와 있는가"를 돌려준다: 0 이상이면 안, 음수면 밖.
 * 변을 하나씩 따라가면서 안에 있는 꼭짓점은 남기고, 변이 면을 건너는 자리에 새 꼭짓점을 넣는다.
 */
export function clipPolygon(polygon: readonly Point[], inside: (p: Point) => number): Point[] {
  const out: Point[] = []
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i]!
    const b = polygon[(i + 1) % polygon.length]!
    const da = inside(a)
    const db = inside(b)
    if (da >= 0) out.push(a)
    if (da >= 0 !== db >= 0) {
      // 변이 면을 건넌다. 건너는 자리는 두 끝의 거리의 비로 정해지고, 딸린 값들도 같은 비로 섞는다.
      const t = da / (da - db)
      out.push(a.map((v, k) => v + (b[k]! - v) * t))
    }
  }
  return out
}

/** 여러 면으로 차례로 자른다. 앞 단계의 결과가 다음 단계의 입력이다. */
export const clipAll = (polygon: readonly Point[], planes: readonly ((p: Point) => number)[]): Point[] =>
  planes.reduce<Point[]>((poly, plane) => clipPolygon(poly, plane), [...polygon])

/** 볼록한 다각형을 부채꼴로 삼각형들로 나눈다: 첫 꼭짓점에서 나머지로 선을 긋는다. */
export const fan = (polygon: readonly Point[]): [Point, Point, Point][] => {
  const triangles: [Point, Point, Point][] = []
  for (let i = 1; i + 1 < polygon.length; i++) triangles.push([polygon[0]!, polygon[i]!, polygon[i + 1]!])
  return triangles
}

/**
 * 화면에 놓인 삼각형의 부호 있는 넓이. y 가 위로 커지는 좌표에서, 꼭짓점이 반시계 방향으로 놓이면 양수다.
 * (y 가 아래로 커지는 프레임버퍼 좌표에서는 부호가 반대다. WebGPU 명세의 식은 그것까지 넣어서 "화면에서 본 방향"을 따진다.)
 */
export const signedArea = (a: Point, b: Point, c: Point): number =>
  0.5 * ((b[0]! - a[0]!) * (c[1]! - a[1]!) - (b[1]! - a[1]!) * (c[0]! - a[0]!))

export type CullMode = 'none' | 'back' | 'front'

/** 앞면인가: 꼭짓점이 화면에서 반시계 방향으로 놓였는가 (frontFace 가 "ccw" 일 때). 넓이가 0 이면 뒷면으로 친다. */
export const isFrontFacing = (a: Point, b: Point, c: Point): boolean => signedArea(a, b, c) > 0

/** 이 삼각형을 버리는가. */
export const isCulled = (a: Point, b: Point, c: Point, mode: CullMode): boolean =>
  mode === 'none' ? false : isFrontFacing(a, b, c) === (mode === 'front')
