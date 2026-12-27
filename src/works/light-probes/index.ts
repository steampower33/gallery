// 라이트 프로브와 라이트맵. 미리 계산한 간접 조명을 표면에 담는 법과 공간에 담는 법을 본다.
//   bake.wgsl  간접 조명, 라이트맵, 프로브를 흉내 내는 셰이더 (글 끝에 실린다)
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { createFullscreen, type Fullscreen } from '../_shared/fullscreen'
import shaderCode from './bake.wgsl?raw'
import notesHtml from './notes.md'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{shader}}', () => escapeHtml(shaderCode.trim()))

const values = {
  mode: 2, // 0 직접 조명만, 1 기준, 2 구운 조명
  lumel: 6, // 1 미터에 루멜 몇 개
  smooth: 1, // 루멜 섞기
  show: 0, // 조명만 보기
  actor: 1, // 공을 놓는가
  ball: 1, // 공의 간접 조명: 0 없음, 1 프로브, 2 기준
  spacing: 1.75, // 프로브 간격
  probes: 0, // 프로브 그리기
  move: 1, // 공이 움직이는가
  pos: 0.5, // 멈췄을 때 공의 자리 (0 빨간 벽 쪽 ~ 1 칸막이 쪽)
}

export const params: readonly ParamDef[] = [
  { key: 'mode', label: '조명 (0 직접만 · 1 기준 · 2 구운 조명)', min: 0, max: 2, step: 1, value: values.mode },
  { key: 'lumel', label: '라이트맵: 1미터에 루멜 수', min: 0.5, max: 16, step: 0.5, value: values.lumel },
  { key: 'smooth', label: '루멜 섞기', min: 0, max: 1, step: 1, value: values.smooth },
  { key: 'show', label: '조명만 보기', min: 0, max: 1, step: 1, value: values.show },
  { key: 'actor', label: '공 놓기', min: 0, max: 1, step: 1, value: values.actor },
  { key: 'ball', label: '공의 간접 조명 (0 없음 · 1 프로브 · 2 기준)', min: 0, max: 2, step: 1, value: values.ball },
  { key: 'spacing', label: '프로브 간격 (미터)', min: 1.25, max: 4.5, step: 0.25, value: values.spacing },
  { key: 'probes', label: '프로브 보기', min: 0, max: 1, step: 1, value: values.probes },
  { key: 'move', label: '공 움직이기', min: 0, max: 1, step: 1, value: values.move },
  { key: 'pos', label: '공의 자리', min: 0, max: 1, step: 0.01, value: values.pos },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  direct: { mode: 0, actor: 0 }, // 직접 조명만
  bounce: { mode: 1, actor: 0 }, // 튕겨 온 빛
  bake: { mode: 2, actor: 0, lumel: 16 }, // 굽는다
  lumel: { mode: 2, actor: 0, lumel: 1, smooth: 0, show: 1 }, // 루멜
  filter: { mode: 2, actor: 0, lumel: 2, smooth: 1, show: 1 }, // 섞기와 해상도
  moving: { mode: 2, ball: 0 }, // 움직이는 물체
  probes: { mode: 2, ball: 1, probes: 1 }, // 프로브
  blend: { mode: 2, ball: 1, probes: 1, move: 0, pos: 0.08 }, // 섞어 쓴다
  sparse: { mode: 2, ball: 1, probes: 1, spacing: 3.5, move: 0, pos: 0.9 }, // 성기면
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

const MODE = ['직접 조명과 상수 주변광', '기준: 픽셀마다 간접 조명을 계산', '구운 조명']
const BALL = ['공: 간접 조명 없음', '공: 프로브', '공: 기준']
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
  if (fs.pointer.down) {
    values.move = 0
    values.pos = Math.max(0, Math.min(1, values.pos + (fs.pointer.dx / fs.w) * 1.6))
  }
  const where = values.move === 1 ? 0.5 + 0.5 * Math.sin(time * 0.35) : values.pos
  const ballX = values.actor === 1 ? -3.2 + where * 3.9 : 100

  if (values.mode === 2) {
    fs.info(0, `라이트맵: 1미터에 루멜 ${values.lumel}개${values.smooth === 1 ? ' · 섞음' : ''}`)
    if (values.actor === 1) fs.info(1, `${BALL[values.ball]}${values.ball === 1 ? ` · 간격 ${values.spacing.toFixed(2)}미터` : ''}`, DIM)
  } else {
    fs.info(0, MODE[values.mode]!)
  }
  uniforms.set([fs.w, fs.h, time, values.mode, values.lumel, values.smooth, values.show, values.ball, values.spacing, values.probes, ballX])
  fs.draw(uniforms, group)
}

export function dispose(): void {
  fs?.dispose()
  fs = null
  group = null
}
