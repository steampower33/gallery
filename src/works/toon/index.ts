// 툰 렌더링: 빛을 몇 단으로 끊고, 가장자리에 먹선을 긋는다.
//   cat.ts    고양이와 상자의 삼각형
//   ink.wgsl  칠하기, 뒤집은 껍질, 그림에서 선 찾기 (글 끝에 실린다)
//   index.ts  패스의 순서
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { cameraMatrix } from '../_shared/solid'
import { build, FLOATS } from './cat'
import shader from './ink.wgsl?raw'
import notesHtml from './notes.md'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{shader}}', () => escapeHtml(shader.trim()))

const values = {
  method: 1, bands: 2, soft: 0.04, tint: 1, shine: 1, rim: 1, face: 1, pattern: 0, line: 3, width: 2.5, evenly: 1, welded: 1, only: 0, view: 0, near: 1, sun: -40, orbit: 0,
}

export const params: readonly ParamDef[] = [
  { key: 'method', label: '칠하기 (0 매끈하게 · 1 끊어서 · 2 따뜻하고 차게)', min: 0, max: 2, step: 1, value: values.method },
  { key: 'bands', label: '몇 단으로 끊나', min: 2, max: 6, step: 1, value: values.bands },
  { key: 'soft', label: '경계를 문지르는 정도', min: 0, max: 1, step: 0.02, value: values.soft },
  { key: 'tint', label: '그늘에 색 넣기', min: 0, max: 1, step: 0.1, value: values.tint },
  { key: 'shine', label: '반짝임', min: 0, max: 1, step: 1, value: values.shine },
  { key: 'rim', label: '가장자리 빛', min: 0, max: 1, step: 1, value: values.rim },
  { key: 'face', label: '얼굴의 법선 다듬기', min: 0, max: 1, step: 1, value: values.face },
  { key: 'pattern', label: '그늘의 무늬 (0 없음 · 1 점 · 2 빗금)', min: 0, max: 2, step: 1, value: values.pattern },
  { key: 'line', label: '선 (0 없음 · 1 뒤집은 껍질 · 2 그림에서 찾기 · 3 둘 다)', min: 0, max: 3, step: 1, value: values.line },
  { key: 'width', label: '선의 굵기 (픽셀)', min: 0.5, max: 12, step: 0.5, value: values.width },
  { key: 'evenly', label: '멀어도 같은 굵기로', min: 0, max: 1, step: 1, value: values.evenly },
  { key: 'welded', label: '모서리에서 이어 붙인 법선', min: 0, max: 1, step: 1, value: values.welded },
  { key: 'only', label: '찾은 선 (0 모두 · 1 깊이 · 2 법선 · 3 물체 번호)', min: 0, max: 3, step: 1, value: values.only },
  { key: 'view', label: '보기 (0 그림 · 1 깊이 · 2 법선 · 3 찾은 선)', min: 0, max: 3, step: 1, value: values.view },
  { key: 'near', label: '카메라까지의 거리 (배)', min: 0.5, max: 3, step: 0.1, value: values.near },
  { key: 'sun', label: '빛의 방향 (도)', min: -180, max: 180, step: 5, value: values.sun },
  { key: 'orbit', label: '빛 돌리기', min: 0, max: 1, step: 1, value: values.orbit },
]

const PLAIN = { line: 0, shine: 0, rim: 0, face: 0 }
// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 만화 고양이
  smooth: { ...PLAIN, method: 0 }, // 곧이곧대로
  bands: { ...PLAIN, tint: 0, orbit: 1 }, // 빛을 끊는다
  tint: { ...PLAIN }, // 그늘의 색
  gooch: { ...PLAIN, method: 2, line: 1 }, // 따뜻하고 차게
  shine: { ...PLAIN, shine: 1, rim: 1, orbit: 1 }, // 반짝임도 끊는다
  face: { ...PLAIN, shine: 1, rim: 1, near: 0.6, orbit: 1 }, // 얼굴의 그늘
  hull: { line: 1, width: 6 }, // 뒤집은 껍질
  broken: { line: 1, width: 7, welded: 0 }, // 터진 모서리
  width: { line: 1, evenly: 0, near: 2.4 }, // 선의 굵기
  buffers: { line: 2, view: 3 }, // 그림에서 찾기
  dots: { pattern: 1, rim: 0 }, // 점과 빗금
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

interface Pipes { hull: GPURenderPipeline; drop: GPURenderPipeline; shade: GPURenderPipeline; finish: GPURenderPipeline }
let deviceRef: GPUDevice | null = null
let gpuRef: GpuContext | null = null
let canvasRef: HTMLCanvasElement | null = null
let pipes: Pipes | null = null
let uniform: GPUBuffer | null = null
let mesh: GPUBuffer | null = null
let counts = { cat: 0, all: 0 }
let group: GPUBindGroup | null = null
let targets: { w: number; h: number; k: number; list: GPUTexture[]; group: GPUBindGroup } | null = null
let overlay: HTMLDivElement | null = null
let release: (() => void) | null = null
let yaw = 0
let pitch = 0
let last = 0
let clock = 0
let spun = 0

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  deviceRef = device
  gpuRef = gpu
  canvasRef = canvas
  const made = build(canvas.clientHeight < 420 ? 0.04 : 0.03)
  counts = made
  mesh = device.createBuffer({ size: made.data.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST })
  device.queue.writeBuffer(mesh, 0, made.data)
  uniform = device.createBuffer({ size: 160, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST })
  const module = device.createShaderModule({ code: shader })
  const first = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: {} }] })
  const second = device.createBindGroupLayout({ entries: [0, 1].map((binding) => ({ binding, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'unfilterable-float' as const } })) })
  const layout = device.createPipelineLayout({ bindGroupLayouts: [first] })
  const buffers: GPUVertexBufferLayout[] = [{
    arrayStride: FLOATS * 4,
    attributes: [0, 1, 2, 3, 4].map((i) => ({ shaderLocation: i, offset: i * 12, format: i < 4 ? ('float32x3' as const) : ('float32' as const) })),
  }]
  const make = (vs: string, fs: string, cullMode: GPUCullMode) =>
    device.createRenderPipeline({
      layout,
      vertex: { module, entryPoint: vs, buffers },
      fragment: { module, entryPoint: fs, targets: [{ format: 'rgba8unorm' }, { format: 'rgba16float' }] },
      primitive: { cullMode },
      depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less' },
    })
  pipes = {
    shade: make('solid', 'shade', 'back'),
    hull: make('hull', 'outline', 'front'),
    drop: make('drop', 'flatten', 'none'),
    finish: device.createRenderPipeline({
      layout: device.createPipelineLayout({ bindGroupLayouts: [first, second] }),
      vertex: { module, entryPoint: 'full' },
      fragment: { module, entryPoint: 'finish', targets: [{ format: gpu.format }] },
    }),
  }
  group = device.createBindGroup({ layout: first, entries: [{ binding: 0, resource: { buffer: uniform } }] })
  targets = null

  overlay = document.createElement('div')
  overlay.style.cssText = 'position:absolute;left:14px;top:42px;z-index:1;pointer-events:none;font-size:0.8rem;font-weight:600;color:#4a3038;line-height:1.6;text-shadow:0 0 4px #fdf0dc,0 0 4px #fdf0dc,0 0 2px #fdf0dc'
  canvas.parentElement?.appendChild(overlay)
  let held = { x: 0, y: 0 }
  const move = (e: PointerEvent) => {
    if (e.type === 'pointermove' && e.buttons !== 0) {
      const r = canvas.getBoundingClientRect()
      const m = Math.min(r.width, r.height)
      yaw -= ((e.clientX - held.x) / m) * 3
      pitch = Math.max(-0.15, Math.min(1, pitch + ((e.clientY - held.y) / m) * 2))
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
  yaw = pitch = last = clock = spun = 0
}

function resize(): NonNullable<typeof targets> {
  const device = deviceRef!
  const [cw, ch] = [canvasRef!.width, canvasRef!.height]
  // 가로세로 두 배로 그려 모으면 선이 매끈하다. 화면이 아주 크면 그대로 그린다
  const k = cw * ch * 4 > 9_000_000 ? 1 : 2
  const [w, h] = [cw * k, ch * k]
  if (targets && targets.w === w && targets.h === h) return targets
  targets?.list.forEach((t) => t.destroy())
  const make = (format: GPUTextureFormat) => device.createTexture({ size: [w, h], format, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING })
  const list = [make('rgba8unorm'), make('rgba16float'), make('depth24plus')]
  targets = { w, h, k, list, group: device.createBindGroup({ layout: pipes!.finish.getBindGroupLayout(1), entries: [0, 1].map((i) => ({ binding: i, resource: list[i]!.createView() })) }) }
  return targets
}

export function frame(time: number): void {
  if (!deviceRef || !pipes || !uniform || !mesh || !canvasRef || !gpuRef || !group) return
  const dt = Math.max(0, Math.min(time - last, 0.05))
  last = time
  clock += dt
  if (values.orbit === 1) spun += dt
  const t = resize()
  const wide = t.w / t.h
  const a = yaw + 0.3
  const b = pitch + 0.16
  const target = values.near < 0.8 ? [0, 1.35, 0] : [0, 1.1, 0]
  const far = 6.2 * values.near * Math.max(1, 1.02 / wide)
  const eye = [Math.sin(a) * Math.cos(b) * far, Math.sin(b) * far, Math.cos(a) * Math.cos(b) * far].map((v, i) => v + target[i]!)
  const s = (values.sun / 180) * Math.PI + spun * 0.7
  const sun = [Math.sin(s) * 0.72, 0.62, Math.cos(s) * 0.72]
  const len = Math.hypot(...sun)
  const beat = clock % 4.3
  const blink = beat < 0.16 ? Math.abs(beat / 0.08 - 1) : 1
  deviceRef.queue.writeBuffer(uniform, 0, new Float32Array([
    ...cameraMatrix(eye, target, 0.24, wide, 0.5, 40), ...eye, values.method, ...sun.map((v) => v / len), values.bands, t.w, t.h, values.soft, values.tint,
    values.width * (t.w / t.k / Math.max(1, canvasRef.clientWidth)), values.evenly, values.welded, values.line, values.shine, values.rim, values.face, values.pattern, values.view, blink, t.k, values.only,
  ]))
  const encoder = deviceRef.createCommandEncoder()
  const pass = encoder.beginRenderPass({
    colorAttachments: [0, 1].map((i) => ({ view: t.list[i]!.createView(), clearValue: { r: 0, g: 0, b: 0, a: 0 }, loadOp: 'clear' as const, storeOp: 'store' as const })),
    depthStencilAttachment: { view: t.list[2]!.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' },
  })
  pass.setBindGroup(0, group)
  pass.setVertexBuffer(0, mesh)
  for (const p of [pipes.drop, pipes.shade, ...(values.line % 2 === 1 ? [pipes.hull] : [])]) {
    pass.setPipeline(p)
    pass.draw(counts.all)
  }
  pass.end()
  const post = encoder.beginRenderPass({ colorAttachments: [{ view: gpuRef.context.getCurrentTexture().createView(), loadOp: 'clear', clearValue: { r: 1, g: 1, b: 1, a: 1 }, storeOp: 'store' }] })
  post.setPipeline(pipes.finish)
  post.setBindGroup(0, group)
  post.setBindGroup(1, t.group)
  post.draw(3)
  post.end()
  deviceRef.queue.submit([encoder.finish()])

  const lines = ['선 없음', '뒤집은 껍질의 선', '그림에서 찾은 선', '껍질의 선과 찾은 선'][values.line]!
  const how = ['매끈한 밝기', `${values.bands}단으로 끊은 밝기`, '따뜻하고 차게'][values.method]!
  const text = values.view === 1 ? '깊이. 어두울수록 가깝다' : values.view === 2 ? '법선' : values.view === 3 ? '찾은 선: 하늘색 깊이 · 자주색 법선 · 노란색 물체 번호 · 겹치면 검정' : `${how} · ${lines}`
  if (overlay && overlay.textContent !== text) overlay.textContent = text
}

export function dispose(): void {
  release?.()
  overlay?.remove()
  targets?.list.forEach((t) => t.destroy())
  mesh?.destroy()
  uniform?.destroy()
  targets = null
  pipes = null
  deviceRef = null
  mesh = uniform = null
  canvasRef = null
}
