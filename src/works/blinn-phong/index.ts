// Lambert, Phong, Blinn-Phong. 공과 바닥에 빛 하나를 비추고 주변광·확산·반사광을 하나씩 켜고 끈다.
//   shading.wgsl  조명 계산 셰이더 (글 끝에 실린다)
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { createFullscreen, type Fullscreen } from '../_shared/fullscreen'
import shaderCode from './shading.wgsl?raw'
import notesHtml from './notes.md'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{shader}}', () => escapeHtml(shaderCode.trim()))

const values = {
  ambient: 1,
  diffuse: 1,
  specular: 1,
  model: 1, // 0 Phong, 1 Blinn-Phong
  shininess: 32,
  scene: 0, // 0 공, 1 바닥
  split: 0, // 좌우 비교
  matched: 0, // Blinn-Phong 지수를 네 배로
  normalized: 0, // 반사광 총량 보정
  orbit: 1, // 빛이 저절로 도는가
}

export const params: readonly ParamDef[] = [
  { key: 'ambient', label: '주변광', min: 0, max: 1, step: 1, value: values.ambient },
  { key: 'diffuse', label: '확산', min: 0, max: 1, step: 1, value: values.diffuse },
  { key: 'specular', label: '반사광', min: 0, max: 1, step: 1, value: values.specular },
  { key: 'model', label: '반사광 모델 (0 Phong · 1 Blinn-Phong)', min: 0, max: 1, step: 1, value: values.model },
  { key: 'shininess', label: '지수 (반짝임)', min: 1, max: 256, step: 1, value: values.shininess },
  { key: 'scene', label: '장면 (0 공 · 1 바닥)', min: 0, max: 1, step: 1, value: values.scene },
  { key: 'split', label: '좌우 비교 (왼쪽 Phong · 오른쪽 Blinn-Phong)', min: 0, max: 1, step: 1, value: values.split },
  { key: 'matched', label: 'Blinn-Phong 지수 네 배', min: 0, max: 1, step: 1, value: values.matched },
  { key: 'normalized', label: '반사광 총량 보정', min: 0, max: 1, step: 1, value: values.normalized },
  { key: 'orbit', label: '빛이 저절로 돌기', min: 0, max: 1, step: 1, value: values.orbit },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  ambient: { diffuse: 0, specular: 0 }, // 주변광만
  diffuse: { specular: 0 }, // 확산을 더하면
  specular: { model: 0, ambient: 0, diffuse: 0 }, // 반사광만 (Phong)
  sum: { model: 0 }, // 셋을 더한다
  shininess: { model: 0, shininess: 8 }, // 지수
  blinn: { model: 1 }, // 중간 벡터
  compare: { split: 1, shininess: 16 }, // 나란히
  grazing: { scene: 1, split: 1, shininess: 48 }, // 스치는 각도
  energy: { normalized: 1, shininess: 64 }, // 총량
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

let fs: Fullscreen | null = null
let group: GPUBindGroup | null = null
const uniforms = new Float32Array(16)
let lightX = 0.6
let lightY = 0.6
let held = false
// 바닥 장면의 빛은 끌 때만 움직인다.
let floorX = 0
let floorY = 0.4
const DIM: [number, number, number] = [0.5, 0.53, 0.62]

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  fs = createFullscreen(canvas, device, gpu, shaderCode, uniforms.length)
  group = fs.bindGroup()
  held = false
}

export function frame(time: number): void {
  if (!fs || !group) return
  const ptr = fs.pointer
  if (ptr.down && values.scene === 1) {
    floorX = Math.max(-1.5, Math.min(1.5, ((ptr.x - fs.w / 2) / fs.h) * 3))
    floorY = Math.max(0, Math.min(1.5, (-(ptr.y - fs.h / 2) / fs.h) * 3 + 0.3))
  } else if (ptr.down) {
    held = true
    lightX = Math.max(-1.5, Math.min(1.5, ((ptr.x - fs.w / 2) / fs.h) * 3))
    lightY = Math.max(-0.2, Math.min(1.5, (-(ptr.y - fs.h / 2) / fs.h) * 3 + 0.3))
  } else if (values.orbit === 1 && !held) {
    lightX = Math.cos(time * 0.5) * 0.9
    lightY = 0.55 + Math.sin(time * 0.5) * 0.35
  }
  if (!ptr.down) held = false

  // 바닥 장면에서는 빛이 맞은편 낮은 곳에서 온다. 그래야 반사광이 바닥에 길게 눕는다.
  const light = values.scene === 1 ? [floorX * 0.25, 0.12 + floorY * 0.12, -1] : [lightX, lightY, 0.75]

  const on = [values.ambient && '주변광', values.diffuse && '확산', values.specular && '반사광'].filter(Boolean)
  fs.info(0, on.length ? on.join(' + ') : '빛을 모두 껐다')
  if (values.specular === 1) {
    const name = values.split === 1 ? 'Phong · Blinn-Phong' : values.model === 1 ? 'Blinn-Phong' : 'Phong'
    fs.info(1, `${name} · 지수 ${values.shininess}${values.matched === 1 ? ' (Blinn-Phong은 네 배)' : ''}${values.normalized === 1 ? ' · 총량 보정' : ''}`, DIM)
  } else fs.info(1, '끌면 그 자리에서 빛이 온다', DIM)
  if (values.split === 1) {
    const y = fs.h - (fs.compact ? 18 : 26) * fs.dpr
    fs.label(fs.w * 0.25, y, 'Phong')
    fs.label(fs.w * 0.75, y, 'Blinn-Phong')
  }
  uniforms.set([fs.w, fs.h, time, values.ambient, values.diffuse, values.specular, values.model, values.shininess, light[0]!, light[1]!, light[2]!, values.scene, values.split, values.matched, values.normalized, 0])
  fs.draw(uniforms, group)
}

export function dispose(): void {
  fs?.dispose()
  fs = null
  group = null
}
