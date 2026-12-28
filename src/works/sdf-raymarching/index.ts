// SDF 와 레이 마칭. 도형을 거리 함수로 적고, 그 거리만큼 걸어서 광선이 부딪히는 곳을 찾는다.
//   sdf.wgsl  도형, 짝짓기, 걷기, 그림자 (글 끝에 실린다)
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { createFullscreen, type Fullscreen } from '../_shared/fullscreen'
import shaderCode from './sdf.wgsl?raw'
import notesHtml from './notes.md'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{shader}}', () => escapeHtml(shaderCode.trim()))

const values = {
  view: 2, // 0 거리의 지도, 1 광선 하나, 2 입체
  op: 3,
  k: 0.3,
  repeat: 0,
  twist: 0,
  stride: 1,
  limit: 160,
  heat: 0,
  shadow: 10,
  occlusion: 1,
  move: 1,
}

export const params: readonly ParamDef[] = [
  { key: 'view', label: '보기 (0 거리 지도 · 1 광선 하나 · 2 입체)', min: 0, max: 2, step: 1, value: values.view },
  { key: 'op', label: '짝짓기 (0 합치기 · 1 겹친 곳 · 2 빼기 · 3 부드럽게)', min: 0, max: 3, step: 1, value: values.op },
  { key: 'k', label: '부드럽게 합치는 폭', min: 0.01, max: 1, step: 0.01, value: values.k },
  { key: 'repeat', label: '되풀이하기', min: 0, max: 1, step: 1, value: values.repeat },
  { key: 'twist', label: '비틀기', min: 0, max: 5, step: 0.1, value: values.twist },
  { key: 'stride', label: '걸음에 곱하는 수', min: 0.2, max: 1.5, step: 0.05, value: values.stride },
  { key: 'limit', label: '걸음의 상한', min: 4, max: 300, step: 1, value: values.limit },
  { key: 'heat', label: '걸음 수 보기', min: 0, max: 1, step: 1, value: values.heat },
  { key: 'shadow', label: '그림자의 또렷함 (0 이면 없음)', min: 0, max: 64, step: 1, value: values.shadow },
  { key: 'occlusion', label: '구석을 어둡게', min: 0, max: 1, step: 1, value: values.occlusion },
  { key: 'move', label: '움직이기', min: 0, max: 1, step: 1, value: values.move },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 삼각형이 없는 장면
  field: { view: 0, op: 0 }, // 거리의 지도
  ops: { view: 0, op: 2 }, // 짝짓기
  melt: { view: 0, op: 3 }, // 부드럽게
  march: { view: 1 }, // 거리만큼 걷는다
  solid: { op: 2, shadow: 0, occlusion: 0 }, // 입체로
  heat: { heat: 1 }, // 걸음 수
  shadow: {}, // 부드러운 그림자
  corner: { shadow: 0 }, // 구석
  repeat: { repeat: 1 }, // 되풀이
  twist: { op: 0, twist: 4 }, // 비틀면 거짓말을 한다
  slow: { op: 0, twist: 4, stride: 0.4, limit: 300 }, // 걸음을 줄인다
  free: {},
}

let turnX = 0
let turnY = 0

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

const OP = ['합치기', '겹친 곳만', '빼기', '부드럽게 합치기']
const DIM: [number, number, number] = [0.6, 0.63, 0.72]

let fs: Fullscreen | null = null
let group: GPUBindGroup | null = null
const uniforms = new Float32Array(16)
let clock = 0
let last = 0

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  fs = createFullscreen(canvas, device, gpu, shaderCode, uniforms.length)
  group = fs.bindGroup()
}

export function frame(time: number): void {
  if (!fs || !group) return
  if (values.move === 1) clock += Math.min(time - last, 0.1)
  last = time
  const unit = Math.min(fs.w, fs.h)
  let aim: [number, number]
  if (values.view === 1) {
    // 누르고 있으면 광선이 손가락을 따라가고, 아니면 천천히 훑는다.
    const a = Math.sin(clock * 0.35) * 0.42
    aim = fs.pointer.down
      ? [Math.max(-0.4, (fs.pointer.x - fs.w / 2) / unit), (fs.pointer.y - fs.h / 2) / unit]
      : [-0.45 + Math.cos(a), 0.02 + Math.sin(a)]
    fs.info(0, '광선 하나가 걷는 길')
    fs.info(1, '누르고 끌면 광선의 방향이 바뀐다', DIM)
  } else {
    if (values.view === 2 && fs.pointer.down) {
      turnX -= (fs.pointer.dx / unit) * 3
      turnY = Math.max(-0.3, Math.min(0.9, turnY + (fs.pointer.dy / unit) * 2))
    }
    aim = [0.75 + turnX + Math.sin(clock * 0.2) * 0.25, 0.42 + turnY]
    fs.info(0, values.heat === 1 ? '걸음 수: 어두우면 적고 밝으면 많다' : OP[values.op]!)
    fs.info(1, values.view === 0 ? '파랑: 바깥 · 갈색: 안쪽 · 선 사이는 같은 거리' : `걸음의 상한 ${values.limit} · 걸음에 ${values.stride.toFixed(2)} 곱하기`, DIM)
  }
  // 광선 보기에서는 원이 너무 겹치지 않게 걸음 수를 줄인다.
  const limit = values.view === 1 ? Math.min(values.limit, 40) : values.limit
  const k = values.view === 0 ? values.k * 0.6 : values.k
  uniforms.set([fs.w, fs.h, clock, values.view, values.op, k, values.repeat, values.twist, values.stride, limit, values.heat, values.shadow, values.occlusion, fs.dpr, aim[0], aim[1]])
  fs.draw(uniforms, group)
}

export function dispose(): void {
  fs?.dispose()
  fs = null
  group = null
}
