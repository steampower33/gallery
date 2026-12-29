// 가우시안 스플래팅. 흐릿한 타원체 수만 개를 먼 것부터 겹쳐 그려 장면을 만든다.
//   model.ts   정물 (꽃병, 꽃, 사과, 털공)
//   splat.wgsl  uniform 과 타원체 하나의 모양
//   depth.wgsl  정렬할 거리 적기. 정렬은 ../_shared/sorter
//   draw.wgsl   타원체를 화면의 타원으로 비춰 그리기 (글 끝에 실린다)
//   fit.ts      그림 한 장을 배우기 (글 끝에 실린다)
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { createFullscreen, type Fullscreen } from '../_shared/fullscreen'
import { createSorter, type Sorter } from '../_shared/sorter'
import { createFit, FIELDS, H, picture, W } from './fit'
import { FLOATS, still } from './model'
import fitCode from './fit.ts?raw'
import splatCode from './splat.wgsl?raw'
import depthCode from './depth.wgsl?raw'
import drawCode from './draw.wgsl?raw'
import backCode from './back.wgsl?raw'
import plateCode from './plate.wgsl?raw'
import ringsCode from './rings.wgsl?raw'
import notesHtml from './notes.md'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{shader}}', () => escapeHtml(drawCode.trim())).replace('{{code}}', () => escapeHtml(fitCode.trim()))

const values = {
  scene: 0, // 0 정물, 1 셋만, 2 그림 배우기
  count: 16.5,
  shape: 0,
  size: 1,
  opacity: 1,
  sorted: 1,
  shiny: 1,
  stretch: 3,
  tilt: 30,
  blobs: 256,
  round: 0,
  grow: 1,
  outline: 0,
  again: 0,
  move: 1,
}

export const params: readonly ParamDef[] = [
  { key: 'scene', label: '장면 (0 정물 · 1 셋만 · 2 그림 배우기)', min: 0, max: 2, step: 1, value: values.scene },
  { key: 'count', label: '타원체 수 (2의 몇 제곱)', min: 9, max: 17.5, step: 0.5, value: values.count },
  { key: 'shape', label: '모양 (0 흐릿하게 · 1 점 · 2 딱딱하게)', min: 0, max: 2, step: 1, value: values.shape },
  { key: 'size', label: '크기', min: 0.2, max: 3, step: 0.1, value: values.size },
  { key: 'opacity', label: '진하기', min: 0.1, max: 1, step: 0.05, value: values.opacity },
  { key: 'sorted', label: '먼 것부터 그리기', min: 0, max: 1, step: 1, value: values.sorted },
  { key: 'shiny', label: '보는 쪽에 따라 달라지는 색', min: 0, max: 1, step: 1, value: values.shiny },
  { key: 'stretch', label: '길쭉한 정도 (셋만)', min: 1, max: 8, step: 0.5, value: values.stretch },
  { key: 'tilt', label: '기울기 (도, 셋만)', min: -90, max: 90, step: 5, value: values.tilt },
  { key: 'blobs', label: '타원의 수 (그림 배우기)', min: 16, max: 512, step: 16, value: values.blobs },
  { key: 'round', label: '동그라미만 쓰기', min: 0, max: 1, step: 1, value: values.round },
  { key: 'grow', label: '모자란 곳을 나누기', min: 0, max: 1, step: 1, value: values.grow },
  { key: 'outline', label: '타원의 테두리 보기', min: 0, max: 1, step: 1, value: values.outline },
  { key: 'again', label: '처음부터 다시 배우기', min: 0, max: 9, step: 1, value: values.again },
  { key: 'move', label: '움직이기', min: 0, max: 1, step: 1, value: values.move },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 삼각형이 없는 정물
  points: { shape: 1, count: 15 }, // 점만으로는
  one: { scene: 1 }, // 타원체 하나
  project: { shape: 2, count: 12 }, // 화면에 비추기
  blend: { opacity: 0.15 }, // 겹쳐 쌓기
  sort: { sorted: 0 }, // 순서
  view: { shiny: 0 }, // 보는 쪽에 따라
  fit: { scene: 2, grow: 0, blobs: 128 }, // 그림에서 배운다
  split: { scene: 2, grow: 1, outline: 1 }, // 모자란 곳을 나눈다
  round: { scene: 2, grow: 0, blobs: 256, round: 1, outline: 1 }, // 길쭉해야 하는 까닭
  few: { count: 11 }, // 몇 개면 되는가
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

const DIM: [number, number, number] = [0.6, 0.63, 0.72]
const MAX = Math.ceil(2 ** 17.5)
const NEAR = 0.05
const FAR = 6

let fs: Fullscreen | null = null // 정물
let plate: Fullscreen | null = null // 배우는 그림
let deviceRef: GPUDevice | null = null
let sorter: Sorter | null = null
let splats: GPUBuffer | null = null
let uniformBuffer: GPUBuffer | null = null
let back: GPUBindGroup | null = null
let depthPipeline: GPUComputePipeline | null = null
let depthGroup: GPUBindGroup | null = null
let drawPipeline: GPURenderPipeline | null = null
let drawGroups: GPUBindGroup[] = []
let plateGroup: GPUBindGroup | null = null
let plateUniform: GPUBuffer | null = null
let ringPipeline: GPURenderPipeline | null = null
let ringGroup: GPUBindGroup | null = null
let blobBuffer: GPUBuffer | null = null
let goal: GPUTexture | null = null
let nowTexture: GPUTexture | null = null
let target: Float32Array | null = null
let learner: ReturnType<typeof createFit> | null = null
let learnerKey = ''
let modelKey = ''
let count = 0
let last = 0
let clock = 0
let turnX = 0
let turnY = 0

const seeded = (seed: number) => () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  let v = seed ^ (seed >>> 15)
  v = Math.imul(v, 0x2c1b3c6d) >>> 0
  return ((v ^ (v >>> 13)) >>> 0) / 2 ** 32
}

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  deviceRef = device
  const U = GPUBufferUsage
  fs = createFullscreen(canvas, device, gpu, splatCode + backCode, 24)
  back = fs.bindGroup()
  uniformBuffer = device.createBuffer({ size: 96, usage: U.UNIFORM | U.COPY_DST })
  splats = device.createBuffer({ size: MAX * FLOATS * 4, usage: U.STORAGE | U.COPY_DST })
  sorter = createSorter(device, MAX)
  const depth = device.createShaderModule({ code: splatCode + depthCode })
  depthPipeline = device.createComputePipeline({ layout: 'auto', compute: { module: depth, entryPoint: 'depth' } })
  const group = (layout: GPUBindGroupLayout, buffers: GPUBuffer[]) => device.createBindGroup({ layout, entries: buffers.map((buffer, binding) => ({ binding, resource: { buffer } })) })
  depthGroup = group(depthPipeline.getBindGroupLayout(0), [uniformBuffer, splats, sorter.keys[0], sorter.values[0]])
  const over: GPUBlendState = { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'zero', dstFactor: 'one' } }
  const pipe = (code: string, topology: GPUPrimitiveTopology) => {
    const module = device.createShaderModule({ code })
    return device.createRenderPipeline({ layout: 'auto', primitive: { topology }, vertex: { module, entryPoint: 'vs' }, fragment: { module, entryPoint: 'fs', targets: [{ format: gpu.format, blend: over }] } })
  }
  drawPipeline = pipe(splatCode + drawCode, 'triangle-strip')
  drawGroups = sorter.values.map((b) => group(drawPipeline!.getBindGroupLayout(0), [uniformBuffer!, splats!, b]))

  // 그림 배우기
  plate = createFullscreen(canvas, device, gpu, plateCode, 12)
  target = picture()
  const texture = () => device.createTexture({ size: [W, H], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST })
  goal = texture()
  nowTexture = texture()
  upload(goal, target)
  plateGroup = plate.bindGroup([
    { binding: 1, resource: device.createSampler({ magFilter: 'linear' }) },
    { binding: 2, resource: goal.createView() },
    { binding: 3, resource: nowTexture.createView() },
  ])
  plateUniform = device.createBuffer({ size: 48, usage: U.UNIFORM | U.COPY_DST })
  blobBuffer = device.createBuffer({ size: 512 * FIELDS * 4, usage: U.STORAGE | U.COPY_DST })
  ringPipeline = pipe(ringsCode, 'line-list')
  ringGroup = group(ringPipeline.getBindGroupLayout(0), [plateUniform, blobBuffer])
  learnerKey = modelKey = ''
  last = clock = turnX = turnY = 0
}

function upload(texture: GPUTexture, image: Float32Array): void {
  const bytes = new Uint8Array(W * H * 4)
  for (let i = 0; i < W * H; i++) {
    for (let k = 0; k < 3; k++) bytes[i * 4 + k] = Math.max(0, Math.min(255, image[i * 3 + k]! * 255))
    bytes[i * 4 + 3] = 255
  }
  deviceRef!.queue.writeTexture({ texture }, bytes, { bytesPerRow: W * 4 }, [W, H])
}

function build(): void {
  const key = values.scene === 0 ? `0,${values.count}` : `1,${values.stretch},${values.tilt}`
  if (key === modelKey) return
  modelKey = key
  let data: Float32Array
  if (values.scene === 0) data = still(Math.min(MAX, Math.round(2 ** values.count)), seeded(77))
  else {
    // 셋만: 가운데 것은 손잡이대로, 양옆은 납작한 것과 둥근 것
    const a = (values.tilt * Math.PI) / 360
    const s = 0.13
    data = new Float32Array([
      0, 0.62, 0, 0.95, s * Math.sqrt(values.stretch), s / Math.sqrt(values.stretch) ** 0.5, s / Math.sqrt(values.stretch) ** 0.5, 0, 0, 0, Math.sin(a), Math.cos(a), 0.9, 0.5, 0.12, 0, 0, 1, 0, 0,
      -0.52, 0.62, -0.12, 0.95, 0.19, 0.19, 0.015, 0, 0, 0.5, 0, 0.866, 0.1, 0.4, 0.8, 0, 0, 1, 0, 0,
      0.52, 0.62, 0.12, 0.95, 0.12, 0.12, 0.12, 0, 0, 0, 0, 1, 0.2, 0.62, 0.25, 0, 0, 1, 0, 0,
    ])
  }
  count = data.length / FLOATS
  deviceRef!.queue.writeBuffer(splats!, 0, data as Float32Array<ArrayBuffer>)
}

export function frame(time: number): void {
  if (!fs || !plate || !deviceRef || !sorter) return
  const dt = values.move === 1 ? Math.max(0, Math.min(time - last, 0.05)) : 0
  last = time
  clock += dt
  if (values.scene === 2) {
    fs.draw(new Float32Array(24).fill(1), back!) // 정물 쪽 글자를 비운다
    learn(dt > 0)
    return
  }
  plate.draw(new Float32Array(12).fill(1), plateGroup!)

  build()
  const m = Math.min(fs.w, fs.h)
  turnX -= ((fs.pointer.dx + plate.pointer.dx) / m) * 2.5
  turnY = Math.max(-0.25, Math.min(1.1, turnY + (fs.pointer.dy / m) * 1.5))
  const a = 0.45 + turnX + Math.sin(clock * 0.25) * 0.5
  const b = 0.22 + turnY
  const f = [-Math.sin(a) * Math.cos(b), -Math.sin(b), -Math.cos(a) * Math.cos(b)]
  const middle = [0, values.scene === 0 ? 0.62 : 0.62, 0]
  const tan = 0.42 * Math.max(1, (fs.h / fs.w) * 0.95)
  const eye = middle.map((v, i) => v - f[i]! * (values.scene === 0 ? 2.35 : 2.1))
  const right = [Math.cos(a), 0, -Math.sin(a)]
  const up = [-f[1]! * right[2]!, f[0]! * right[2]! - f[2]! * right[0]!, f[1]! * right[0]!]
  up[0] = right[1]! * f[2]! - right[2]! * f[1]!
  up[1] = right[2]! * f[0]! - right[0]! * f[2]!
  up[2] = right[0]! * f[1]! - right[1]! * f[0]!
  const focal = fs.h / 2 / tan
  const uniforms = new Float32Array([
    ...eye, count, ...right, values.shape, ...up, values.size, ...f, values.shiny,
    focal, focal, fs.w, fs.h, values.opacity, values.sorted, NEAR, FAR,
  ])
  deviceRef.queue.writeBuffer(uniformBuffer!, 0, uniforms)

  let which: 0 | 1 = 0
  const encoder = deviceRef.createCommandEncoder()
  const pass = encoder.beginComputePass()
  pass.setPipeline(depthPipeline!)
  pass.setBindGroup(0, depthGroup)
  pass.dispatchWorkgroups(Math.ceil(count / 64))
  pass.end()
  if (values.sorted === 1) which = sorter.encode(encoder, count, 5)
  deviceRef.queue.submit([encoder.finish()])

  if (values.scene === 0) {
    fs.info(0, `타원체 ${count.toLocaleString()}개 · 삼각형 모델은 없다`)
    fs.info(1, `${['흐릿한 타원', '점', '딱딱한 타원'][values.shape]} · ${values.sorted === 1 ? '먼 것부터' : '아무 순서로'}`, DIM)
  } else fs.info(0, '납작한 것 · 길쭉한 것 · 둥근 것')
  fs.draw(uniforms, back!, (p) => {
    p.setPipeline(drawPipeline!)
    p.setBindGroup(0, drawGroups[which])
    p.draw(4, count)
  })
}

function learn(moving: boolean): void {
  const p = plate!
  const key = [values.blobs, values.round, values.grow, values.again].join()
  if (key !== learnerKey) {
    learnerKey = key
    learner = createFit(target!, values.blobs, values.grow === 1 ? Math.min(24, values.blobs) : values.blobs, seeded(5 + values.again))
  }
  const { fit, step, split } = learner!
  if (moving && fit.rounds < 2500) {
    const t0 = performance.now()
    do {
      step(values.round === 1)
      if (values.grow === 1 && fit.rounds % 100 === 0 && fit.rounds <= 900 && fit.count < values.blobs) split()
    } while (performance.now() - t0 < 6 && fit.rounds % 100 !== 0)
  }
  upload(nowTexture!, fit.image)
  deviceRef!.queue.writeBuffer(blobBuffer!, 0, fit.data as Float32Array<ArrayBuffer>)
  // 넓으면 나란히, 좁으면 위아래로
  const top = (p.compact ? 76 : 110) * p.dpr
  const gap = 14 * p.dpr
  const [aw, ah] = [p.w - gap * 2, p.h - top - gap * 1.5]
  const side = Math.min((aw - gap) / 2 / W, ah / H) > Math.min(aw / W, (ah - gap) / 2 / H)
  const k = side ? Math.min((aw - gap) / 2 / W, ah / H) : Math.min(aw / W, (ah - gap) / 2 / H)
  const [w, h] = [k * W, k * H]
  const x = (p.w - (side ? w * 2 + gap : w)) / 2
  const y = top + (ah - (side ? h : h * 2 + gap)) * 0.4
  const u = new Float32Array([p.w, p.h, w, h, x, y, side ? x + w + gap : x, side ? y : y + h + gap, values.outline, fit.count, 0, 0])
  deviceRef!.queue.writeBuffer(plateUniform!, 0, u)
  p.info(0, `타원 ${fit.count}개 · ${fit.rounds.toLocaleString()}번 고쳤다`)
  p.info(1, `목표와의 차이 ${(Math.sqrt(fit.error) * 100).toFixed(1)}%`, DIM)
  p.draw(u, plateGroup!, (pass) => {
    if (values.outline !== 1) return
    pass.setPipeline(ringPipeline!)
    pass.setBindGroup(0, ringGroup)
    pass.draw(40, fit.count)
  })
}

export function dispose(): void {
  fs?.dispose()
  plate?.dispose()
  sorter?.dispose()
  splats?.destroy()
  goal?.destroy()
  nowTexture?.destroy()
  fs = plate = null
  sorter = null
  learner = null
  target = null
}
