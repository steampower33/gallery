// PBR: 미세면 모델. 공에 빛 하나를 비추고, 반사광을 이루는 세 함수 D, F, G 를 하나씩 본다.
//   pbr.wgsl  Cook-Torrance BRDF 셰이더 (글 끝에 실린다)
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { createFullscreen, type Fullscreen } from '../_shared/fullscreen'
import shaderCode from './pbr.wgsl?raw'
import notesHtml from './notes.md'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{shader}}', () => escapeHtml(shaderCode.trim()))

const values = {
  show: 0, // 0 결과, 1 D, 2 F, 3 G, 4 반사광만, 5 확산만
  rough: 0.4,
  metal: 0,
  grid: 0, // 공 여러 개
  tint: 0, // 바탕색
  sky: 1, // 주변의 빛
  orbit: 1, // 빛이 저절로 도는가
}

export const params: readonly ParamDef[] = [
  { key: 'show', label: '보기 (0 결과 · 1 D · 2 F · 3 G · 4 반사광 · 5 확산)', min: 0, max: 5, step: 1, value: values.show },
  { key: 'rough', label: '거칠기', min: 0, max: 1, step: 0.01, value: values.rough },
  { key: 'metal', label: '금속성', min: 0, max: 1, step: 0.01, value: values.metal },
  { key: 'grid', label: '공 여러 개 (가로 거칠기 · 아래 줄 금속)', min: 0, max: 1, step: 1, value: values.grid },
  { key: 'tint', label: '바탕색 (0 빨강 · 1 금 · 2 구리 · 3 은 · 4 파랑)', min: 0, max: 4, step: 1, value: values.tint },
  { key: 'sky', label: '주변의 빛', min: 0, max: 1, step: 1, value: values.sky },
  { key: 'orbit', label: '빛이 저절로 돌기', min: 0, max: 1, step: 1, value: values.orbit },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  overview: { grid: 1, tint: 1 }, // 두 숫자로 재질을
  microfacet: { rough: 0.5, sky: 0, show: 4 }, // 작은 거울들
  d: { show: 1, sky: 0 }, // 분포
  g: { show: 3, sky: 0, rough: 0.8 }, // 가림
  f: { show: 2, sky: 0 }, // 프레넬
  specular: { show: 4, sky: 0 }, // 셋을 곱한다
  diffuse: { show: 0, sky: 0 }, // 확산과 나눠 갖기
  metal: { metal: 1, tint: 1 }, // 금속
  rough: { grid: 1, tint: 2 }, // 거칠기
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

const SHOW = ['', 'D: 중간 벡터 쪽을 보는 미세면의 양', 'F: 보는 각도에 따른 반사율', 'G: 가려지지 않은 비율', '반사광만', '확산만']
const DIM: [number, number, number] = [0.5, 0.53, 0.62]

let fs: Fullscreen | null = null
let group: GPUBindGroup | null = null
const uniforms = new Float32Array(16)
let lightX = 0.5
let lightY = 0.5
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
    held = true
    const s = Math.min(fs.w, fs.h) / 2
    lightX = Math.max(-1.6, Math.min(1.6, ((ptr.x - fs.w / 2) / s) * 1.3))
    lightY = Math.max(-1.6, Math.min(1.6, (-(ptr.y - fs.h / 2) / s) * 1.3))
  } else if (values.orbit === 1 && !held) {
    lightX = Math.cos(time * 0.5) * 0.9
    lightY = 0.35 + Math.sin(time * 0.5) * 0.55
  }
  if (!ptr.down) held = false

  if (values.grid === 1) {
    fs.info(0, '가로: 거칠기 (왼쪽 매끈 → 오른쪽 거침)')
    fs.info(1, '위 줄: 비금속 · 아래 줄: 금속', DIM)
  } else {
    fs.info(0, values.show === 0 ? `거칠기 ${values.rough.toFixed(2)} · 금속성 ${values.metal.toFixed(2)}` : SHOW[values.show]!)
    fs.info(1, values.show === 0 ? '끌면 그 자리에서 빛이 온다' : `거칠기 ${values.rough.toFixed(2)} · 금속성 ${values.metal.toFixed(2)}`, DIM)
  }
  uniforms.set([fs.w, fs.h, time, values.show, values.rough, values.metal, values.grid, values.tint, lightX, lightY, 0.8, values.sky])
  fs.draw(uniforms, group)
}

export function dispose(): void {
  fs?.dispose()
  fs = null
  group = null
}
