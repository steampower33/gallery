// 노이즈. 마구잡이이면서 매끄러운 무늬를 만드는 법과, 그것을 겹치고 비틀어 땅과 구름과 대리석을 만드는 법.
//   noise.wgsl  노이즈 네 가지, 겹치기, 비틀기 (글 끝에 실린다)
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { createFullscreen, type Fullscreen } from '../_shared/fullscreen'
import shaderCode from './noise.wgsl?raw'
import notesHtml from './notes.md'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{shader}}', () => escapeHtml(shaderCode.trim()))

const values = {
  kind: 2, // 0 하얀 잡음, 1 값, 2 펄린, 3 심플렉스, 4 워리
  scale: 6,
  octaves: 1,
  gain: 0.5,
  lacunarity: 2,
  fold: 0,
  warp: 0,
  look: 0, // 0 밝기, 1 땅, 2 대리석, 3 구름, 4 돌담
  grid: 0,
  smoothing: 2,
  move: 0,
}

export const params: readonly ParamDef[] = [
  { key: 'kind', label: '노이즈 (0 하얀 · 1 값 · 2 펄린 · 3 심플렉스 · 4 워리)', min: 0, max: 4, step: 1, value: values.kind },
  { key: 'look', label: '칠하기 (0 밝기 · 1 땅 · 2 대리석 · 3 구름 · 4 돌담)', min: 0, max: 4, step: 1, value: values.look },
  { key: 'scale', label: '화면에 들어가는 칸', min: 1, max: 30, step: 0.5, value: values.scale },
  { key: 'octaves', label: '겹치는 횟수', min: 1, max: 9, step: 1, value: values.octaves },
  { key: 'gain', label: '한 겹마다 세기', min: 0.1, max: 0.9, step: 0.05, value: values.gain },
  { key: 'lacunarity', label: '한 겹마다 촘촘함(배)', min: 1.2, max: 3.5, step: 0.1, value: values.lacunarity },
  { key: 'fold', label: '접어서 능선 만들기', min: 0, max: 1, step: 1, value: values.fold },
  { key: 'warp', label: '자리 비틀기', min: 0, max: 4, step: 0.1, value: values.warp },
  { key: 'smoothing', label: '사이 잇기 (0 곧게 · 1 3차 · 2 5차)', min: 0, max: 2, step: 1, value: values.smoothing },
  { key: 'grid', label: '격자 보기', min: 0, max: 1, step: 1, value: values.grid },
  { key: 'move', label: '움직이기', min: 0, max: 1, step: 1, value: values.move },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  white: { kind: 0 }, // 마구잡이만으로는
  value: { kind: 1, grid: 1 }, // 격자점의 값을 잇는다
  smooth: { kind: 1, smoothing: 0 }, // 어떻게 잇는가
  perlin: { grid: 1 }, // 방향을 둔다
  compare: { scale: 12 }, // 값과 펄린
  simplex: { kind: 3, scale: 9 }, // 삼각형으로
  worley: { kind: 4, grid: 1 }, // 가까운 점까지의 거리
  octaves: { octaves: 6, scale: 4 }, // 겹치기
  terrain: { octaves: 8, scale: 4, look: 1 }, // 땅
  ridge: { octaves: 7, scale: 3, fold: 1, look: 1 }, // 능선
  warp: { octaves: 4, scale: 2.5, warp: 2 }, // 비틀기
  marble: { octaves: 5, scale: 3, look: 2 }, // 대리석
  move: { octaves: 5, scale: 4, look: 3, move: 1 }, // 시간
  free: { octaves: 8, scale: 4, look: 1 },
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

const KIND = ['하얀 잡음', '값 노이즈', '펄린 노이즈', '심플렉스 노이즈', '워리 노이즈']
const DIM: [number, number, number] = [0.6, 0.63, 0.72]

let fs: Fullscreen | null = null
let group: GPUBindGroup | null = null
const uniforms = new Float32Array(16)
let clock = 0
let last = 0
let panX = 0
let panY = 0

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  fs = createFullscreen(canvas, device, gpu, shaderCode, uniforms.length)
  group = fs.bindGroup()
}

export function frame(time: number): void {
  if (!fs || !group) return
  if (values.move === 1) clock += Math.min(time - last, 0.1) * 0.8
  last = time
  if (fs.pointer.down) {
    const unit = Math.min(fs.w, fs.h) / values.scale
    panX -= fs.pointer.dx / unit
    panY -= fs.pointer.dy / unit
  }
  fs.info(0, (values.look === 4 ? '워리 노이즈로 만든 돌담' : KIND[values.kind]!) + (values.octaves > 1 ? ` · ${values.octaves}겹` : ''))
  fs.info(1, values.warp > 0 ? `자리 비틀기 ${values.warp.toFixed(1)}` : '끌면 옮겨 다닌다', DIM)
  uniforms.set([fs.w, fs.h, clock, values.kind, values.scale, values.octaves, values.gain, values.lacunarity, values.fold, values.warp, values.look, values.grid, values.smoothing, fs.dpr, panX, panY])
  fs.draw(uniforms, group)
}

export function dispose(): void {
  fs?.dispose()
  fs = null
  group = null
}
