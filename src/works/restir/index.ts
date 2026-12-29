// ReSTIR: 등불 수천 개에서 하나를 잘 고르고, 고른 것을 다음 프레임과 이웃에게 물려준다.
//   common.wgsl  uniform 과 자료의 모양
//   restir.wgsl  광선, 고르기, 물려받기 (글 끝에 실린다)
//   show.wgsl    화면에 옮기기
//   lamps.wgsl   등불 그리기
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { createFullscreen, type Fullscreen } from '../_shared/fullscreen'
import commonCode from './common.wgsl?raw'
import restirCode from './restir.wgsl?raw'
import showCode from './show.wgsl?raw'
import lampsCode from './lamps.wgsl?raw'
import notesHtml from './notes.md'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{shader}}', () => escapeHtml(restirCode.trim()))

const values = { mode: 1, lights: 10, tries: 5, temporal: 1, spatial: 1, reach: 24, cap: 20, fair: 1, average: 0, view: 0, walk: 0, move: 1 }

export const params: readonly ParamDef[] = [
  { key: 'mode', label: '방법 (0 아무거나 하나 · 1 골라 뽑기 · 2 모두 더한 정답)', min: 0, max: 2, step: 1, value: values.mode },
  { key: 'lights', label: '등불의 수 (2의 몇 제곱)', min: 3, max: 13, step: 1, value: values.lights },
  { key: 'tries', label: '한 번에 뽑아 볼 후보 (2의 몇 제곱)', min: 0, max: 7, step: 1, value: values.tries },
  { key: 'temporal', label: '지난 프레임에서 물려받기', min: 0, max: 1, step: 1, value: values.temporal },
  { key: 'spatial', label: '이웃 픽셀에서 물려받기', min: 0, max: 1, step: 1, value: values.spatial },
  { key: 'reach', label: '이웃을 찾는 거리 (픽셀)', min: 2, max: 60, step: 1, value: values.reach },
  { key: 'cap', label: '물려받는 수의 한도 (배)', min: 1, max: 200, step: 1, value: values.cap },
  { key: 'fair', label: '고를 수 있었던 이웃만 세기', min: 0, max: 1, step: 1, value: values.fair },
  { key: 'average', label: '프레임을 쌓아 평균 내기', min: 0, max: 1, step: 1, value: values.average },
  { key: 'view', label: '보기 (0 그림 · 1 본 셈인 후보의 수)', min: 0, max: 1, step: 1, value: values.view },
  { key: 'walk', label: '카메라 움직이기', min: 0, max: 1, step: 1, value: values.walk },
  { key: 'move', label: '등불 흔들기', min: 0, max: 1, step: 1, value: values.move },
]

const ALONE = { temporal: 0, spatial: 0 }
// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 등불 천 개
  one: { mode: 0 }, // 아무거나 하나
  answer: { mode: 2, move: 0 }, // 모두 더하면
  pick: { ...ALONE }, // 여럿 가운데 하나
  stream: { ...ALONE, tries: 7 }, // 흘려보내며 고르기
  time: { spatial: 0 }, // 지난 프레임에서
  space: { temporal: 0 }, // 이웃에게서
  both: {}, // 둘을 함께
  bias: { temporal: 0, average: 1, move: 0, reach: 40, fair: 0 }, // 공짜는 없다
  stale: { cap: 200, walk: 1, spatial: 0 }, // 낡은 것
  many: { lights: 13 }, // 팔천 개
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

const DIM: [number, number, number] = [0.6, 0.63, 0.72]
const TAN = 0.5
const MAX_LIGHTS = 8192
const MAX_PIXELS = 420_000

// 종류(0 상자, 1 공), 가운데, 반 크기, 재질
const SHAPES: number[][] = [
  ...[-7, -4.2, -1.4, 1.4].flatMap((z) => [-2.7, 2.7].map((x) => [0, x, 1.5, z, 0.2, 1.5, 0.2, 1])),
  ...[-7, -4.2, -1.4, 1.4].flatMap((z) => [-2.7, 2.7].map((x) => [0, x, 0.09, z, 0.32, 0.09, 0.32, 2])),
  [0, -2.7, 3.1, -2.8, 0.26, 0.12, 4.6, 3],
  [0, 2.7, 3.1, -2.8, 0.26, 0.12, 4.6, 3],
  [0, 0, 1.6, -9, 5, 1.6, 0.2, 1],
  [0, 0, 0.3, -2.6, 0.75, 0.3, 0.75, 2],
  [0, -1.35, 0.28, 0.9, 0.28, 0.28, 0.28, 1],
  [0, 1.5, 0.2, 0.1, 0.35, 0.2, 0.25, 3],
  [1, 0, 1.25, -2.6, 0.65, 0, 0, 4],
  [1, -1.3, 0.78, 0.92, 0.22, 0, 0, 4],
  [1, 1.05, 0.3, 1.6, 0.3, 0, 0, 2],
]
const BOXES = SHAPES.filter((s) => s[0] === 0).length

let fs: Fullscreen | null = null
let deviceRef: GPUDevice | null = null
let uniformBuffer: GPUBuffer | null = null
let lightBuffer: GPUBuffer | null = null
let shapeBuffer: GPUBuffer | null = null
let layout: GPUBindGroupLayout | null = null
let passes: GPUComputePipeline[] = []
let lampPipeline: GPURenderPipeline | null = null
let sized: { w: number; h: number; buffers: GPUBuffer[]; groups: GPUBindGroup[]; show: GPUBindGroup; lamps: GPUBindGroup[] } | null = null
let lamps: { x: number; y: number; z: number; power: number; color: number[]; phase: number; sway: number }[] = []
let made = -1
let frames = 0
let average = 0
let seen = ''
let old: number[] | null = null
let last = 0
let clock = 0
let stroll = 0
let turnX = 0
let turnY = 0

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  deviceRef = device
  const U = GPUBufferUsage
  fs = createFullscreen(canvas, device, gpu, commonCode + showCode, 44)
  uniformBuffer = device.createBuffer({ size: 176, usage: U.UNIFORM | U.COPY_DST })
  lightBuffer = device.createBuffer({ size: MAX_LIGHTS * 32, usage: U.STORAGE | U.COPY_DST })
  shapeBuffer = device.createBuffer({ size: SHAPES.length * 32, usage: U.STORAGE | U.COPY_DST })
  device.queue.writeBuffer(shapeBuffer, 0, new Float32Array(SHAPES.flatMap((s) => [s[1]!, s[2]!, s[3]!, s[0]!, s[4]!, s[5]!, s[6]!, s[7]!])))
  const kinds: GPUBufferBindingType[] = ['uniform', 'read-only-storage', 'read-only-storage', 'storage', 'read-only-storage', 'storage', 'read-only-storage', 'storage', 'storage']
  layout = device.createBindGroupLayout({ entries: kinds.map((type, binding) => ({ binding, visibility: GPUShaderStage.COMPUTE, buffer: { type } })) })
  const module = device.createShaderModule({ code: commonCode + restirCode })
  const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] })
  passes = ['look', 'choose', 'share'].map((entryPoint) => device.createComputePipeline({ layout: pipelineLayout, compute: { module, entryPoint } }))
  const lamp = device.createShaderModule({ code: commonCode + lampsCode })
  lampPipeline = device.createRenderPipeline({
    layout: 'auto',
    primitive: { topology: 'triangle-strip' },
    vertex: { module: lamp, entryPoint: 'vs' },
    fragment: { module: lamp, entryPoint: 'fs', targets: [{ format: gpu.format, blend: { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'zero', dstFactor: 'one' } } }] },
  })
  sized = null
  made = -1
  old = null
  seen = ''
  frames = average = last = clock = stroll = turnX = turnY = 0
}

function hang(): void {
  const n = 2 ** values.lights
  if (made === n) return
  made = n
  let s = 99
  const r = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    let v = s ^ (s >>> 15)
    v = Math.imul(v, 0x2c1b3c6d) >>> 0
    return ((v ^ (v >>> 13)) >>> 0) / 2 ** 32
  }
  const colors = [[1, 0.55, 0.2], [1, 0.72, 0.38], [1, 0.3, 0.22], [0.35, 0.65, 1], [0.5, 1, 0.6], [0.85, 0.45, 1]]
  lamps = Array.from({ length: n }, (_, i) => {
    const rows = 14
    const row = i % rows
    const t = (Math.floor(i / rows) + r() * 0.6) / Math.ceil(n / rows)
    const warm = r()
    const color = colors[row % 3 === 2 ? 3 + (Math.floor(row / 3) % 3) : row % 3 === 0 ? 0 : 1]!.map((c) => c * (0.85 + 0.15 * warm))
    const power = (46 / n) * (0.35 + 1.9 * r() ** 2)
    if (i % 9 === 4) return { x: (r() - 0.5) * 5, y: 0.12 + r() * 0.5, z: -8 + r() * 11, power, color, phase: r() * 6.28, sway: 0.25 } // 바닥 가까이의 반딧불
    const z = -7.6 + (row / (rows - 1)) * 10
    const slope = ((row * 7) % 5) * 0.25 - 0.5
    return { x: -2.6 + 5.2 * t, y: 2.95 - 1.05 * (1 - (2 * t - 1) ** 2) * (0.6 + ((row * 3) % 4) * 0.2), z: z + slope * (t - 0.5) * 2, power, color, phase: row + t * 2, sway: 0.07 }
  })
}

function resize(): void {
  const f = fs!
  const k = Math.min(1, Math.sqrt(MAX_PIXELS / (f.w * f.h)))
  const w = Math.max(8, Math.floor(f.w * k))
  const h = Math.max(8, Math.floor(f.h * k))
  if (sized && sized.w === w && sized.h === h) return
  sized?.buffers.forEach((b) => b.destroy())
  const device = deviceRef!
  const make = (bytes: number) => device.createBuffer({ size: w * h * bytes, usage: GPUBufferUsage.STORAGE })
  const [s0, s1, fresh, k0, k1, image] = [make(32), make(32), make(16), make(16), make(16), make(16)] as const
  const group = (l: GPUBindGroupLayout, list: GPUBuffer[]) => device.createBindGroup({ layout: l, entries: list.map((buffer, binding) => ({ binding, resource: { buffer } })) })
  sized = {
    w,
    h,
    buffers: [s0, s1, fresh, k0, k1, image],
    groups: [
      group(layout!, [uniformBuffer!, lightBuffer!, shapeBuffer!, s0, s1, fresh, k1, k0, image]),
      group(layout!, [uniformBuffer!, lightBuffer!, shapeBuffer!, s1, s0, fresh, k0, k1, image]),
    ],
    show: f.bindGroup([{ binding: 1, resource: { buffer: image } }]),
    lamps: [s0, s1].map((s) => group(lampPipeline!.getBindGroupLayout(0), [uniformBuffer!, lightBuffer!, s])),
  }
  average = 0
  old = null
}

export function frame(time: number): void {
  if (!fs || !deviceRef) return
  const dt = Math.max(0, Math.min(time - last, 0.05))
  last = time
  if (values.move === 1) clock += dt
  if (values.walk === 1) stroll += dt
  const m = Math.min(fs.w, fs.h)
  turnX = Math.max(-0.9, Math.min(0.9, turnX - (fs.pointer.dx / m) * 1.2))
  turnY = Math.max(-0.25, Math.min(0.6, turnY + (fs.pointer.dy / m) * 0.9))
  hang()
  resize()
  const { w, h } = sized!

  const data = new Float32Array(made * 8)
  lamps.forEach((l, i) => {
    const s = Math.sin(clock * 1.1 + l.phase) * l.sway
    const c = Math.cos(clock * 0.9 + l.phase * 1.7) * l.sway
    data.set([l.x + (l.sway > 0.2 ? s : 0), l.y + (l.sway > 0.2 ? c * 0.3 : c * 0.15), l.z + (l.sway > 0.2 ? c : s), l.power, ...l.color, 0], i * 8)
  })
  deviceRef.queue.writeBuffer(lightBuffer!, 0, data)

  const wide = fs.w / fs.h
  const tan = TAN * Math.max(1, 0.9 / wide)
  const a = turnX + Math.sin(stroll * 0.7) * 0.45
  const b = 0.1 + turnY
  const far = 6.6
  const middle = [0, 1.15, -1.9]
  const f = [-Math.sin(a) * Math.cos(b), -Math.sin(b), -Math.cos(a) * Math.cos(b)]
  const eye = middle.map((v, i) => v - f[i]! * far)
  const right = [Math.cos(a), 0, -Math.sin(a)]
  const up = [right[1]! * f[2]! - right[2]! * f[1]!, right[2]! * f[0]! - right[0]! * f[2]!, right[0]! * f[1]! - right[1]! * f[0]!]
  const now = [eye, right, up, f]
  const key = JSON.stringify([values, now.flat().map((v) => v.toFixed(5)), values.move === 1 ? clock : 0])
  if (key !== seen) average = 0
  seen = key
  const before = old ?? now.flat()
  const keep = old ? values.temporal : 0
  const uniforms = new Float32Array([
    ...eye, tan, ...right, wide, ...up, frames % 65536, ...f, made,
    ...before.slice(0, 3), 2 ** values.tries, ...before.slice(3, 6), values.mode, ...before.slice(6, 9), keep, ...before.slice(9, 12), values.spatial,
    w, h, (values.reach * w) / 700, values.cap, values.fair, values.view, BOXES, SHAPES.length - BOXES,
    fs.w, fs.h, values.mode === 2 || values.average === 1 ? average : 0, 0,
  ])
  old = now.flat()
  deviceRef.queue.writeBuffer(uniformBuffer!, 0, uniforms)
  const parity = frames % 2
  const encoder = deviceRef.createCommandEncoder()
  const pass = encoder.beginComputePass()
  pass.setBindGroup(0, sized!.groups[parity]!)
  for (const p of passes) {
    pass.setPipeline(p)
    pass.dispatchWorkgroups(Math.ceil(w / 8), Math.ceil(h / 8))
  }
  pass.end()
  deviceRef.queue.submit([encoder.finish()])
  frames++
  average++

  fs.info(0, `등불 ${made.toLocaleString()}개`)
  if (values.mode === 2) fs.info(1, average * 16 >= made ? '모두 더했다' : `${Math.min(made, average * 16).toLocaleString()}개까지 더했다`, DIM)
  else if (values.mode === 0) fs.info(1, '픽셀마다 아무거나 하나', DIM)
  else fs.info(1, `후보 ${2 ** values.tries}개${values.temporal ? ' · 지난 프레임' : ''}${values.spatial ? ' · 이웃' : ''}${values.average ? ` · ${average}장 평균` : ''}`, DIM)
  fs.draw(uniforms, sized!.show, (p) => {
    p.setPipeline(lampPipeline!)
    p.setBindGroup(0, sized!.lamps[parity]!)
    p.draw(4, made)
  })
}

export function dispose(): void {
  fs?.dispose()
  sized?.buffers.forEach((b) => b.destroy())
  sized = null
  fs = null
  deviceRef = null
}
