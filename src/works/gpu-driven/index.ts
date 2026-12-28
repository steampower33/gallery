// 컴퓨트 셰이더와 GPU 드리븐 렌더링. 무엇을 그릴지를 그래픽 카드가 정하고, 그 결과를 간접 그리기로 바로 그린다.
//   cull.wgsl  컴퓨트 셰이더: 컬링, LOD 고르기, 목록과 그리기 인자 쓰기 (글 끝에 실린다)
//   draw.wgsl  간접 그리기로 불리는 셰이더 (글 끝에 실린다)
// 메시와 행렬은 인스턴싱 장의 mesh.ts 를 그대로 쓴다.
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { buildMeshes, lookAt, multiply, perspective, type Mat4, type Meshes } from '../instancing-lod/mesh'
import cullCode from './cull.wgsl?raw'
import drawCode from './draw.wgsl?raw'
import notesHtml from './notes.md'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{shader}}', () => escapeHtml(cullCode.trim())).replace('{{code}}', () => escapeHtml(drawCode.trim()))

const MAX = 100000 // cull.wgsl 의 MAX 와 같아야 한다
const FOV = (50 * Math.PI) / 180
const FAR = 220

const values = {
  count: 40000,
  cull: 1, // 시야 밖을 버린다
  lod: 1,
  tint: 0,
  spy: 0, // 1 이면 높은 곳의 다른 카메라에서 본다 (컬링은 원래 카메라 기준)
  turn: 1,
  bias: 1,
}

export const params: readonly ParamDef[] = [
  { key: 'count', label: '물체의 수', min: 5000, max: MAX, step: 5000, value: values.count },
  { key: 'cull', label: '시야 밖 버리기', min: 0, max: 1, step: 1, value: values.cull },
  { key: 'lod', label: 'LOD', min: 0, max: 1, step: 1, value: values.lod },
  { key: 'tint', label: '단계를 색으로', min: 0, max: 1, step: 1, value: values.tint },
  { key: 'spy', label: '위에서 지켜보기', min: 0, max: 1, step: 1, value: values.spy },
  { key: 'turn', label: '카메라 돌리기', min: 0, max: 1, step: 1, value: values.turn },
  { key: 'bias', label: 'LOD 문턱 (배)', min: 0.25, max: 6, step: 0.25, value: values.bias },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 물체 사만 개
  above: { spy: 1, cull: 0 }, // 위에서 보면: 전부 그리고 있다
  cull: { spy: 1, cull: 1 }, // 그래픽 카드가 걸러 낸다
  compute: { spy: 1, cull: 1 }, // 컴퓨트 셰이더
  compact: { spy: 1, cull: 1, tint: 1 }, // 목록에 모은다
  indirect: { spy: 0, tint: 1 }, // 간접 그리기
  many: { count: MAX }, // 십만 개
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

let device: GPUDevice | null = null
let context: GPUCanvasContext | null = null
let canvasRef: HTMLCanvasElement | null = null
let meshes: Meshes | null = null
let renderPipeline: GPURenderPipeline | null = null
let cullPipeline: GPUComputePipeline | null = null
let vertexBuffer: GPUBuffer | null = null
let indexBuffer: GPUBuffer | null = null
let uniformBuffer: GPUBuffer | null = null
let paramBuffer: GPUBuffer | null = null
let indirectBuffer: GPUBuffer | null = null
let readBuffer: GPUBuffer | null = null
let sceneGroup: GPUBindGroup | null = null
let cullGroup: GPUBindGroup | null = null
let drawGroups: GPUBindGroup[] = []
let depth: GPUTexture | null = null
let overlay: HTMLDivElement | null = null
const uniforms = new Float32Array(24)
const cullParams = new Float32Array(32)
const drawArgs = new Uint32Array(20)
let reading = false
let frames = 0
let seen = [0, 0, 0, 0] // 그래픽 카드에서 읽어 온 단계별 인스턴스 수
let alive = false

function makeDepth(width: number, height: number): void {
  depth?.destroy()
  depth = device!.createTexture({ size: [Math.max(1, width), Math.max(1, height)], format: 'depth24plus', usage: GPUTextureUsage.RENDER_ATTACHMENT })
}

/** 뷰 · 투영 행렬에서 시야의 평면 여섯을 꺼낸다 (Gribb 와 Hartmann 의 방법. WebGPU 의 깊이 범위 0 ~ 1 에 맞춘 꼴). */
function frustumPlanes(m: Mat4, out: Float32Array): void {
  const row = (i: number) => [m[i]!, m[4 + i]!, m[8 + i]!, m[12 + i]!]
  const r0 = row(0)
  const r1 = row(1)
  const r2 = row(2)
  const r3 = row(3)
  const planes = [
    r3.map((v, i) => v + r0[i]!), // 왼쪽
    r3.map((v, i) => v - r0[i]!), // 오른쪽
    r3.map((v, i) => v + r1[i]!), // 아래
    r3.map((v, i) => v - r1[i]!), // 위
    r2, // 가까운 쪽
    r3.map((v, i) => v - r2[i]!), // 먼 쪽
  ]
  planes.forEach((p, k) => {
    const l = Math.hypot(p[0]!, p[1]!, p[2]!)
    out.set(p.map((v) => v / l), k * 4)
  })
}

export function init(canvas: HTMLCanvasElement, dev: GPUDevice, gpu: GpuContext): void {
  device = dev
  context = gpu.context
  canvasRef = canvas
  alive = true
  meshes = buildMeshes()

  // 물체들: 자리, 크기, 색. 마지막 칸은 바닥이다.
  const things = new Float32Array((MAX + 1) * 8)
  let seed = 23
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 4294967296
  }
  for (let i = 0; i < MAX; i++) {
    const scale = 0.5 + random() * random() * 1.6
    const shade = 0.45 + random() * 0.3
    things.set([(random() - 0.5) * 520, scale * 0.55, (random() - 0.5) * 520, scale, shade * (0.95 + random() * 0.2), shade, shade * (0.8 + random() * 0.2), 0], i * 8)
  }
  things.set([0, 0, 0, 420, 0, 0, 0, 0], MAX * 8)
  const thingBuffer = dev.createBuffer({ size: things.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST })
  dev.queue.writeBuffer(thingBuffer, 0, things)

  // 보이는 물체 목록: 단계 넷에 칸 MAX 개씩, 그리고 바닥용 한 칸.
  const visibleBuffer = dev.createBuffer({ size: (MAX * 4 + 1) * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST })
  dev.queue.writeBuffer(visibleBuffer, MAX * 4 * 4, new Uint32Array([MAX]))

  // 간접 그리기 인자: 컴퓨트 셰이더가 인스턴스 수를 적고, 그리기 명령이 읽는다.
  indirectBuffer = dev.createBuffer({ size: drawArgs.byteLength, usage: GPUBufferUsage.INDIRECT | GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC })
  readBuffer = dev.createBuffer({ size: drawArgs.byteLength, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST })
  for (let l = 0; l < 4; l++) drawArgs.set([meshes.lods[l]!.count, 0, meshes.lods[l]!.first, 0, 0], l * 5)

  vertexBuffer = dev.createBuffer({ size: meshes.vertices.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST })
  dev.queue.writeBuffer(vertexBuffer, 0, meshes.vertices)
  indexBuffer = dev.createBuffer({ size: Math.ceil(meshes.indices.byteLength / 4) * 4, usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST })
  dev.queue.writeBuffer(indexBuffer, 0, meshes.indices)
  uniformBuffer = dev.createBuffer({ size: uniforms.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST })
  paramBuffer = dev.createBuffer({ size: cullParams.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST })

  cullPipeline = dev.createComputePipeline({ layout: 'auto', compute: { module: dev.createShaderModule({ code: cullCode }), entryPoint: 'main' } })
  cullGroup = dev.createBindGroup({
    layout: cullPipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: paramBuffer } },
      { binding: 1, resource: { buffer: thingBuffer } },
      { binding: 2, resource: { buffer: visibleBuffer } },
      { binding: 3, resource: { buffer: indirectBuffer } },
    ],
  })

  const module = dev.createShaderModule({ code: drawCode })
  renderPipeline = dev.createRenderPipeline({
    layout: 'auto',
    vertex: { module, entryPoint: 'vs', buffers: [{ arrayStride: 24, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x3' }] }] },
    fragment: { module, entryPoint: 'fs', targets: [{ format: gpu.format }] },
    primitive: { topology: 'triangle-list', cullMode: 'back' },
    depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less' },
  })
  sceneGroup = dev.createBindGroup({
    layout: renderPipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: uniformBuffer } },
      { binding: 1, resource: { buffer: thingBuffer } },
      { binding: 2, resource: { buffer: visibleBuffer } },
    ],
  })
  // 그리기마다 "목록의 어디서부터 읽을지" 를 알려 주는 작은 버퍼. 단계 넷과 바닥.
  drawGroups = [0, 1, 2, 3, 4].map((l) => {
    const buffer = dev.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST })
    dev.queue.writeBuffer(buffer, 0, new Uint32Array([l * MAX, l, 0, 0]))
    return dev.createBindGroup({ layout: renderPipeline!.getBindGroupLayout(1), entries: [{ binding: 0, resource: { buffer } }] })
  })
  makeDepth(canvas.width, canvas.height)

  overlay = document.createElement('div')
  overlay.style.cssText =
    'position:absolute;left:12px;top:52px;z-index:1;pointer-events:none;font-size:0.82rem;font-weight:600;line-height:1.5;' +
    'font-variant-numeric:tabular-nums;color:#e8eaf2;background:rgba(13,15,23,0.72);padding:2px 8px;border-radius:6px'
  canvas.parentElement?.appendChild(overlay)
}

export function resize(width: number, height: number): void {
  if (device) makeDepth(width, height)
}

export function frame(time: number): void {
  if (!device || !context || !renderPipeline || !cullPipeline || !meshes || !canvasRef || !depth || !indirectBuffer || !readBuffer) return
  const w = canvasRef.width
  const h = canvasRef.height
  if (depth.width !== w || depth.height !== h) makeDepth(w, h)

  // 원래 카메라: 들판 한가운데서 제자리를 돈다. 컬링과 LOD 는 언제나 이 카메라를 기준으로 한다.
  const angle = values.turn === 1 ? time * 0.25 : 0.6
  const eye = [0, 12, 0]
  const main = multiply(perspective(FOV, w / h, 0.5, FAR), lookAt(eye, [Math.sin(angle) * 60, -9, -Math.cos(angle) * 60]))
  frustumPlanes(main, cullParams)
  cullParams.set([eye[0]!, eye[1]!, eye[2]!, values.count, values.cull, values.lod, values.bias, h / (2 * Math.tan(FOV / 2))], 24)
  device.queue.writeBuffer(paramBuffer!, 0, cullParams)

  // 화면에 그릴 때 쓰는 카메라: 원래 카메라이거나, 높은 곳에서 내려다보는 카메라.
  const spyEye = [0, 250, 150]
  const view = values.spy === 1 ? multiply(perspective(FOV, w / h, 1, 1500), lookAt(spyEye, [0, 0, -10])) : main
  uniforms.set(view, 0)
  uniforms.set(values.spy === 1 ? [spyEye[0]!, spyEye[1]!, spyEye[2]!, values.tint, 5000] : [eye[0]!, eye[1]!, eye[2]!, values.tint, 110], 16)
  device.queue.writeBuffer(uniformBuffer!, 0, uniforms)

  // 인스턴스 수를 0 으로 되돌린다. 나머지 칸은 변하지 않는 값이다.
  device.queue.writeBuffer(indirectBuffer, 0, drawArgs)

  const encoder = device.createCommandEncoder()
  // 1. 컴퓨트 패스: 물체마다 스레드 하나. 64 개씩 묶어서 보낸다.
  const compute = encoder.beginComputePass()
  compute.setPipeline(cullPipeline)
  compute.setBindGroup(0, cullGroup!)
  compute.dispatchWorkgroups(Math.ceil(values.count / 64))
  compute.end()

  // 2. 렌더 패스: 단계마다 간접 그리기 하나. 몇 개를 그릴지는 버퍼에 적혀 있다.
  const pass = encoder.beginRenderPass({
    colorAttachments: [{ view: context.getCurrentTexture().createView(), clearValue: { r: 0.051, g: 0.059, b: 0.09, a: 1 }, loadOp: 'clear', storeOp: 'store' }],
    depthStencilAttachment: { view: depth.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' },
  })
  pass.setPipeline(renderPipeline)
  pass.setBindGroup(0, sceneGroup!)
  pass.setVertexBuffer(0, vertexBuffer!)
  pass.setIndexBuffer(indexBuffer!, 'uint16')
  const ground = meshes.lods[4]!
  pass.setBindGroup(1, drawGroups[4]!)
  pass.drawIndexed(ground.count, 1, ground.first, 0, 0)
  for (let l = 0; l < 4; l++) {
    pass.setBindGroup(1, drawGroups[l]!)
    pass.drawIndexedIndirect(indirectBuffer, l * 20)
  }
  pass.end()

  // 화면에 숫자를 보여 주려고, 가끔 그리기 인자를 CPU 로 읽어 온다. 그리는 데는 필요 없는 일이다.
  const wantRead = !reading && frames++ % 12 === 0
  if (wantRead) encoder.copyBufferToBuffer(indirectBuffer, 0, readBuffer, 0, drawArgs.byteLength)
  device.queue.submit([encoder.finish()])
  if (wantRead) {
    reading = true
    const buffer = readBuffer
    buffer
      .mapAsync(GPUMapMode.READ)
      .then(() => {
        if (!alive) return
        const data = new Uint32Array(buffer.getMappedRange())
        seen = [data[1]!, data[6]!, data[11]!, data[16]!]
        buffer.unmap()
        reading = false
      })
      .catch(() => {
        reading = false
      })
  }

  if (overlay) {
    const drawn = seen[0]! + seen[1]! + seen[2]! + seen[3]!
    const triangles = seen.reduce((sum, n, l) => sum + n * meshes!.lods[l]!.triangles, 0)
    const tri = triangles >= 10000 ? `${(triangles / 10000).toFixed(triangles >= 1000000 ? 0 : 1)}만` : `${triangles}`
    overlay.innerHTML = `물체 ${values.count}개 · 그리기 명령 5번<br><span style="color:#8a90a6">그래픽 카드가 고른 물체 ${drawn}개 · 삼각형 ${tri} 개</span>`
  }
}

export function dispose(): void {
  alive = false
  overlay?.remove()
  overlay = null
  depth = null
  device = null
  context = null
  renderPipeline = null
  cullPipeline = null
  drawGroups = []
}
