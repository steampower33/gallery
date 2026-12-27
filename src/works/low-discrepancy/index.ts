// 저불일치 수열과 블루 노이즈. 표본을 뽑는 여러 방법의 점 분포를 보고, 그 차이가 부드러운 그림자에서 어떻게 드러나는지 본다.
//   sample.wgsl   표본 점 만들기, 점 분포와 그림자 장면 그리기
//   bluenoise.ts  블루 노이즈 텍스처 만들기 (void-and-cluster)
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import shaderCode from './sample.wgsl?raw'
import generatorCode from './bluenoise.ts?raw'
import notesHtml from './notes.md'
import { makeBlueNoise } from './bluenoise'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml
  .replace('{{generator}}', () => escapeHtml(generatorCode.trim()))
  .replace('{{shader}}', () => escapeHtml(shaderCode.trim()))

const values = {
  view: 1, // 0 점 분포, 1 그림자 장면, 2 어긋남 텍스처 (왼쪽 백색 잡음 · 오른쪽 블루 노이즈)
  pattern: 3, // 표본 뽑는 법: 0 무작위, 1 칸마다 하나, 2 Halton, 3 R2
  count: 4, // 표본 수 = 2^count
  offset: 2, // 픽셀마다의 어긋남: 0 없음, 1 백색 잡음, 2 블루 노이즈
  light: 1.0, // 조명의 한 변 길이의 절반
}

export const params: readonly ParamDef[] = [
  { key: 'view', label: '보기 (0 점 분포 · 1 그림자 · 2 잡음 텍스처)', min: 0, max: 2, step: 1, value: values.view },
  { key: 'pattern', label: '표본 (0 무작위 · 1 칸마다 하나 · 2 Halton · 3 R2)', min: 0, max: 3, step: 1, value: values.pattern },
  { key: 'count', label: '표본 수 (2의 거듭제곱)', min: 0, max: 8, step: 1, value: values.count },
  { key: 'offset', label: '픽셀마다 어긋남 (0 없음 · 1 백색 · 2 블루)', min: 0, max: 2, step: 1, value: values.offset },
  { key: 'light', label: '조명 크기', min: 0.2, max: 2, step: 0.1, value: values.light },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  random: { view: 0, pattern: 0, count: 6 }, // 무작위 점은 뭉친다
  stratified: { view: 0, pattern: 1, count: 6 }, // 칸마다 하나
  halton: { view: 0, pattern: 2, count: 6 }, // 저불일치 수열
  r2: { view: 0, pattern: 3, count: 6 }, // 더하기만으로 만드는 수열
  shadow: { view: 1, pattern: 0, count: 4, offset: 1 }, // 그림자에서 비교
  same: { view: 1, pattern: 3, count: 4, offset: 0 }, // 모든 픽셀이 같은 점을 쓰면
  noise: { view: 2 }, // 백색 잡음과 블루 노이즈
  blue: { view: 1, pattern: 3, count: 1, offset: 1 }, // 같은 오차, 다른 분포
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

// 셰이더의 struct U 와 같은 순서 (80바이트).
const uniforms = new Float32Array(20)

/** 블루 노이즈 텍스처의 한 변. */
const NOISE_SIZE = 64
// 만드는 데 시간이 조금 걸리므로 한 번 만든 것을 장을 다시 열 때도 쓴다.
let noisePixels: Uint8Array | null = null

let device: GPUDevice | null = null
let context: GPUCanvasContext | null = null
let canvas: HTMLCanvasElement | null = null
let pipeline: GPURenderPipeline | null = null
let uniformBuffer: GPUBuffer | null = null
let bindGroup: GPUBindGroup | null = null

// 궤도 카메라. 끌기 전까지는 천천히 돈다.
const camera = { yaw: 0.45, pitch: 0.42, dist: 10, auto: false, lastTime: 0 }
const TARGET = [0.2, 0.7, 0] as const
let drag: { id: number; x: number; y: number } | null = null

function onPointerDown(e: PointerEvent) {
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY }
  camera.auto = false
  canvas?.setPointerCapture(e.pointerId)
}
function onPointerMove(e: PointerEvent) {
  if (!drag || drag.id !== e.pointerId) return
  camera.yaw -= (e.clientX - drag.x) * 0.006
  camera.pitch = Math.max(-0.05, Math.min(1.5, camera.pitch + (e.clientY - drag.y) * 0.006))
  drag.x = e.clientX
  drag.y = e.clientY
}
function onPointerUp(e: PointerEvent) {
  if (drag?.id === e.pointerId) drag = null
}
function onWheel(e: WheelEvent) {
  e.preventDefault()
  camera.dist = Math.max(2, Math.min(30, camera.dist * Math.exp(e.deltaY * 0.001)))
}

export function init(c: HTMLCanvasElement, gpuDevice: GPUDevice, gpu: GpuContext): void {
  canvas = c
  device = gpuDevice
  context = gpu.context

  const module = device.createShaderModule({ code: shaderCode })
  pipeline = device.createRenderPipeline({
    layout: 'auto',
    vertex: { module, entryPoint: 'vs' },
    fragment: { module, entryPoint: 'fs', targets: [{ format: gpu.format }] },
  })
  uniformBuffer = device.createBuffer({
    size: uniforms.byteLength,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })

  // 블루 노이즈를 만들어 텍스처로 올린다. 순위(0..4095)를 0..255 로 줄여 한 채널에 담는다.
  if (!noisePixels) {
    const rank = makeBlueNoise(NOISE_SIZE)
    noisePixels = new Uint8Array(rank.length)
    for (let i = 0; i < rank.length; i++) noisePixels[i] = Math.floor((rank[i]! * 256) / rank.length)
  }
  const noise = device.createTexture({
    size: [NOISE_SIZE, NOISE_SIZE],
    format: 'r8unorm',
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  })
  device.queue.writeTexture({ texture: noise }, noisePixels, { bytesPerRow: NOISE_SIZE }, [NOISE_SIZE, NOISE_SIZE])

  bindGroup = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: uniformBuffer } },
      { binding: 1, resource: noise.createView() },
    ],
  })

  c.style.touchAction = 'none'
  c.style.cursor = 'grab'
  c.addEventListener('pointerdown', onPointerDown)
  c.addEventListener('pointermove', onPointerMove)
  c.addEventListener('pointerup', onPointerUp)
  c.addEventListener('pointercancel', onPointerUp)
  c.addEventListener('wheel', onWheel, { passive: false })

  camera.yaw = 0.45
  camera.pitch = 0.42
  camera.dist = 10
  camera.auto = false
  camera.lastTime = 0
}

export function frame(time: number): void {
  if (!device || !context || !canvas || !pipeline || !uniformBuffer || !bindGroup) return

  if (camera.auto) camera.yaw += (time - camera.lastTime) * 0.1
  camera.lastTime = time

  // 궤도 카메라의 위치와 세 축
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

  uniforms.set([...pos, values.view], 0)
  uniforms.set([...right, values.pattern], 4)
  uniforms.set([...up, 2 ** values.count], 8)
  uniforms.set([...fwd, Math.tan((40 * Math.PI) / 360)], 12)
  uniforms.set([canvas.width, canvas.height, values.offset, values.light], 16)
  device.queue.writeBuffer(uniformBuffer, 0, uniforms)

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
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, bindGroup)
  pass.draw(3)
  pass.end()
  device.queue.submit([encoder.finish()])
}

export function dispose(): void {
  if (canvas) {
    canvas.removeEventListener('pointerdown', onPointerDown)
    canvas.removeEventListener('pointermove', onPointerMove)
    canvas.removeEventListener('pointerup', onPointerUp)
    canvas.removeEventListener('pointercancel', onPointerUp)
    canvas.removeEventListener('wheel', onWheel)
  }
  drag = null
  device = null
  context = null
  canvas = null
  pipeline = null
  uniformBuffer = null
  bindGroup = null
}
