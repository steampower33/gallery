// 가우시안 블러와 분리 가능한 필터. 같은 흐림을 얼마나 적게 읽고 만들 수 있는지 견준다.
//   blur.wgsl  흐리기 여러 가지 (글 끝에 실린다)
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { createPasses, type Passes } from '../_shared/passes'
import shaderCode from './blur.wgsl?raw'
import notesHtml from './notes.md'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{shader}}', () => escapeHtml(shaderCode.trim()))

const values = {
  method: 2, // 아래 METHOD 의 차례
  scene: 0, // 0 풍경, 1 점, 2 색 띠, 3 잡음 낀 풍경
  sigma: 4,
  half: 0, // 1 이면 가로로만 흐리고 멈춘다
  times: 3, // 상자를 되풀이하는 횟수
  levels: 3, // 줄이는 단계
  keep: 0.12,
  gamma: 0,
  pix: 2,
}

export const params: readonly ParamDef[] = [
  { key: 'method', label: '방법 (0 없음 · 1 상자 · 2 가우시안 · 3 나눠서 · 4 둘씩 · 5 상자 되풀이 · 6 줄였다 키우기 · 7 양방향)', min: 0, max: 7, step: 1, value: values.method },
  { key: 'scene', label: '그림 (0 풍경 · 1 점 · 2 색 띠 · 3 잡음)', min: 0, max: 3, step: 1, value: values.scene },
  { key: 'sigma', label: '넓이 (표준편차)', min: 0.5, max: 20, step: 0.5, value: values.sigma },
  { key: 'half', label: '가로로만', min: 0, max: 1, step: 1, value: values.half },
  { key: 'times', label: '상자를 되풀이하는 횟수', min: 1, max: 5, step: 1, value: values.times },
  { key: 'levels', label: '줄이는 단계', min: 1, max: 6, step: 1, value: values.levels },
  { key: 'keep', label: '양방향: 색 차이의 너그러움', min: 0.02, max: 1, step: 0.02, value: values.keep },
  { key: 'gamma', label: '감마를 먹인 값에서 흐리기', min: 0, max: 1, step: 1, value: values.gamma },
  { key: 'pix', label: '픽셀의 크기', min: 1, max: 8, step: 1, value: values.pix },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  none: { method: 0 }, // 흐리기 전
  box: { method: 1 }, // 상자
  kernel: { method: 1, scene: 1, sigma: 4, pix: 8 }, // 점 하나를 흐리면
  gauss: { method: 2, scene: 1, sigma: 4, pix: 8 }, // 종 모양
  cost: { method: 2 }, // 값
  half: { method: 3, scene: 1, half: 1, pix: 8 }, // 가로로만
  both: { method: 3, scene: 1, pix: 8 }, // 그리고 세로로
  pairs: { method: 4, sigma: 10 }, // 두 픽셀을 한 번에
  repeat: { method: 5, scene: 1, times: 3, pix: 8 }, // 상자를 되풀이하면
  pyramid: { method: 6, levels: 4 }, // 줄였다 키우기
  gamma: { method: 3, scene: 2, gamma: 1, sigma: 10 }, // 감마
  bilateral: { method: 7, scene: 3, sigma: 4 }, // 모서리는 남기고
  free: { method: 3, sigma: 8 },
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

const METHOD = ['흐리지 않음', '상자: 이웃을 모두 읽기', '가우시안: 이웃을 모두 읽기', '가우시안: 가로와 세로로 나눠서', '가우시안: 나눠서, 두 픽셀을 한 번에', '상자를 되풀이하기', '줄였다 키우기', '양방향 필터: 이웃을 모두 읽기']
const LIMIT = 4 // 이웃을 모두 읽는 방법은 너무 무거워서 넓이를 여기까지만 한다.
let passes: Passes | null = null

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  passes = createPasses(canvas, device, gpu, shaderCode)
}

export function frame(time: number): void {
  const p = passes
  if (!p) return
  const scale = Math.max(1, p.dpr * values.pix)
  const w = Math.ceil(p.w / scale)
  const h = Math.ceil(p.h / scale)
  const all = values.method === 1 || values.method === 2 || values.method === 7
  const sigma = all ? Math.min(values.sigma, LIMIT) : values.sigma
  // 표준편차가 sigma 인 상자의 너비는 sqrt(12 sigma^2 + 1). 되풀이하면 넓이(분산)가 더해지므로 나눠 갖는다.
  const times = values.method === 5 ? values.times : 1
  const boxRadius = Math.max(1, Math.round((Math.sqrt((12 * sigma * sigma) / times + 1) - 1) / 2))
  const r = Math.ceil(3 * sigma)
  const u = (read: GPUTexture | null, target: GPUTexture | null, dir: [number, number] = [0, 0]) => [
    target?.width ?? w, target?.height ?? h,
    1 / (read?.width ?? w), 1 / (read?.height ?? h),
    ...dir,
    sigma, boxRadius, values.scene, values.keep, values.gamma, time,
    p.w, p.h, 0, 0,
  ]

  const image = p.image('image', w, h)
  p.run('scene', [], image, u(null, image))
  const a = p.image('a', w, h)
  const b = p.image('b', w, h)
  let result = image
  let reads = 0
  const both = (entry: string, from: GPUTexture, each: number) => {
    p.run(entry, [from], a, u(from, a, [1, 0]))
    reads += each
    if (values.half === 1) return a
    p.run(entry, [a], b, u(a, b, [0, 1]))
    reads += each
    return b
  }
  if (all) {
    p.run(values.method === 1 ? 'box2d' : values.method === 2 ? 'gauss2d' : 'bilateral', [image], b, u(image, b))
    result = b
    const side = 2 * (values.method === 1 ? boxRadius : values.method === 2 ? r : Math.ceil(2.5 * sigma)) + 1
    reads = side * side
  } else if (values.method === 3) {
    result = both('gauss1d', image, 2 * r + 1)
  } else if (values.method === 4) {
    result = both('pairs', image, 2 * Math.ceil(r / 2) + 1)
  } else if (values.method === 5) {
    // a 와 b 를 번갈아 쓴다. b 에서 읽어 a 에 적으므로 겹치지 않는다.
    for (let i = 0; i < times; i++) result = both('box1d', i === 0 ? image : b, 2 * boxRadius + 1)
  } else if (values.method === 6) {
    const chain = [image]
    for (let i = 1; i <= values.levels; i++) {
      const next = p.image(`down${i}`, w / 2 ** i, h / 2 ** i)
      p.run('shrink', [chain[i - 1]!], next, u(chain[i - 1]!, next))
      chain.push(next)
      reads += 5 / 4 ** i
    }
    let from = chain[values.levels]!
    for (let i = values.levels - 1; i >= 0; i--) {
      const next = p.image(`up${i}`, w / 2 ** i, h / 2 ** i)
      p.run('grow', [from], next, u(from, next))
      reads += 8 / 4 ** i
      from = next
    }
    result = from
  }
  p.run('show', [result], null, u(result, null))

  p.info(0, METHOD[values.method]!)
  p.info(1, reads === 0 ? '' : `픽셀 하나에 ${reads < 20 && values.method === 6 ? reads.toFixed(1) : reads}번 읽기` + (values.method === 6 ? ` · ${values.levels}단계` : ` · 넓이 ${sigma}`), [0.6, 0.63, 0.72])
  p.submit()
}

export function dispose(): void {
  passes?.dispose()
  passes = null
}
