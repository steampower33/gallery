// 중요도 샘플링과 MIS. 패스 트레이싱 장의 방에 반짝이는 판을 놓고, 빛을 가져오는 방법을 바꿔 가며 노이즈를 비교한다.
//   trace.wgsl BSDF 샘플링, 조명 샘플링, MIS, 누적과 화면 표시
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import shaderCode from './trace.wgsl?raw'
import notesHtml from './notes.md'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{shader}}', () => escapeHtml(shaderCode.trim()))

/** limit 이 이 값이면 샘플 수에 한도가 없다. */
const UNLIMITED = 13

const values = {
  method: 2, // 빛을 가져오는 방법: 0 BSDF 샘플링만, 1 조명 샘플링만, 2 MIS
  light: 0.8, // 조명의 한 변 길이의 절반
  gloss: 6, // 판의 광택. 퐁 지수 = 2^gloss
  view: 0, // 0 보통, 1 어느 쪽 샘플링이 빛을 가져왔는지 색으로
  limit: UNLIMITED, // 샘플 수 한도 = 2^limit
  bounces: 5, // 표면에서 튕기는 최대 횟수
  speed: 4, // 한 프레임에 더하는 샘플 수
}

export const params: readonly ParamDef[] = [
  { key: 'method', label: '방법 (0 BSDF 샘플링 · 1 조명 샘플링 · 2 MIS)', min: 0, max: 2, step: 1, value: values.method },
  { key: 'light', label: '조명 크기', min: 0.1, max: 1.6, step: 0.1, value: values.light },
  { key: 'gloss', label: '판의 광택 (클수록 거울에 가깝다)', min: 0, max: 12, step: 1, value: values.gloss },
  { key: 'view', label: '보기 (0 보통 · 1 빛을 가져온 방법)', min: 0, max: 1, step: 1, value: values.view },
  { key: 'limit', label: '샘플 수 한도 (2의 거듭제곱 · 13 무제한)', min: 0, max: UNLIMITED, step: 1, value: values.limit },
  { key: 'bounces', label: '최대 튕김 수', min: 1, max: 8, step: 1, value: values.bounces },
  { key: 'speed', label: '프레임당 샘플', min: 1, max: 8, step: 1, value: values.speed },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  chance: { method: 0, light: 0.3, gloss: 2, limit: 4 }, // 우연히 닿기를 기다리기
  nee: { method: 1, light: 0.3, gloss: 2, limit: 4 }, // 조명을 직접 겨냥
  pdf: { method: 1, light: 0.3, gloss: 2, limit: 6 }, // 확률 밀도 바꿔 적기 (화면은 조명 샘플링)
  glossy: { method: 1, light: 1.6, gloss: 10, limit: 4 }, // 반짝이는 판과 큰 조명: 조명 샘플링이 진다
  compare: { method: 0, light: 1.6, gloss: 10, limit: 4 }, // 같은 상황에서 BSDF 샘플링
  mis: { method: 2, light: 1.6, gloss: 10, limit: 4 }, // 둘을 섞기
  weights: { method: 2, light: 0.8, gloss: 8, view: 1, limit: 8 }, // 누가 빛을 가져왔는가
  free: {},
}

/** 누적을 처음부터 다시 한다. 장면이나 카메라가 바뀌면 지금까지의 평균은 쓸 수 없다. */
let sampleCount = 0
const restart = () => {
  sampleCount = 0
}

export function setParam(key: string, value: number): void {
  if (!(key in values)) return
  const k = key as keyof typeof values
  if (values[k] === value) return
  values[k] = value
  // 속도만 바꾼 것이면 누적을 이어 간다.
  if (key !== 'speed') restart()
}

// 셰이더의 struct U 와 같은 순서 (96바이트).
const uniforms = new Float32Array(24)

let device: GPUDevice | null = null
let context: GPUCanvasContext | null = null
let canvas: HTMLCanvasElement | null = null
let tracePipeline: GPURenderPipeline | null = null
let presentPipeline: GPURenderPipeline | null = null
let layout: GPUBindGroupLayout | null = null
// 누적 텍스처 두 장. 하나를 읽어 다른 하나에 쓰고, 다음 샘플에서 역할을 바꾼다.
let targets: GPUTexture[] = []
let uniformBuffer: GPUBuffer | null = null
let bindGroups: GPUBindGroup[] = [] // bindGroups[i] 는 targets[i] 를 읽는다
let latest = 0 // 가장 최근 결과가 든 텍스처
let stats: HTMLDivElement | null = null
let shownCount = -1

// 방 앞에서 안을 들여다보는 카메라. 끌면 조금 돌아간다.
const camera = { yaw: 0, pitch: 0.02, dist: 10.5 }
const TARGET = [0, 2.5, 0] as const
let drag: { id: number; x: number; y: number } | null = null

function onPointerDown(e: PointerEvent) {
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY }
  canvas?.setPointerCapture(e.pointerId)
}
function onPointerMove(e: PointerEvent) {
  if (!drag || drag.id !== e.pointerId) return
  camera.yaw = Math.max(-0.7, Math.min(0.7, camera.yaw - (e.clientX - drag.x) * 0.005))
  camera.pitch = Math.max(-0.25, Math.min(0.5, camera.pitch + (e.clientY - drag.y) * 0.005))
  drag.x = e.clientX
  drag.y = e.clientY
  restart()
}
function onPointerUp(e: PointerEvent) {
  if (drag?.id === e.pointerId) drag = null
}
function onWheel(e: WheelEvent) {
  e.preventDefault()
  camera.dist = Math.max(4, Math.min(16, camera.dist * Math.exp(e.deltaY * 0.001)))
  restart()
}

/** 캔버스 크기에 맞는 누적 텍스처를 만든다. */
function createTargets(width: number, height: number): void {
  if (!device || !layout || !uniformBuffer) return
  const buffer = uniformBuffer
  for (const t of targets) t.destroy()
  targets = [0, 1].map(() =>
    device!.createTexture({
      size: [Math.max(1, width), Math.max(1, height)],
      // 수천 번의 평균을 내려면 정밀도가 필요하다. 채널당 32비트 실수.
      format: 'rgba32float',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    }),
  )
  bindGroups = targets.map((texture) =>
    device!.createBindGroup({
      layout: layout!,
      entries: [
        { binding: 0, resource: { buffer } },
        { binding: 1, resource: texture.createView() },
      ],
    }),
  )
  restart()
}

export function init(c: HTMLCanvasElement, gpuDevice: GPUDevice, gpu: GpuContext): void {
  canvas = c
  device = gpuDevice
  context = gpu.context

  const module = device.createShaderModule({ code: shaderCode })
  // 누적 텍스처는 필터링 없이 픽셀 그대로 읽는다 (rgba32float 는 기본으로는 필터링할 수 없다).
  layout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
      { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'unfilterable-float' } },
    ],
  })
  const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] })
  tracePipeline = device.createRenderPipeline({
    layout: pipelineLayout,
    vertex: { module, entryPoint: 'vs' },
    fragment: { module, entryPoint: 'fsTrace', targets: [{ format: 'rgba32float' }] },
  })
  presentPipeline = device.createRenderPipeline({
    layout: pipelineLayout,
    vertex: { module, entryPoint: 'vs' },
    fragment: { module, entryPoint: 'fsPresent', targets: [{ format: gpu.format }] },
  })
  uniformBuffer = device.createBuffer({
    size: uniforms.byteLength,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  createTargets(c.width, c.height)

  // 누적한 샘플 수를 보여 줄 작은 글자판. 캔버스 위에 얹고 dispose 에서 치운다.
  stats = document.createElement('div')
  stats.style.cssText =
    'position:absolute;left:12px;bottom:12px;z-index:1;padding:6px 10px;border-radius:8px;pointer-events:none;' +
    'font-size:0.8rem;line-height:1.5;font-variant-numeric:tabular-nums;' +
    'color:#eee;background:rgba(20,20,20,0.82);border:1px solid #2c2c2c'
  c.parentElement?.appendChild(stats)
  shownCount = -1

  c.style.touchAction = 'none'
  c.style.cursor = 'grab'
  c.addEventListener('pointerdown', onPointerDown)
  c.addEventListener('pointermove', onPointerMove)
  c.addEventListener('pointerup', onPointerUp)
  c.addEventListener('pointercancel', onPointerUp)
  c.addEventListener('wheel', onWheel, { passive: false })

  camera.yaw = 0
  camera.pitch = 0.02
  camera.dist = 10.5
}

export function resize(width: number, height: number): void {
  createTargets(width, height)
}

export function frame(): void {
  if (!device || !context || !canvas || !tracePipeline || !presentPipeline || !uniformBuffer || bindGroups.length < 2) return

  const cp = Math.cos(camera.pitch)
  const fwd = [-Math.sin(camera.yaw) * cp, -Math.sin(camera.pitch), -Math.cos(camera.yaw) * cp] as const
  const pos = [TARGET[0] - fwd[0] * camera.dist, TARGET[1] - fwd[1] * camera.dist, TARGET[2] - fwd[2] * camera.dist]
  const rl = Math.hypot(fwd[2], fwd[0])
  const right = [-fwd[2] / rl, 0, fwd[0] / rl] as const // fwd × (0,1,0)
  const up = [
    right[1] * fwd[2] - right[2] * fwd[1],
    right[2] * fwd[0] - right[0] * fwd[2],
    right[0] * fwd[1] - right[1] * fwd[0],
  ]

  // 이번 프레임에 더할 샘플 수. 한도에 닿으면 더 그리지 않고 지금 결과만 보여 준다.
  const limit = values.limit >= UNLIMITED ? Infinity : 2 ** values.limit
  const todo = Math.max(0, Math.min(values.speed, limit - sampleCount))

  // 샘플마다 유니폼(샘플 번호)이 다르므로 샘플 하나씩 따로 제출한다.
  for (let i = 0; i < todo; i++) {
    const read = latest // 첫 샘플은 이전 값의 가중치가 0 이라 무엇을 읽어도 상관없다
    const write = 1 - read
    uniforms.set([...pos, sampleCount], 0)
    uniforms.set([...right, values.bounces], 4)
    uniforms.set([...up, values.method], 8)
    uniforms.set([...fwd, Math.tan((40 * Math.PI) / 360)], 12)
    uniforms.set([canvas.width, canvas.height, values.light, values.gloss, values.view], 16)
    device.queue.writeBuffer(uniformBuffer, 0, uniforms)

    const encoder = device.createCommandEncoder()
    const pass = encoder.beginRenderPass({
      colorAttachments: [{ view: targets[write]!.createView(), loadOp: 'clear', storeOp: 'store' }],
    })
    pass.setPipeline(tracePipeline)
    pass.setBindGroup(0, bindGroups[read]!)
    pass.draw(3)
    pass.end()
    device.queue.submit([encoder.finish()])
    latest = write
    sampleCount++
  }

  const encoder = device.createCommandEncoder()
  const pass = encoder.beginRenderPass({
    colorAttachments: [
      {
        view: context.getCurrentTexture().createView(),
        clearValue: { r: 0, g: 0, b: 0, a: 1 },
        loadOp: 'clear',
        storeOp: 'store',
      },
    ],
  })
  pass.setPipeline(presentPipeline)
  pass.setBindGroup(0, bindGroups[latest]!)
  pass.draw(3)
  pass.end()
  device.queue.submit([encoder.finish()])

  if (stats && shownCount !== sampleCount) {
    shownCount = sampleCount
    stats.textContent = `픽셀당 샘플 ${sampleCount.toLocaleString('en-US')}`
  }
}

export function dispose(): void {
  if (canvas) {
    canvas.removeEventListener('pointerdown', onPointerDown)
    canvas.removeEventListener('pointermove', onPointerMove)
    canvas.removeEventListener('pointerup', onPointerUp)
    canvas.removeEventListener('pointercancel', onPointerUp)
    canvas.removeEventListener('wheel', onWheel)
  }
  stats?.remove()
  stats = null
  drag = null
  device = null
  context = null
  canvas = null
  tracePipeline = null
  presentPipeline = null
  layout = null
  targets = []
  uniformBuffer = null
  bindGroups = []
  latest = 0
  sampleCount = 0
}
