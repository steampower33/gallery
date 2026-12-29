// 작은 신경망 셰이더. 수천 개의 수로 된 신경망이 재질 한 벌을 외우고, 픽셀 셰이더 안에서 그 자리에서 풀어낸다.
//   net.wgsl     신경망과 배우는 셈 (글 끝에 실린다)
//   show.wgsl    원본 재질
//   screen.wgsl  화면
// 설명 글: notes.md

import { createFullscreen, type Fullscreen } from '../_shared/fullscreen'
import type { GpuContext, ParamDef } from '../types'
import netCode from './net.wgsl?raw'
import notesHtml from './notes.md'
import screenCode from './screen.wgsl?raw'
import showCode from './show.wgsl?raw'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{shader}}', () => escapeHtml(netCode.trim()))

const values = {
  view: 0, // 0 공, 1 갈래마다, 2 펼친 그림, 3 먼 바닥, 4 곡선
  model: 2, // 0 꺾은선, 1 물결, 2 표와 함께
  width: 32,
  bits: 8,
  shape: 0, // 0 언덕, 1 계단, 2 반짝임
  many: 12,
  filter: 1, // 0 한 점, 1 아무 데나 한 번, 2 열여섯 번
  zoom: 1,
  learn: 1,
  again: 0,
}

export const params: readonly ParamDef[] = [
  { key: 'view', label: '보기 (0 공 · 1 갈래마다 · 2 펼친 그림 · 3 먼 바닥 · 4 곡선)', min: 0, max: 4, step: 1, value: values.view },
  { key: 'model', label: '방법 (0 꺾은선 · 1 물결 · 2 표와 함께)', min: 0, max: 2, step: 1, value: values.model },
  { key: 'width', label: '층의 폭', min: 4, max: 32, step: 4, value: values.width },
  { key: 'bits', label: '표의 수 하나에 쓰는 비트', min: 1, max: 8, step: 1, value: values.bits },
  { key: 'shape', label: '맞출 곡선 (0 언덕 · 1 계단 · 2 반짝임)', min: 0, max: 2, step: 1, value: values.shape },
  { key: 'many', label: '곡선에 쓰는 꺾은선의 수', min: 1, max: 32, step: 1, value: values.many },
  { key: 'filter', label: '먼 곳 (0 한 점 · 1 아무 데나 한 번 · 2 열여섯 번)', min: 0, max: 2, step: 1, value: values.filter },
  { key: 'zoom', label: '펼친 그림의 크기 (배)', min: 1, max: 12, step: 0.5, value: values.zoom },
  { key: 'learn', label: '배우기', min: 0, max: 1, step: 1, value: values.learn },
  { key: 'again', label: '처음부터 (바꿀 때마다)', min: 0, max: 1, step: 1, value: values.again },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 외운 재질
  neuron: { view: 4, model: 0, many: 2 }, // 꺾은선
  curve: { view: 4, model: 0, many: 16 }, // 꺾은선을 더하면
  steep: { view: 4, model: 0, many: 16, shape: 1 }, // 어려운 모양
  image: { view: 2, model: 0 }, // 그림을 외우기
  wave: { view: 2, model: 1 }, // 물결
  table: { view: 2 }, // 표
  channels: { view: 1 }, // 여덟 갈래
  bits: { view: 2, bits: 2, zoom: 3 }, // 눈금
  width: { width: 8 }, // 값
  far: { view: 3, filter: 1 }, // 먼 곳
  free: {},
}

let dirty = true
let dirtyCurve = true
export function setParam(key: string, value: number): void {
  if (!(key in values)) return
  const k = key as keyof typeof values
  if (values[k] !== value) {
    if (['model', 'width', 'bits', 'again'].includes(key)) dirty = true
    if (['model', 'shape', 'many', 'again'].includes(key)) dirtyCurve = true
  }
  values[k] = value
}

const TOTAL = 112
const CELLS = 64 * 64 + 32 * 32
const BATCH = 4096

let device: GPUDevice | null = null
let fs: Fullscreen | null = null
let gear: ReturnType<typeof build> | null = null
let small = false
let turn = 0
let ticks = 0
let split = 0.5
let spin = 0
let tilt = 0.35
let last = 0
let error = 0
let asking = false
let counted = 0
let shot = false

// ---- 곡선 맞추기 (CPU): 꺾은선 몇 개를 더해 곡선 하나를 흉내 낸다 ----
const unit = { w: new Float32Array(32), b: new Float32Array(32), a: new Float32Array(32), c: 0 }
const mom = new Float32Array(97 * 2)
let curveTurn = 0
let curveError = 0
const goal = (x: number) => {
  if (values.shape === 0) return 0.75 * Math.sin(3.4 * x + 0.6) * Math.cos(1.7 * x) + 0.2 * Math.sin(8 * x)
  if (values.shape === 1) return Math.floor((x + 1) * 2.5) % 2 ? 0.75 : -0.6
  return -0.75 + 1.7 * Math.pow(Math.max(0, 1 - (x - 0.25) ** 2 * 2.2), 24) + 0.25 * Math.max(0, 1 - x * x)
}
function resetCurve(): void {
  dirtyCurve = false
  curveTurn = 0
  mom.fill(0)
  unit.c = 0
  const n = values.many
  for (let i = 0; i < 32; i++) {
    const side = Math.random() < 0.5 ? -1 : 1
    const knee = -0.95 + (1.8 * (i + Math.random())) / n
    unit.w[i] = values.model === 1 ? (Math.random() * 2 - 1) * 2 : side * 1.5
    unit.b[i] = values.model === 1 ? Math.random() * 2 - 1 : -side * 1.5 * knee
    unit.a[i] = (Math.random() - 0.5) * 0.3
  }
}
function stepCurve(): void {
  curveTurn++
  const n = values.many
  const g = new Float32Array(97)
  let bad = 0
  for (let s = 0; s < 128; s++) {
    const x = ((s + 0.5) / 128) * 2 - 1
    let y = unit.c
    for (let i = 0; i < n; i++) {
      const z = unit.w[i]! * x + unit.b[i]!
      y += unit.a[i]! * (values.model === 1 ? Math.sin(z * 6) : Math.max(0, z))
    }
    const e = (y - goal(x)) / 128
    bad += e * e * 128
    g[96]! += e
    for (let i = 0; i < n; i++) {
      const z = unit.w[i]! * x + unit.b[i]!
      const d = e * unit.a[i]! * (values.model === 1 ? 6 * Math.cos(z * 6) : z > 0 ? 1 : 0)
      g[i]! += d * x
      g[32 + i]! += d
      g[64 + i]! += e * (values.model === 1 ? Math.sin(z * 6) : Math.max(0, z))
    }
  }
  curveError = bad
  const rate = 0.02 * Math.pow(0.1, Math.min(1, curveTurn / 6000))
  const fix = (k: number, v: number) => {
    const m = (mom[k] = mom[k]! * 0.9 + g[k]! * 0.1)
    const q = (mom[97 + k] = mom[97 + k]! * 0.999 + g[k]! ** 2 * 0.001)
    return v - (rate * (m / (1 - 0.9 ** curveTurn))) / (Math.sqrt(q / (1 - 0.999 ** curveTurn)) + 1e-8)
  }
  for (let i = 0; i < n; i++) {
    unit.w[i] = fix(i, unit.w[i]!)
    unit.b[i] = fix(32 + i, unit.b[i]!)
    unit.a[i] = fix(64 + i, unit.a[i]!)
  }
  unit.c = fix(96, unit.c)
}

const ENTRIES = {
  study: [0, 1, 2, 3, 4, 5, 8, 10],
  gather: [0, 4, 5, 6],
  learn: [0, 1, 6, 7],
  learnTable: [0, 2, 8, 9],
  paint: [3],
} as const

function build(d: GPUDevice) {
  const module = d.createShaderModule({ code: netCode + showCode })
  const U = GPUBufferUsage
  const buffer = (size: number, usage = U.STORAGE | U.COPY_DST | U.COPY_SRC) => d.createBuffer({ size, usage })
  const buffers = [
    buffer(32, U.UNIFORM | U.COPY_DST),
    buffer(TOTAL * 64),
    buffer(CELLS * 16),
    buffer(256 * 256 * 32),
    buffer(BATCH * 20 * 16),
    buffer(BATCH * 18 * 16),
    buffer(TOTAL * 64),
    buffer(TOTAL * 128),
    buffer(CELLS * 16),
    buffer(CELLS * 32),
    buffer(16),
  ]
  const pipes = {} as Record<keyof typeof ENTRIES, { pipeline: GPUComputePipeline; group: GPUBindGroup }>
  for (const [name, used] of Object.entries(ENTRIES) as [keyof typeof ENTRIES, readonly number[]][]) {
    const pipeline = d.createComputePipeline({ layout: 'auto', compute: { module, entryPoint: name } })
    pipes[name] = { pipeline, group: d.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: used.map((binding) => ({ binding, resource: { buffer: buffers[binding]! } })) }) }
  }
  return { buffers, pipes, curve: buffer((64 + 256) * 16), back: buffer(16, U.MAP_READ | U.COPY_DST), screen: null as GPUBindGroup | null }
}

/** 화면 셰이더에는 신경망에서 그릴 때 쓰는 부분만 넣는다. 묶음 번호는 screen.wgsl 의 것을 쓴다. */
const drawingPart = () => netCode.split('// ======== 여기부터는 배울 때만 ========')[0]!.replace(/^@group.*$/gm, '')

export function init(canvas: HTMLCanvasElement, d: GPUDevice, gpu: GpuContext): void {
  device = d
  small = matchMedia('(pointer: coarse)').matches
  fs = createFullscreen(canvas, d, gpu, drawingPart() + screenCode, 16)
  gear = build(d)
  const b = gear.buffers
  gear.screen = fs.bindGroup([b[1]!, b[2]!, b[3]!, b[0]!, gear.curve].map((x, i) => ({ binding: i + 1, resource: { buffer: x } })))
  dirty = dirtyCurve = true
  asking = shot = false
  ticks = last = 0
  ;[split, spin, tilt] = [0.5, 0, 0.35]
}

function reset(): void {
  dirty = false
  turn = counted = error = 0
  const [d, b] = [device!, gear!.buffers]
  const w = new Float32Array(TOTAL * 16)
  const [ins, outs] = [[16, 32, 32], [8, 8, 2]]
  let at = 0
  for (let l = 0; l < 3; l++) {
    // 물결은 시작하는 값에 까다롭다: 첫 층은 1/n, 그다음은 √(6/n)/30
    const size = values.model === 1 ? (l === 0 ? 0.5 : l === 1 ? Math.sqrt(6 / 32) / 30 : 0.1) : Math.sqrt(6 / ins[l]!) * (l === 2 ? 0.3 : 1)
    for (let i = 0; i < ins[l]! * outs[l]! * 4; i++) w[at++] = (Math.random() * 2 - 1) * size
  }
  d.queue.writeBuffer(b[1]!, 0, w)
  const t = new Float32Array(CELLS * 4)
  for (let i = 0; i < t.length; i++) t[i] = 0.5 + (Math.random() - 0.5) * 0.3
  d.queue.writeBuffer(b[2]!, 0, t)
  const encoder = d.createCommandEncoder()
  for (const i of [7, 8, 9, 10]) encoder.clearBuffer(b[i]!)
  d.queue.submit([encoder.finish()])
}

export function frame(time: number): void {
  if (!device || !fs || !gear) return
  const [d, g, p] = [device, gear, fs.pointer]
  const { w, h, dpr } = fs
  const dt = Math.min(0.05, Math.max(0, time - last))
  last = time
  ticks++
  if (dirty) reset()
  if (dirtyCurve) resetCurve()

  // 끌기: 가르는 선 가까이면 선을, 아니면 공을 돌린다
  if (p.down) {
    if (values.view === 0 && Math.abs(p.x - p.dx - split * w) > 40 * dpr) {
      spin -= (p.dx / Math.min(w, h)) * 2
      tilt = Math.max(-1, Math.min(1, tilt + (p.dy / Math.min(w, h)) * 2))
    } else if (values.view === 0 || values.view === 2) split = Math.max(0.02, Math.min(0.98, p.x / w))
  } else if (values.view === 0) spin += dt * 0.15
  if (values.view === 3) spin += dt * 0.25

  const curve = values.view === 4
  const go = values.learn === 1 && !curve && turn < 40000
  const many = go ? (small ? 4 : 10) : 0
  const uniforms = (seed: number) => {
    const data = new ArrayBuffer(32)
    new Uint32Array(data, 0, 5).set([seed >>> 0, BATCH, values.width, turn, values.model])
    const slow = Math.pow(0.05, Math.min(1, turn / 12000))
    new Float32Array(data, 20).set([2 ** values.bits - 1, (values.model === 1 ? 0.0008 : 0.005) * slow, 0.02 * slow])
    return data
  }
  const run = (pass: GPUComputePassEncoder, name: keyof typeof ENTRIES, x: number, y = 1) => {
    pass.setPipeline(g.pipes[name].pipeline)
    pass.setBindGroup(0, g.pipes[name].group)
    pass.dispatchWorkgroups(x, y)
  }
  if (!shot) {
    shot = true
    const encoder = d.createCommandEncoder()
    const pass = encoder.beginComputePass()
    run(pass, 'paint', 32, 32)
    pass.end()
    d.queue.submit([encoder.finish()])
  }
  for (let k = 0; k < many; k++) {
    turn++
    counted++
    d.queue.writeBuffer(g.buffers[0]!, 0, uniforms(Math.imul(turn, 2654435761)))
    const encoder = d.createCommandEncoder()
    const pass = encoder.beginComputePass()
    run(pass, 'study', BATCH / 64)
    run(pass, 'gather', TOTAL)
    run(pass, 'learn', 2)
    if (values.model === 2) run(pass, 'learnTable', CELLS / 64)
    pass.end()
    d.queue.submit([encoder.finish()])
  }
  d.queue.writeBuffer(g.buffers[0]!, 0, uniforms(ticks))
  if (go && !asking && ticks % 12 === 0) {
    asking = true
    const n = counted
    counted = 0
    const encoder = d.createCommandEncoder()
    encoder.copyBufferToBuffer(g.buffers[10]!, 0, g.back, 0, 16)
    encoder.clearBuffer(g.buffers[10]!)
    d.queue.submit([encoder.finish()])
    g.back.mapAsync(GPUMapMode.READ).then(
      () => {
        error = new Uint32Array(g.back.getMappedRange())[0]! / 16384 / Math.max(1, n * BATCH)
        g.back.unmap()
        asking = false
      },
      () => (asking = false),
    )
  }
  if (curve) {
    if (values.learn) for (let k = 0; k < 12; k++) stepCurve()
    const data = new Float32Array((64 + 256) * 4)
    for (let i = 0; i < 32; i++) data.set([unit.w[i]!, unit.b[i]!, unit.a[i]!, 0], i * 4)
    data[32 * 4] = unit.c
    for (let i = 0; i < 256; i++) data[(64 + i) * 4] = goal((i / 255) * 2 - 1)
    d.queue.writeBuffer(g.curve, 0, data)
  }

  // 그림 놓을 자리
  const top = (fs.compact ? 80 : 112) * dpr
  const gap = 16 * dpr
  let box = [0, 0, 1]
  let tall = 1
  if (values.view === 1) {
    const s = Math.min((w - gap * 2) / 5, (h - top - gap - 40 * dpr) / 2)
    box = [(w - s * 5) / 2, top + 24 * dpr + Math.max(0, (h - top - gap - 40 * dpr - s * 2) / 2), s]
  } else if (curve) {
    tall = Math.min(h - top - gap, (w - gap * 2) * 0.8)
    box = [gap, top + (h - top - gap - tall) / 2, w - gap * 2]
  } else {
    const s = Math.min(w - gap * 2, h - top - gap)
    box = [(w - s) / 2, top + (h - top - gap - s) / 2, s]
  }

  const db = (x: number) => (x > 0 ? (-10 * Math.log10(x)).toFixed(1) : '–')
  if (curve) {
    fs.info(0, `${values.model === 1 ? '물결' : '꺾은선'} ${values.many}개 · ${curveTurn.toLocaleString()}걸음`)
    fs.info(1, `평균 어긋남 ${Math.sqrt(curveError).toFixed(3)} · 하양 목표 · 노랑 배운 것`, [1, 0.85, 0.4, 1])
  } else {
    const net = values.width * 16 + values.width ** 2 + values.width * 8
    const bytes = net * 2 + (values.model === 2 ? (CELLS * 4 * values.bits) / 8 : 0)
    fs.info(0, `${(bytes / 1024).toFixed(1)}KB · 원본 ${(256 * 256 * 8) / 1024}KB`)
    fs.info(1, `${turn.toLocaleString()}걸음 · 점수 ${db(error)}dB · 픽셀마다 곱셈 ${net.toLocaleString()}번`, [1, 0.85, 0.4, 1])
  }
  if (values.view === 0 || values.view === 2) {
    fs.label(split * w - 10 * dpr, h - 16 * dpr, '원본', undefined, 'r')
    fs.label(split * w + 10 * dpr, h - 16 * dpr, '신경망', undefined, 'l')
  }
  if (values.view === 1) ['색', '방향', '거칠기', '쇠붙이', '그늘'].forEach((t, i) => fs!.label(box[0]! + box[2]! * (i + 0.5), box[1]! - 12 * dpr, t))
  fs.draw(new Float32Array([w, h, dpr, time, ...box, values.view, split, values.filter, values.many, values.zoom, spin, tilt, tall, ticks % 64]), g.screen!)
}

export function dispose(): void {
  gear?.buffers.forEach((b) => b.destroy())
  gear?.curve.destroy()
  gear?.back.destroy()
  gear = null
  fs?.dispose()
  fs = null
  device = null
}
