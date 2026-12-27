// 텍스처 읽기. 텍스처 좌표 (u, v) 가 주어졌을 때 텍스처에서 색 하나를 꺼내는 방법들.
// 좌표는 WebGPU 를 따른다: (0, 0) 이 텍스처의 왼쪽 위, (1, 1) 이 오른쪽 아래.

export type Rgb = readonly [number, number, number]

export interface Texture {
  readonly width: number
  readonly height: number
  /** 텍셀마다 r, g, b. 위쪽 줄부터, 줄 안에서는 왼쪽부터. */
  readonly data: Float32Array
}

/** 텍스처 밖의 좌표를 어떻게 다룰 것인가 (WebGPU 의 addressMode). */
export type AddressMode = 'clamp-to-edge' | 'repeat' | 'mirror-repeat'

/** 텍셀 번호 i 가 0 ~ n-1 밖으로 나갔을 때 안으로 되돌린다. */
export function wrap(i: number, n: number, mode: AddressMode): number {
  if (mode === 'clamp-to-edge') return Math.max(0, Math.min(n - 1, i)) // 가장자리 텍셀을 늘여 쓴다
  if (mode === 'repeat') return ((i % n) + n) % n // 같은 무늬를 이어 붙인다
  const period = ((i % (2 * n)) + 2 * n) % (2 * n) // 한 번은 그대로, 한 번은 뒤집어서
  return period < n ? period : 2 * n - 1 - period
}

/** 텍셀 (i, j) 의 색. */
export function texel(t: Texture, i: number, j: number, mode: AddressMode): Rgb {
  const k = (wrap(j, t.height, mode) * t.width + wrap(i, t.width, mode)) * 3
  return [t.data[k]!, t.data[k + 1]!, t.data[k + 2]!]
}

/** 가장 가까운 텍셀 하나를 그대로 쓴다 (filter: "nearest"). */
export function sampleNearest(t: Texture, u: number, v: number, mode: AddressMode): Rgb {
  // 텍셀 i 는 가로로 i ~ i+1 을 차지한다. 그러니 내림만 하면 그 점이 들어 있는 텍셀이다.
  return texel(t, Math.floor(u * t.width), Math.floor(v * t.height), mode)
}

/** 이중 선형 보간에 쓸 네 텍셀과 몫. */
export interface Footprint {
  /** 왼쪽 위 텍셀의 번호. 나머지 셋은 (i+1, j), (i, j+1), (i+1, j+1). */
  readonly i: number
  readonly j: number
  /** 왼쪽 위 텍셀의 한가운데에서 오른쪽, 아래로 얼마나 갔는가 (0 ~ 1). */
  readonly fx: number
  readonly fy: number
  /** 네 텍셀의 몫: 왼쪽 위, 오른쪽 위, 왼쪽 아래, 오른쪽 아래. 합은 1. */
  readonly weights: readonly [number, number, number, number]
}

export function footprint(t: Texture, u: number, v: number): Footprint {
  // 텍셀의 한가운데는 반 칸 안쪽에 있다 (텍셀 i 의 한가운데는 i + 0.5). 그래서 0.5 를 빼고 센다.
  const x = u * t.width - 0.5
  const y = v * t.height - 0.5
  const i = Math.floor(x)
  const j = Math.floor(y)
  const fx = x - i
  const fy = y - j
  return { i, j, fx, fy, weights: [(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy] }
}

/** 둘레의 네 텍셀을 거리에 따라 섞는다 (filter: "linear"). 가로로 한 번, 세로로 한 번 선형 보간한 것과 같다. */
export function sampleBilinear(t: Texture, u: number, v: number, mode: AddressMode): Rgb {
  const f = footprint(t, u, v)
  const c = [texel(t, f.i, f.j, mode), texel(t, f.i + 1, f.j, mode), texel(t, f.i, f.j + 1, mode), texel(t, f.i + 1, f.j + 1, mode)]
  const out: [number, number, number] = [0, 0, 0]
  for (let n = 0; n < 4; n++) for (let k = 0; k < 3; k++) out[k]! += c[n]![k]! * f.weights[n]!
  return out
}
