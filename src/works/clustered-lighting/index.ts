// Forward+ 와 클러스터드 라이팅. 화면을 칸으로, 다시 깊이로 나눠서 픽셀마다 살펴볼 광원을 줄이는 법을 본다.
//   clusters.wgsl  타일과 클러스터의 광원 검사, 횟수 그림, 위에서 본 그림 (글 끝에 실린다)
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { createFullscreen, type Fullscreen } from '../_shared/fullscreen'
import shaderCode from './clusters.wgsl?raw'
import notesHtml from './notes.md'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{shader}}', () => escapeHtml(shaderCode.trim()))

const values = {
  view: 0, // 0 결과, 1 광원의 수, 2 위에서 본 그림
  method: 3, // 0 전부, 1 타일, 2 타일 + 깊이 범위, 3 클러스터
  lights: 48,
  radius: 1.8,
  tiles: 18, // 화면 세로를 나누는 칸 수
  slices: 16,
  expo: 1,
  spin: 1,
  grid: 1,
}

export const params: readonly ParamDef[] = [
  { key: 'view', label: '보기 (0 결과 · 1 광원의 수 · 2 위에서 본 그림)', min: 0, max: 2, step: 1, value: values.view },
  { key: 'method', label: '방법 (0 전부 · 1 타일 · 2 타일+깊이 · 3 클러스터)', min: 0, max: 3, step: 1, value: values.method },
  { key: 'lights', label: '광원의 수', min: 1, max: 64, step: 1, value: values.lights },
  { key: 'radius', label: '광원이 닿는 거리', min: 0.8, max: 5, step: 0.1, value: values.radius },
  { key: 'tiles', label: '세로 칸 수', min: 4, max: 40, step: 1, value: values.tiles },
  { key: 'slices', label: '깊이 층 수', min: 2, max: 32, step: 1, value: values.slices },
  { key: 'expo', label: '층 간격 (0 같은 간격 · 1 지수)', min: 0, max: 1, step: 1, value: values.expo },
  { key: 'spin', label: '광원 움직이기', min: 0, max: 1, step: 1, value: values.spin },
  { key: 'grid', label: '칸의 경계', min: 0, max: 1, step: 1, value: values.grid },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  many: { view: 0, grid: 0 }, // 광원이 많은 장면
  all: { view: 1, method: 0 }, // 전부 살피면
  tiles: { view: 1, method: 1 }, // 화면을 칸으로
  depth: { view: 1, method: 2 }, // 깊이 범위
  edge: { view: 1, method: 2, tiles: 9 }, // 깊이가 끊기는 곳
  cluster: { view: 1, method: 3 }, // 깊이로도 자른다
  top: { view: 2, method: 3 }, // 위에서 본 클러스터
  slices: { view: 2, method: 3, expo: 0, slices: 12 }, // 층의 간격
  same: { view: 0, method: 3, grid: 0 }, // 그림은 같다
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

const METHOD = ['모든 광원을 살핌', '타일', '타일 + 깊이 범위', '클러스터']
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
  if (values.view === 0) {
    fs.info(0, `광원 ${values.lights}개 · ${METHOD[values.method]}`)
  } else {
    fs.info(0, `${values.view === 2 ? '위에서 본 그림 · ' : ''}${METHOD[values.method]}: 살펴보는 광원의 수`)
    fs.info(1, '파랑은 적게, 빨강은 많이 (빨강 = 12개 이상)', DIM)
  }
  uniforms.set([fs.w, fs.h, time, values.view, values.method, values.lights, values.radius, values.tiles, values.slices, values.expo, values.spin, values.grid])
  fs.draw(uniforms, group)
}

export function dispose(): void {
  fs?.dispose()
  fs = null
  group = null
}
