// 블룸. 밝은 빛이 번지는 것을 여러 크기의 그림으로 흉내 낸다. 패스마다 실제로 그림을 줄였다 키운다.
//   bloom.wgsl  장면, 밝은 빛 고르기, 줄이기, 키우기, 합치기 (글 끝에 실린다)
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { createPasses, type Passes } from '../_shared/passes'
import shaderCode from './bloom.wgsl?raw'
import notesHtml from './notes.md'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{shader}}', () => escapeHtml(shaderCode.trim()))

const values = {
  method: 2, // 0 없음, 1 흐리기 한 번, 2 여러 크기
  view: 0, // 0 결과, 1 번질 빛, 2 번진 빛만
  threshold: 1,
  knee: 0.3,
  intensity: 1,
  mixing: 0,
  levels: 6,
  radius: 1,
  sigma: 5,
  calm: 1, // 반짝이는 점 누르기
  ldr: 0,
  exposure: 1,
}

export const params: readonly ParamDef[] = [
  { key: 'method', label: '방법 (0 없음 · 1 흐리기 한 번 · 2 여러 크기)', min: 0, max: 2, step: 1, value: values.method },
  { key: 'view', label: '보기 (0 결과 · 1 번질 빛 · 2 번진 빛)', min: 0, max: 2, step: 1, value: values.view },
  { key: 'threshold', label: '문턱 (0 이면 없음)', min: 0, max: 5, step: 0.05, value: values.threshold },
  { key: 'intensity', label: '세기', min: 0, max: 3, step: 0.02, value: values.intensity },
  { key: 'mixing', label: '합치기 (0 더하기 · 1 섞기)', min: 0, max: 1, step: 1, value: values.mixing },
  { key: 'levels', label: '줄이는 단계', min: 1, max: 8, step: 1, value: values.levels },
  { key: 'radius', label: '키울 때 퍼뜨리는 정도', min: 0, max: 3, step: 0.1, value: values.radius },
  { key: 'sigma', label: '흐리기 한 번의 넓이', min: 1, max: 30, step: 1, value: values.sigma },
  { key: 'calm', label: '반짝이는 점 누르기', min: 0, max: 1, step: 1, value: values.calm },
  { key: 'ldr', label: '번지기 전에 1 에서 자르기', min: 0, max: 1, step: 1, value: values.ldr },
  { key: 'exposure', label: '노출', min: 0.2, max: 3, step: 0.05, value: values.exposure },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  none: { method: 0 }, // 번지지 않는 빛
  bloom: {}, // 번지는 빛
  bright: { view: 1 }, // 밝은 것만 고른다
  ldr: { view: 1, ldr: 1 }, // 1 에서 잘리면
  single: { method: 1 }, // 흐리기 한 번
  wide: { method: 1, sigma: 30 }, // 넓게 흐리면
  mips: { view: 2 }, // 여러 크기
  levels: { view: 2, levels: 3 }, // 단계 수
  firefly: { view: 2, calm: 0 }, // 반짝임
  mix: { threshold: 0, mixing: 1, intensity: 0.12, radius: 1 }, // 문턱 없이
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

const METHOD = ['블룸 없음', '흐리기 한 번', '여러 크기로 줄였다 키우기']
const VIEW = ['', '번지게 할 빛만', '번진 빛만']
let passes: Passes | null = null

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  passes = createPasses(canvas, device, gpu, shaderCode)
}

export function frame(time: number): void {
  const p = passes
  if (!p) return
  const { w, h } = p
  const u = (read: GPUTexture | null, target: GPUTexture | null, extra: { dir?: [number, number]; first?: number; levels?: number; intensity?: number } = {}) => [
    w, h,
    1 / (read?.width ?? w), 1 / (read?.height ?? h),
    target?.width ?? w, target?.height ?? h,
    ...(extra.dir ?? [0, 0]),
    time, values.threshold, values.knee, extra.intensity ?? values.intensity,
    values.radius, values.exposure, values.ldr, extra.first ?? 0,
    values.view, values.mixing, values.sigma, extra.levels ?? 1,
  ]

  const scene = p.image('scene', w, h)
  p.run('scene', [], scene, u(null, scene))
  const bright = p.image('bright', w, h)
  p.run('bright', [scene], bright, u(scene, bright))

  let spread = bright
  let used = 1
  let count = 0
  if (values.method === 1) {
    // 반으로 줄인 그림을 가로 세로로 한 번씩 흐린다.
    const a = p.image('a', w / 2, h / 2)
    const b = p.image('b', w / 2, h / 2)
    p.run('gauss', [bright], a, u(a, a, { dir: [1, 0] }))
    p.run('gauss', [a], b, u(a, b, { dir: [0, 1] }))
    spread = b
  } else if (values.method === 2) {
    const mips: GPUTexture[] = []
    let read = bright
    for (let i = 0; i < values.levels && Math.min(w, h) / 2 ** (i + 1) >= 2; i++) {
      const next = p.image(`mip${i}`, w / 2 ** (i + 1), h / 2 ** (i + 1))
      p.run('down', [read], next, u(read, next, { first: i === 0 ? values.calm : 0 }))
      mips.push(next)
      read = next
    }
    // 가장 작은 것부터 두 배로 키우며 한 단계 큰 그림에 더한다.
    for (let i = mips.length - 1; i > 0; i--) p.run('up', [mips[i]!], mips[i - 1]!, u(mips[i]!, mips[i - 1]!), true)
    spread = mips[0]!
    used = mips.length
    count = mips.length
  }
  p.run('show', [scene, spread, bright], null, u(scene, null, { levels: used, intensity: values.method === 0 ? 0 : values.intensity }))

  p.info(0, METHOD[values.method]! + (count > 0 ? ` · ${count}단계` : '') + (values.method === 1 ? ` · 넓이 ${values.sigma}` : ''))
  p.info(1, VIEW[values.view]! || (values.threshold > 0 ? `문턱 ${values.threshold.toFixed(2)}` : '문턱 없음'), [0.6, 0.63, 0.72])
  p.submit()
}

export function dispose(): void {
  passes?.dispose()
  passes = null
}
