// 광선과 도형(구, 평면, 삼각형, 상자)의 교차. 도형을 하나씩 늘려 가며 교차 검사가 내놓는 값을 화면에 그린다.
//   trace.wgsl 도형별 교차 함수와 화면 표시
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import shaderCode from './trace.wgsl?raw'
import notesHtml from './notes.md'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{shader}}', () => escapeHtml(shaderCode.trim()))

const values = {
  shapes: 4, // 그릴 도형 수: 0 없음, 1 구, 2 +평면, 3 +삼각형, 4 +상자
  view: 5, // 보여 줄 값: 0 광선 방향, 1 맞음 여부, 2 거리, 3 법선, 4 무게중심 좌표, 5 조명
  shadow: 1, // 그림자 광선
  bias: 0.001, // 그림자 광선이 무시할 가까운 거리
  light: 40, // 빛의 방위각 (도)
}

export const params: readonly ParamDef[] = [
  { key: 'view', label: '보기 (0 방향 · 1 맞음 · 2 거리 · 3 법선 · 4 무게중심 · 5 조명)', min: 0, max: 5, step: 1, value: values.view },
  { key: 'shapes', label: '도형 수 (구 · 평면 · 삼각형 · 상자)', min: 0, max: 4, step: 1, value: values.shapes },
  { key: 'shadow', label: '그림자 광선 (0 끔 · 1 켬)', min: 0, max: 1, step: 1, value: values.shadow },
  { key: 'bias', label: '그림자 광선 시작 거리', min: 0, max: 0.02, step: 0.0005, value: values.bias },
  { key: 'light', label: '빛의 방향 (도)', min: 0, max: 360, step: 5, value: values.light },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  ray: { view: 0, shapes: 0 }, // 광선 방향만
  sphere: { view: 1, shapes: 1 }, // 구: 맞았는가
  plane: { view: 2, shapes: 2 }, // 평면 추가, 거리로 보기
  triangle: { view: 4, shapes: 3 }, // 삼각형 추가, 무게중심 좌표
  box: { view: 3, shapes: 4 }, // 상자 추가, 법선
  nearest: { view: 2, shapes: 4 }, // 가장 가까운 교차
  shade: { view: 5, shapes: 4, shadow: 0 }, // 법선으로 조명
  shadow: { view: 5, shapes: 4, shadow: 1, bias: 0 }, // 그림자 광선과 자기 교차
  free: {}, // 기본 상태에서 자유롭게
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

// 셰이더의 struct U 와 같은 순서 (96바이트).
const uniforms = new Float32Array(24)

let device: GPUDevice | null = null
let context: GPUCanvasContext | null = null
let canvas: HTMLCanvasElement | null = null
let pipeline: GPURenderPipeline | null = null
let uniformBuffer: GPUBuffer | null = null
let bindGroup: GPUBindGroup | null = null

// 궤도 카메라. 끌기 전까지는 천천히 돈다.
const camera = { yaw: 0.5, pitch: 0.3, dist: 9, auto: true, lastTime: 0 }
const TARGET = [0.2, 0.9, 0] as const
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
  bindGroup = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [{ binding: 0, resource: { buffer: uniformBuffer } }],
  })

  c.style.touchAction = 'none'
  c.style.cursor = 'grab'
  c.addEventListener('pointerdown', onPointerDown)
  c.addEventListener('pointermove', onPointerMove)
  c.addEventListener('pointerup', onPointerUp)
  c.addEventListener('pointercancel', onPointerUp)
  c.addEventListener('wheel', onWheel, { passive: false })

  camera.yaw = 0.5
  camera.pitch = 0.3
  camera.dist = 9
  camera.auto = true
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

  // 빛을 향하는 방향. 높이는 고정하고 방위각만 돌린다.
  const az = (values.light * Math.PI) / 180
  const light = [Math.cos(az) * 0.6, 0.8, Math.sin(az) * 0.6] as const

  uniforms.set([...pos, values.shapes], 0)
  uniforms.set([...right, values.view], 4)
  uniforms.set([...up, values.shadow], 8)
  uniforms.set([...fwd, Math.tan((40 * Math.PI) / 360)], 12)
  uniforms.set([...light, values.bias], 16)
  uniforms.set([canvas.width, canvas.height], 20)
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
