// 파티클 시스템. 알갱이마다 자리와 속도와 나이를 적어 두고, 컴퓨트 셰이더가 한꺼번에 움직인다.
//   common.wgsl    uniform 과 알갱이 하나의 모양 (모든 셰이더 앞에 붙인다)
//   simulate.wgsl  태어나기, 힘, 움직이기, 순서 매기기 (글 끝에 실린다)
//   draw.wgsl      알갱이마다 눈을 마주 보는 사각형
//   floor.wgsl     바닥
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { createFullscreen, type Fullscreen } from '../_shared/fullscreen'
import commonCode from './common.wgsl?raw'
import simulateCode from './simulate.wgsl?raw'
import drawCode from './draw.wgsl?raw'
import floorCode from './floor.wgsl?raw'
import notesHtml from './notes.md'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{shader}}', () => escapeHtml(simulateCode.trim()))

const values = {
  scene: 0, // 0 불꽃 분수, 1 연기, 2 궤도, 3 흐름
  count: 13, // 2 의 몇 제곱 개인가
  life: 3,
  gravity: 4,
  drag: 0.25,
  wind: 0,
  hz: 60,
  integrator: 1,
  size: 0.016,
  shape: 1,
  stretch: 0.6,
  blend: 0,
  sorted: 1,
  soft: 1,
  curl: 1,
  move: 1,
}

export const params: readonly ParamDef[] = [
  { key: 'scene', label: '장면 (0 분수 · 1 연기 · 2 궤도 · 3 흐름)', min: 0, max: 3, step: 1, value: values.scene },
  { key: 'count', label: '알갱이 수 (2의 몇 제곱)', min: 3, max: 19, step: 1, value: values.count },
  { key: 'life', label: '수명 (초)', min: 0.3, max: 8, step: 0.1, value: values.life },
  { key: 'gravity', label: '중력', min: -2, max: 10, step: 0.1, value: values.gravity },
  { key: 'drag', label: '공기의 저항', min: 0, max: 5, step: 0.05, value: values.drag },
  { key: 'wind', label: '바람', min: -4, max: 4, step: 0.1, value: values.wind },
  { key: 'hz', label: '1초에 셈하는 횟수', min: 5, max: 120, step: 1, value: values.hz },
  { key: 'integrator', label: '속도를 먼저 고치기', min: 0, max: 1, step: 1, value: values.integrator },
  { key: 'size', label: '알갱이의 크기', min: 0.004, max: 0.6, step: 0.002, value: values.size },
  { key: 'shape', label: '모양 (0 사각형 · 1 부드러운 점 · 2 겹친 수)', min: 0, max: 2, step: 1, value: values.shape },
  { key: 'stretch', label: '움직이는 쪽으로 늘이기', min: 0, max: 2, step: 0.1, value: values.stretch },
  { key: 'blend', label: '섞기 (0 더하기 · 1 덮기)', min: 0, max: 1, step: 0.05, value: values.blend },
  { key: 'sorted', label: '먼 것부터 그리기 (연기)', min: 0, max: 1, step: 1, value: values.sorted },
  { key: 'soft', label: '바닥 가까이에서 흐리기', min: 0, max: 1, step: 1, value: values.soft },
  { key: 'curl', label: '흐름 (0 비탈 아래로 · 1 비탈을 따라)', min: 0, max: 1, step: 1, value: values.curl },
  { key: 'move', label: '움직이기', min: 0, max: 1, step: 1, value: values.move },
]

const SMOKE = { scene: 1, count: 10, life: 4, size: 0.22, stretch: 0, drag: 0.6, gravity: -0.4, blend: 1 }

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: { count: 15 }, // 점을 뿌린다
  few: { count: 5, size: 0.05, stretch: 0 }, // 알갱이 하나에 적어 두는 것
  life: { count: 8, size: 0.03, life: 1 }, // 태어나고 죽는다
  force: { count: 13, wind: 2, drag: 0.6 }, // 힘
  euler: { scene: 2, count: 9, integrator: 0, hz: 20, size: 0.03, stretch: 0 }, // 적분
  sprite: { ...SMOKE, count: 6, shape: 0, sorted: 1 }, // 눈을 마주 보는 사각형
  add: { ...SMOKE, blend: 0 }, // 더하기
  sort: { ...SMOKE, sorted: 0 }, // 덮으려면 순서가 필요하다
  soft: { ...SMOKE, soft: 0, size: 0.34, gravity: 0.3 }, // 바닥에 잘린 자국
  overdraw: { ...SMOKE, shape: 2 }, // 겹쳐 그리는 값
  curl: { scene: 3, count: 14, life: 5, size: 0.007, stretch: 1 }, // 소용돌이
  many: { count: 18, size: 0.007 }, // 수십만 개
  free: {},
}

let dirty = true
let seen = '' // 처음부터 다시 뿌려야 하는 값들의 묶음

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

const DIM: [number, number, number] = [0.6, 0.63, 0.72]
const MAX = 2 ** 19
const SORT_MAX = 2048

let fs: Fullscreen | null = null
let deviceRef: GPUDevice | null = null
let floor: GPUBindGroup | null = null
let stepPipeline: GPUComputePipeline | null = null
let sortPipeline: GPUComputePipeline | null = null
let drawPipeline: GPURenderPipeline | null = null
let stepGroup: GPUBindGroup | null = null
let sortGroup: GPUBindGroup | null = null
let drawGroup: GPUBindGroup | null = null
let particles: GPUBuffer | null = null
let uniformBuffer: GPUBuffer | null = null
const uniforms = new Float32Array(32)
let last = 0
let clock = 0
let owed = 0 // 아직 셈하지 않은 시간
let turnX = 0
let turnY = 0

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  deviceRef = device
  fs = createFullscreen(canvas, device, gpu, commonCode + floorCode, uniforms.length)
  floor = fs.bindGroup()
  uniformBuffer = device.createBuffer({ size: uniforms.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST })
  particles = device.createBuffer({ size: MAX * 32, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST })
  const order = device.createBuffer({ size: SORT_MAX * 4, usage: GPUBufferUsage.STORAGE })

  const simulate = device.createShaderModule({ code: commonCode + simulateCode })
  stepPipeline = device.createComputePipeline({ layout: 'auto', compute: { module: simulate, entryPoint: 'step' } })
  sortPipeline = device.createComputePipeline({ layout: 'auto', compute: { module: simulate, entryPoint: 'sort' } })
  const draw = device.createShaderModule({ code: commonCode + drawCode })
  drawPipeline = device.createRenderPipeline({
    layout: 'auto',
    vertex: { module: draw, entryPoint: 'vs' },
    fragment: {
      module: draw,
      entryPoint: 'fs',
      targets: [
        {
          format: gpu.format,
          blend: { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'zero', dstFactor: 'one' } },
        },
      ],
    },
  })
  const buffers = [uniformBuffer, particles, order]
  const group = (layout: GPUBindGroupLayout, which: number[]) =>
    device.createBindGroup({ layout, entries: which.map((i) => ({ binding: i, resource: { buffer: buffers[i]! } })) })
  stepGroup = group(stepPipeline.getBindGroupLayout(0), [0, 1])
  sortGroup = group(sortPipeline.getBindGroupLayout(0), [0, 1, 2])
  drawGroup = group(drawPipeline.getBindGroupLayout(0), [0, 1, 2])
  seen = ''
  last = clock = owed = turnX = turnY = 0
}

const countNow = () => Math.min(2 ** values.count, values.scene === 1 ? SORT_MAX : MAX)

/** 처음 상태를 채운다. 태어날 때를 고르게 흩뜨려 한꺼번에 쏟아지지 않게 한다. */
function scatter(n: number): void {
  const data = new Float32Array(n * 8)
  for (let i = 0; i < n; i++) {
    const life = values.life * (0.5 + Math.random() * 0.5)
    if (values.scene === 2) {
      const r = 0.45 + (i % 5) * 0.2
      const a = Math.random() * Math.PI * 2
      const speed = Math.sqrt(1.6 / r)
      data.set([Math.cos(a) * r, Math.sin(a) * r, 0, 1, -Math.sin(a) * speed, Math.cos(a) * speed, 0, 1e9], i * 8)
    } else data.set([0, 0, 0, -Math.random() * values.life, 0, 0, 0, life], i * 8)
  }
  deviceRef!.queue.writeBuffer(particles!, 0, data)
}

export function frame(time: number): void {
  if (!fs || !deviceRef || !stepPipeline || !sortPipeline || !drawPipeline || !uniformBuffer) return
  const elapsed = Math.min(time - last, 0.1)
  last = time
  const unit = Math.min(fs.w, fs.h)
  turnX -= (fs.pointer.dx / unit) * 2.5
  turnY = Math.max(-0.3, Math.min(1, turnY + (fs.pointer.dy / unit) * 1.5))

  const n = countNow()
  const dt = 1 / values.hz
  const key = [values.scene, n, values.life, values.scene === 2 ? [values.integrator, values.hz] : values.curl].join()
  dirty = key !== seen
  seen = key
  // 셈은 늘 같은 간격으로 한다. 화면이 느려도 밀린 만큼 여러 번 셈한다.
  let count = 0
  if (dirty) {
    scatter(n)
    count = Math.round((values.scene === 2 ? 0.6 : values.life * 1.1) / dt) // 미리 돌려 두어 비어 있지 않게
    owed = 0
  } else if (values.move === 1) {
    owed += elapsed
    count = Math.min(12, Math.floor(owed / dt))
    owed = Math.min(owed - count * dt, dt)
    clock += count * dt
  }

  // 카메라
  const flat = values.scene >= 2
  const wide = fs.w / fs.h
  const tan = 0.45 * Math.max(1, (flat ? 1.25 : 0.95) / wide)
  const a = flat ? turnX * 0.6 : 0.4 + turnX + clock * 0.06
  const b = flat ? 0 : 0.2 + turnY
  const far = flat ? 3.4 : 5
  const middle = flat ? [0, 0, 0] : [0, values.scene === 1 ? 1.05 : 1.15, 0]
  const f = [-Math.sin(a) * Math.cos(b), -Math.sin(b), -Math.cos(a) * Math.cos(b)]
  const eye = middle.map((v, i) => v - f[i]! * far)
  const right = [Math.cos(a), 0, -Math.sin(a)]
  const up = [f[1]! * right[2]! * -1, f[2]! * right[0]! * -1 + f[0]! * right[2]!, f[1]! * right[0]!]
  uniforms.set([
    ...eye, dt, ...right, values.scene, ...up, n, ...f, clock,
    values.gravity, values.drag, values.wind, values.life,
    values.size, values.shape, values.blend, values.soft,
    values.integrator, values.curl, values.stretch, values.sorted === 1 && values.scene === 1 && values.blend > 0 ? 1 : 0,
    1 / (tan * wide), 1 / tan, fs.w, fs.h,
  ])
  deviceRef.queue.writeBuffer(uniformBuffer, 0, uniforms)

  const encoder = deviceRef.createCommandEncoder()
  const pass = encoder.beginComputePass()
  pass.setPipeline(stepPipeline)
  pass.setBindGroup(0, stepGroup)
  for (let i = 0; i < count; i++) pass.dispatchWorkgroups(Math.ceil(n / 64))
  if (values.scene === 1) {
    pass.setPipeline(sortPipeline)
    pass.setBindGroup(0, sortGroup)
    pass.dispatchWorkgroups(Math.ceil(n / 64))
  }
  pass.end()
  deviceRef.queue.submit([encoder.finish()])

  fs.info(0, `알갱이 ${n.toLocaleString()}개`)
  if (values.scene === 2) {
    fs.label(fs.w / 2, fs.h / 2, '끌어당기는 점', DIM)
    fs.info(1, `1초에 ${values.hz}번 · ${values.integrator === 1 ? '속도를 먼저' : '자리를 먼저'}`, DIM)
  } else if (values.scene === 1) fs.info(1, values.shape === 2 ? '밝을수록 여러 번 겹쳐 그렸다' : values.blend === 0 ? '더하기' : values.sorted === 1 ? '덮기 · 먼 것부터' : '덮기 · 아무 순서로', DIM)
  else if (values.scene === 3) fs.info(1, values.curl === 1 ? '비탈을 따라 옆으로' : '비탈 아래로', DIM)
  fs.draw(uniforms, floor!, (p) => {
    p.setPipeline(drawPipeline!)
    p.setBindGroup(0, drawGroup)
    p.draw(6, n)
  })
}

export function dispose(): void {
  fs?.dispose()
  particles?.destroy()
  fs = null
  deviceRef = null
  particles = null
}
