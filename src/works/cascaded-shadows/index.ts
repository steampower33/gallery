// CSM 과 VSM. 멀리까지 이어진 기둥 길에서, 섀도 맵을 여러 장으로 나누는 법과 흐리게 걸러 쓰는 법을 본다.
//   cascades.wgsl  구간 나누기, 구간마다의 섀도 맵, VSM (글 끝에 실린다)
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { createFullscreen, type Fullscreen } from '../_shared/fullscreen'
import shaderCode from './cascades.wgsl?raw'
import notesHtml from './notes.md'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{shader}}', () => escapeHtml(shaderCode.trim()))

const values = {
  view: 0, // 0 장면, 1 위에서 본 그림
  cascades: 3,
  lambda: 0.7, // 나누는 법
  size: 256, // 섀도 맵 한 장의 해상도
  mode: 1, // 0 한 칸, 1 PCF, 2 VSM
  blur: 3, // VSM 흐림 폭
  bleed: 0, // 빛 샘 줄이기
  tint: 0, // 구간마다 색
  snap: 1, // 텍셀 단위로 맞추기
  move: 0, // 카메라가 앞뒤로 움직이는가
}

export const params: readonly ParamDef[] = [
  { key: 'view', label: '그림 (0 장면 · 1 위에서 본 그림)', min: 0, max: 1, step: 1, value: values.view },
  { key: 'cascades', label: '구간의 수', min: 1, max: 4, step: 1, value: values.cascades },
  { key: 'lambda', label: '나누는 법 (0 같은 간격 · 1 로그)', min: 0, max: 1, step: 0.05, value: values.lambda },
  { key: 'size', label: '섀도 맵 한 장의 해상도', min: 32, max: 1024, step: 32, value: values.size },
  { key: 'mode', label: '거르는 법 (0 없음 · 1 PCF · 2 VSM)', min: 0, max: 2, step: 1, value: values.mode },
  { key: 'blur', label: 'VSM 흐림 폭 (텍셀)', min: 1, max: 6, step: 1, value: values.blur },
  { key: 'bleed', label: 'VSM 빛 샘 줄이기', min: 0, max: 0.8, step: 0.05, value: values.bleed },
  { key: 'tint', label: '구간마다 색', min: 0, max: 1, step: 1, value: values.tint },
  { key: 'snap', label: '텍셀 단위로 맞추기', min: 0, max: 1, step: 1, value: values.snap },
  { key: 'move', label: '카메라 움직이기', min: 0, max: 1, step: 1, value: values.move },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  single: { cascades: 1, mode: 0 }, // 한 장으로는
  top: { cascades: 1, view: 1 }, // 위에서 보면
  split: { cascades: 3, tint: 1, mode: 0 }, // 나눈다
  topsplit: { cascades: 3, tint: 1, view: 1 }, // 위에서 본 구간들
  scheme: { cascades: 4, tint: 1, lambda: 0 }, // 나누는 법
  swim: { cascades: 3, mode: 0, snap: 0, move: 1, size: 128 }, // 일렁임
  vsm: { mode: 2, cascades: 3 }, // 흐리게 걸러 쓰기
  bleed: { mode: 2, cascades: 3, blur: 5 }, // 빛 샘
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

const MODE = ['거르지 않음', 'PCF', 'VSM']
const DIM: [number, number, number] = [0.5, 0.53, 0.62]

let fs: Fullscreen | null = null
let group: GPUBindGroup | null = null
const uniforms = new Float32Array(16)
let angle = 0.45
let height = 1.1

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  fs = createFullscreen(canvas, device, gpu, shaderCode, uniforms.length)
  group = fs.bindGroup()
}

export function frame(time: number): void {
  if (!fs || !group) return
  const ptr = fs.pointer
  if (ptr.down) {
    angle += (ptr.dx / fs.w) * 5
    height = Math.max(0.3, Math.min(1.4, height + (ptr.dy / fs.h) * -2))
  }
  const light = [Math.cos(height) * Math.sin(angle), Math.sin(height), Math.cos(height) * Math.cos(angle)]
  const camZ = 2.5 + (values.move === 1 ? Math.sin(time * 0.25) * 1.5 : 0)

  if (values.view === 1) {
    fs.info(0, '위에서 본 그림: 흰 쐐기가 카메라의 시야')
    fs.info(1, `색 네모가 섀도 맵 ${values.cascades}장이 덮는 범위`, DIM)
  } else {
    fs.info(0, `섀도 맵 ${values.cascades}장 · 각 ${values.size} × ${values.size} · ${MODE[values.mode]}`)
    fs.info(1, values.mode === 2 ? `흐림 폭 ${values.blur} · 빛 샘 줄이기 ${values.bleed.toFixed(2)}` : '끌어서 빛을 옮긴다', DIM)
  }
  uniforms.set([fs.w, fs.h, time, values.view, values.cascades, values.lambda, values.size, values.mode, light[0]!, light[1]!, light[2]!, values.blur, values.bleed, values.tint, values.snap, camZ])
  fs.draw(uniforms, group)
}

export function dispose(): void {
  fs?.dispose()
  fs = null
  group = null
}
