// 모션 블러. 셔터가 열린 동안의 움직임을 한 장에 담는다.
//   scene.wgsl  차와 바람개비, 그리고 픽셀마다의 움직임
//   blur.wgsl   타일마다 가장 빠른 움직임, 따라가며 모으기 (글 끝에 실린다)
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { createPasses, type Passes } from '../_shared/passes'
import blurCode from './blur.wgsl?raw'
import notesHtml from './notes.md'
import sceneCode from './scene.wgsl?raw'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{shader}}', () => escapeHtml(blurCode.trim()))

const values = {
  method: 4, // 0 없음, 1 정말로 여러 번 그리기, 2 제 움직임만, 3 이웃 타일과 깊이, 4 두 방향으로
  view: 0, // 0 그림, 1 움직임, 2 타일, 3 이웃 타일
  shutter: 180,
  fps: 24,
  samples: 15,
  cam: 0, // 0 서 있기, 1 옆에서 따라가기, 2 뒤에서 따라가기
  objects: 1,
  stop: 0,
  fan: 1.4,
}

export const params: readonly ParamDef[] = [
  { key: 'method', label: '방법 (0 없음 · 1 여러 번 그리기 · 2 제 움직임만 · 3 이웃까지 · 4 두 방향)', min: 0, max: 4, step: 1, value: values.method },
  { key: 'view', label: '보기 (0 그림 · 1 움직임 · 2 타일 · 3 이웃 타일)', min: 0, max: 3, step: 1, value: values.view },
  { key: 'shutter', label: '셔터가 열린 각 (도)', min: 0, max: 360, step: 10, value: values.shutter },
  { key: 'fps', label: '1초의 프레임 수', min: 8, max: 60, step: 1, value: values.fps },
  { key: 'samples', label: '표본의 수', min: 3, max: 41, step: 2, value: values.samples },
  { key: 'cam', label: '카메라 (0 서 있기 · 1 옆에서 따라가기 · 2 뒤에서 따라가기)', min: 0, max: 2, step: 1, value: values.cam },
  { key: 'objects', label: '물체의 움직임도 셈하기', min: 0, max: 1, step: 1, value: values.objects },
  { key: 'stop', label: '멈추기', min: 0, max: 1, step: 1, value: values.stop },
  { key: 'fan', label: '바람개비가 1초에 도는 수', min: 0, max: 6, step: 0.1, value: values.fan },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: { method: 0 }, // 뚝뚝 끊긴다
  shutter: { method: 1 }, // 셔터
  many: { method: 1, stop: 1 }, // 정말로 여러 번
  motion: { view: 1, stop: 1 }, // 움직임을 적는다
  camera: { view: 1, objects: 0, cam: 1, stop: 1 }, // 카메라의 움직임만
  gather: { method: 2, stop: 1 }, // 제 움직임을 따라
  tile: { view: 3, stop: 1 }, // 이웃의 가장 빠른 움직임
  weights: { method: 3, stop: 1 }, // 누가 앞인가
  twoway: { method: 4, stop: 1 }, // 두 방향
  follow: { cam: 1 }, // 따라가며 찍기
  chase: { cam: 2 }, // 뒤에서
  wheel: { cam: 1, method: 0 }, // 거꾸로 도는 바퀴
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

const DIM = [0.62, 0.66, 0.76] as const
const WARN = [1, 0.55, 0.45] as const
const SPEED = 10
const MANY = 32

let passes: Passes | null = null
let last = 0
let clock = 0
let shown = 0

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  passes = createPasses(canvas, device, gpu, sceneCode + blurCode)
  last = clock = shown = 0
}

export function frame(time: number): void {
  if (!passes) return
  const p = passes
  clock += Math.max(0, Math.min(time - last, 0.1))
  last = time
  // 화면은 자주 갱신되어도 그림은 정한 프레임 수로만 바뀐다
  const now = values.stop === 1 ? 0.01 : Math.floor(clock * values.fps) / values.fps
  shown = now
  const { w, h } = p
  const tile = Math.max(8, Math.round(Math.max(w, h) / 30))
  const u = [w, h, p.dpr, tile, shown, 1 / values.fps, values.shutter / 360, values.samples, values.method, values.view, values.cam, values.objects, values.fan, MANY, SPEED, 0]
  const color = p.image('color', w, h)
  if (values.method === 1 && values.view === 0) {
    p.run('fsMany', [], color, u)
    p.run('fsShow', [color], null, u)
  } else {
    const motion = p.image('motion', w, h)
    const fast = p.image('fast', w / tile, h / tile)
    const near = p.image('near', w / tile, h / tile)
    p.run('fsColor', [], color, u)
    p.run('fsMotion', [], motion, u)
    p.run('fsTile', [motion], fast, u)
    p.run('fsNeighbor', [fast], near, u)
    p.run('fsShow', [color, motion, near, fast], null, u)
  }
  p.submit()

  if (values.view > 0) {
    p.info(0, ['', '움직임: 방향은 색, 빠르기는 밝기', '타일마다 가장 빠른 움직임', '이웃 아홉 타일에서 가장 빠른 움직임'][values.view]!)
    p.info(1, values.objects === 0 ? '카메라가 움직인 것만 셈했다' : values.view > 1 ? `타일 ${tile}픽셀` : '', values.objects === 0 ? WARN : DIM)
  } else {
    p.info(0, ['모션 블러 없음', `한 프레임에 ${MANY}번 그려서 평균`, '제 움직임을 따라 모으기', '이웃의 빠른 움직임을 따라, 앞뒤를 가려서', '두 방향으로 번갈아'][values.method]!)
    p.info(1, `1초에 ${values.fps}장${values.method > 0 ? ` · 셔터 ${values.shutter}도 (${((values.shutter / 360 / values.fps) * 1000).toFixed(0)}ms)` : ''}`, DIM)
  }
}

export function dispose(): void {
  passes?.dispose()
  passes = null
}
