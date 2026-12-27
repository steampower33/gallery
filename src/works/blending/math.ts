// 블렌딩. 새로 그리는 색(src)과 이미 그려져 있는 색(dst)을 섞어서 다시 적는다.

export type Rgb = readonly [number, number, number]
/** 색과 알파. 알파는 "얼마나 가리는가": 0 이면 완전히 비치고 1 이면 완전히 가린다. */
export type Rgba = readonly [number, number, number, number]

const mix3 = (a: readonly number[], b: Rgb, fa: number, fb: number): Rgb => [a[0]! * fa + b[0] * fb, a[1]! * fa + b[1] * fb, a[2]! * fa + b[2] * fb]

/**
 * "위에 올리기" (over). 알파를 곱하지 않은 색일 때.
 *   결과 = 알파 × 새 색 + (1 - 알파) × 원래 색
 * WebGPU 의 블렌드 설정으로는 srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha".
 */
export const over = (src: Rgba, dst: Rgb): Rgb => mix3(src, dst, src[3], 1 - src[3])

/** 색에 알파를 미리 곱해 둔다. (빨강, 알파 0.5) 는 (0.5, 0, 0, 0.5) 가 된다. */
export const premultiply = (c: Rgba): Rgba => [c[0] * c[3], c[1] * c[3], c[2] * c[3], c[3]]

/**
 * 알파를 미리 곱한 색을 위에 올리기.
 *   결과 = 새 색 + (1 - 알파) × 원래 색
 * 설정으로는 srcFactor: "one", dstFactor: "one-minus-src-alpha".
 */
export const overPremultiplied = (src: Rgba, dst: Rgb): Rgb => mix3(src, dst, 1, 1 - src[3])

/** 더하기. 빛을 더하는 것과 같아서 순서와 상관없다. 설정으로는 srcFactor: "src-alpha", dstFactor: "one". */
export const additive = (src: Rgba, dst: Rgb): Rgb => mix3(src, dst, src[3], 1)

/** 두 텍셀 사이를 섞는다 (텍스처 필터링이 하는 일). 색과 알파를 성분마다 따로 섞는다. */
export const lerp4 = (a: Rgba, b: Rgba, t: number): Rgba => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
  a[3] + (b[3] - a[3]) * t,
]

/** 반투명한 판 하나. */
export interface Pane {
  readonly id: number
  readonly color: Rgb
  readonly alpha: number
  /** 깊이: 0 가까움 ~ 1 멂. */
  readonly depth: number
  /** 화면에서 차지하는 네모 (격자 칸 단위). */
  readonly rect: readonly [number, number, number, number]
}

export interface Buffers {
  readonly cols: number
  readonly rows: number
  readonly color: Float32Array // 칸마다 r, g, b
  readonly depth: Float32Array
}

/**
 * 판들을 주어진 순서대로 그린다. 깊이 테스트는 늘 하고, 통과하면 원래 색과 섞는다.
 * depthWrite 가 true 면 반투명한 판도 깊이 버퍼에 자기 깊이를 적는다.
 */
export function drawPanes(buffers: Buffers, panes: readonly Pane[], mode: 'over' | 'additive', depthWrite: boolean): void {
  for (const pane of panes) {
    const [x0, y0, x1, y1] = pane.rect
    for (let j = y0; j < y1; j++) {
      for (let i = x0; i < x1; i++) {
        const k = j * buffers.cols + i
        if (!(pane.depth < buffers.depth[k]!)) continue // 더 가까운 것이 이미 적혀 있다
        const dst: Rgb = [buffers.color[k * 3]!, buffers.color[k * 3 + 1]!, buffers.color[k * 3 + 2]!]
        const src: Rgba = [pane.color[0], pane.color[1], pane.color[2], pane.alpha]
        const out = mode === 'over' ? over(src, dst) : additive(src, dst)
        buffers.color.set(out, k * 3)
        if (depthWrite) buffers.depth[k] = pane.depth
      }
    }
  }
}
