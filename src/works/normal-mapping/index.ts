// 노멀 매핑과 탄젠트 공간. 벽돌 벽과 공에 빛을 비추면서, 법선만 바꿔서 생기는 요철과 접선 공간의 쓸모를 본다.
//   normal.wgsl  높이에서 법선을 구하고 빛을 계산하는 셰이더 (글 끝에 실린다)
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { createFullscreen, type Fullscreen } from '../_shared/fullscreen'
import shaderCode from './normal.wgsl?raw'
import notesHtml from './notes.md'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{shader}}', () => escapeHtml(shaderCode.trim()))

const values = {
  show: 0, // 0 결과, 1 노멀 맵, 2 높이 맵, 3 빛 계산만
  bump: 1, // 노멀 매핑을 쓰는가
  strength: 1, // 울퉁불퉁한 정도
  shape: 0, // 0 벽, 1 공
  tbn: 1, // 접선 공간의 법선을 표면에 맞춰 돌리는가
  orbit: 1, // 빛이 저절로 도는가
}

export const params: readonly ParamDef[] = [
  { key: 'show', label: '보기 (0 결과 · 1 노멀 맵 · 2 높이 맵 · 3 빛만)', min: 0, max: 3, step: 1, value: values.show },
  { key: 'bump', label: '노멀 매핑 (0 끔 · 1 켬)', min: 0, max: 1, step: 1, value: values.bump },
  { key: 'strength', label: '세기', min: 0, max: 3, step: 0.25, value: values.strength },
  { key: 'shape', label: '모양 (0 벽 · 1 공)', min: 0, max: 1, step: 1, value: values.shape },
  { key: 'tbn', label: '접선 공간 변환 (0 끔 · 1 켬)', min: 0, max: 1, step: 1, value: values.tbn },
  { key: 'orbit', label: '빛이 저절로 돌기', min: 0, max: 1, step: 1, value: values.orbit },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  flat: { bump: 0 }, // 그림만 입힌 벽
  bump: { bump: 1 }, // 법선을 바꾸면
  light: { bump: 1, show: 3 }, // 빛 계산만
  map: { show: 1 }, // 노멀 맵
  height: { show: 2 }, // 높이에서 법선으로
  strength: { bump: 1, strength: 2 }, // 세기
  sphere: { shape: 1, tbn: 0 }, // 곡면에 그대로 쓰면
  tbn: { shape: 1, tbn: 1 }, // 접선 공간
  limits: { shape: 1, tbn: 1, strength: 3, orbit: 0 }, // 윤곽은 그대로
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

let fs: Fullscreen | null = null
let group: GPUBindGroup | null = null
const uniforms = new Float32Array(12)
// 빛이 오는 방향 (화면 기준: x 오른쪽, y 위, z 보는 사람 쪽).
let lightX = 0.6
let lightY = 0.5
let held = false

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  fs = createFullscreen(canvas, device, gpu, shaderCode, uniforms.length)
  group = fs.bindGroup()
  held = false
}

const SHOW = ['', '노멀 맵: 접선 공간의 법선을 색으로 적은 것', '높이 맵: 밝을수록 높다', '빛 계산만: 법선과 빛 방향의 내적']
const DIM: [number, number, number] = [0.5, 0.53, 0.62]

export function frame(time: number): void {
  if (!fs || !group) return
  const ptr = fs.pointer
  if (ptr.down) {
    // 누른 자리 쪽에서 빛이 온다.
    held = true
    const s = Math.min(fs.w, fs.h) / 2
    lightX = Math.max(-1.6, Math.min(1.6, (ptr.x - fs.w / 2) / s))
    lightY = Math.max(-1.6, Math.min(1.6, -(ptr.y - fs.h / 2) / s))
  } else if (values.orbit === 1 && !held) {
    lightX = Math.cos(time * 0.7) * 0.9
    lightY = Math.sin(time * 0.7) * 0.9
  }
  if (values.orbit === 1 && !ptr.down) held = false

  // 빛의 자리를 작은 표시로.
  const s = Math.min(fs.w, fs.h) / 2
  fs.label(fs.w / 2 + lightX * s * 0.6, fs.h / 2 - lightY * s * 0.6, '☀', [1, 0.9, 0.5])
  if (values.show === 0) {
    fs.info(0, values.bump === 1 ? `노멀 매핑 켬 · 세기 ${values.strength}` : '노멀 매핑 끔: 표면의 법선이 어디서나 같다')
    if (values.shape === 1) fs.info(1, values.tbn === 1 ? '법선을 표면의 접선 공간에 맞춰 돌렸다' : '접선 공간의 법선을 그대로 썼다 (틀림)', values.tbn === 1 ? DIM : [1, 0.45, 0.38])
    else fs.info(1, '끌면 그 자리에서 빛이 온다', DIM)
  } else {
    fs.info(0, SHOW[values.show]!)
  }
  uniforms.set([fs.w, fs.h, time, values.show, values.bump, values.strength, values.shape, values.tbn, lightX, lightY, 0.55, 0])
  fs.draw(uniforms, group)
}

export function dispose(): void {
  fs?.dispose()
  fs = null
  group = null
}
