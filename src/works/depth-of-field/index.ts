// 피사계 심도와 모션 블러. 렌즈에 크기가 있고 셔터가 잠깐 열려 있어서 생기는 흐림을 기준과 싼 방법으로 견준다.
//   lens.wgsl  장면, 기준(광선 흩뿌리기), 번지는 크기, 모으기 (글 끝에 실린다)
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { createPasses, type Passes } from '../_shared/passes'
import shaderCode from './lens.wgsl?raw'
import notesHtml from './notes.md'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{shader}}', () => escapeHtml(shaderCode.trim()))

const TILE = 32 // lens.wgsl 의 TILE 과 같아야 한다

const values = {
  mode: 0, // 0 피사계 심도, 1 모션 블러
  method: 1, // 0 흐림 없음, 1 기준, 2 단순하게 모으기, 3 앞뒤를 따져 모으기
  view: 0,
  focus: 4,
  aperture: 0.16,
  blades: 0,
  rays: 48,
  shutter: 180, // 셔터가 열린 각도
  fps: 24,
  pan: 0,
  play: 1,
}

export const params: readonly ParamDef[] = [
  { key: 'mode', label: '흐림 (0 피사계 심도 · 1 모션 블러)', min: 0, max: 1, step: 1, value: values.mode },
  { key: 'method', label: '방법 (0 없음 · 1 기준 · 2 단순 · 3 앞뒤 따지기)', min: 0, max: 3, step: 1, value: values.method },
  { key: 'view', label: '보기 (0 결과 · 1 번지는 크기 · 2 움직임)', min: 0, max: 2, step: 1, value: values.view },
  { key: 'focus', label: '초점 거리(m)', min: 1.2, max: 18, step: 0.1, value: values.focus },
  { key: 'aperture', label: '렌즈 구멍의 지름(m)', min: 0, max: 0.4, step: 0.01, value: values.aperture },
  { key: 'blades', label: '조리개 날 (0 이면 둥글다)', min: 0, max: 9, step: 1, value: values.blades },
  { key: 'rays', label: '기준의 광선 수', min: 4, max: 128, step: 4, value: values.rays },
  { key: 'shutter', label: '셔터 각도', min: 0, max: 360, step: 10, value: values.shutter },
  { key: 'pan', label: '카메라 돌리기', min: 0, max: 1, step: 1, value: values.pan },
  { key: 'play', label: '움직이기', min: 0, max: 1, step: 1, value: values.play },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  pinhole: { method: 0 }, // 모든 것이 또렷하다
  lens: { method: 1 }, // 렌즈에는 크기가 있다
  focus: { method: 1, focus: 1.7 }, // 초점을 옮긴다
  aperture: { method: 1, aperture: 0.32 }, // 구멍의 크기
  bokeh: { method: 1, focus: 1.7, aperture: 0.2, blades: 6, rays: 128 }, // 빛망울
  coc: { method: 0, view: 1 }, // 번지는 크기
  naive: { method: 2, focus: 5.6, aperture: 0.3 }, // 단순하게 모으기
  careful: { method: 3, focus: 5.6, aperture: 0.3 }, // 앞뒤를 따진다
  shutter: { mode: 1, method: 1 }, // 셔터가 열려 있는 동안
  angle: { mode: 1, method: 1, shutter: 360 }, // 셔터 각도
  velocity: { mode: 1, method: 0, view: 2, pan: 1 }, // 움직임을 적어 둔다
  smear: { mode: 1, method: 2 }, // 제 움직임대로만
  tiles: { mode: 1, method: 3 }, // 둘레의 움직임까지
  free: { method: 3, blades: 6 },
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

const METHOD = ['흐림 없음', '기준: 광선 흩뿌리기', '단순하게 모으기', '앞뒤를 따져 모으기']
let passes: Passes | null = null
const SLOW = 0.12 // 번진 모양이 보이도록 장면을 느리게 돌린다. 번지는 양은 제 속도로 계산한다.
let clock = 0.35
let last = 0

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  passes = createPasses(canvas, device, gpu, shaderCode)
}

export function frame(time: number): void {
  const p = passes
  if (!p) return
  if (values.play === 1) clock += Math.min(time - last, 0.1) * SLOW
  last = time
  // 화면 배율만큼 줄여서 계산한다. 기준은 픽셀마다 광선이 수십 개라 무겁다.
  const scale = Math.max(1, p.dpr)
  const w = Math.ceil(p.w / scale)
  const h = Math.ceil(p.h / scale)
  const blades = values.blades >= 3 ? values.blades : 0
  const uniforms = [
    w, h, values.mode, clock,
    values.focus, values.aperture, blades, values.rays,
    values.shutter / 360 / values.fps, values.pan, values.method === 3 ? 1 : 0, values.view,
    p.w, p.h, Math.min(60, Math.min(w, h) * 0.075), 0,
  ]
  const sharp = p.image('sharp', w, h)
  const spread = p.image('spread', w, h)
  p.run('sharp', [], sharp, uniforms)
  p.run('spread', [sharp], spread, uniforms)
  let result = sharp
  if (values.method === 1) {
    result = p.image('result', w, h)
    p.run('truth', [], result, uniforms)
  } else if (values.method >= 2) {
    const tile = p.image('tile', w / TILE, h / TILE)
    const near = p.image('near', w / TILE, h / TILE)
    p.run('tile', [sharp, spread], tile, uniforms)
    p.run('neighbour', [sharp, spread, tile], near, uniforms)
    result = p.image('result', w, h)
    p.run('gather', [sharp, spread, near], result, uniforms)
  }
  p.run('show', [result, spread], null, uniforms)

  p.info(0, METHOD[values.method]! + (values.method === 1 ? ` (픽셀 하나에 ${values.rays}개)` : ''))
  p.info(
    1,
    values.view === 1
      ? '빨강: 초점보다 가까움 · 파랑: 초점보다 멂'
      : values.view === 2
        ? '빨강: 오른쪽으로 · 파랑: 왼쪽으로 · 초록: 위아래로'
        : values.mode === 0
          ? `초점 ${values.focus.toFixed(1)}m · 구멍 ${Math.round(values.aperture * 100)}cm`
          : `초당 ${values.fps}장 · 셔터 ${values.shutter}도`,
    [0.6, 0.63, 0.72],
  )
  p.submit()
}

export function dispose(): void {
  passes?.dispose()
  passes = null
}
