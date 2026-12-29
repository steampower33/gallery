// 가시성 버퍼와 가상 지오메트리.
//   moai.ts      석상의 겉면 (삼각형 8만 개)
//   lod.ts       조각 나무 만들기 (글 끝에 실린다). worker.ts 가 뒤에서 돌린다
//   cull.wgsl    그릴 조각 고르기 (글 끝에 실린다)
//   raster.wgsl  픽셀마다 삼각형의 이름표 적기
//   shade.wgsl   이름표를 보고 색 셈하기 (글 끝에 실린다)
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { createFullscreen, type Fullscreen } from '../_shared/fullscreen'
import { cameraMatrix } from '../_shared/solid'
import lodCode from './lod.ts?raw'
import commonCode from './common.wgsl?raw'
import cullCode from './cull.wgsl?raw'
import rasterCode from './raster.wgsl?raw'
import shadeCode from './shade.wgsl?raw'
import notesHtml from './notes.md'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{code}}', () => escapeHtml(lodCode.trim())).replace('{{cull}}', () => escapeHtml(cullCode.trim())).replace('{{shade}}', () => escapeHtml(shadeCode.trim()))

const values = { side: 20, view: 0, mode: 1, tau: 1, far: 3.2, freeze: 0, move: 1 }

export const params: readonly ParamDef[] = [
  { key: 'side', label: '한 줄의 석상 수', min: 1, max: 32, step: 1, value: values.side },
  { key: 'view', label: '보기 (0 빛 · 1 삼각형 · 2 조각 · 3 단계 · 4 삼각형의 크기)', min: 0, max: 4, step: 1, value: values.view },
  { key: 'mode', label: '고르기 (0 가장 곱게 · 1 조각 나무 · 2 조각마다 따로)', min: 0, max: 2, step: 1, value: values.mode },
  { key: 'tau', label: '눈감을 오차 (픽셀)', min: 0.25, max: 40, step: 0.25, value: values.tau },
  { key: 'far', label: '석상까지의 거리 (석상 하나일 때)', min: 1.2, max: 40, step: 0.1, value: values.far },
  { key: 'freeze', label: '조각 고르기 멈추기', min: 0, max: 1, step: 1, value: values.freeze },
  { key: 'move', label: '움직이기', min: 0, max: 1, step: 1, value: values.move },
]

const ONE = { side: 1 }
// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 석상 400개
  waste: { side: 6, mode: 0, view: 4 }, // 픽셀보다 작은 삼각형
  names: { side: 6, view: 1, tau: 3 }, // 이름표만 적는다
  shade: { side: 6, tau: 1 }, // 색은 한 번만
  clusters: { ...ONE, view: 2, tau: 0.25, far: 2.6 }, // 128개씩 묶는다
  tree: { ...ONE, view: 2, tau: 12, far: 2.6 }, // 묶고 줄이고 나눈다
  crack: { ...ONE, mode: 2, tau: 10, far: 2.6 }, // 틈
  cut: { ...ONE, view: 3, tau: 4, far: 2.1 }, // 저마다 따로 고른다
  error: { ...ONE, tau: 24, far: 2.6 }, // 눈감을 오차
  freeze: { side: 12, view: 3, freeze: 1 }, // 멈춰 놓고 돌아가 보기
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

const DIM: [number, number, number] = [0.6, 0.63, 0.72]
const MAX_VISIBLE = 2 ** 17
const GAP = 2.3
const TAN = 0.42

interface Built { vertices: Float32Array; index: Uint32Array; table: ArrayBuffer; clusters: number; triangles: number }
let built: Built | null = null // 한 번 만든 것은 장을 떠났다 와도 다시 쓴다
let worker: Worker | null = null

let fs: Fullscreen | null = null
let deviceRef: GPUDevice | null = null
let uniformBuffer: GPUBuffer | null = null
let placed: GPUBuffer | null = null
let visible: GPUBuffer | null = null
let readback: GPUBuffer | null = null
let model: { clusters: GPUBuffer; index: GPUBuffer; vertices: GPUBuffer } | null = null
let cullPipeline: GPUComputePipeline | null = null
let rasterPipeline: GPURenderPipeline | null = null
let cullGroup: GPUBindGroup | null = null
let rasterGroup: GPUBindGroup | null = null
let shadeGroup: GPUBindGroup | null = null
let names: GPUTexture | null = null
let depth: GPUTexture | null = null
let reading = false
let seen = { clusters: 0, triangles: 0 }
let side = 0
let last = 0
let clock = 0
let turnX = 0
let turnY = 0
let frozen: number[] | null = null

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  deviceRef = device
  const U = GPUBufferUsage
  fs = createFullscreen(canvas, device, gpu, commonCode + shadeCode, 52)
  uniformBuffer = device.createBuffer({ size: 208, usage: U.UNIFORM | U.COPY_DST })
  placed = device.createBuffer({ size: 32 * 32 * 32, usage: U.STORAGE | U.COPY_DST })
  visible = device.createBuffer({ size: 32 + MAX_VISIBLE * 4, usage: U.STORAGE | U.COPY_DST | U.COPY_SRC | U.INDIRECT })
  readback = device.createBuffer({ size: 32, usage: U.MAP_READ | U.COPY_DST })
  cullPipeline = device.createComputePipeline({ layout: 'auto', compute: { module: device.createShaderModule({ code: commonCode + cullCode }), entryPoint: 'cull' } })
  const raster = device.createShaderModule({ code: commonCode + rasterCode })
  rasterPipeline = device.createRenderPipeline({
    layout: 'auto',
    vertex: { module: raster, entryPoint: 'vs' },
    fragment: { module: raster, entryPoint: 'fs', targets: [{ format: 'r32uint' }] },
    depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less' },
  })
  if (!built && !worker) {
    worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e: MessageEvent<Built>) => {
      built = e.data
      worker?.terminate()
      worker = null
    }
    worker.postMessage(0)
  }
  reading = false
  side = last = clock = turnX = turnY = 0
  frozen = null
}

function ready(): boolean {
  if (!built || !deviceRef) return false
  if (model) return true
  const U = GPUBufferUsage
  const make = (data: ArrayBuffer) => {
    const b = deviceRef!.createBuffer({ size: data.byteLength, usage: U.STORAGE | U.COPY_DST })
    deviceRef!.queue.writeBuffer(b, 0, data)
    return b
  }
  model = { clusters: make(built.table), index: make(built.index.buffer as ArrayBuffer), vertices: make(built.vertices.buffer as ArrayBuffer) }
  const group = (layout: GPUBindGroupLayout, buffers: GPUBuffer[]) => deviceRef!.createBindGroup({ layout, entries: buffers.map((buffer, binding) => ({ binding, resource: { buffer } })) })
  cullGroup = group(cullPipeline!.getBindGroupLayout(0), [uniformBuffer!, model.clusters, placed!, visible!])
  rasterGroup = group(rasterPipeline!.getBindGroupLayout(0), [uniformBuffer!, model.clusters, placed!, visible!, model.index, model.vertices])
  return true
}

function arrange(): void {
  if (side === values.side) return
  side = values.side
  const data = new Float32Array(side * side * 8)
  const r = (i: number, k: number) => {
    const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453
    return v - Math.floor(v)
  }
  for (let i = 0; i < side * side; i++) {
    const one = side === 1
    const x = ((i % side) + 0.5 - side / 2 + (one ? 0 : (r(i, 1) - 0.5) * 0.35)) * GAP
    const z = (Math.floor(i / side) + 0.5 - side / 2 + (one ? 0 : (r(i, 2) - 0.5) * 0.35)) * GAP
    const a = one ? 0 : (r(i, 3) - 0.5) * 1.1
    data.set([x, 0, z, one ? 1 : 0.8 + 0.4 * r(i, 4), Math.cos(a), Math.sin(a), one ? 0.5 : r(i, 5), 0], i * 8)
  }
  deviceRef!.queue.writeBuffer(placed!, 0, data)
}

export function frame(time: number): void {
  if (!fs || !deviceRef) return
  const dt = values.move === 1 ? Math.max(0, Math.min(time - last, 0.05)) : 0
  last = time
  clock += dt
  const m = Math.min(fs.w, fs.h)
  turnX -= (fs.pointer.dx / m) * 2.2
  turnY = Math.max(-0.2, Math.min(1.2, turnY + (fs.pointer.dy / m) * 1.3))
  const isReady = ready()
  arrange()

  // 카메라
  const one = values.side === 1
  const wide = fs.w / fs.h
  const tan = TAN * (one ? Math.max(1, 0.75 / wide) : 1)
  const half = (values.side * GAP) / 2
  const a = (one ? 0.55 + clock * 0.12 : 0.32 + Math.sin(clock * 0.1) * 0.12) + turnX
  const b = (one ? 0.06 : 0.13) + turnY
  const far = one ? values.far : half + 1.5
  const target = one ? [0, 1.02, 0] : [0, 1.1, 0]
  const eye = [target[0]! + Math.sin(a) * Math.cos(b) * far, Math.max(0.15, target[1]! + Math.sin(b) * (one ? far : far * 0.8)), target[2]! + Math.cos(a) * Math.cos(b) * far]
  const f = target.map((v, i) => v - eye[i]!)
  const l = Math.hypot(...f)
  const fw = f.map((v) => v / l)
  const hl = Math.hypot(fw[0]!, fw[2]!)
  const right = [-fw[2]! / hl, 0, fw[0]! / hl]
  const up = [right[1]! * fw[2]! - right[2]! * fw[1]!, right[2]! * fw[0]! - right[0]! * fw[2]!, right[0]! * fw[1]! - right[1]! * fw[0]!]
  const focal = fs.h / 2 / tan
  // 조각을 고르는 카메라. 멈추면 그때의 것을 그대로 쓴다
  const now = [...eye, focal, ...right, tan * wide, ...up, tan, ...fw]
  if (values.freeze === 1 && !frozen) frozen = now
  if (values.freeze === 0) frozen = null
  const lod = frozen ?? now
  // 멈춘 동안에는 눈만 옆으로 비켜난다
  let see = { eye, fw, right, up }
  if (frozen) {
    const c = a + 1.15 + clock * 0.05
    const e = [Math.sin(c) * far * 1.25, far * 0.62, Math.cos(c) * far * 1.25]
    const g = [-e[0]!, 0.6 - e[1]!, -e[2]!]
    const gl = Math.hypot(...g)
    const gw = g.map((v) => v / gl)
    const gh = Math.hypot(gw[0]!, gw[2]!)
    const gr = [-gw[2]! / gh, 0, gw[0]! / gh]
    see = { eye: e, fw: gw, right: gr, up: [-gr[2]! * gw[1]!, gr[2]! * gw[0]! - gr[0]! * gw[2]!, gr[0]! * gw[1]!] }
  }
  const camera = cameraMatrix(see.eye, see.eye.map((v, i) => v + see.fw[i]!), tan, wide, 0.05, 400)
  const uniforms = new Float32Array([
    ...camera, ...see.eye, values.tau, ...lod.slice(0, 15), values.mode,
    ...see.right, values.view, ...see.up, values.side, ...see.fw, built?.clusters ?? 0,
    fs.w, fs.h, GAP, 0,
  ])
  // 색을 셈할 때는 눈의 시야각을 쓴다 (멈춰 있어도 같다)
  deviceRef.queue.writeBuffer(uniformBuffer!, 0, uniforms)
  deviceRef.queue.writeBuffer(visible!, 0, new Uint32Array([384, 0, 0, 0, 0, 0, 0, 0]))

  if (!names || names.width !== fs.w || names.height !== fs.h || !shadeGroup) {
    names?.destroy()
    depth?.destroy()
    const make = (format: GPUTextureFormat) => deviceRef!.createTexture({ size: [fs!.w, fs!.h], format, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING })
    names = make('r32uint')
    depth = make('depth32float')
    shadeGroup = null
  }
  if (!isReady) {
    // 아직 만드는 중: 글자만
    fs.info(0, '조각 나무를 만드는 중')
    drawEmpty(uniforms)
    return
  }
  shadeGroup ??= fs.bindGroup([
    { binding: 1, resource: { buffer: model!.clusters } },
    { binding: 2, resource: { buffer: placed! } },
    { binding: 3, resource: { buffer: visible! } },
    { binding: 4, resource: { buffer: model!.index } },
    { binding: 5, resource: { buffer: model!.vertices } },
    { binding: 6, resource: names.createView() },
  ])

  const encoder = deviceRef.createCommandEncoder()
  const cull = encoder.beginComputePass()
  cull.setPipeline(cullPipeline!)
  cull.setBindGroup(0, cullGroup)
  cull.dispatchWorkgroups(Math.ceil(built!.clusters / 64), side * side)
  cull.end()
  const pass = encoder.beginRenderPass({
    colorAttachments: [{ view: names.createView(), clearValue: { r: 0, g: 0, b: 0, a: 0 }, loadOp: 'clear', storeOp: 'store' }],
    depthStencilAttachment: { view: depth!.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' },
  })
  pass.setPipeline(rasterPipeline!)
  pass.setBindGroup(0, rasterGroup)
  pass.drawIndirect(visible!, 0)
  pass.end()
  const read = !reading
  if (read) encoder.copyBufferToBuffer(visible!, 0, readback!, 0, 32)
  deviceRef.queue.submit([encoder.finish()])
  if (read) {
    reading = true
    const b = readback!
    b.mapAsync(GPUMapMode.READ).then(
      () => {
        const v = new Uint32Array(b.getMappedRange())
        seen = { clusters: Math.min(v[1]!, MAX_VISIBLE), triangles: v[4]! }
        b.unmap()
        reading = false
      },
      () => {},
    )
  }
  const all = built!.triangles * side * side
  const big = (n: number) => (n >= 1e8 ? `${(n / 1e8).toFixed(1)}억` : n >= 1e4 ? `${Math.round(n / 1e4).toLocaleString()}만` : n.toLocaleString())
  fs.info(0, `삼각형 ${big(all)} 개 가운데 ${big(seen.triangles)} 개를 그린다`)
  fs.info(1, `조각 ${seen.clusters.toLocaleString()}개 · ${values.mode === 0 ? '가장 곱게' : `눈감을 오차 ${values.tau}픽셀`}`, DIM)
  fs.draw(uniforms, shadeGroup)
}

let emptyBuffers: GPUBuffer | null = null
function drawEmpty(uniforms: Float32Array): void {
  emptyBuffers ??= deviceRef!.createBuffer({ size: 256, usage: GPUBufferUsage.STORAGE })
  const r = { buffer: emptyBuffers }
  fs!.draw(
    uniforms,
    fs!.bindGroup([
      { binding: 1, resource: r },
      { binding: 2, resource: { buffer: placed! } },
      { binding: 3, resource: r },
      { binding: 4, resource: r },
      { binding: 5, resource: r },
      { binding: 6, resource: names!.createView() },
    ]),
  )
}

export function dispose(): void {
  fs?.dispose()
  names?.destroy()
  depth?.destroy()
  fs = null
  deviceRef = null
  model = null
  names = depth = null
  shadeGroup = null
  emptyBuffers = null
  worker?.terminate()
  worker = null
}
