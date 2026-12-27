// 스크린 공간 반사. 화면에 이미 그려진 깊이와 색만으로 반사를 찾는 방법과, 그것이 놓치는 것을 본다.
//   ssr.wgsl  반사 광선을 따라 걸으며 화면의 깊이와 견주는 셰이더 (글 끝에 실린다)
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { createFullscreen, type Fullscreen } from '../_shared/fullscreen'
import shaderCode from './ssr.wgsl?raw'
import notesHtml from './notes.md'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{shader}}', () => escapeHtml(shaderCode.trim()))

const values = {
  method: 1, // 0 없음, 1 스크린 공간 반사, 2 기준
  steps: 32,
  thickness: 0.5,
  refine: 1,
  jitter: 0,
  fallback: 1,
  fade: 1,
  show: 0,
  pitch: 0.22,
  ball: 0,
  reach: 12,
}

export const params: readonly ParamDef[] = [
  { key: 'method', label: '반사 (0 없음 · 1 스크린 공간 · 2 광선 기준)', min: 0, max: 2, step: 1, value: values.method },
  { key: 'steps', label: '걸음 수', min: 4, max: 96, step: 1, value: values.steps },
  { key: 'thickness', label: '두께', min: 0.02, max: 4, step: 0.02, value: values.thickness },
  { key: 'refine', label: '이분 탐색으로 다듬기', min: 0, max: 1, step: 1, value: values.refine },
  { key: 'jitter', label: '출발 자리 흩기', min: 0, max: 1, step: 1, value: values.jitter },
  { key: 'fallback', label: '못 찾은 곳을 하늘로 채우기', min: 0, max: 1, step: 1, value: values.fallback },
  { key: 'fade', label: '가장자리에서 서서히 지우기', min: 0, max: 1, step: 1, value: values.fade },
  { key: 'show', label: '빠진 반사 표시', min: 0, max: 1, step: 1, value: values.show },
  { key: 'pitch', label: '카메라 숙이기', min: -0.1, max: 0.9, step: 0.01, value: values.pitch },
  { key: 'ball', label: '거울 공', min: 0, max: 1, step: 1, value: values.ball },
  { key: 'reach', label: '광선이 걷는 거리', min: 2, max: 20, step: 0.5, value: values.reach },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  none: { method: 0 }, // 반사가 없는 바닥
  truth: { method: 2 }, // 원하는 것
  idea: { method: 1, fallback: 0, fade: 0 }, // 화면에 이미 있다
  march: { method: 1, steps: 10, refine: 0, thickness: 1.4, fallback: 0, fade: 0 }, // 성큼성큼 걸으면
  refine: { method: 1, steps: 10, refine: 1, fallback: 0, fade: 0 }, // 다듬기
  thickness: { method: 1, steps: 32, refine: 0, thickness: 0.1, fallback: 0, fade: 0 }, // 두께
  missing: { method: 1, show: 1, fallback: 0, fade: 0 }, // 화면에 없는 것
  tilt: { method: 1, pitch: 0.42, fallback: 0, fade: 0 }, // 카메라를 숙이면
  fallback: { method: 1, pitch: 0.36 }, // 메우기
  ball: { method: 1, ball: 1, show: 1, fallback: 0, fade: 0 }, // 거울 공
  free: {},
}

let tilt = 0 // 끌어서 더한 숙임

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
  if (key === 'pitch') tilt = 0
}

const METHOD = ['반사 없음', '스크린 공간 반사', '기준: 광선을 쏴서 구함']
const DIM: [number, number, number] = [0.5, 0.53, 0.62]

let fs: Fullscreen | null = null
let group: GPUBindGroup | null = null
const uniforms = new Float32Array(16)

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  fs = createFullscreen(canvas, device, gpu, shaderCode, uniforms.length)
  group = fs.bindGroup()
}

export function frame(time: number): void {
  if (!fs || !group) return
  if (fs.pointer.down) tilt += (fs.pointer.dy / fs.h) * 1.2
  const pitch = Math.max(-0.1, Math.min(0.9, values.pitch + tilt))

  fs.info(0, METHOD[values.method]!)
  if (values.method === 1) {
    fs.info(1, values.show === 1 ? '빨강: 화면 밖 · 보라: 화면 안이지만 안 보이는 면' : `걸음 ${values.steps} · 두께 ${values.thickness.toFixed(2)}${values.refine === 1 ? ' · 다듬기' : ''}`, DIM)
  } else {
    fs.info(1, '위아래로 끌면 카메라를 숙인다', DIM)
  }
  uniforms.set([fs.w, fs.h, time, values.method, values.steps, values.thickness, values.refine, values.jitter, values.fallback, values.fade, values.show, pitch, values.ball, values.reach])
  fs.draw(uniforms, group)
}

export function dispose(): void {
  fs?.dispose()
  fs = null
  group = null
}
