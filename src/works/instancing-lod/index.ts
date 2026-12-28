// 인스턴싱과 LOD. 돌 수천 개를 그리면서, 그리기 명령의 수와 삼각형의 수를 줄이는 방법을 본다.
//   mesh.ts     단계별 메시, LOD 고르기, 카메라 행렬 (글 끝에 실린다)
//   rocks.wgsl  인스턴스 버퍼를 읽는 셰이더 (글 끝에 실린다)
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { buildMeshes, lookAt, multiply, perspective, pickLod, screenSize, type Meshes } from './mesh'
import meshCode from './mesh.ts?raw'
import shaderCode from './rocks.wgsl?raw'
import notesHtml from './notes.md'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{shader}}', () => escapeHtml(shaderCode.trim())).replace('{{code}}', () => escapeHtml(meshCode.trim()))

const MAX = 20000
const FOV = (50 * Math.PI) / 180

const values = {
  count: 6000,
  instancing: 1, // 0 물체마다 그리기 명령, 1 한 번에
  lod: 1, // 0 전부 가장 촘촘한 단계, 1 화면에서의 크기로 고름
  tint: 0, // 단계를 색으로
  bias: 1, // 클수록 일찍 성긴 단계로
  move: 1,
}

export const params: readonly ParamDef[] = [
  { key: 'count', label: '물체의 수', min: 500, max: MAX, step: 500, value: values.count },
  { key: 'instancing', label: '인스턴싱', min: 0, max: 1, step: 1, value: values.instancing },
  { key: 'lod', label: 'LOD', min: 0, max: 1, step: 1, value: values.lod },
  { key: 'tint', label: '단계를 색으로', min: 0, max: 1, step: 1, value: values.tint },
  { key: 'bias', label: 'LOD 문턱 (배)', min: 0.25, max: 6, step: 0.25, value: values.bias },
  { key: 'move', label: '카메라 움직이기', min: 0, max: 1, step: 1, value: values.move },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  calls: { instancing: 0, lod: 0, count: 3000 }, // 물체마다 그리기 명령
  instanced: { instancing: 1, lod: 0, count: 3000 }, // 한 번에
  buffer: { instancing: 1, lod: 0, count: 3000 }, // 인스턴스 버퍼
  triangles: { instancing: 1, lod: 0, count: 6000 }, // 삼각형이 너무 많다
  lod: { lod: 1, tint: 1 }, // 멀면 성기게
  same: { lod: 1, tint: 0 }, // 차이가 보이는가
  size: { lod: 1, tint: 1, bias: 3 }, // 문턱
  pop: { lod: 1, tint: 0, bias: 5 }, // 튀는 순간
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

// 물체들의 자리, 크기, 색. 한 번 정하면 변하지 않는다.
const things = new Float32Array(MAX * 7)
{
  let seed = 11
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 4294967296
  }
  for (let i = 0; i < MAX; i++) {
    const scale = 0.5 + random() * random() * 1.6
    const shade = 0.45 + random() * 0.3
    things.set([(random() - 0.5) * 150, scale * 0.55, 12 - random() * 270, scale, shade * (0.95 + random() * 0.2), shade, shade * (0.8 + random() * 0.2)], i * 7)
  }
}

let device: GPUDevice | null = null
let context: GPUCanvasContext | null = null
let canvasRef: HTMLCanvasElement | null = null
let pipeline: GPURenderPipeline | null = null
let vertexBuffer: GPUBuffer | null = null
let indexBuffer: GPUBuffer | null = null
let instanceBuffer: GPUBuffer | null = null
let uniformBuffer: GPUBuffer | null = null
let bindGroup: GPUBindGroup | null = null
let depth: GPUTexture | null = null
let meshes: Meshes | null = null
let overlay: HTMLDivElement | null = null
const instanceData = new Float32Array((MAX + 1) * 8)
const uniforms = new Float32Array(20)
let encodeMs = 0

function makeDepth(width: number, height: number): void {
  depth?.destroy()
  depth = device!.createTexture({ size: [Math.max(1, width), Math.max(1, height)], format: 'depth24plus', usage: GPUTextureUsage.RENDER_ATTACHMENT })
}

export function init(canvas: HTMLCanvasElement, dev: GPUDevice, gpu: GpuContext): void {
  device = dev
  context = gpu.context
  canvasRef = canvas
  meshes = buildMeshes()
  const module = dev.createShaderModule({ code: shaderCode })
  pipeline = dev.createRenderPipeline({
    layout: 'auto',
    vertex: {
      module,
      entryPoint: 'vs',
      buffers: [
        // 메시: 정점마다 한 칸씩 나아간다.
        { arrayStride: 24, stepMode: 'vertex', attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x3' }] },
        // 인스턴스: 물체마다 한 칸씩 나아간다.
        { arrayStride: 32, stepMode: 'instance', attributes: [{ shaderLocation: 2, offset: 0, format: 'float32x4' }, { shaderLocation: 3, offset: 16, format: 'float32x4' }] },
      ],
    },
    fragment: { module, entryPoint: 'fs', targets: [{ format: gpu.format }] },
    primitive: { topology: 'triangle-list', cullMode: 'back' },
    depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less' },
  })
  vertexBuffer = dev.createBuffer({ size: meshes.vertices.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST })
  dev.queue.writeBuffer(vertexBuffer, 0, meshes.vertices)
  indexBuffer = dev.createBuffer({ size: Math.ceil(meshes.indices.byteLength / 4) * 4, usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST })
  dev.queue.writeBuffer(indexBuffer, 0, meshes.indices)
  instanceBuffer = dev.createBuffer({ size: instanceData.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST })
  uniformBuffer = dev.createBuffer({ size: uniforms.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST })
  bindGroup = dev.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: uniformBuffer } }] })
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
  if (!device || !context || !pipeline || !meshes || !canvasRef || !depth) return
  const w = canvasRef.width
  const h = canvasRef.height
  if (depth.width !== w || depth.height !== h) makeDepth(w, h)

  const eye = [0, 13, 30 + (values.move === 1 ? Math.sin(time * 0.22) * 22 : 0)]
  const viewProj = multiply(perspective(FOV, w / h, 0.5, 400), lookAt(eye, [0, -6, eye[2]! - 45]))
  uniforms.set(viewProj, 0)
  uniforms.set([eye[0]!, eye[1]!, eye[2]!, values.tint], 16)
  device.queue.writeBuffer(uniformBuffer!, 0, uniforms)

  // ---- 물체마다 LOD 단계를 고르고, 단계별로 모아서 인스턴스 버퍼에 적는다 ----
  const count = values.count
  const level = new Uint8Array(count)
  const total = [0, 0, 0, 0]
  for (let i = 0; i < count; i++) {
    const o = i * 7
    const distance = Math.hypot(things[o]! - eye[0]!, things[o + 1]! - eye[1]!, things[o + 2]! - eye[2]!)
    const l = values.lod === 1 ? pickLod(screenSize(things[o + 3]! * 1.2, distance, FOV, h), values.bias) : 0
    level[i] = l
    total[l]!++
  }
  const start = [0, total[0]!, total[0]! + total[1]!, total[0]! + total[1]! + total[2]!]
  const cursor = start.slice()
  for (let i = 0; i < count; i++) {
    const o = i * 7
    const l = level[i]!
    const at = cursor[l]!++ * 8
    instanceData[at] = things[o]!
    instanceData[at + 1] = things[o + 1]!
    instanceData[at + 2] = things[o + 2]!
    instanceData[at + 3] = things[o + 3]!
    instanceData[at + 4] = things[o + 4]!
    instanceData[at + 5] = things[o + 5]!
    instanceData[at + 6] = things[o + 6]!
    instanceData[at + 7] = l
  }
  instanceData.set([0, 0, -120, 260, 0, 0, 0, 4], count * 8) // 바닥
  device.queue.writeBuffer(instanceBuffer!, 0, instanceData, 0, (count + 1) * 8)

  // ---- 그린다 ----
  const began = performance.now()
  const encoder = device.createCommandEncoder()
  const pass = encoder.beginRenderPass({
    colorAttachments: [{ view: context.getCurrentTexture().createView(), clearValue: { r: 0.051, g: 0.059, b: 0.09, a: 1 }, loadOp: 'clear', storeOp: 'store' }],
    depthStencilAttachment: { view: depth.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' },
  })
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, bindGroup!)
  pass.setVertexBuffer(0, vertexBuffer!)
  pass.setVertexBuffer(1, instanceBuffer!)
  pass.setIndexBuffer(indexBuffer!, 'uint16')
  let calls = 1
  let triangles = 0
  const ground = meshes.lods[4]!
  pass.drawIndexed(ground.count, 1, ground.first, 0, count)
  for (let l = 0; l < 4; l++) {
    const lod = meshes.lods[l]!
    const n = total[l]!
    if (n === 0) continue
    triangles += n * lod.triangles
    if (values.instancing === 1) {
      // 같은 메시를 n 번: 그리기 명령 하나. 인스턴스 버퍼의 start[l] 번째 칸부터 읽는다.
      pass.drawIndexed(lod.count, n, lod.first, 0, start[l]!)
      calls++
    } else {
      // 물체마다 그리기 명령 하나.
      for (let i = 0; i < n; i++) pass.drawIndexed(lod.count, 1, lod.first, 0, start[l]! + i)
      calls += n
    }
  }
  pass.end()
  device.queue.submit([encoder.finish()])
  const took = performance.now() - began
  encodeMs += (took - encodeMs) * 0.1

  if (overlay) {
    const tri = triangles >= 10000 ? `${(triangles / 10000).toFixed(triangles >= 1000000 ? 0 : 1)}만` : `${triangles}`
    overlay.innerHTML = `물체 ${count}개 · 그리기 명령 ${calls}번 · 삼각형 ${tri} 개<br><span style="color:#8a90a6">명령을 적는 데 ${encodeMs.toFixed(2)}밀리초</span>`
  }
}

export function dispose(): void {
  overlay?.remove()
  overlay = null
  depth = null
  device = null
  context = null
  pipeline = null
}
