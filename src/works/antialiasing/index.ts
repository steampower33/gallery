// MSAA, FXAA, TAA. 같은 장면을 실제로 네 가지 방법으로 다듬어 보고, 저마다 무엇을 못 고치는지 본다.
//   scene.ts    장면의 삼각형
//   scene.wgsl  장면을 그리는 셰이더 (MSAA 는 이 파이프라인의 샘플 수를 4 로 한 것뿐이다)
//   post.wgsl   FXAA, TAA, 화면에 내보내기 (글 끝에 실린다)
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { lookAt, multiply, perspective, type Mat4 } from '../instancing-lod/mesh'
import { buildScene } from './scene'
import sceneCode from './scene.wgsl?raw'
import postCode from './post.wgsl?raw'
import notesHtml from './notes.md'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{shader}}', () => escapeHtml(postCode.trim()))

const values = {
  method: 0, // 0 없음, 1 SSAA, 2 MSAA, 3 FXAA, 4 TAA
  pix: 4,
  move: 0,
  a2c: 0,
  edges: 0,
  jitter: 1,
  blend: 0.1,
  follow: 1,
  clamp: 1,
}

export const params: readonly ParamDef[] = [
  { key: 'method', label: '방법 (0 없음 · 1 SSAA · 2 MSAA · 3 FXAA · 4 TAA)', min: 0, max: 4, step: 1, value: values.method },
  { key: 'pix', label: '픽셀의 크기', min: 1, max: 10, step: 1, value: values.pix },
  { key: 'move', label: '움직이기', min: 0, max: 1, step: 1, value: values.move },
  { key: 'a2c', label: 'MSAA: 알파를 덮인 정도로', min: 0, max: 1, step: 1, value: values.a2c },
  { key: 'edges', label: 'FXAA: 찾은 가장자리 보기', min: 0, max: 1, step: 1, value: values.edges },
  { key: 'jitter', label: 'TAA: 자리 흔들기', min: 0, max: 1, step: 1, value: values.jitter },
  { key: 'blend', label: 'TAA: 이번 프레임의 무게', min: 0.02, max: 1, step: 0.01, value: values.blend },
  { key: 'follow', label: 'TAA: 움직임 따라가기', min: 0, max: 1, step: 1, value: values.follow },
  { key: 'clamp', label: 'TAA: 이웃의 범위로 자르기', min: 0, max: 1, step: 1, value: values.clamp },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  none: {}, // 다듬지 않은 그림
  ssaa: { method: 1 }, // 무식하게 네 배
  msaa: { method: 2 }, // 가장자리만 네 번
  msaaFail: { method: 2, move: 1 }, // MSAA 가 못 고치는 것
  a2c: { method: 2, a2c: 1 }, // 알파를 덮인 정도로
  fxaa: { method: 3, edges: 1 }, // 다 그린 그림에서
  fxaaResult: { method: 3 }, // FXAA 의 결과
  taa: { method: 4, clamp: 0 }, // 시간에 나눠 찍기
  smear: { method: 4, move: 1, follow: 0, clamp: 0, blend: 0.06 }, // 번짐
  follow: { method: 4, move: 1, follow: 1, clamp: 0, blend: 0.06 }, // 따라가기
  clamp: { method: 4, move: 1 }, // 자르기
  free: { method: 4, move: 1, pix: 2 },
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
  if (key === 'method') stale = true
}

const NAMES = ['다듬지 않음', 'SSAA: 픽셀 하나에 색 계산 4번', 'MSAA: 덮였는지만 4번, 색은 1번', 'FXAA: 다 그린 그림을 다듬기', 'TAA: 지난 프레임과 섞기']
const COLOR: GPUTextureFormat = 'rgba16float'
const MOTION: GPUTextureFormat = 'rg16float'
const DEPTH: GPUTextureFormat = 'depth24plus'

interface Targets {
  w: number
  h: number
  samples: number
  color: GPUTexture
  motion: GPUTexture
  depth: GPUTexture
  multi: GPUTexture | null
  a: GPUTexture // TAA 의 지난 그림과 새 그림. 프레임마다 역할을 바꾼다. a 는 FXAA 의 결과도 받는다.
  b: GPUTexture
}

let device: GPUDevice | null = null
let context: GPUCanvasContext | null = null
let canvasRef: HTMLCanvasElement | null = null
let vertexBuffer: GPUBuffer | null = null
let vertexCount = 0
let sceneBuffer: GPUBuffer | null = null
let postBuffer: GPUBuffer | null = null
let sceneLayout: GPUBindGroupLayout | null = null
let postLayout: GPUBindGroupLayout | null = null
let sceneGroup: GPUBindGroup | null = null
let single: GPURenderPipeline | null = null
let multi: GPURenderPipeline | null = null
let multiAlpha: GPURenderPipeline | null = null
let fxaa: GPURenderPipeline | null = null
let taa: GPURenderPipeline | null = null
let show: GPURenderPipeline | null = null
let linear: GPUSampler | null = null
let targets: Targets | null = null
let overlay: HTMLDivElement | null = null
let stale = true
let clock = 0
let last = 0
let count = 0
let prevViewProj: Mat4 | null = null
let prevAngle = 0
const sceneData = new Float32Array(40)
const postData = new Float32Array(12)

/** 0 과 1 사이에 고르게 흩어지는 수열. 밑을 2 와 3 으로 해서 픽셀 안의 자리로 쓴다. */
function halton(index: number, base: number): number {
  let result = 0
  let f = 1 / base
  for (let i = index; i > 0; i = Math.floor(i / base), f /= base) result += f * (i % base)
  return result
}

function freeTargets(): void {
  if (!targets) return
  for (const t of [targets.color, targets.motion, targets.depth, targets.multi, targets.a, targets.b]) t?.destroy()
  targets = null
}

function ensureTargets(w: number, h: number, samples: number): Targets {
  if (targets && targets.w === w && targets.h === h && targets.samples === samples) return targets
  freeTargets()
  const make = (format: GPUTextureFormat, sampleCount = 1) =>
    device!.createTexture({ size: [w, h], format, sampleCount, usage: GPUTextureUsage.RENDER_ATTACHMENT | (sampleCount === 1 && format !== DEPTH ? GPUTextureUsage.TEXTURE_BINDING : 0) })
  targets = { w, h, samples, color: make(COLOR), motion: make(MOTION), depth: make(DEPTH, samples), multi: samples > 1 ? make(COLOR, samples) : null, a: make(COLOR), b: make(COLOR) }
  stale = true
  return targets
}

export function init(canvas: HTMLCanvasElement, dev: GPUDevice, gpu: GpuContext): void {
  device = dev
  context = gpu.context
  canvasRef = canvas
  stale = true
  prevViewProj = null
  const data = buildScene()
  vertexCount = data.length / 9
  vertexBuffer = dev.createBuffer({ size: data.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST })
  dev.queue.writeBuffer(vertexBuffer, 0, data as Float32Array<ArrayBuffer>)
  sceneBuffer = dev.createBuffer({ size: 176, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST })
  postBuffer = dev.createBuffer({ size: postData.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST })
  linear = dev.createSampler({ magFilter: 'linear', minFilter: 'linear' })

  sceneLayout = dev.createBindGroupLayout({ entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: {} }] })
  sceneGroup = dev.createBindGroup({ layout: sceneLayout, entries: [{ binding: 0, resource: { buffer: sceneBuffer } }] })
  const module = dev.createShaderModule({ code: sceneCode })
  const scenePipeline = (samples: number, alpha: boolean) =>
    dev.createRenderPipeline({
      layout: dev.createPipelineLayout({ bindGroupLayouts: [sceneLayout!] }),
      vertex: {
        module,
        entryPoint: 'vs',
        buffers: [
          {
            arrayStride: 36,
            attributes: [
              { shaderLocation: 0, offset: 0, format: 'float32x3' },
              { shaderLocation: 1, offset: 12, format: 'float32x3' },
              { shaderLocation: 2, offset: 24, format: 'float32x2' },
              { shaderLocation: 3, offset: 32, format: 'float32' },
            ],
          },
        ],
      },
      fragment: { module, entryPoint: 'fs', targets: samples === 1 ? [{ format: COLOR }, { format: MOTION }] : [{ format: COLOR }] },
      primitive: { topology: 'triangle-list' },
      depthStencil: { format: DEPTH, depthWriteEnabled: true, depthCompare: 'less' },
      multisample: { count: samples, alphaToCoverageEnabled: alpha },
    })
  single = scenePipeline(1, false)
  multi = scenePipeline(4, false)
  multiAlpha = scenePipeline(4, true)

  const texture = (binding: number) => ({ binding, visibility: GPUShaderStage.FRAGMENT, texture: {} })
  postLayout = dev.createBindGroupLayout({
    entries: [{ binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: {} }, texture(1), texture(2), texture(3), { binding: 4, visibility: GPUShaderStage.FRAGMENT, sampler: {} }],
  })
  const postModule = dev.createShaderModule({ code: postCode })
  const postPipeline = (entryPoint: string, format: GPUTextureFormat) =>
    dev.createRenderPipeline({
      layout: dev.createPipelineLayout({ bindGroupLayouts: [postLayout!] }),
      vertex: { module: postModule, entryPoint: 'vs' },
      fragment: { module: postModule, entryPoint, targets: [{ format }] },
    })
  fxaa = postPipeline('fxaa', COLOR)
  taa = postPipeline('taa', COLOR)
  show = postPipeline('show', gpu.format)

  overlay = document.createElement('div')
  overlay.style.cssText =
    'position:absolute;left:12px;top:52px;z-index:1;pointer-events:none;font-size:0.82rem;font-weight:600;line-height:1.5;' +
    'color:#e8eaf2;background:rgba(13,15,23,0.72);padding:2px 8px;border-radius:6px'
  canvas.parentElement?.appendChild(overlay)
}

export function frame(time: number): void {
  if (!device || !context || !canvasRef || !single || !multi || !multiAlpha || !fxaa || !taa || !show) return
  if (values.move === 1) clock += Math.min(time - last, 0.1)
  last = time
  const dpr = Math.max(1, canvasRef.width / Math.max(1, canvasRef.clientWidth))
  const scale = Math.max(1, Math.round(values.pix * dpr))
  const over = values.method === 1 ? 2 : 1
  const w = Math.ceil(canvasRef.width / scale)
  const h = Math.ceil(canvasRef.height / scale)
  const t = ensureTargets(w * over, h * over, values.method === 2 ? 4 : 1)

  const aspect = canvasRef.width / canvasRef.height
  const fov = 2 * Math.atan(Math.tan(0.42) * Math.max(1, 1.25 / aspect))
  const eye = [Math.sin(clock * 0.7) * 0.45, 1.25, 3.4]
  const viewProj = multiply(perspective(fov, aspect, 0.1, 60), lookAt(eye, [Math.sin(clock * 0.7) * 0.12, 0.95, -1]))
  const angle = 0.35 + clock * 1.4
  const jitterOn = values.method === 4 && values.jitter === 1
  const k = (count++ % 16) + 1
  const jx = jitterOn ? (halton(k, 2) - 0.5) * (2 / t.w) : 0
  const jy = jitterOn ? (halton(k, 3) - 0.5) * (2 / t.h) : 0

  sceneData.set(viewProj, 0)
  sceneData.set(prevViewProj ?? viewProj, 16)
  sceneData.set([eye[0]!, eye[1]!, eye[2]!, angle, jx, jy, prevViewProj ? prevAngle : angle, values.a2c === 1 && values.method === 2 ? 1 : 0], 32)
  device.queue.writeBuffer(sceneBuffer!, 0, sceneData)
  prevViewProj = viewProj
  prevAngle = angle
  postData.set([t.w, t.h, scale, over, values.blend, values.clamp, values.follow, stale ? 1 : 0, values.edges, 0, jx, jy])
  device.queue.writeBuffer(postBuffer!, 0, postData)
  stale = false

  const encoder = device.createCommandEncoder()
  const clearValue = { r: 0.05, g: 0.08, b: 0.16, a: 1 }
  const view = t.color.createView()
  const colorAttachments: GPURenderPassColorAttachment[] = t.multi
    ? [{ view: t.multi.createView(), resolveTarget: view, clearValue, loadOp: 'clear', storeOp: 'discard' }]
    : [
        { view, clearValue, loadOp: 'clear', storeOp: 'store' },
        { view: t.motion.createView(), clearValue: { r: 0, g: 0, b: 0, a: 0 }, loadOp: 'clear', storeOp: 'store' },
      ]
  const scene = encoder.beginRenderPass({ colorAttachments, depthStencilAttachment: { view: t.depth.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' } })
  scene.setPipeline(t.multi ? (values.a2c === 1 ? multiAlpha : multi) : single)
  scene.setBindGroup(0, sceneGroup!)
  scene.setVertexBuffer(0, vertexBuffer!)
  scene.draw(vertexCount)
  scene.end()

  const post = (pipeline: GPURenderPipeline, image: GPUTexture, history: GPUTexture, target: GPUTextureView) => {
    const group = device!.createBindGroup({
      layout: postLayout!,
      entries: [
        { binding: 0, resource: { buffer: postBuffer! } },
        { binding: 1, resource: image.createView() },
        { binding: 2, resource: history.createView() },
        { binding: 3, resource: t.motion.createView() },
        { binding: 4, resource: linear! },
      ],
    })
    const pass = encoder.beginRenderPass({ colorAttachments: [{ view: target, loadOp: 'clear', storeOp: 'store' }] })
    pass.setPipeline(pipeline)
    pass.setBindGroup(0, group)
    pass.draw(3)
    pass.end()
  }
  let image = t.color
  if (values.method === 3) {
    post(fxaa, t.color, t.b, t.a.createView())
    image = t.a
  } else if (values.method === 4) {
    post(taa, t.color, t.a, t.b.createView())
    image = t.b
    ;[t.a, t.b] = [t.b, t.a] // 이번 결과가 다음 프레임의 지난 그림이 된다
  }
  post(show, image, image === t.a ? t.b : t.a, context.getCurrentTexture().createView())
  device.queue.submit([encoder.finish()])

  if (overlay) overlay.textContent = NAMES[values.method]!
}

export function dispose(): void {
  freeTargets()
  overlay?.remove()
  overlay = null
  device = null
  context = null
  canvasRef = null
  single = multi = multiAlpha = fxaa = taa = show = null
}
