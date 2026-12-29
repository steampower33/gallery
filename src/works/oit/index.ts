// 순서 무관 투명도: 겹친 유리를 정렬하지 않고, 또는 픽셀마다 정렬해서 그린다.
//   flower.ts   유리 꽃과 유리판
//   glass.wgsl  껍질 벗기기, 픽셀마다 줄 세우기, 무게를 둔 평균 (글 끝에 실린다)
//   index.ts    패스의 순서, CPU 에서 하는 정렬
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { cameraMatrix } from '../_shared/solid'
import { cycle, FLOATS, flower, pair, type Model } from './flower'
import shader from './glass.wgsl?raw'
import notesHtml from './notes.md'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{shader}}', () => escapeHtml(shader.trim()))

const values = { scene: 0, method: 4, alpha: 1, layers: 4, flip: 0, weigh: 1, view: 0, spin: 1 }

export const params: readonly ParamDef[] = [
  { key: 'scene', label: '장면 (0 유리 꽃 · 1 유리판 둘 · 2 꼬리를 문 셋)', min: 0, max: 2, step: 1, value: values.scene },
  { key: 'method', label: '방법 (0 그냥 · 1 물체 정렬 · 2 삼각형 정렬 · 3 껍질 벗기기 · 4 픽셀마다 줄 세우기 · 5 무게를 둔 평균)', min: 0, max: 5, step: 1, value: values.method },
  { key: 'alpha', label: '불투명도 (배)', min: 0.2, max: 2, step: 0.1, value: values.alpha },
  { key: 'layers', label: '벗기는 횟수', min: 1, max: 12, step: 1, value: values.layers },
  { key: 'flip', label: '거꾸로 그리기 (0 과 1 에서만)', min: 0, max: 1, step: 1, value: values.flip },
  { key: 'weigh', label: '가까운 것에 무게 주기', min: 0, max: 1, step: 1, value: values.weigh },
  { key: 'view', label: '보기 (0 그림 · 1 겹의 수 · 2 정답과 다른 곳)', min: 0, max: 2, step: 1, value: values.view },
  { key: 'spin', label: '빙글 돌리기', min: 0, max: 1, step: 1, value: values.spin },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 유리 꽃
  order: { scene: 1, method: 1 }, // 순서가 바뀌면
  naive: { method: 0, flip: 1 }, // 그냥 그리면
  objects: { method: 1 }, // 물체마다 정렬
  cycle: { scene: 2, method: 1 }, // 꼬리를 문 셋
  triangles: { method: 2, view: 2 }, // 삼각형마다 정렬
  peel: { method: 3, layers: 1 }, // 껍질 벗기기
  list: { view: 1 }, // 픽셀마다 줄 세우기
  weighted: { method: 5 }, // 무게를 둔 평균
  fails: { method: 5, alpha: 1.8 }, // 평균이 틀릴 때
  compare: { method: 5, view: 2 }, // 정답과 다른 곳
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

const MAX_PIXELS = 900_000
const PER_PIXEL = 5 // 쪽지를 픽셀 수의 몇 배만큼 마련하나
const HDR: GPUTextureFormat = 'rgba16float'

interface Sized {
  w: number
  h: number
  picture: GPUTexture
  truth: GPUTexture
  depth: GPUTexture
  peels: GPUTexture[]
  layer: GPUTexture
  sum: GPUTexture
  clear: GPUTexture
  heads: GPUBuffer
  notes: GPUBuffer
  read: GPUBuffer
}
let deviceRef: GPUDevice | null = null
let gpuRef: GpuContext | null = null
let canvasRef: HTMLCanvasElement | null = null
let models: Model[] = []
let vertices: GPUBuffer[] = []
let index: GPUBuffer | null = null
let uniform: GPUBuffer | null = null
let pipes: Record<string, GPURenderPipeline> = {}
let layouts: Record<string, GPUBindGroupLayout> = {}
let sized: Sized | null = null
let overlay: HTMLDivElement | null = null
let release: (() => void) | null = null
let yaw = 0
let pitch = 0
let last = 0
let spun = 0
let used = 0
let reading = false
let sortTime = 0

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  deviceRef = device
  gpuRef = gpu
  canvasRef = canvas
  models = [flower(), pair(), cycle()]
  vertices = models.map((m) => {
    const b = device.createBuffer({ size: m.data.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST })
    device.queue.writeBuffer(b, 0, m.data)
    return b
  })
  index = device.createBuffer({ size: Math.max(...models.map((m) => m.data.length / FLOATS)) * 4, usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST })
  uniform = device.createBuffer({ size: 112, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST })
  const module = device.createShaderModule({ code: shader })
  const F = GPUShaderStage.FRAGMENT
  const depthEntry = (binding: number): GPUBindGroupLayoutEntry => ({ binding, visibility: F, texture: { sampleType: 'depth' } })
  const image = (binding: number): GPUBindGroupLayoutEntry => ({ binding, visibility: F, texture: { sampleType: 'unfilterable-float' } })
  const uniforms: GPUBindGroupLayoutEntry = { binding: 0, visibility: F | GPUShaderStage.VERTEX, buffer: {} }
  layouts = {
    plain: device.createBindGroupLayout({ entries: [uniforms] }),
    scene: device.createBindGroupLayout({ entries: [uniforms, depthEntry(1)] }),
    peel: device.createBindGroupLayout({ entries: [depthEntry(0)] }),
    list: device.createBindGroupLayout({ entries: [0, 1].map((binding) => ({ binding, visibility: F, buffer: { type: 'storage' as const } })) }),
    two: device.createBindGroupLayout({ entries: [image(0), image(1)] }),
    one: device.createBindGroupLayout({ entries: [image(0)] }),
  }
  const buffers: GPUVertexBufferLayout[] = [{
    arrayStride: FLOATS * 4,
    attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x3' }, { shaderLocation: 2, offset: 24, format: 'float32x4' }, { shaderLocation: 3, offset: 40, format: 'float32x2' }],
  }]
  const on = (srcFactor: GPUBlendFactor, dstFactor: GPUBlendFactor): GPUBlendState => ({ color: { srcFactor, dstFactor }, alpha: { srcFactor, dstFactor } })
  const make = (fs: string, groups: string[], targets: GPUColorTargetState[], depthStencil?: GPUDepthStencilState, mesh = true) =>
    device.createRenderPipeline({
      layout: device.createPipelineLayout({ bindGroupLayouts: groups.map((n) => layouts[n]!) }),
      vertex: mesh ? { module, entryPoint: 'vs', buffers } : { module, entryPoint: 'full' },
      fragment: { module, entryPoint: fs, targets },
      ...(depthStencil ? { depthStencil } : {}),
    })
  const write: GPUDepthStencilState = { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less' }
  const test: GPUDepthStencilState = { format: 'depth32float', depthWriteEnabled: false, depthCompare: 'less' }
  const OVER = on('one', 'one-minus-src-alpha')
  pipes = {
    solid: make('solid', ['plain'], [{ format: HDR }], write),
    over: make('over', ['plain'], [{ format: HDR, blend: OVER }], test),
    peel: make('peel', ['scene', 'peel'], [{ format: HDR }], write),
    write: make('write', ['scene', 'list'], [{ format: HDR, writeMask: 0 }]),
    sort: make('sort', ['scene', 'list'], [{ format: HDR, blend: OVER }], undefined, false),
    weigh: make('weigh', ['plain'], [{ format: HDR, blend: on('one', 'one') }, { format: HDR, blend: on('zero', 'one-minus-src') }], test),
    blend: make('blend', ['plain', 'two'], [{ format: HDR, blend: OVER }], undefined, false),
    show: make('show', ['plain', 'two'], [{ format: gpu.format }], undefined, false),
  }
  pipes.under = device.createRenderPipeline({
    layout: device.createPipelineLayout({ bindGroupLayouts: [layouts.one!] }),
    vertex: { module: copier(device), entryPoint: 'vs' },
    // 앞에서부터 벗긴 것을 쌓는다: 이미 쌓인 것이 가리고 남은 만큼만 보탠다
    fragment: { module: copier(device), entryPoint: 'fs', targets: [{ format: HDR, blend: on('one-minus-dst-alpha', 'one') }] },
  })
  pipes.lay = device.createRenderPipeline({
    layout: device.createPipelineLayout({ bindGroupLayouts: [layouts.one!] }),
    vertex: { module: copier(device), entryPoint: 'vs' },
    fragment: { module: copier(device), entryPoint: 'fs', targets: [{ format: HDR, blend: OVER }] },
  })

  overlay = document.createElement('div')
  overlay.style.cssText = 'position:absolute;left:14px;top:42px;z-index:1;pointer-events:none;font-size:0.8rem;font-weight:600;line-height:1.6;color:#e9ebf2;text-shadow:0 0 4px #14161f,0 0 4px #14161f,0 0 2px #14161f;white-space:pre'
  canvas.parentElement?.appendChild(overlay)
  let held = { x: 0, y: 0 }
  const move = (e: PointerEvent) => {
    if (e.type === 'pointermove' && e.buttons !== 0) {
      const r = canvas.getBoundingClientRect()
      const m = Math.min(r.width, r.height)
      yaw -= ((e.clientX - held.x) / m) * 3
      pitch = Math.max(-0.45, Math.min(0.9, pitch + ((e.clientY - held.y) / m) * 2))
    }
    held = { x: e.clientX, y: e.clientY }
  }
  canvas.style.touchAction = 'none'
  canvas.addEventListener('pointerdown', move)
  canvas.addEventListener('pointermove', move)
  release = () => {
    canvas.removeEventListener('pointerdown', move)
    canvas.removeEventListener('pointermove', move)
  }
  sized = null
  yaw = pitch = last = spun = used = sortTime = 0
  reading = false
}

let copyModule: GPUShaderModule | null = null
let copyDevice: GPUDevice | null = null
/** 그림 한 장을 그대로 옮기는 셰이더. 섞는 법은 파이프라인이 정한다. */
function copier(device: GPUDevice): GPUShaderModule {
  if (!copyModule || copyDevice !== device) {
    copyDevice = device
    copyModule = device.createShaderModule({
      code: /* wgsl */ `
@group(0) @binding(0) var image: texture_2d<f32>;
@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f { return vec4f(vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0, 0.0, 1.0); }
@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f { return textureLoad(image, vec2i(pos.xy), 0); }
`,
    })
  }
  return copyModule
}

function resize(): Sized {
  const device = deviceRef!
  const [cw, ch] = [canvasRef!.width, canvasRef!.height]
  const k = Math.min(1, Math.sqrt(MAX_PIXELS / (cw * ch)))
  const [w, h] = [Math.max(8, Math.floor(cw * k)), Math.max(8, Math.floor(ch * k))]
  if (sized && sized.w === w && sized.h === h) return sized
  drop()
  const make = (format: GPUTextureFormat) => device.createTexture({ size: [w, h], format, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING })
  const S = GPUBufferUsage.STORAGE
  sized = {
    w, h,
    picture: make(HDR), truth: make(HDR), depth: make('depth32float'), peels: [make('depth32float'), make('depth32float')],
    layer: make(HDR), sum: make(HDR), clear: make(HDR),
    heads: device.createBuffer({ size: (w * h + 1) * 4, usage: S | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC }),
    notes: device.createBuffer({ size: w * h * PER_PIXEL * 12, usage: S }),
    read: device.createBuffer({ size: 4, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST }),
  }
  return sized
}
function drop(): void {
  if (!sized) return
  for (const t of [sized.picture, sized.truth, sized.depth, ...sized.peels, sized.layer, sized.sum, sized.clear]) t.destroy()
  sized.heads.destroy()
  sized.notes.destroy()
  if (!reading) sized.read.destroy()
  sized = null
}

export function frame(time: number): void {
  if (!deviceRef || !gpuRef || !canvasRef || !uniform || !index) return
  const device = deviceRef
  const dt = Math.max(0, Math.min(time - last, 0.05))
  last = time
  if (values.spin === 1) spun += dt
  const t = resize()
  const model = models[values.scene]!
  const mesh = vertices[values.scene]!
  const flowery = values.scene === 0
  const wide = t.w / t.h
  const a = yaw + (flowery ? spun * 0.25 : Math.sin(spun * 0.5) * 0.35)
  const b = pitch + (flowery ? 0.5 : 0)
  const target = [0, flowery ? 0.1 : 0, 0]
  const far = (flowery ? 7 : 6) * Math.max(1, 1.1 / wide)
  const eye = [Math.sin(a) * Math.cos(b) * far, Math.sin(b) * far, Math.cos(a) * Math.cos(b) * far].map((v, i) => v + target[i]!)
  device.queue.writeBuffer(uniform, 0, new Float32Array([
    ...cameraMatrix(eye, target, 0.3, wide, 1, 60), ...eye, values.alpha, t.w, t.h, values.layers, values.weigh,
    values.view, t.w * t.h * PER_PIXEL, canvasRef.width / t.w, 0,
  ]))

  // 그릴 차례를 정한다. 먼 것이 먼저다
  const from = (x: number, y: number, z: number) => (x - eye[0]!) ** 2 + (y - eye[1]!) ** 2 + (z - eye[2]!) ** 2
  const all = model.parts.reduce((s, p) => s + p.count, 0)
  const order = new Uint32Array(all)
  const began = performance.now()
  if (values.method === 2) {
    const n = all / 3
    const D = model.data
    const keys = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      const at = (model.solid + i * 3) * FLOATS
      let [x, y, z] = [0, 0, 0]
      for (let k = 0; k < 3; k++) {
        x += D[at + k * FLOATS]! / 3
        y += D[at + k * FLOATS + 1]! / 3
        z += D[at + k * FLOATS + 2]! / 3
      }
      keys[i] = from(x, y, z)
    }
    const list = Uint32Array.from({ length: n }, (_, i) => i).sort((p, q) => keys[q]! - keys[p]!)
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) order[i * 3 + k] = model.solid + list[i]! * 3 + k
  } else {
    const parts = model.parts.map((p) => ({ ...p, far: from(...p.center) }))
    if (values.method === 1) parts.sort((p, q) => q.far - p.far)
    if (values.flip === 1) parts.reverse()
    let k = 0
    for (const p of parts) for (let i = 0; i < p.count; i++) order[k++] = p.first + i
  }
  sortTime += (performance.now() - began - sortTime) * 0.05
  device.queue.writeBuffer(index, 0, order)

  const encoder = device.createCommandEncoder()
  const group = (name: string, entries: GPUBindingResource[]) => device.createBindGroup({ layout: layouts[name]!, entries: entries.map((resource, binding) => ({ binding, resource })) })
  const view = (x: GPUTexture) => x.createView()
  const plain = group('plain', [{ buffer: uniform }])
  const scene = group('scene', [{ buffer: uniform }, view(t.depth)])
  const list = group('list', [{ buffer: t.heads }, { buffer: t.notes }])
  type Go = (p: GPURenderPassEncoder) => void
  const pass = (colors: { at: GPUTexture; clear?: number[] }[], depth: { at: GPUTexture; clear?: boolean } | null, go: Go) => {
    const p = encoder.beginRenderPass({
      colorAttachments: colors.map((c) => ({ view: view(c.at), loadOp: c.clear ? ('clear' as const) : ('load' as const), clearValue: c.clear ?? [0, 0, 0, 0], storeOp: 'store' as const })),
      ...(depth ? { depthStencilAttachment: { view: view(depth.at), depthLoadOp: depth.clear ? ('clear' as const) : ('load' as const), depthClearValue: 1, depthStoreOp: 'store' as const } } : {}),
    })
    go(p)
    p.end()
  }
  const glassy: Go = (p) => {
    p.setVertexBuffer(0, mesh)
    p.setIndexBuffer(index!, 'uint32')
    p.drawIndexed(all)
  }
  const cover = (name: string, groups: GPUBindGroup[]): Go => (p) => {
    p.setPipeline(pipes[name]!)
    groups.forEach((g, i) => p.setBindGroup(i, g))
    p.draw(3)
  }
  const SKY = [0.13, 0.145, 0.19, 1]
  const opaque = (at: GPUTexture) =>
    pass([{ at, clear: SKY }], { at: t.depth, clear: true }, (p) => {
      p.setPipeline(pipes.solid!)
      p.setBindGroup(0, plain)
      p.setVertexBuffer(0, mesh)
      p.draw(model.solid)
    })
  const linked = (at: GPUTexture) => {
    encoder.clearBuffer(t.heads)
    pass([{ at }], null, (p) => {
      p.setPipeline(pipes.write!)
      p.setBindGroup(0, scene)
      p.setBindGroup(1, list)
      glassy(p)
    })
    pass([{ at }], null, cover('sort', [scene, list]))
  }

  opaque(t.picture)
  if (values.method <= 2) {
    pass([{ at: t.picture }], { at: t.depth }, (p) => {
      p.setPipeline(pipes.over!)
      p.setBindGroup(0, plain)
      glassy(p)
    })
  } else if (values.method === 3) {
    pass([{ at: t.sum, clear: [0, 0, 0, 0] }], { at: t.peels[1]!, clear: true }, () => {})
    // 첫 겹은 견줄 것이 없으니 깊이 0 에서 시작한다
    const p0 = encoder.beginRenderPass({ colorAttachments: [], depthStencilAttachment: { view: view(t.peels[1]!), depthLoadOp: 'clear', depthClearValue: 0, depthStoreOp: 'store' } })
    p0.end()
    for (let i = 0; i < values.layers; i++) {
      pass([{ at: t.layer, clear: [0, 0, 0, 0] }], { at: t.peels[i % 2]!, clear: true }, (p) => {
        p.setPipeline(pipes.peel!)
        p.setBindGroup(0, scene)
        p.setBindGroup(1, group('peel', [view(t.peels[(i + 1) % 2]!)]))
        glassy(p)
      })
      pass([{ at: t.sum }], null, cover('under', [group('one', [view(t.layer)])]))
    }
    pass([{ at: t.picture }], null, cover('lay', [group('one', [view(t.sum)])]))
  } else if (values.method === 4) linked(t.picture)
  else {
    pass([{ at: t.sum, clear: [0, 0, 0, 0] }, { at: t.clear, clear: [1, 1, 1, 1] }], { at: t.depth }, (p) => {
      p.setPipeline(pipes.weigh!)
      p.setBindGroup(0, plain)
      glassy(p)
    })
    pass([{ at: t.picture }], null, cover('blend', [plain, group('two', [view(t.sum), view(t.clear)])]))
  }
  if (values.view === 2) {
    opaque(t.truth)
    linked(t.truth)
  }
  const last2 = encoder.beginRenderPass({ colorAttachments: [{ view: gpuRef.context.getCurrentTexture().createView(), loadOp: 'clear', clearValue: [0, 0, 0, 1], storeOp: 'store' }] })
  cover('show', [plain, group('two', [view(t.picture), view(t.truth)])])(last2)
  last2.end()
  const count = !reading && values.method === 4
  if (count) encoder.copyBufferToBuffer(t.heads, 0, t.read, 0, 4)
  device.queue.submit([encoder.finish()])
  if (count) {
    reading = true
    const read = t.read
    read.mapAsync(GPUMapMode.READ).then(
      () => {
        used = new Uint32Array(read.getMappedRange())[0]!
        read.unmap()
        reading = false
      },
      () => {
        reading = false
      },
    )
  }

  const name = ['그냥 온 순서대로', '물체마다 정렬', '삼각형마다 정렬', `껍질 ${values.layers}번 벗기기`, '픽셀마다 줄 세우기', values.weigh ? '무게를 둔 평균' : '그냥 평균'][values.method]!
  const more =
    values.view === 2 ? '정답과 다른 만큼 밝다 (세 배)'
    : values.method === 4 ? `쪽지 ${used.toLocaleString()}장 · ${((used * 12) / 1048576).toFixed(1)}MB${values.view === 1 ? ' · 밝을수록 여러 겹' : ''}`
    : values.method === 1 ? `유리 ${model.parts.length}장`
    : values.method === 2 ? `삼각형 ${(all / 3).toLocaleString()}개 · 정렬 ${sortTime.toFixed(2)}ms`
    : values.method === 3 ? `유리를 ${values.layers}번 그렸다`
    : values.method === 5 ? '유리를 한 번 그렸다' : ''
  const text = `${name}\n${more}`
  if (overlay && overlay.textContent !== text) overlay.textContent = text
}

export function dispose(): void {
  release?.()
  overlay?.remove()
  drop()
  vertices.forEach((v) => v.destroy())
  index?.destroy()
  uniform?.destroy()
  models = []
  vertices = []
  pipes = {}
  layouts = {}
  deviceRef = null
  gpuRef = null
  canvasRef = null
  index = uniform = null
}
