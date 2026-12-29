// 대기 산란. 공기 알갱이가 빛을 튕기는 것을 걸어가며 더해, 파란 하늘과 붉은 노을을 만든다.
//   sky.wgsl  공기의 짙기, 걷기, 땅과 산 (글 끝에 실린다)
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { createFullscreen, type Fullscreen } from '../_shared/fullscreen'
import shaderCode from './sky.wgsl?raw'
import notesHtml from './notes.md'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{shader}}', () => escapeHtml(shaderCode.trim()))

const values = {
  view: 1, // 0 공기 한 줄, 1 하늘
  length: 5,
  sun: 20,
  day: 0, // 1 이면 해가 저절로 움직인다
  face: 35, // 해에서 몇 도 돌아서서 보는가
  look: 14, // 지평선에서 몇 도 위를 보는가
  height: 0, // 눈의 높이. 0 땅, 그 뒤로 10^x km
  air: 1,
  dust: 1,
  ozone: 1,
  mars: 0,
}

export const params: readonly ParamDef[] = [
  { key: 'view', label: '보기 (0 공기 한 줄 · 1 하늘)', min: 0, max: 1, step: 1, value: values.view },
  { key: 'length', label: '지나는 공기 (머리 위 공기의 몇 배)', min: 0.5, max: 40, step: 0.5, value: values.length },
  { key: 'sun', label: '해의 높이 (도)', min: -12, max: 90, step: 0.5, value: values.sun },
  { key: 'day', label: '해가 저절로 움직이기', min: 0, max: 1, step: 1, value: values.day },
  { key: 'face', label: '보는 쪽 (0 해 쪽 · 180 반대쪽)', min: 0, max: 180, step: 5, value: values.face },
  { key: 'look', label: '고개 (지평선에서 몇 도 위)', min: 0, max: 90, step: 1, value: values.look },
  { key: 'height', label: '눈의 높이 (0 땅 · 1은 10 km · 4는 1만 km)', min: 0, max: 4, step: 0.1, value: values.height },
  { key: 'air', label: '공기 분자의 양', min: 0, max: 5, step: 0.1, value: values.air },
  { key: 'dust', label: '먼지와 물방울의 양', min: 0, max: 12, step: 0.1, value: values.dust },
  { key: 'ozone', label: '오존의 양', min: 0, max: 3, step: 0.1, value: values.ozone },
  { key: 'mars', label: '화성', min: 0, max: 1, step: 1, value: values.mars },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: { day: 1 }, // 하루
  tube: { view: 0 }, // 흰 빛이 공기를 지나면
  blue: { sun: 50, dust: 0, face: 70, look: 45 }, // 파란 하늘
  horizon: { sun: 50, face: 90, dust: 0.3, look: 18 }, // 지평선은 왜 허연가
  sunset: { sun: 2, face: 10 }, // 노을
  dust: { sun: 14, face: 0, dust: 4 }, // 먼지는 희다
  far: { sun: 35, face: 110, dust: 0.4, look: 3 }, // 먼 산
  ozone: { sun: -4, face: 60, look: 30 }, // 오존
  climb: { sun: 25, face: 60, height: 1.6, look: 2 }, // 올라가면
  space: { sun: 12, face: 60, height: 3.3, look: 2 }, // 우주에서
  mars: { mars: 1, sun: 3, face: 0 }, // 화성
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

const DIM: [number, number, number] = [0.6, 0.63, 0.72]
const RAD = Math.PI / 180
const FOV = 0.5

let fs: Fullscreen | null = null
let group: GPUBindGroup | null = null
const uniforms = new Float32Array(16)
let last = 0
let clock = 0
let turnX = 0
let turnY = 0

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  fs = createFullscreen(canvas, device, gpu, shaderCode, uniforms.length)
  group = fs.bindGroup()
  last = clock = turnX = turnY = 0
}

/** 어두워지면 눈이 익듯이 노출을 올린다. */
const exposureFor = (sun: number) => 20 * 10 ** (Math.max(0, 6 - sun) * 0.085 + Math.max(0, -sun) * 0.13)

export function frame(time: number): void {
  if (!fs || !group) return
  clock += Math.min(time - last, 0.1)
  last = time
  const unit = Math.min(fs.w, fs.h)
  turnX -= (fs.pointer.dx / unit) * FOV * 2
  turnY = Math.max(-1, Math.min(1.3, turnY + (fs.pointer.dy / unit) * FOV * 2))
  // 한낮에서 어스름까지를 오간다.
  const sun = values.day === 1 ? 18 + 23 * Math.cos(clock * 0.16) : values.sun
  const mars = values.mars === 1
  const height = values.height <= 0 ? 0.15 : 10 ** values.height
  const radius = mars ? 3390 : 6360
  // 높이 올라갈수록 지평선이 눈높이 아래로 내려간다. 늘 지평선 가까이를 본다.
  const dip = Math.acos(radius / (radius + height))
  const tan = FOV * Math.max(1, (0.7 * fs.h) / fs.w)
  const exposure = height > 20 ? 11 : exposureFor(sun) * (mars ? 0.5 : 1)

  if (values.view === 0) {
    const left = [5.802, 13.558, 33.1].map((b) => Math.exp(-b * 8e-3 * values.length))
    fs.info(0, `머리 위 공기의 ${values.length}배를 지난다`)
    const names = ['빨강', '초록', '파랑']
    left.forEach((v, i) => {
      const y = fs!.h * (0.6 + (0.26 * (i + 0.5)) / 3)
      fs!.label(fs!.w * 0.11, y, names[i]!, [[1, 0.45, 0.38], [0.45, 0.85, 0.5], [0.4, 0.65, 1]][i] as [number, number, number], 'r')
      fs!.label(fs!.w * 0.89, y, `${(v * 100).toFixed(v < 0.1 ? 1 : 0)}%`, [0.9, 0.91, 0.94], 'l')
    })
    fs.label(fs.w * 0.5, fs.h * 0.53, '옆에서 본 빛깔 (튀어 나온 빛)', DIM)
    fs.label(fs.w * 0.5, fs.h * 0.9, '끝까지 살아남은 빛', DIM)
  } else {
    fs.info(0, `해의 높이 ${sun.toFixed(sun < 10 ? 1 : 0)}도` + (height > 1 ? ` · 눈의 높이 ${Math.round(height).toLocaleString()} km` : ''))
    fs.info(1, `${mars ? '화성 · ' : ''}노출 ${(exposure / 20).toFixed(exposure < 200 ? 1 : 0)}배`, DIM)
  }
  uniforms.set([
    fs.w, fs.h, values.view, sun * RAD,
    0, height, values.dust, values.ozone,
    values.air, values.mars, exposure, values.length,
    values.face * RAD + turnX, values.look * RAD - dip + turnY, tan, height < 3 ? 1 : 0,
  ])
  fs.draw(uniforms, group)
}

export function dispose(): void {
  fs?.dispose()
  fs = null
  group = null
}
