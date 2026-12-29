// 유체 시뮬레이션. 화면을 칸으로 나누고, 칸마다 속도를 적어 두고 옮기고 고친다 (조스 스탬의 방법).
//   common.wgsl  uniform, 칸의 번호, 벽 (모든 셰이더 앞에 붙인다)
//   fluid.wgsl   옮기기, 힘 주기, 압력 (글 끝에 실린다)
//   show.wgsl    잉크, 화살표, 압력을 그리기
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { createFullscreen, type Fullscreen } from '../_shared/fullscreen'
import commonCode from './common.wgsl?raw'
import fluidCode from './fluid.wgsl?raw'
import showCode from './show.wgsl?raw'
import notesHtml from './notes.md'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{shader}}', () => escapeHtml(fluidCode.trim()))

const values = {
  scene: 0, // 0 젓기, 1 연기, 2 바람 굴, 3 돌리기만
  view: 0, // 0 잉크, 1 압력, 2 모인 정도, 3 도는 정도
  arrows: 0,
  res: 160,
  method: 2, // 0 앞으로 밀기, 1 거슬러 읽기, 2 잃은 것 되돌리기
  iterations: 40,
  swirl: 0,
  buoyancy: 2.2,
  fade: 0.25,
  move: 1,
}

export const params: readonly ParamDef[] = [
  { key: 'scene', label: '장면 (0 젓기 · 1 연기 · 2 바람 굴 · 3 돌리기만)', min: 0, max: 3, step: 1, value: values.scene },
  { key: 'view', label: '보기 (0 잉크 · 1 압력 · 2 모인 정도 · 3 도는 정도)', min: 0, max: 3, step: 1, value: values.view },
  { key: 'arrows', label: '속도 화살표', min: 0, max: 1, step: 1, value: values.arrows },
  { key: 'res', label: '세로 칸 수', min: 32, max: 320, step: 32, value: values.res },
  { key: 'method', label: '옮기기 (0 앞으로 · 1 거슬러 · 2 되돌려 주기)', min: 0, max: 2, step: 1, value: values.method },
  { key: 'iterations', label: '압력을 고르는 횟수', min: 0, max: 100, step: 2, value: values.iterations },
  { key: 'swirl', label: '소용돌이 되살리기', min: 0, max: 5, step: 0.1, value: values.swirl },
  { key: 'buoyancy', label: '더운 것이 뜨는 힘', min: 0, max: 6, step: 0.1, value: values.buoyancy },
  { key: 'fade', label: '잉크가 옅어지는 빠르기', min: 0, max: 2, step: 0.05, value: values.fade },
  { key: 'move', label: '움직이기', min: 0, max: 1, step: 1, value: values.move },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 저어 보기
  field: { arrows: 1 }, // 칸마다 화살표
  forward: { scene: 3, method: 0 }, // 앞으로 밀면 터진다
  advect: { scene: 3, method: 1 }, // 거슬러 읽기
  blur: { scene: 3, method: 2 }, // 흐려지는 것을 되돌린다
  gather: { iterations: 0 }, // 한곳에 모인다
  pressure: { view: 1 }, // 압력
  iterate: { view: 2, iterations: 4 }, // 여러 번 고른다
  smoke: { scene: 1, fade: 0.6, swirl: 0.5 }, // 연기
  swirl: { scene: 1, fade: 0.6, method: 1, swirl: 2 }, // 소용돌이 되살리기
  tunnel: { scene: 2, fade: 0, iterations: 60 }, // 바람 굴
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

const DIM: [number, number, number] = [0.6, 0.63, 0.72]
const DT = 1 / 60
const PASSES = ['advect', 'back', 'correct', 'force', 'ink', 'divergence', 'relax', 'project'] as const
const FIELDS = ['velocity', 'ink', 'pressure', 'spare', 'gathered', 't1', 't2', 't3'] as const
type Field = (typeof FIELDS)[number]

let fs: Fullscreen | null = null
let deviceRef: GPUDevice | null = null
let layout: GPUBindGroupLayout | null = null
let pipelines: Record<(typeof PASSES)[number], GPUComputePipeline> | null = null
let uniformBuffer: GPUBuffer | null = null
let fields: Record<Field, GPUBuffer> | null = null
let groups = new Map<string, GPUBindGroup>()
let show: GPUBindGroup | null = null
const uniforms = new Float32Array(20)
let nx = 0
let ny = 0
let last = 0
let clock = 0
let owed = 0
let seen = ''
let push = [0, 0]

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  deviceRef = device
  fs = createFullscreen(canvas, device, gpu, commonCode + showCode, uniforms.length)
  uniformBuffer = device.createBuffer({ size: uniforms.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST })
  const buffer = (binding: number, type: GPUBufferBindingType) => ({ binding, visibility: GPUShaderStage.COMPUTE, buffer: { type } })
  layout = device.createBindGroupLayout({
    entries: [buffer(0, 'uniform'), ...[1, 2, 3, 4].map((i) => buffer(i, 'read-only-storage')), buffer(5, 'storage')],
  })
  const module = device.createShaderModule({ code: commonCode + fluidCode })
  const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] })
  pipelines = Object.fromEntries(
    PASSES.map((entryPoint) => [entryPoint, device.createComputePipeline({ layout: pipelineLayout, compute: { module, entryPoint } })]),
  ) as typeof pipelines
  seen = ''
  nx = ny = last = clock = owed = 0
}

function allocate(): void {
  const device = deviceRef!
  if (fields) Object.values(fields).forEach((b) => b.destroy())
  const usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST
  fields = Object.fromEntries(FIELDS.map((f) => [f, device.createBuffer({ size: nx * ny * 16, usage })])) as Record<Field, GPUBuffer>
  groups = new Map()
  show = fs!.bindGroup((['velocity', 'ink', 'pressure', 'gathered'] as const).map((f, i) => ({ binding: i + 1, resource: { buffer: fields![f] } })))
}

/** 처음 상태. "돌리기만"에서는 통째로 도는 속도와 무늬를 놓는다. */
function reset(): void {
  const velocity = new Float32Array(nx * ny * 4)
  const ink = new Float32Array(nx * ny * 4)
  for (let y = 0; y < ny; y++)
    for (let x = 0; x < nx; x++) {
      const i = (y * nx + x) * 4
      const px = (x + 0.5 - nx / 2) / ny
      const py = (y + 0.5) / ny - 0.5
      if (values.scene === 2) velocity[i] = 0.9
      if (values.scene !== 3) continue
      const spin = Math.PI / 2 // 4초에 한 바퀴
      velocity[i] = -py * spin
      velocity[i + 1] = px * spin
      const r = Math.hypot(px, py)
      let c = [0.07, 0.08, 0.12]
      if (r < Math.min(0.47, (nx / ny) * 0.47)) {
        const s = Math.min(1, nx / ny)
        const on = (Math.floor(px / s / 0.075) + Math.floor(py / s / 0.075)) & 1
        c = on ? [0.95, 0.93, 0.86] : [0.16, 0.3, 0.55]
        if (Math.hypot(px / s - 0.2, py / s - 0.14) < 0.1) c = [1, 0.5, 0.2]
      }
      ink.set(c, i)
    }
  deviceRef!.queue.writeBuffer(fields!.velocity, 0, velocity)
  deviceRef!.queue.writeBuffer(fields!.ink, 0, ink)
  clock = owed = 0
}

/** 한 걸음: 옮기고, 힘을 주고, 모인 곳을 밀어낸다. */
function step(): void {
  const device = deviceRef!
  uniforms.set([
    nx, ny, DT, clock, values.scene, values.view, values.method, values.iterations,
    values.swirl, values.scene === 1 ? values.buoyancy : 0, values.fade, fs!.pointer.down ? 1 : 0,
    fs!.pointer.x / fs!.h, 1 - fs!.pointer.y / fs!.h, push[0]!, push[1]!, fs!.w, fs!.h, fs!.dpr, values.arrows,
  ])
  device.queue.writeBuffer(uniformBuffer!, 0, uniforms)
  const encoder = device.createCommandEncoder()
  let pass = encoder.beginComputePass()
  const run = (name: (typeof PASSES)[number], a: Field, b: Field, c: Field, d: Field, out: Field) => {
    const key = [a, b, c, d, out].join()
    let group = groups.get(key)
    if (!group) {
      const resources = [uniformBuffer!, ...[a, b, c, d, out].map((f) => fields![f])]
      group = device.createBindGroup({ layout: layout!, entries: resources.map((buffer, binding) => ({ binding, resource: { buffer } })) })
      groups.set(key, group)
    }
    pass.setPipeline(pipelines![name])
    pass.setBindGroup(0, group)
    pass.dispatchWorkgroups(Math.ceil(nx / 8), Math.ceil(ny / 8))
  }
  // 옮긴 결과가 담긴 곳을 돌려준다
  const carry = (field: Field): Field => {
    run('advect', 'velocity', field, field, field, 't1')
    if (values.method < 2) return 't1'
    run('back', 'velocity', 't1', 't1', 't1', 't2')
    run('correct', 'velocity', field, 't1', 't2', 't3')
    return 't3'
  }

  if (values.scene === 3) {
    run('ink', 'velocity', carry('ink'), 'gathered', 'gathered', 'ink')
  } else {
    run('force', carry('velocity'), 'ink', 'gathered', 'gathered', 'velocity')
    run('divergence', 'velocity', 'ink', 'ink', 'ink', 'gathered')
    pass.end()
    encoder.clearBuffer(fields!.pressure)
    pass = encoder.beginComputePass()
    for (let i = 0; i < values.iterations / 2; i++) {
      run('relax', 'gathered', 'pressure', 'ink', 'ink', 'spare')
      run('relax', 'gathered', 'spare', 'ink', 'ink', 'pressure')
    }
    run('project', 'velocity', 'pressure', 'ink', 'ink', 't1')
    pass.end()
    encoder.copyBufferToBuffer(fields!.t1, 0, fields!.velocity, 0, nx * ny * 16)
    pass = encoder.beginComputePass()
    run('divergence', 'velocity', 'ink', 'ink', 'ink', 'gathered') // 고친 뒤에도 남은 것
    run('ink', 'velocity', carry('ink'), 'gathered', 'gathered', 'ink')
  }
  pass.end()
  device.queue.submit([encoder.finish()])
  clock += DT
}

export function frame(time: number): void {
  if (!fs || !deviceRef || !pipelines) return
  const elapsed = Math.min(time - last, 0.1)
  last = time
  const y = values.res
  const x = Math.max(16, Math.min(y * 3, Math.round((y * fs.w) / fs.h)))
  if (x !== nx || y !== ny) {
    nx = x
    ny = y
    allocate()
    seen = ''
  }
  if (fs.pointer.down && elapsed > 0) push = [fs.pointer.dx, -fs.pointer.dy].map((v) => Math.max(-3, Math.min(3, v / fs!.h / elapsed)))

  // 흐름의 바탕이 바뀌면 처음부터 다시 하고, 빈 화면이 아니도록 조금 미리 돌린다.
  const key = [values.scene, values.scene === 3 ? values.method : values.iterations === 0].join()
  if (key !== seen) {
    seen = key
    reset()
    const ahead = values.scene === 3 ? 0 : values.scene === 2 ? 420 : 150
    for (let i = 0; i < ahead; i++) step()
  } else if (values.scene === 3 && values.method === 0 && clock > 3) {
    reset() // 터진 채로 두지 않고 다시 보여 준다
  } else if (values.move === 1) {
    owed = Math.min(owed + elapsed, 4 * DT)
    while (owed >= DT) {
      step()
      owed -= DT
    }
  }

  fs.info(0, `${nx} × ${ny}칸`)
  if (values.scene === 3) fs.info(1, `${(clock / 4).toFixed(1)}바퀴 · ${['앞으로 밀기', '거슬러 읽기', '거슬러 읽고 되돌려 주기'][values.method]}`, DIM)
  else fs.info(1, ['잉크', '압력: 주황은 높고 파랑은 낮다', '모인 정도: 0이면 검다', '도는 정도: 주황은 왼쪽, 파랑은 오른쪽'][values.view]! + ` · 압력 ${values.iterations}번`, DIM)
  uniforms[5] = values.view
  uniforms.set([fs.w, fs.h, fs.dpr, values.arrows], 16)
  fs.draw(uniforms, show!)
}

export function dispose(): void {
  fs?.dispose()
  if (fields) Object.values(fields).forEach((b) => b.destroy())
  fs = null
  deviceRef = null
  fields = null
  show = null
  pipelines = null
}
