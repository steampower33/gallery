// 섀도 매핑과 PCF. 도형 몇 개에 평행한 빛을 비추고, 섀도 맵의 해상도와 편향과 필터를 바꿔 가며 그림자를 본다.
//   shadow.wgsl  섀도 맵을 만들고 견주는 셰이더 (글 끝에 실린다)
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { createFullscreen, type Fullscreen } from '../_shared/fullscreen'
import shaderCode from './shadow.wgsl?raw'
import notesHtml from './notes.md'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{shader}}', () => escapeHtml(shaderCode.trim()))

const values = {
  view: 0, // 0 장면, 1 섀도 맵
  shadow: 1,
  size: 512, // 섀도 맵 해상도
  bias: 0.02, // 깊이 편향
  slope: 1, // 기울기에 따른 편향
  pcf: 2, // 0 한 번, 1 이웃 넷, 2 3×3, 3 4×4
  texels: 0, // 텍셀 경계
  orbit: 1, // 빛이 저절로 도는가
}

export const params: readonly ParamDef[] = [
  { key: 'view', label: '그림 (0 장면 · 1 섀도 맵)', min: 0, max: 1, step: 1, value: values.view },
  { key: 'shadow', label: '그림자', min: 0, max: 1, step: 1, value: values.shadow },
  { key: 'size', label: '섀도 맵 해상도', min: 16, max: 2048, step: 16, value: values.size },
  { key: 'bias', label: '깊이 편향', min: 0, max: 0.5, step: 0.005, value: values.bias },
  { key: 'slope', label: '기울기에 따른 편향', min: 0, max: 1, step: 1, value: values.slope },
  { key: 'pcf', label: '필터 (0 없음 · 1 이웃 넷 · 2 3×3 · 3 4×4)', min: 0, max: 3, step: 1, value: values.pcf },
  { key: 'texels', label: '텍셀 경계 보기', min: 0, max: 1, step: 1, value: values.texels },
  { key: 'orbit', label: '빛이 저절로 돌기', min: 0, max: 1, step: 1, value: values.orbit },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  none: { shadow: 0 }, // 그림자가 없으면
  map: { view: 1, size: 256 }, // 빛에서 본 깊이
  compare: { pcf: 0, size: 1024 }, // 견준다
  acne: { pcf: 0, size: 256, bias: 0, slope: 0 }, // 얼룩
  bias: { pcf: 0, size: 256, bias: 0.3, slope: 0 }, // 편향과 떠 보이는 그림자
  resolution: { pcf: 0, size: 64, texels: 1 }, // 해상도
  pcf: { pcf: 1, size: 64 }, // 견준 결과를 섞는다
  soft: { pcf: 3, size: 128 }, // 넓게 섞는다
  limits: { pcf: 2, size: 128, texels: 1 }, // 한계
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

const PCF = ['필터 없음', '이웃 넷을 섞음', '3×3 PCF', '4×4 PCF']
const DIM: [number, number, number] = [0.5, 0.53, 0.62]

let fs: Fullscreen | null = null
let group: GPUBindGroup | null = null
const uniforms = new Float32Array(16)
let angle = 0.9 // 빛의 방위각
let height = 0.95 // 빛의 높이
let yaw = 0.5
let held = false

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  fs = createFullscreen(canvas, device, gpu, shaderCode, uniforms.length)
  group = fs.bindGroup()
  held = false
}

export function frame(time: number): void {
  if (!fs || !group) return
  const ptr = fs.pointer
  if (ptr.down) {
    // 가로로 끌면 빛이 돌고, 세로로 끌면 빛이 오르내린다.
    held = true
    angle += (ptr.dx / fs.w) * 5
    height = Math.max(0.25, Math.min(1.45, height + (ptr.dy / fs.h) * -2))
  } else if (values.orbit === 1 && !held) {
    angle = 0.9 + Math.sin(time * 0.3) * 0.9
  }
  if (!ptr.down) held = false
  const light = [Math.cos(height) * Math.sin(angle), Math.sin(height), Math.cos(height) * Math.cos(angle)]

  if (values.view === 1) {
    fs.info(0, `섀도 맵: 빛에서 본 깊이 (${values.size} × ${values.size})`)
    fs.info(1, '가까울수록 밝다', DIM)
  } else if (values.shadow === 0) {
    fs.info(0, '그림자 없음')
    fs.info(1, '끌어서 빛을 옮긴다', DIM)
  } else {
    fs.info(0, `섀도 맵 ${values.size} × ${values.size} · ${PCF[values.pcf]}`)
    fs.info(1, `편향 ${values.bias.toFixed(3)}${values.slope === 1 ? ' + 기울기만큼' : ''}`, DIM)
  }
  uniforms.set([fs.w, fs.h, time, values.view, values.shadow, values.size, values.bias, values.pcf, light[0]!, light[1]!, light[2]!, values.texels, yaw, values.slope])
  fs.draw(uniforms, group)
}

export function dispose(): void {
  fs?.dispose()
  fs = null
  group = null
}
