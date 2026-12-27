// 디노이징과 시간적 누적. 픽셀당 경로 하나짜리 그림을 시간과 공간에서 평균 내어 볼 만하게 만든다.
//   denoise.wgsl  경로 추적, 시간적 누적, 가장자리를 지키는 필터, 화면 표시
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import shaderCode from './denoise.wgsl?raw'
import notesHtml from './notes.md'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{shader}}', () => escapeHtml(shaderCode.trim()))

const values = {
  view: 0, // 0 결과, 1 법선, 2 거리, 3 표면의 색, 4 누적된 프레임 수
  filter: 2, // 공간 필터: 0 없음, 1 그냥 흐리기, 2 가장자리 지키기
  passes: 4, // 필터를 도는 횟수. 돌 때마다 간격이 두 배가 된다
  demod: 1, // 1 이면 표면의 색을 떼어 놓고 조명값만 거른다
  alpha: 0.2, // 새 프레임을 섞는 비율. 1 이면 누적하지 않는다
  reproject: 1, // 1 이면 이전 프레임에서의 자리를 찾아간다
  motion: 1, // 1 이면 카메라가 좌우로 움직인다
  luma: 0, // 1 이면 밝기가 다른 이웃도 덜 섞는다
  light: 0.8, // 조명의 한 변 길이의 절반
}

export const params: readonly ParamDef[] = [
  { key: 'view', label: '보기 (0 결과 · 1 법선 · 2 거리 · 3 표면색 · 4 누적 수)', min: 0, max: 4, step: 1, value: values.view },
  { key: 'filter', label: '공간 필터 (0 없음 · 1 흐리기 · 2 가장자리 지키기)', min: 0, max: 2, step: 1, value: values.filter },
  { key: 'passes', label: '필터 횟수', min: 1, max: 5, step: 1, value: values.passes },
  { key: 'demod', label: '표면색 분리', min: 0, max: 1, step: 1, value: values.demod },
  { key: 'alpha', label: '새 프레임 비율 (1 누적 없음)', min: 0.05, max: 1, step: 0.05, value: values.alpha },
  { key: 'reproject', label: '재투영', min: 0, max: 1, step: 1, value: values.reproject },
  { key: 'motion', label: '카메라 움직임', min: 0, max: 1, step: 1, value: values.motion },
  { key: 'luma', label: '밝기 차이로 막기', min: 0, max: 1, step: 1, value: values.luma },
  { key: 'light', label: '조명 크기', min: 0.2, max: 1.6, step: 0.1, value: values.light },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  noisy: { filter: 0, alpha: 1, motion: 0 }, // 픽셀당 경로 하나
  blur: { filter: 1, passes: 3, alpha: 1, demod: 0, motion: 0 }, // 그냥 흐리기
  guide: { view: 1, motion: 0 }, // 길잡이: 법선과 거리
  edge: { filter: 2, passes: 1, alpha: 1, demod: 0, motion: 0 }, // 가장자리를 지키는 필터
  atrous: { filter: 2, passes: 5, alpha: 1, demod: 0, motion: 0 }, // 간격을 넓혀 가며
  demod: { filter: 2, passes: 5, alpha: 1, demod: 1, motion: 0 }, // 표면색을 떼어 놓고
  temporal: { filter: 0, alpha: 0.1, motion: 0 }, // 시간으로 평균
  ghost: { filter: 0, alpha: 0.1, motion: 1, reproject: 0 }, // 움직이면 번진다
  both: { filter: 2, passes: 4, alpha: 0.2, motion: 1, reproject: 1 }, // 시간과 공간을 함께
  shadow: { filter: 2, passes: 5, alpha: 0.2, motion: 0, luma: 0, light: 0.3 }, // 그림자가 번진다
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

// 셰이더의 struct U 와 같은 순서 (144바이트).
const uniforms = new Float32Array(36)

let device: GPUDevice | null = null
let context: GPUCanvasContext | null = null
let canvas: HTMLCanvasElement | null = null
let layout: GPUBindGroupLayout | null = null
let uniformBuffer: GPUBuffer | null = null
let pipelines: { trace: GPURenderPipeline; temporal: GPURenderPipeline; atrous: GPURenderPipeline; present: GPURenderPipeline } | null = null

// 프레임마다 쓰는 그림들. 모두 화면과 같은 크기다.
type Views = {
  noisy: GPUTextureView // 이번 프레임의 조명값
  albedo: GPUTextureView // 표면의 색
  guide: GPUTextureView[] // 법선과 거리. 이번 것과 이전 것
  history: GPUTextureView[] // 시간적 누적. 이번 것과 이전 것
  filtered: GPUTextureView[] // 공간 필터가 번갈아 쓰는 두 장
}
let textures: GPUTexture[] = []
let views: Views | null = null
let frameIndex = 0

// 방 앞에서 안을 들여다보는 카메라.
const camera = { yaw: 0, pitch: 0.02, dist: 10.5 }
const TARGET = [0, 2.5, 0] as const
let drag: { id: number; x: number; y: number } | null = null
/** 이전 프레임의 카메라 (위치, 오른쪽, 위, 앞). 재투영에 쓴다. */
let previous: number[][] | null = null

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
}
function onPointerUp(e: PointerEvent) {
  if (drag?.id === e.pointerId) drag = null
}
function onWheel(e: WheelEvent) {
  e.preventDefault()
  camera.dist = Math.max(4, Math.min(16, camera.dist * Math.exp(e.deltaY * 0.001)))
}

function createTargets(width: number, height: number): void {
  if (!device) return
  const d = device
  for (const t of textures) t.destroy()
  textures = []
  const make = () => {
    const texture = d.createTexture({
      size: [Math.max(1, width), Math.max(1, height)],
      format: 'rgba16float',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    })
    textures.push(texture)
    return texture.createView()
  }
  views = {
    noisy: make(),
    albedo: make(),
    guide: [make(), make()],
    history: [make(), make()],
    filtered: [make(), make()],
  }
  previous = null
}

export function init(c: HTMLCanvasElement, gpuDevice: GPUDevice, gpu: GpuContext): void {
  canvas = c
  device = gpuDevice
  context = gpu.context

  const module = device.createShaderModule({ code: shaderCode })
  const texture: GPUBindGroupLayoutEntry['texture'] = { sampleType: 'unfilterable-float' }
  layout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
      { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture },
      { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture },
      { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture },
      { binding: 4, visibility: GPUShaderStage.FRAGMENT, texture },
    ],
  })
  const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] })
  const pipeline = (entryPoint: string, formats: GPUTextureFormat[]) =>
    gpuDevice.createRenderPipeline({
      layout: pipelineLayout,
      vertex: { module, entryPoint: 'vs' },
      fragment: { module, entryPoint, targets: formats.map((format) => ({ format })) },
    })
  pipelines = {
    trace: pipeline('fsTrace', ['rgba16float', 'rgba16float', 'rgba16float']),
    temporal: pipeline('fsTemporal', ['rgba16float']),
    atrous: pipeline('fsAtrous', ['rgba16float']),
    present: pipeline('fsPresent', [gpu.format]),
  }
  uniformBuffer = device.createBuffer({
    size: uniforms.byteLength,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  createTargets(c.width, c.height)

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
  if (!device || !context || !canvas || !pipelines || !uniformBuffer || !layout || !views) return
  const d = device
  const v = views
  const bindLayout = layout
  const buffer = uniformBuffer

  // 카메라. motion 이 켜져 있으면 좌우로 천천히 흔든다.
  const yaw = camera.yaw + (values.motion ? 0.3 * Math.sin(performance.now() * 0.0008) : 0)
  const cp = Math.cos(camera.pitch)
  const fwd = [-Math.sin(yaw) * cp, -Math.sin(camera.pitch), -Math.cos(yaw) * cp]
  const pos = [TARGET[0] - fwd[0]! * camera.dist, TARGET[1] - fwd[1]! * camera.dist, TARGET[2] - fwd[2]! * camera.dist]
  const rl = Math.hypot(fwd[2]!, fwd[0]!)
  const right = [-fwd[2]! / rl, 0, fwd[0]! / rl]
  const up = [
    right[1]! * fwd[2]! - right[2]! * fwd[1]!,
    right[2]! * fwd[0]! - right[0]! * fwd[2]!,
    right[0]! * fwd[1]! - right[1]! * fwd[0]!,
  ]
  const now = [pos, right, up, fwd]
  const before = previous ?? now

  const writeUniforms = (stepSize: number) => {
    uniforms.set([...pos, frameIndex % 65536], 0)
    uniforms.set([...right, stepSize], 4)
    uniforms.set([...up, values.filter], 8)
    uniforms.set([...fwd, Math.tan((40 * Math.PI) / 360)], 12)
    uniforms.set([...before[0]!, values.alpha], 16)
    uniforms.set([...before[1]!, values.reproject], 20)
    uniforms.set([...before[2]!, values.demod], 24)
    uniforms.set([...before[3]!, values.view], 28)
    uniforms.set([canvas!.width, canvas!.height, values.light, values.luma], 32)
    d.queue.writeBuffer(buffer, 0, uniforms)
  }
  /** 텍스처 넷을 읽어 targets 에 그리는 패스 하나를 제출한다. 쓰지 않는 자리에는 아무 텍스처나 넣는다. */
  const run = (pipeline: GPURenderPipeline, inputs: GPUTextureView[], targets: GPUTextureView[], stepSize = 1) => {
    writeUniforms(stepSize)
    const bindGroup = d.createBindGroup({
      layout: bindLayout,
      entries: [
        { binding: 0, resource: { buffer } },
        ...[0, 1, 2, 3].map((i) => ({ binding: i + 1, resource: inputs[i] ?? inputs[0]! })),
      ],
    })
    const encoder = d.createCommandEncoder()
    const pass = encoder.beginRenderPass({
      colorAttachments: targets.map((view) => ({ view, loadOp: 'clear' as const, storeOp: 'store' as const })),
    })
    pass.setPipeline(pipeline)
    pass.setBindGroup(0, bindGroup)
    pass.draw(3)
    pass.end()
    d.queue.submit([encoder.finish()])
  }

  const cur = frameIndex % 2
  const old = 1 - cur

  // 1. 픽셀당 경로 하나. 조명값, 길잡이, 표면의 색을 따로 낸다. (읽는 텍스처는 없으므로 쓰지 않는 것을 넣는다)
  run(pipelines.trace, [v.filtered[0]!], [v.noisy, v.guide[cur]!, v.albedo])
  // 2. 이전 프레임들과 섞는다.
  run(pipelines.temporal, [v.noisy, v.guide[cur]!, v.history[old]!, v.guide[old]!], [v.history[cur]!])
  // 3. 이웃과 섞는다. 돌 때마다 간격을 두 배로.
  let result = v.history[cur]!
  if (values.filter > 0) {
    for (let i = 0; i < values.passes; i++) {
      const target = v.filtered[i % 2]!
      run(pipelines.atrous, [result, v.guide[cur]!], [target], 2 ** i)
      result = target
    }
  }
  // 4. 화면에.
  run(pipelines.present, [result, v.guide[cur]!, v.albedo, v.history[cur]!], [context.getCurrentTexture().createView()])

  previous = now
  frameIndex++
}

export function dispose(): void {
  if (canvas) {
    canvas.removeEventListener('pointerdown', onPointerDown)
    canvas.removeEventListener('pointermove', onPointerMove)
    canvas.removeEventListener('pointerup', onPointerUp)
    canvas.removeEventListener('pointercancel', onPointerUp)
    canvas.removeEventListener('wheel', onWheel)
  }
  for (const t of textures) t.destroy()
  textures = []
  views = null
  previous = null
  drag = null
  device = null
  context = null
  canvas = null
  layout = null
  uniformBuffer = null
  pipelines = null
  frameIndex = 0
}
