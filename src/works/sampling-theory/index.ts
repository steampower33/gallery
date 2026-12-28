// 샘플링 이론과 에일리어싱. 띄엄띄엄 재면 왜 없던 무늬가 생기는지, 샘플을 늘리고 흩뜨리고 걸러서 어떻게 줄이는지 본다.
//   sampling.wgsl  파동 그림과, 큰 픽셀로 그림을 찍는 셰이더 (글 끝에 실린다)
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { createFullscreen, type Fullscreen } from '../_shared/fullscreen'
import shaderCode from './sampling.wgsl?raw'
import notesHtml from './notes.md'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{shader}}', () => escapeHtml(shaderCode.trim()))

const values = {
  view: 0, // 0 파동, 1 그림
  freq: 3,
  rate: 48,
  show: 0,
  move: 0,
  scene: 0, // 0 동심원, 1 모서리와 가는 선, 2 체크무늬 바닥
  pix: 4,
  n: 1,
  pattern: 0, // 0 격자, 1 흩뜨림
  kernel: 0, // 0 상자, 1 텐트, 2 가우시안
  dots: 0,
}

export const params: readonly ParamDef[] = [
  { key: 'view', label: '보기 (0 파동 · 1 그림)', min: 0, max: 1, step: 1, value: values.view },
  { key: 'freq', label: '파동의 진동 수', min: 1, max: 40, step: 0.5, value: values.freq },
  { key: 'rate', label: '샘플 수', min: 4, max: 80, step: 1, value: values.rate },
  { key: 'show', label: '샘플이 말하는 파동', min: 0, max: 1, step: 1, value: values.show },
  { key: 'move', label: '움직이기', min: 0, max: 1, step: 1, value: values.move },
  { key: 'scene', label: '그림 (0 동심원 · 1 모서리 · 2 바닥)', min: 0, max: 2, step: 1, value: values.scene },
  { key: 'pix', label: '픽셀의 크기', min: 1, max: 80, step: 1, value: values.pix },
  { key: 'n', label: '픽셀 한 변의 샘플 수', min: 1, max: 8, step: 1, value: values.n },
  { key: 'pattern', label: '샘플 자리 (0 격자 · 1 흩뜨림)', min: 0, max: 1, step: 1, value: values.pattern },
  { key: 'kernel', label: '필터 (0 상자 · 1 텐트 · 2 가우시안)', min: 0, max: 2, step: 1, value: values.kernel },
  { key: 'dots', label: '샘플 자리 보기', min: 0, max: 1, step: 1, value: values.dots },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  wave: {}, // 파동과 샘플
  fewer: { rate: 10 }, // 샘플을 줄여도
  alias: { freq: 9, rate: 10, show: 1 }, // 다른 파동으로 둔갑
  limit: { freq: 5, rate: 10, move: 1 }, // 딱 두 배
  wheel: { freq: 9, rate: 10, show: 1, move: 1 }, // 거꾸로 도는 바퀴
  rings: { view: 1, scene: 0 }, // 없던 동심원
  edge: { view: 1, scene: 1, pix: 10 }, // 계단
  more: { view: 1, scene: 1, pix: 10, n: 4 }, // 샘플을 늘린다
  where: { view: 1, scene: 1, pix: 56, n: 3, dots: 1 }, // 픽셀 안의 샘플
  jitter: { view: 1, scene: 0, n: 2, pattern: 1 }, // 흩뜨린다
  filter: { view: 1, scene: 0, n: 3, kernel: 1 }, // 필터
  floor: { view: 1, scene: 2, pix: 3, move: 1 }, // 움직이면
  free: { view: 1, scene: 2, pix: 3, n: 4, move: 1 },
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

const SCENE = ['동심원', '모서리와 가는 선', '체크무늬 바닥']
const KERNEL = ['상자 필터', '텐트 필터', '가우시안 필터']
const DIM: [number, number, number] = [0.5, 0.53, 0.62]
const WARN: [number, number, number] = [1, 0.72, 0.3]

let fs: Fullscreen | null = null
let group: GPUBindGroup | null = null
const uniforms = new Float32Array(16)
let clock = 0
let last = 0

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  fs = createFullscreen(canvas, device, gpu, shaderCode, uniforms.length)
  group = fs.bindGroup()
}

export function frame(time: number): void {
  if (!fs || !group) return
  if (values.move === 1) clock += Math.min(time - last, 0.1)
  last = time

  if (values.view === 0) {
    const slow = Math.abs(values.freq - Math.round(values.freq / values.rate) * values.rate)
    const enough = values.rate > values.freq * 2
    fs.info(0, `파동 ${values.freq}번 진동 · 샘플 ${values.rate}개`)
    const exact = values.rate === values.freq * 2
    fs.info(1, enough ? '샘플이 진동 수의 두 배보다 많다' : exact ? '딱 두 배 → 파동의 높이를 알 수 없다' : `샘플이 모자란다 → ${slow}번 진동하는 파동으로 보인다`, enough ? DIM : WARN)
  } else {
    const total = values.n * values.n
    fs.info(0, `${SCENE[values.scene]} · 픽셀 하나에 샘플 ${total}개${values.pattern === 1 && total > 0 ? ' (흩뜨림)' : ''}`)
    fs.info(1, `${KERNEL[values.kernel]} · 픽셀 크기 ${values.pix}`, DIM)
  }
  uniforms.set([fs.w, fs.h, clock, values.view, values.freq, values.rate, values.pix * fs.dpr, values.n, values.pattern, values.kernel, values.scene, values.show, clock * 0.8, values.dots, fs.dpr, 0])
  fs.draw(uniforms, group)
}

export function dispose(): void {
  fs?.dispose()
  fs = null
  group = null
}
