// 앰비언트 오클루전. 구석과 틈이 어두워지는 효과를, 화면 공간 방식과 광선으로 구한 기준으로 견준다.
//   ao.wgsl  가려진 정도를 구하는 셰이더 (글 끝에 실린다)
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { createFullscreen, type Fullscreen } from '../_shared/fullscreen'
import shaderCode from './ao.wgsl?raw'
import notesHtml from './notes.md'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{shader}}', () => escapeHtml(shaderCode.trim()))

const values = {
  show: 0, // 0 결과, 1 가려진 정도만
  method: 1, // 0 공, 1 반구, 2 광선 기준
  ao: 1,
  radius: 0.8,
  samples: 16,
  noise: 1,
  blur: 1,
  range: 1,
  direct: 0,
}

export const params: readonly ParamDef[] = [
  { key: 'show', label: '보기 (0 결과 · 1 가려진 정도만)', min: 0, max: 1, step: 1, value: values.show },
  { key: 'method', label: '방법 (0 공 안에 점 · 1 반구에 점 · 2 광선 기준)', min: 0, max: 2, step: 1, value: values.method },
  { key: 'ao', label: '주변광에 곱하기', min: 0, max: 1, step: 1, value: values.ao },
  { key: 'radius', label: '반지름', min: 0.1, max: 2.5, step: 0.05, value: values.radius },
  { key: 'samples', label: '점의 수', min: 2, max: 48, step: 1, value: values.samples },
  { key: 'noise', label: '픽셀마다 돌리기', min: 0, max: 1, step: 1, value: values.noise },
  { key: 'blur', label: '흐리기', min: 0, max: 1, step: 1, value: values.blur },
  { key: 'range', label: '거리 확인', min: 0, max: 1, step: 1, value: values.range },
  { key: 'direct', label: '직접 조명', min: 0, max: 1, step: 1, value: values.direct },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  flat: { ao: 0 }, // 주변광만으로는
  truth: { method: 2, show: 1, samples: 32 }, // 얼마나 트여 있는가
  apply: { method: 2, samples: 32 }, // 주변광에 곱한다
  sphere: { method: 0, show: 1 }, // 화면 공간: 공 안에 점
  hemisphere: { method: 1, show: 1 }, // 법선 쪽 반구
  banding: { method: 1, show: 1, samples: 8, noise: 0, blur: 0 }, // 점이 적으면
  noise: { method: 1, show: 1, samples: 8, noise: 1, blur: 0 }, // 돌려 놓기
  blur: { method: 1, show: 1, samples: 8, noise: 1, blur: 1 }, // 흐리기
  halo: { method: 1, show: 1, range: 0, radius: 1.6 }, // 거리 확인
  direct: { method: 1, direct: 1 }, // 직접 조명
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

const METHOD = ['화면 공간: 공 안에 점 찍기', '화면 공간: 법선 쪽 반구에 점 찍기', '기준: 광선을 쏴서 구함']
const DIM: [number, number, number] = [0.5, 0.53, 0.62]

let fs: Fullscreen | null = null
let group: GPUBindGroup | null = null
const uniforms = new Float32Array(12)

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  fs = createFullscreen(canvas, device, gpu, shaderCode, uniforms.length)
  group = fs.bindGroup()
}

export function frame(time: number): void {
  if (!fs || !group) return
  if (values.ao === 0 && values.show === 0) {
    fs.info(0, '주변광만 · 가림 없음')
  } else {
    fs.info(0, METHOD[values.method]!)
    const extra = values.method === 2 ? '' : `${values.noise === 1 ? ' · 돌림' : ''}${values.blur === 1 ? ' · 흐림' : ''}`
    fs.info(1, `반지름 ${values.radius.toFixed(2)} · 점 ${values.samples}개${extra}`, DIM)
  }
  uniforms.set([fs.w, fs.h, time, values.show, values.method, values.ao, values.radius, values.samples, values.noise, values.blur, values.range, values.direct])
  fs.draw(uniforms, group)
}

export function dispose(): void {
  fs?.dispose()
  fs = null
  group = null
}
