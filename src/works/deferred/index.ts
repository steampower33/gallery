// 포워드와 디퍼드 렌더링. 광원이 많은 장면에서 G-버퍼와, 조명 계산 횟수의 차이를 본다.
//   deferred.wgsl  G-버퍼 흉내, 조명 패스, 횟수 세기 (글 끝에 실린다)
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { createFullscreen, type Fullscreen } from '../_shared/fullscreen'
import shaderCode from './deferred.wgsl?raw'
import notesHtml from './notes.md'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{shader}}', () => escapeHtml(shaderCode.trim()))

const values = {
  view: 0, // 0 결과, 1 바탕색, 2 법선, 3 깊이, 4 조명 계산 횟수
  lights: 24,
  radius: 2.6,
  mode: 0, // 0 포워드, 1 디퍼드, 2 디퍼드 + 광원 범위
  glass: 0, // 0 없음, 1 따로 그려 섞음, 2 G-버퍼에 적음
  spin: 1,
}

export const params: readonly ParamDef[] = [
  { key: 'view', label: '보기 (0 결과 · 1 바탕색 · 2 법선 · 3 깊이 · 4 계산 횟수)', min: 0, max: 4, step: 1, value: values.view },
  { key: 'lights', label: '광원의 수', min: 1, max: 64, step: 1, value: values.lights },
  { key: 'radius', label: '광원이 닿는 거리', min: 0.8, max: 6, step: 0.1, value: values.radius },
  { key: 'mode', label: '세는 방식 (0 포워드 · 1 디퍼드 · 2 디퍼드+범위)', min: 0, max: 2, step: 1, value: values.mode },
  { key: 'glass', label: '유리판 (0 없음 · 1 따로 섞음 · 2 G-버퍼에)', min: 0, max: 2, step: 1, value: values.glass },
  { key: 'spin', label: '광원 움직이기', min: 0, max: 1, step: 1, value: values.spin },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 광원이 많은 장면
  forward: { view: 4, mode: 0 }, // 포워드의 비용
  gbuffer: { view: 1 }, // G-버퍼
  lighting: { view: 0 }, // 조명 패스
  cost: { view: 4, mode: 1 }, // 디퍼드의 비용
  volumes: { view: 4, mode: 2 }, // 광원의 범위만
  many: { view: 0, lights: 64, radius: 1.8 }, // 광원을 늘리면
  glass: { view: 0, glass: 2, lights: 16, radius: 3.5 }, // 반투명
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

const VIEW = ['결과', 'G-버퍼: 바탕색', 'G-버퍼: 법선', 'G-버퍼: 깊이']
const MODE = ['포워드: 겹친 표면 수 × 광원 수', '디퍼드: 보이는 표면 하나 × 광원 수', '디퍼드: 그 픽셀을 덮는 광원만']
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
  if (values.view === 4) {
    fs.info(0, MODE[values.mode]!)
    fs.info(1, `파랑은 적게, 빨강은 많이 (빨강 = ${values.lights * 3}번 이상)`, DIM)
  } else {
    fs.info(0, `${VIEW[values.view]} · 광원 ${values.lights}개`)
    if (values.glass > 0) fs.info(1, values.glass === 1 ? '유리판: 조명 뒤에 따로 그려 섞음' : '유리판: G-버퍼에 적음', DIM)
  }
  uniforms.set([fs.w, fs.h, time, values.view, values.lights, values.radius, values.mode, values.glass, values.spin])
  fs.draw(uniforms, group)
}

export function dispose(): void {
  fs?.dispose()
  fs = null
  group = null
}
