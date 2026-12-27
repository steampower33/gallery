// 밉 사슬 만들기. 텍스처를 절반씩 줄여 가며 1 × 1 이 될 때까지 미리 만들어 둔다.

/** RGBA 8비트 이미지 한 장. */
export interface Level {
  readonly width: number
  readonly height: number
  readonly data: Uint8Array
}

/** 다음 단계: 가로세로를 절반으로 줄인다. 새 텍셀 하나는 원래 텍셀 2 × 2 의 평균이다 (상자 필터). */
export function downsample(src: Level): Level {
  const width = Math.max(1, src.width >> 1)
  const height = Math.max(1, src.height >> 1)
  const data = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      for (let c = 0; c < 4; c++) {
        const at = (sx: number, sy: number) => src.data[(Math.min(sy, src.height - 1) * src.width + Math.min(sx, src.width - 1)) * 4 + c]!
        const sum = at(x * 2, y * 2) + at(x * 2 + 1, y * 2) + at(x * 2, y * 2 + 1) + at(x * 2 + 1, y * 2 + 1)
        data[(y * width + x) * 4 + c] = Math.round(sum / 4)
      }
    }
  }
  return { width, height, data }
}

/** 0 단계에서 1 × 1 까지의 모든 단계. 256 × 256 이면 아홉 단계다. */
export function mipChain(base: Level): Level[] {
  const levels = [base]
  while (levels[levels.length - 1]!.width > 1 || levels[levels.length - 1]!.height > 1) {
    levels.push(downsample(levels[levels.length - 1]!))
  }
  return levels
}

/** 단계의 수: 긴 쪽이 1 이 될 때까지 절반으로 줄인 횟수 + 1. */
export const mipLevelCount = (width: number, height: number): number => Math.floor(Math.log2(Math.max(width, height))) + 1

/**
 * GPU 가 단계를 고르는 식. 화면에서 한 픽셀 옆으로 갈 때 텍스처에서 텍셀 몇 개를 지나는가(가로와 세로 방향 가운데 긴 쪽)를 구하고,
 * 그 값의 log2 를 단계로 쓴다. 한 픽셀이 텍셀 하나면 0 단계, 둘이면 1 단계, 넷이면 2 단계.
 */
export function mipLevel(texelsPerPixelX: number, texelsPerPixelY: number, bias = 0): number {
  return Math.max(0, Math.log2(Math.max(texelsPerPixelX, texelsPerPixelY)) + bias)
}
