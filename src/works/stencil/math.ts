// 스텐실 버퍼. 픽셀마다 작은 정수를 하나 적어 두고, 그 값으로 "여기에 그려도 되는가"를 가린다.
// 이름은 WebGPU 의 설정 이름을 그대로 썼다.

export type Compare = 'never' | 'less' | 'equal' | 'less-equal' | 'greater' | 'not-equal' | 'greater-equal' | 'always'
export type Operation = 'keep' | 'zero' | 'replace' | 'invert' | 'increment-clamp' | 'decrement-clamp' | 'increment-wrap' | 'decrement-wrap'

export interface Buffers {
  readonly cols: number
  readonly rows: number
  /** 색 대신 "무엇이 칠했는가"를 적는다 (-1 은 빈 칸). */
  readonly color: Int8Array
  /** 스텐실 값. 8비트라서 0 ~ 255. */
  readonly stencil: Uint8Array
}

/** 프레임을 시작할 때: 색을 비우고 스텐실을 0 으로 채운다. */
export const clear = (cols: number, rows: number): Buffers => ({
  cols,
  rows,
  color: new Int8Array(cols * rows).fill(-1),
  stencil: new Uint8Array(cols * rows),
})

/** 스텐실 테스트: 기준값(reference)을 버퍼의 값(stored)과 견준다. 둘 다 읽기 마스크를 씌운 다음에 견준다. */
export function passes(compare: Compare, reference: number, stored: number, readMask = 0xff): boolean {
  const r = reference & readMask
  const s = stored & readMask
  switch (compare) {
    case 'never':
      return false
    case 'less':
      return r < s
    case 'equal':
      return r === s
    case 'less-equal':
      return r <= s
    case 'greater':
      return r > s
    case 'not-equal':
      return r !== s
    case 'greater-equal':
      return r >= s
    case 'always':
      return true
  }
}

/** 스텐실 값을 어떻게 바꿀 것인가. */
export function apply(operation: Operation, stored: number, reference: number): number {
  switch (operation) {
    case 'keep':
      return stored
    case 'zero':
      return 0
    case 'replace':
      return reference
    case 'invert':
      return ~stored & 0xff
    case 'increment-clamp':
      return Math.min(255, stored + 1) // 255 에서 멈춘다
    case 'decrement-clamp':
      return Math.max(0, stored - 1)
    case 'increment-wrap':
      return (stored + 1) & 0xff // 255 다음은 0
    case 'decrement-wrap':
      return (stored - 1) & 0xff
  }
}

export interface StencilState {
  readonly compare: Compare
  readonly reference: number
  /** 테스트에 떨어졌을 때 스텐실에 할 일. */
  readonly failOp: Operation
  /** 테스트를 통과했을 때 스텐실에 할 일. */
  readonly passOp: Operation
  /** 색을 적을 때 쓸 번호. -1 이면 색은 적지 않고 스텐실만 건드린다. */
  readonly color: number
}

/**
 * 도형 하나를 그린다. covers 는 픽셀의 한가운데 (x, y) 가 도형 안에 있는지를 알려 준다.
 * 덮은 픽셀마다 스텐실 테스트를 하고, 결과에 따라 스텐실 값을 바꾸고, 통과했으면 색을 적는다.
 * (깊이 테스트는 뺐다. 실제로는 스텐실 테스트 다음에 깊이 테스트가 있고, 거기서 떨어졌을 때의 동작 depthFailOp 이 하나 더 있다.)
 */
export function drawShape(buffers: Buffers, covers: (x: number, y: number) => boolean, state: StencilState): void {
  for (let j = 0; j < buffers.rows; j++) {
    for (let i = 0; i < buffers.cols; i++) {
      if (!covers(i + 0.5, j + 0.5)) continue
      const k = j * buffers.cols + i
      const stored = buffers.stencil[k]!
      const pass = passes(state.compare, state.reference, stored)
      buffers.stencil[k] = apply(pass ? state.passOp : state.failOp, stored, state.reference)
      if (pass && state.color >= 0) buffers.color[k] = state.color
    }
  }
}
