// 업스케일링: 작게 그려서 크게 되살린다.
//   scene.wgsl    놀이공원과 픽셀마다의 움직임
//   upscale.wgsl  키우는 방법들 (글 끝에 실린다)
//   index.ts      패스의 순서, 표본 흔들기
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { createPasses, type Passes } from '../_shared/passes'
import sceneCode from './scene.wgsl?raw'
import upscaleCode from './upscale.wgsl?raw'
import notesHtml from './notes.md'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{shader}}', () => escapeHtml(upscaleCode.trim()))

const values = { method: 3, scale: 2, sharp: 0.6, jitter: 1, follow: 1, clamp: 1, split: 0, zoom: 1, rate: 0, generate: 0, sway: 1, move: 1, speed: 1 }

export const params: readonly ParamDef[] = [
  { key: 'method', label: '키우기 (0 그대로 · 1 부드럽게 · 2 가장자리를 따라 · 3 여러 프레임 · 4 원래 크기로 그리기 · 5 정답)', min: 0, max: 5, step: 1, value: values.method },
  { key: 'scale', label: '가로세로 몇 배로 키우나', min: 1, max: 4, step: 0.5, value: values.scale },
  { key: 'sharp', label: '또렷하게 다듬기', min: 0, max: 1, step: 0.05, value: values.sharp },
  { key: 'jitter', label: '표본의 자리 흔들기', min: 0, max: 1, step: 1, value: values.jitter },
  { key: 'follow', label: '움직임을 따라 과거 찾기', min: 0, max: 1, step: 1, value: values.follow },
  { key: 'clamp', label: '어긋난 과거 끌어당기기', min: 0, max: 1, step: 1, value: values.clamp },
  { key: 'split', label: '왼쪽에 작은 그림을 그대로', min: 0, max: 1, step: 0.05, value: values.split },
  { key: 'zoom', label: '돋보기', min: 1, max: 10, step: 0.5, value: values.zoom },
  { key: 'rate', label: '1초에 그리는 수 (0 이면 화면마다)', min: 0, max: 30, step: 5, value: values.rate },
  { key: 'generate', label: '사이 프레임 끼워 넣기', min: 0, max: 1, step: 1, value: values.generate },
  { key: 'sway', label: '카메라 움직이기', min: 0, max: 1, step: 1, value: values.sway },
  { key: 'move', label: '움직이기', min: 0, max: 1, step: 1, value: values.move },
  { key: 'speed', label: '관람차의 빠르기 (배)', min: 1, max: 12, step: 1, value: values.speed },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: { split: 0.5 }, // 네 배로 불린 그림
  cost: { method: 0, scale: 3, zoom: 3 }, // 픽셀의 값
  blur: { method: 1, sharp: 0, zoom: 3, split: 0.5 }, // 부드럽게 키우기
  edge: { method: 2, sharp: 0, zoom: 3, split: 0.5 }, // 가장자리를 따라
  sharp: { method: 2, sharp: 1, zoom: 3 }, // 또렷하게
  jitter: { method: 0, zoom: 6, move: 0 }, // 조금씩 흔들어 그리기
  gather: { zoom: 6, move: 0, split: 0.5 }, // 모으기
  follow: { follow: 0, zoom: 2 }, // 움직임을 따라
  clamp: { clamp: 0, zoom: 2.5, speed: 8, sway: 0 }, // 유령
  ratio: { scale: 4, zoom: 2 }, // 어디까지 줄일 수 있나
  between: { rate: 10, generate: 1 }, // 사이를 끼워 넣기
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

const DIM: [number, number, number] = [0.6, 0.63, 0.72]
const MAX_PIXELS = 1_100_000

let g: Passes | null = null
let canvasRef: HTMLCanvasElement | null = null
let last = 0
let clock = 0
let walk = 0
let before = { clock: 0, walk: 0 }
let ticks = 0
let owed = 0
let fresh = true
let seen = ''
let count = 0
const focus = { x: 0.5, y: 0.36 }
let listener: ((e: PointerEvent) => void) | null = null

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  g = createPasses(canvas, device, gpu, sceneCode + upscaleCode)
  canvasRef = canvas
  // 돋보기는 누르거나 끄는 자리로 옮긴다
  listener = (e) => {
    if (e.type === 'pointermove' && e.buttons === 0) return
    const r = canvas.getBoundingClientRect()
    focus.x = Math.max(0, Math.min(1, (e.clientX - r.left) / Math.max(1, r.width)))
    focus.y = Math.max(0, Math.min(1, (e.clientY - r.top) / Math.max(1, r.height)))
  }
  canvas.style.touchAction = 'none'
  canvas.addEventListener('pointerdown', listener)
  canvas.addEventListener('pointermove', listener)
  focus.x = 0.5
  focus.y = 0.36
  last = clock = walk = ticks = owed = count = 0
  before = { clock: 0, walk: 0 }
  fresh = true
  seen = ''
}

/** 할턴 수열. 표본의 자리를 고르게 흩뜨린다. */
function halton(i: number, base: number): number {
  let f = 1
  let r = 0
  while (i > 0) {
    f /= base
    r += f * (i % base)
    i = Math.floor(i / base)
  }
  return r
}

export function frame(time: number): void {
  if (!g) return
  const p = g
  const dt = Math.max(0, Math.min(time - last, 0.05))
  last = time

  // 큰 그림의 크기. 화면이 아주 크면 조금 줄여 값을 묶어 둔다
  const k = Math.min(1, Math.sqrt(MAX_PIXELS / (p.w * p.h)))
  const [hw, hh] = [Math.round(p.w * k), Math.round(p.h * k)]
  const scale = values.method >= 4 ? 1 : values.scale
  const [lw, lh] = [Math.max(8, Math.round(hw / scale)), Math.max(8, Math.round(hh / scale))]
  const key = [hw, hh, lw, values.method, values.follow, values.clamp, values.jitter, values.rate, values.move, values.sway].join()
  if (key !== seen) {
    fresh = true
    count = 0
  }
  seen = key

  // 이번에 새로 그리는가. 1초에 그리는 수를 정해 두었으면 때가 되어야 그린다
  const gap = values.rate > 0 ? 1 / values.rate : 0
  owed += dt
  const draw = gap === 0 || fresh || owed >= gap
  const at = (w: number, h: number, more: Partial<Record<string, number | number[]>> = {}) => {
    const v = (name: string, d: number | number[]) => (more[name] ?? d) as number & number[]
    return [
      w, h, ...(v('jitter', [0, 0]) as number[]), clock, before.clock, Math.sin(walk * 0.35) * 0.32 + 0.25, Math.sin(before.walk * 0.35) * 0.32 + 0.25,
      lw, lh, hw, hh, values.sharp, v('follow', values.follow), values.clamp, fresh ? 1 : 0,
      p.w, p.h, values.zoom, values.split, focus.x, focus.y, v('blend', 0), values.method,
      0, hw / hh, values.method === 3 ? 0 : Math.log2(scale), count,
    ]
  }
  if (draw) {
    before = { clock, walk }
    const step = gap === 0 ? dt : gap
    if (values.move === 1) {
      clock += step * values.speed
      if (values.sway === 1) walk += step
    }
    owed = gap === 0 ? 0 : fresh ? 0 : Math.min(owed - gap, gap)
    ticks++
    count++
    const phases = Math.max(8, Math.ceil(8 * scale * scale))
    const i = (ticks % phases) + 1
    const shake = values.jitter === 1 && (values.method === 3 || values.method === 5 || (values.method === 0 && values.zoom > 4))
    const jitter = shake ? [halton(i, 2) - 0.5, halton(i, 3) - 0.5] : [0, 0]
    const u = at(lw, lh, { jitter })
    const low = p.image('low', lw, lh)
    const moves = p.image('moves', lw, lh)
    p.run('scene', [], low, u)
    if (values.method === 3 || values.rate > 0) p.run('motion', [low], moves, u)
    const [a, b] = [ticks % 2, (ticks + 1) % 2]
    const big = p.image(`big${a}`, hw, hh)
    const old = p.image(`big${b}`, hw, hh)
    if (values.method === 3) p.run('gather', [low, moves, old], big, u)
    else if (values.method === 5) p.run('average', [low, old], big, u)
    else p.run(['nearest', 'smoothed', 'edges', '', 'nearest'][values.method]!, [low], big, u)
    const done = p.image(`done${a}`, hw, hh)
    if (values.sharp > 0 && (values.method === 2 || values.method === 3)) p.run('sharpen', [big], done, u)
    else p.run('nearest', [big], done, at(hw, hh).map((v, n) => (n === 8 ? hw : n === 9 ? hh : v)))
    fresh = false
  }
  const [a, b] = [ticks % 2, (ticks + 1) % 2]
  let result = p.image(`done${a}`, hw, hh)
  const u = at(hw, hh)
  if (gap > 0) {
    // 새로 그린 것은 한 박자 늦게 보인다. 그동안 앞엣것과의 사이를 채운다
    const mid = p.image('between', hw, hh)
    p.run('between', [p.image(`done${b}`, hw, hh), result, p.image('moves', lw, lh)], mid, at(hw, hh, { blend: Math.min(1, owed / gap), follow: values.generate }))
    result = mid
  }
  const plain = p.image('plain', hw, hh)
  if (values.split > 0) p.run('nearest', [p.image('low', lw, lh)], plain, u)
  p.run('show', [result, plain], null, u)

  const names = ['픽셀을 그대로 늘리기', '부드럽게 늘리기', '가장자리를 따라 늘리기', '여러 프레임을 모으기', '원래 크기로 그리기', `정답: ${count}번 그려 평균`]
  p.info(0, `${lw} × ${lh} 로 그려 ${hw} × ${hh} 로`)
  p.info(1, values.rate > 0 ? `1초에 ${values.rate}번 그리고 ${values.generate === 1 ? '사이를 끼워 넣기' : '그대로 두기'}` : `${names[values.method]} · 그린 픽셀 ${Math.round((lw * lh * 100) / (hw * hh))}%`, DIM)
  p.submit()
}

export function dispose(): void {
  if (canvasRef && listener) {
    canvasRef.removeEventListener('pointerdown', listener)
    canvasRef.removeEventListener('pointermove', listener)
  }
  g?.dispose()
  g = null
  canvasRef = null
}
