// 시차 매핑. 돌 타일 바닥을 비스듬히 내려다보면서, 텍스처 좌표를 미는 방법들을 견준다.
//   parallax.wgsl  높이 맵을 따라 걷는 셰이더 (글 끝에 실린다)
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { createFullscreen, type Fullscreen } from '../_shared/fullscreen'
import shaderCode from './parallax.wgsl?raw'
import notesHtml from './notes.md'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{shader}}', () => escapeHtml(shaderCode.trim()))

const values = {
  mode: 3, // 0 노멀 매핑만, 1 단순 시차, 2 계단식, 3 시차 가림
  depth: 0.12, // 파인 깊이
  layers: 24, // 층의 수
  shadow: 0, // 그림자
  tilt: 35, // 내려다보는 각도 (도)
  spin: 1, // 카메라가 저절로 도는가
  view: 0, // 단면 그림을 함께 보는가
}

export const params: readonly ParamDef[] = [
  { key: 'mode', label: '방법 (0 노멀 매핑만 · 1 단순 시차 · 2 계단식 · 3 시차 가림)', min: 0, max: 3, step: 1, value: values.mode },
  { key: 'depth', label: '깊이', min: 0, max: 0.3, step: 0.01, value: values.depth },
  { key: 'layers', label: '층의 수', min: 2, max: 48, step: 1, value: values.layers },
  { key: 'shadow', label: '그림자', min: 0, max: 1, step: 1, value: values.shadow },
  { key: 'tilt', label: '내려다보는 각도', min: 10, max: 90, step: 5, value: values.tilt },
  { key: 'spin', label: '저절로 돌기', min: 0, max: 1, step: 1, value: values.spin },
  { key: 'view', label: '단면 그림', min: 0, max: 1, step: 1, value: values.view },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  flat: { mode: 0 }, // 노멀 매핑만으로는
  parallax: { mode: 1, view: 1, spin: 0 }, // 좌표를 민다
  simple: { mode: 1 }, // 단순 시차 매핑
  breaks: { mode: 1, tilt: 15, depth: 0.2 }, // 비스듬하면 무너진다
  steep: { mode: 2, layers: 8, view: 1, spin: 0 }, // 층을 따라 걷는다
  stairs: { mode: 2, layers: 6, tilt: 20 }, // 계단
  pom: { mode: 3, layers: 8, view: 1, spin: 0 }, // 마지막에 보간
  shadow: { mode: 3, shadow: 1 }, // 그림자
  limits: { mode: 3, tilt: 12, depth: 0.25 }, // 한계
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

const MODES = ['노멀 매핑만 (좌표를 밀지 않는다)', '단순 시차 매핑 (한 번에 민다)', '계단식 시차 매핑 (층을 따라 걷는다)', '시차 가림 매핑 (걷고 나서 보간한다)']
const DIM: [number, number, number] = [0.5, 0.53, 0.62]

let fs: Fullscreen | null = null
let group: GPUBindGroup | null = null
const uniforms = new Float32Array(12)
let yaw = 0.5
let last = 0

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  fs = createFullscreen(canvas, device, gpu, shaderCode, uniforms.length)
  group = fs.bindGroup()
  yaw = 0.5
  last = 0
}

export function frame(time: number): void {
  if (!fs || !group) return
  const dt = Math.min(0.1, Math.max(0, time - last))
  last = time
  if (fs.pointer.down) yaw -= (fs.pointer.dx / fs.w) * 4
  else if (values.spin === 1) yaw += dt * 0.25

  fs.info(0, MODES[values.mode]!)
  fs.info(1, `내려다보는 각도 ${values.tilt}도 · 깊이 ${values.depth.toFixed(2)}${values.mode >= 2 ? ` · 층 ${values.layers}개` : ''}`, DIM)
  if (values.view === 1) fs.label(10 * fs.dpr, fs.h * 0.7 + 14 * fs.dpr, '단면: 노란 선이 시선, 점이 찾아낸 자리', DIM, 'l')
  uniforms.set([fs.w, fs.h, time, values.mode, values.depth, values.layers, values.shadow, values.tilt, yaw, values.view])
  fs.draw(uniforms, group)
}

export function dispose(): void {
  fs?.dispose()
  fs = null
  group = null
}
