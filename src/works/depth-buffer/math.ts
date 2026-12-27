// 깊이 버퍼. 픽셀마다 "지금까지 그린 것 가운데 가장 가까운 깊이"를 적어 두고, 새로 그릴 것이 더 가까울 때만 덮어쓴다.

export type Vec2 = readonly [number, number]

/** 삼각형 하나: 화면 위의 꼭짓점 셋과 꼭짓점마다의 깊이 (0 가까움 ~ 1 멂). */
export interface Triangle {
  readonly id: number
  readonly points: readonly [Vec2, Vec2, Vec2]
  readonly depth: readonly [number, number, number]
}

/** 색 버퍼와 깊이 버퍼. 색 대신 "어느 삼각형이 칠했는가"를 적는다 (-1 은 빈 칸). */
export interface Buffers {
  readonly cols: number
  readonly rows: number
  readonly color: Int8Array
  readonly depth: Float32Array
  /** 픽셀마다 색을 계산한(프래그먼트 셰이더를 돌린) 횟수. */
  readonly shaded: Uint16Array
}

/** 프레임을 시작할 때: 색은 비우고 깊이는 가장 먼 값 1 로 채운다. */
export const clear = (cols: number, rows: number): Buffers => ({
  cols,
  rows,
  color: new Int8Array(cols * rows).fill(-1),
  depth: new Float32Array(cols * rows).fill(1),
  shaded: new Uint16Array(cols * rows),
})

const edge = (a: Vec2, b: Vec2, p: Vec2): number => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])

/** 깊이 버퍼의 정밀도: 0 ~ 1 을 levels 단계로 끊는다. 0 이면 끊지 않는다. */
export const quantize = (z: number, levels: number): number => (levels > 0 ? Math.round(z * levels) / levels : z)

export interface DrawOptions {
  /** 깊이 테스트를 하는가. 끄면 나중에 그린 것이 무조건 덮는다. */
  readonly test: boolean
  /** 통과한 픽셀의 깊이를 버퍼에 적는가. */
  readonly write: boolean
  /** 깊이를 몇 단계로 끊어 저장하는가 (0 이면 끊지 않는다). */
  readonly levels?: number
  /** 깊이에 더할 값. 음수면 카메라 쪽으로 당긴다. */
  readonly bias?: number
}

/** 삼각형 하나를 그린다. 덮은 픽셀마다 깊이를 보간하고, 버퍼에 적힌 깊이보다 가까울 때만 통과시킨다. */
export function drawTriangle(buffers: Buffers, triangle: Triangle, options: DrawOptions): void {
  const [a, b, c] = triangle.points
  const area = edge(a, b, c)
  if (area === 0) return
  for (let j = 0; j < buffers.rows; j++) {
    for (let i = 0; i < buffers.cols; i++) {
      const p: Vec2 = [i + 0.5, j + 0.5]
      const u = edge(b, c, p) / area
      const v = edge(c, a, p) / area
      const w = edge(a, b, p) / area
      if (u < 0 || v < 0 || w < 0) continue // 삼각형 밖
      // 깊이는 화면에서 일차식으로 변하므로 무게중심 좌표로 그대로 섞는다.
      const z = quantize(u * triangle.depth[0] + v * triangle.depth[1] + w * triangle.depth[2] + (options.bias ?? 0), options.levels ?? 0)
      const k = j * buffers.cols + i
      if (options.test && !(z < buffers.depth[k]!)) continue // 깊이 테스트: 더 가깝지 않으면 버린다
      buffers.shaded[k]!++
      buffers.color[k] = triangle.id
      if (options.write) buffers.depth[k] = z
    }
  }
}
