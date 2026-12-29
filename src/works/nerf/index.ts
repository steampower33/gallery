// NeRF. 사진 몇 장만 보고, 신경망 하나가 공간을 통째로 배운다. 학습도 이 페이지에서 GPU 로 한다.
//   scene.wgsl   사진을 찍을 진짜 장면
//   field.wgsl   신경망과 배우는 한 걸음 (글 끝에 실린다)
//   show.wgsl    배운 공간을 그리는 셈
//   screen.wgsl  화면에 놓기
// 설명 글: notes.md

import { createFullscreen, type Fullscreen } from '../_shared/fullscreen'
import type { GpuContext, ParamDef } from '../types'
import fieldCode from './field.wgsl?raw'
import notesHtml from './notes.md'
import sceneCode from './scene.wgsl?raw'
import screenCode from './screen.wgsl?raw'
import showCode from './show.wgsl?raw'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{shader}}', () => escapeHtml(fieldCode.trim()))

const values = {
  view: 0, // 0 나란히, 1 사진첩, 2 광선 하나, 3 단면, 4 깊이
  model: 1, // 0 신경망만, 1 격자를 곁들임
  bands: 5,
  photos: 40,
  sees: 1,
  learn: 1,
  height: -0.2,
  again: 0,
}

export const params: readonly ParamDef[] = [
  { key: 'view', label: '보기 (0 나란히 · 1 사진첩 · 2 광선 하나 · 3 단면 · 4 깊이)', min: 0, max: 4, step: 1, value: values.view },
  { key: 'model', label: '방법 (0 신경망만 · 1 격자를 곁들임)', min: 0, max: 1, step: 1, value: values.model },
  { key: 'bands', label: '물결의 겹수 (신경망만)', min: 0, max: 6, step: 1, value: values.bands },
  { key: 'photos', label: '사진의 수', min: 2, max: 60, step: 1, value: values.photos },
  { key: 'sees', label: '보는 방향을 넣기', min: 0, max: 1, step: 1, value: values.sees },
  { key: 'learn', label: '배우기', min: 0, max: 1, step: 1, value: values.learn },
  { key: 'height', label: '단면의 높이', min: -0.95, max: 0.5, step: 0.01, value: values.height },
  { key: 'again', label: '처음부터 (바꿀 때마다)', min: 0, max: 1, step: 1, value: values.again },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 사진에서 공간을
  photos: { view: 1 }, // 준비물
  field: { view: 3 }, // 공간을 외우는 함수
  ray: { view: 2 }, // 광선 하나
  learn: { model: 0 }, // 틀린 만큼 고치기
  raw: { model: 0, bands: 0 }, // 자리 그대로
  waves: { model: 0, bands: 6 }, // 물결로 바꾸기
  grid: { model: 1 }, // 격자
  sees: { sees: 0 }, // 보는 방향
  few: { photos: 4 }, // 사진이 모자라면
  depth: { view: 4 }, // 깊이
  free: {},
}

let dirty = true
export function setParam(key: string, value: number): void {
  if (!(key in values)) return
  const k = key as keyof typeof values
  if (values[k] !== value && ['model', 'bands', 'photos', 'sees', 'again'].includes(key)) dirty = true
  values[k] = value
}

type V3 = [number, number, number]
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (a: V3): V3 => {
  const l = Math.hypot(...a) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}

const SIDE = 96
const VIEW = 144
const PHOTOS = 60
const TOTAL = 576
const NODES = 16 ** 3 + 32 ** 3 + 64 ** 3
const STEPS = 32

const INS = [10, 16, 16, 17, 8]
const OUTS = [16, 16, 1, 8, 1]

let device: GPUDevice | null = null
let fs: Fullscreen | null = null
let gear: ReturnType<typeof build> | null = null
let small = false
let turn = 0 // 몇 걸음 배웠나
let ticks = 0
let yaw = 0.5
let pitch = 0.42
let mark: [number, number] = [0.42, 0.52]
let heldMark = false
let score = 0 // 못 본 자리에서 본 그림의 점수

let asking = false
let shot = false
let since = 0 // 지난번에 물어본 뒤로 그린 프레임

const ENTRIES = {
  forward: [0, 1, 4, 6, 8],
  march: [0, 6, 7, 12],
  backward: [0, 1, 4, 5, 6, 9],
  gather: [0, 2, 4, 5, 6],
  learn: [0, 1, 2, 3],
  learnGrid: [0, 8, 9, 10],
  snap: [7],
  render: [0, 1, 8, 11, 12],
  probe: [0, 1, 8, 11],
} as const

function build(d: GPUDevice, rays: number) {
  const module = d.createShaderModule({ code: sceneCode + fieldCode + showCode })
  const U = GPUBufferUsage
  const buffer = (size: number, usage = U.STORAGE | U.COPY_DST | U.COPY_SRC) => d.createBuffer({ size, usage })
  const S = rays * STEPS * 16
  const buffers = [
    buffer(128, U.UNIFORM | U.COPY_DST),
    buffer(TOTAL * 64),
    buffer(TOTAL * 64),
    buffer(TOTAL * 128),
    buffer(S * 51),
    buffer(S * 40),
    buffer(S),
    buffer(SIDE * SIDE * PHOTOS * 4),
    buffer(NODES * 16),
    buffer(NODES * 16),
    buffer(NODES * 32),
    buffer((VIEW * VIEW + 256) * 16),
    buffer(16),
  ]
  const pipes = {} as Record<keyof typeof ENTRIES, { pipeline: GPUComputePipeline; group: GPUBindGroup }>
  for (const [name, used] of Object.entries(ENTRIES) as [keyof typeof ENTRIES, readonly number[]][]) {
    const pipeline = d.createComputePipeline({ layout: 'auto', compute: { module, entryPoint: name } })
    pipes[name] = { pipeline, group: d.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: used.map((binding) => ({ binding, resource: { buffer: buffers[binding]! } })) }) }
  }
  return { buffers, pipes, rays, back: buffer(16, U.MAP_READ | U.COPY_DST), screen: null as GPUBindGroup | null }
}

export function init(canvas: HTMLCanvasElement, d: GPUDevice, gpu: GpuContext): void {
  device = d
  small = matchMedia('(pointer: coarse)').matches
  fs = createFullscreen(canvas, d, gpu, sceneCode + screenCode, 36)
  gear = build(d, small ? 512 : 1024)
  gear.screen = fs.bindGroup([{ binding: 1, resource: { buffer: gear.buffers[11]! } }, { binding: 2, resource: { buffer: gear.buffers[7]! } }])
  dirty = true
  shot = false
  asking = false
  ticks = 0
  ;[yaw, pitch] = [0.5, 0.42]
  mark = [0.42, 0.52]
}

function reset(): void {
  dirty = false
  turn = 0
  const [d, g] = [device!, gear!]
  // 가중치는 작은 아무 값에서 시작한다. 들어오는 수가 많을수록 작게
  const w = new Float32Array(TOTAL * 16)
  let at = 0
  for (let l = 0; l < 5; l++) {
    const size = Math.sqrt(6 / (INS[l]! * 4)) * (OUTS[l] === 1 ? 0.3 : 1)
    for (let i = 0; i < INS[l]! * OUTS[l]! * 16; i++) w[at++] = (Math.random() * 2 - 1) * size
  }
  d.queue.writeBuffer(g.buffers[1]!, 0, w)
  const f = new Float32Array(NODES * 4)
  for (let i = 0; i < f.length; i++) f[i] = (Math.random() - 0.5) * 0.02
  d.queue.writeBuffer(g.buffers[8]!, 0, f)
  const encoder = d.createCommandEncoder()
  since = 0
  for (const i of [3, 9, 10, 12]) encoder.clearBuffer(g.buffers[i]!)
  d.queue.submit([encoder.finish()])
}

export function frame(): void {
  if (!device || !fs || !gear) return
  const [d, g, p] = [device, gear, fs.pointer]
  const { w, h, dpr } = fs
  if (dirty) reset()
  ticks++

  // 그림 놓을 자리
  const top = (fs.compact ? 76 : 116) * dpr
  const gap = 14 * dpr
  const beside = values.view === 2 && w > h * 1.3 // 가로로 넓으면 그래프를 그림 옆에 둔다
  const graph = values.view !== 2 ? 0 : beside ? h - top - 40 * dpr : Math.min(h * 0.32, 210 * dpr)
  const room = h - top - gap - (graph && !beside ? graph + 60 * dpr : 0)
  const pair = values.view === 0
  const s = Math.floor(Math.min(room, pair ? (w - gap * 3) / 2 : beside ? w * 0.42 : w - gap * 2))
  const y = top + Math.max(0, (room - s) / 2)
  const a = pair ? [w / 2 - gap / 2 - s, y, s] : [0, 0, 0]
  const b = pair ? [w / 2 + gap / 2, y, s] : [beside ? gap : (w - s) / 2, y, s]

  // 끌면 돌려 보고, 광선 보기에서는 광선을 고른다
  if (p.down && values.view === 2) {
    const q = [(p.x - b[0]!) / b[2]!, (p.y - b[1]!) / b[2]!]
    heldMark ||= q.every((x) => x >= 0 && x <= 1)
    if (heldMark) mark = q.map((x) => Math.min(0.99, Math.max(0.01, x))) as [number, number]
  } else if (p.down) {
    yaw -= (p.dx / Math.min(w, h)) * 3
    pitch = Math.max(0.1, Math.min(1.35, pitch + (p.dy / Math.min(w, h)) * 2.4))
  } else {
    heldMark = false
    if (values.view === 0) yaw += 0.0025
  }
  const eye: V3 = [Math.sin(yaw) * Math.cos(pitch) * 3.3, Math.sin(pitch) * 3.3, Math.cos(yaw) * Math.cos(pitch) * 3.3]
  const f = unit([-eye[0], -0.1 - eye[1], -eye[2]])
  const r = unit(cross(f, [0, 1, 0]))
  const up = cross(r, f)
  const TAN = 0.33

  const go = values.learn === 1 && turn < 20000
  const many = go ? (small ? 1 : 2) : 0
  const uniforms = (seed: number) => {
    const data = new ArrayBuffer(128)
    new Uint32Array(data, 0, 8).set([seed >>> 0, g.rays, STEPS, values.photos, values.model, values.bands, values.sees, turn])
    const slow = Math.pow(0.1, Math.min(1, turn / 8000)) // 갈수록 조심스럽게
    new Float32Array(data, 32).set([0.004 * slow, 0.03 * slow, 0, values.height, ...eye, TAN, ...f, values.view === 3 ? 1 : 0, ...r, 0, ...up, 0])
    return data
  }
  const run = (pass: GPUComputePassEncoder, name: keyof typeof ENTRIES, x: number, y = 1, z = 1) => {
    pass.setPipeline(g.pipes[name].pipeline)
    pass.setBindGroup(0, g.pipes[name].group)
    pass.dispatchWorkgroups(x, y, z)
  }
  if (!shot) {
    shot = true
    const encoder = d.createCommandEncoder()
    const pass = encoder.beginComputePass()
    run(pass, 'snap', SIDE / 8, SIDE / 8, PHOTOS)
    pass.end()
    d.queue.submit([encoder.finish()])
  }
  for (let k = 0; k < many; k++) {
    turn++
    d.queue.writeBuffer(g.buffers[0]!, 0, uniforms(Math.imul(turn, 2654435761)))
    const encoder = d.createCommandEncoder()
    const pass = encoder.beginComputePass()
    const cells = (g.rays * STEPS) / 64
    run(pass, 'forward', cells)
    run(pass, 'march', g.rays / 64)
    run(pass, 'backward', cells)
    run(pass, 'gather', TOTAL)
    run(pass, 'learn', TOTAL / 64)
    if (values.model === 1) run(pass, 'learnGrid', NODES / 64)
    pass.end()
    d.queue.submit([encoder.finish()])
  }
  // 배운 것을 그린다
  const data = uniforms(ticks % 4)
  d.queue.writeBuffer(g.buffers[0]!, 0, data)
  d.queue.writeBuffer(g.buffers[0]!, 112, new Float32Array([...mark, 0, 0]))
  const encoder = d.createCommandEncoder()
  const pass = encoder.beginComputePass()
  if (values.view !== 1) run(pass, 'render', VIEW / 8, Math.ceil(VIEW / 32))
  if (values.view === 2) run(pass, 'probe', 1)
  pass.end()
  since++
  const ask = !asking && ticks % 4 === 0 && since >= 16
  if (ask) {
    encoder.copyBufferToBuffer(g.buffers[12]!, 0, g.back, 0, 16)
    encoder.clearBuffer(g.buffers[12]!)
  }
  d.queue.submit([encoder.finish()])
  if (ask) {
    asking = true
    const frames = since
    since = 0
    g.back.mapAsync(GPUMapMode.READ).then(
      () => {
        const n = new Uint32Array(g.back.getMappedRange())

        score = n[1]! / 65536 / ((frames / 4) * VIEW * VIEW)
        g.back.unmap()
        asking = false
      },
      () => (asking = false),
    )
  }

  const cols = Math.ceil(Math.sqrt((values.photos * w) / Math.max(1, h - top)))
  const rows = Math.ceil(values.photos / cols)
  const cell = Math.min((w - gap * 2) / cols, (h - top - gap) / rows)
  const album = [(w - cell * cols) / 2, top, cell, cols]
  const pq = (x: number) => (x > 0 ? (-10 * Math.log10(x)).toFixed(1) : '–')
  if (values.view === 1) fs.info(0, `사진 ${values.photos}장 · 가로세로 ${SIDE}픽셀`)
  else {
    fs.info(0, `${turn.toLocaleString()}걸음 배웠다`)
    if (values.view !== 3) fs.info(1, turn > 20 ? `못 본 자리에서의 점수 ${pq(score)}dB` : '배우는 중', [1, 0.85, 0.4, 1])
  }
  if (pair) {
    fs.label(a[0]! + s / 2, a[1]! - 10 * dpr, '진짜')
    fs.label(b[0]! + s / 2, b[1]! - 10 * dpr, '배운 것')
  }
  const left = beside ? gap * 2 + s : gap
  if (graph) fs.label((left + w - gap) / 2, h - 14 * dpr, fs.compact ? '파랑 빽빽함 · 노랑 남은 빛 · 막대 보태는 몫' : '가까운 곳 → 먼 곳 · 파랑 빽빽함 · 노랑 남은 빛 · 막대 색에 보태는 몫', [0.62, 0.66, 0.76, 1])
  fs.draw(new Float32Array([w, h, dpr, 0, ...(values.view === 1 ? album : [...a, 0]), ...b, 0, values.view, values.photos, gap, graph, ...mark, left, w - gap, ...eye, TAN, ...f, 0, ...r, 0, ...up, 0]), g.screen!)
}

export function dispose(): void {
  gear?.buffers.forEach((b) => b.destroy())
  gear?.back.destroy()
  gear = null
  fs?.dispose()
  fs = null
  device = null
}
