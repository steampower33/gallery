// 입자로 만드는 물. 알갱이 수만 개가 서로 밀어내며 물처럼 흐르고, 그 위에 매끈한 표면을 씌운다.
//   sim.wgsl   이웃 찾기, 밀도 재기, 자리 고치기 (글 끝에 실린다)
//   draw.wgsl  공으로 그린 깊이를 다듬어 물로 칠하기
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import drawCode from './draw.wgsl?raw'
import notesHtml from './notes.md'
import simCode from './sim.wgsl?raw'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{shader}}', () => escapeHtml(simCode.trim()))

const values = {
  view: 0, // 0 물, 1 알갱이, 2 깊이, 3 다듬은 깊이, 4 면의 방향, 5 두께
  color: 0, // 0 빠르기, 1 밀도, 2 칸
  scene: 0, // 0 둑이 터진다, 1 물결, 2 떨어뜨리기
  many: 24,
  turns: 3,
  apart: 0.004,
  sticky: 0,
  thick: 0.01,
  smooth: 1,
  ball: 1,
  slow: 1,
  again: 0,
}

export const params: readonly ParamDef[] = [
  { key: 'view', label: '보기 (0 물 · 1 알갱이 · 2 깊이 · 3 다듬은 깊이 · 4 면의 방향 · 5 두께)', min: 0, max: 5, step: 1, value: values.view },
  { key: 'color', label: '알갱이의 색 (0 빠르기 · 1 밀도 · 2 칸)', min: 0, max: 2, step: 1, value: values.color },
  { key: 'scene', label: '장면 (0 둑이 터진다 · 1 물결 · 2 떨어뜨리기)', min: 0, max: 2, step: 1, value: values.scene },
  { key: 'many', label: '알갱이 수 (천)', min: 2, max: 60, step: 2, value: values.many },
  { key: 'turns', label: '밀도를 몇 번 고치나', min: 0, max: 8, step: 1, value: values.turns },
  { key: 'apart', label: '붙은 것끼리 밀어내기', min: 0, max: 0.02, step: 0.001, value: values.apart },
  { key: 'sticky', label: '모자란 밀도를 당기기', min: 0, max: 1, step: 0.05, value: values.sticky },
  { key: 'thick', label: '이웃과 빠르기 섞기 (끈기)', min: 0, max: 0.5, step: 0.01, value: values.thick },
  { key: 'smooth', label: '표면 다듬기', min: 0, max: 3, step: 0.1, value: values.smooth },
  { key: 'ball', label: '공', min: 0, max: 1, step: 1, value: values.ball },
  { key: 'slow', label: '시간의 빠르기 (배)', min: 0, max: 1, step: 0.05, value: values.slow },
  { key: 'again', label: '다시 (바꿀 때마다)', min: 0, max: 1, step: 1, value: values.again },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 물
  balls: { view: 1 }, // 사실은 알갱이
  none: { view: 1, color: 1, turns: 0, ball: 0 }, // 밀어내지 않으면
  density: { view: 1, color: 1, scene: 1 }, // 밀도 재기
  solve: { view: 1, color: 1, turns: 1 }, // 자리 고치기
  grid: { view: 1, color: 2, scene: 1 }, // 이웃 찾기
  clump: { sticky: 1, apart: 0 }, // 뭉침
  thick: { thick: 0.4, scene: 2 }, // 끈기
  depth: { view: 2, scene: 1 }, // 깊이
  smooth: { view: 3, scene: 1 }, // 다듬기
  water: { view: 5, scene: 1 }, // 두께와 색
  free: { scene: 1 },
}

let dirty = true
export function setParam(key: string, value: number): void {
  if (!(key in values)) return
  const k = key as keyof typeof values
  if (values[k] !== value && ['scene', 'many', 'again', 'turns', 'sticky'].includes(key)) dirty = true
  values[k] = value
}

type V3 = [number, number, number]
const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (a: V3): V3 => {
  const l = Math.hypot(...a) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}

const TANK: V3 = [2.6, 1.7, 1.1]
const WATER = 1.5 // 세제곱미터
const MAX = 60000
const PARTS = 2 // 한 프레임을 몇 조각으로
const RADIUS = 0.2

let device: GPUDevice | null = null
let gpu: GpuContext | null = null
let canvas: HTMLCanvasElement | null = null
let gear: ReturnType<typeof build> | null = null
let images: { w: number; h: number; list: GPUTexture[]; views: Record<'raw' | 'a' | 'b' | 'color' | 'thick' | 'depth', GPUTextureView>; groups: Map<string, GPUBindGroup> } | null = null
let overlay: HTMLDivElement | null = null
const lines: HTMLDivElement[] = []
let small = false
let count = 0
let spacing = 0.05
let clock = 0
let last = 0
let left = 0
let turn = 0
let tilt = 0
let ball: V3 = [1.7, 0.5, 0.55]
let hold: 'ball' | 'view' | null = null
const pointer = { x: 0, y: 0, down: false, dx: 0, dy: 0 }
let stop: (() => void) | null = null

function build(d: GPUDevice, format: GPUTextureFormat) {
  const U = GPUBufferUsage
  const buffer = (size: number, usage: number) => d.createBuffer({ size, usage: usage | U.COPY_DST })
  const vec = () => buffer(MAX * 16, U.STORAGE | U.COPY_SRC)
  const list = [vec(), vec(), vec(), vec(), vec(), vec(), buffer(4 * 2 * 60000 + 4, U.STORAGE), buffer(MAX * 4, U.STORAGE)]
  const sim = buffer(80, U.UNIFORM)
  const layout = d.createBindGroupLayout({
    entries: [{ binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: {} }, ...list.map((_, i) => ({ binding: i + 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' as const } }))],
  })
  const simModule = d.createShaderModule({ code: simCode })
  const pipelineLayout = d.createPipelineLayout({ bindGroupLayouts: [layout] })
  const pipe = (entryPoint: string) => d.createComputePipeline({ layout: pipelineLayout, compute: { module: simModule, entryPoint } })
  // 그리기. 다듬는 방향 둘 때문에 uniform 을 두 벌 둔다
  const module = d.createShaderModule({ code: drawCode })
  const seen = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT
  const first = d.createBindGroupLayout({
    entries: [{ binding: 0, visibility: seen, buffer: {} }, { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } }, { binding: 2, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } }],
  })
  const second = d.createBindGroupLayout({ entries: [0, 1, 2].map((binding) => ({ binding, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'unfilterable-float' as const } })) })
  const views = [0, 1].map(() => buffer(128, U.UNIFORM))
  const [one, two] = [d.createPipelineLayout({ bindGroupLayouts: [first] }), d.createPipelineLayout({ bindGroupLayouts: [first, second] })]
  const plus: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one', operation: 'add' }
  const full = (entryPoint: string, target: GPUTextureFormat) => d.createRenderPipeline({ layout: two, vertex: { module, entryPoint: 'vs' }, fragment: { module, entryPoint, targets: [{ format: target }] } })
  return {
    list, sim, views, second,
    group: d.createBindGroup({ layout, entries: [sim, ...list].map((b, binding) => ({ binding, resource: { buffer: b } })) }),
    look: views.map((b) => d.createBindGroup({ layout: first, entries: [b, list[0]!, list[1]!].map((x, binding) => ({ binding, resource: { buffer: x } })) })),
    guess: pipe('guess'), scan: pipe('scan'), sort: pipe('sort'), measure: pipe('measure'), fix: pipe('fix'), settle: pipe('settle'), derive: pipe('derive'), finish: pipe('finish'),
    balls: d.createRenderPipeline({
      layout: one,
      vertex: { module, entryPoint: 'vsBall' },
      fragment: { module, entryPoint: 'fsBall', targets: [{ format: 'r32float' }, { format: 'rgba8unorm' }] },
      depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less' },
    }),
    thick: d.createRenderPipeline({ layout: one, vertex: { module, entryPoint: 'vsBall' }, fragment: { module, entryPoint: 'fsThick', targets: [{ format: 'rgba16float', blend: { color: plus, alpha: plus } }] } }),
    smooth: full('fsSmooth', 'r32float'),
    show: full('fsShow', format),
  }
}

export function init(c: HTMLCanvasElement, d: GPUDevice, g: GpuContext): void {
  ;[canvas, device, gpu] = [c, d, g]
  gear = build(d, g.format)
  small = matchMedia('(pointer: coarse)').matches
  overlay = document.createElement('div')
  overlay.style.cssText = 'position:absolute;inset:0;z-index:1;overflow:hidden;pointer-events:none;font-weight:600;font-size:0.82rem;font-variant-numeric:tabular-nums;white-space:nowrap;text-shadow:0 0 4px #0d0f17,0 0 4px #0d0f17,0 0 2px #0d0f17'
  c.parentElement?.appendChild(overlay)
  lines.length = 0
  dirty = true
  clock = last = left = turn = tilt = 0
  ball = [1.7, 0.5, 0.55]
  hold = null
  const scale = () => c.width / Math.max(1, c.getBoundingClientRect().width)
  const at = (e: PointerEvent) => {
    const r = c.getBoundingClientRect()
    return [(e.clientX - r.left) * scale(), (e.clientY - r.top) * scale()] as const
  }
  const down = (e: PointerEvent) => {
    ;[pointer.x, pointer.y] = at(e)
    pointer.down = true
    c.setPointerCapture(e.pointerId)
  }
  const move = (e: PointerEvent) => {
    if (!pointer.down) return
    const [x, y] = at(e)
    pointer.dx += x - pointer.x
    pointer.dy += y - pointer.y
    ;[pointer.x, pointer.y] = [x, y]
  }
  const up = () => (pointer.down = false)
  c.addEventListener('pointerdown', down)
  c.addEventListener('pointermove', move)
  c.addEventListener('pointerup', up)
  c.addEventListener('pointercancel', up)
  stop = () => {
    c.removeEventListener('pointerdown', down)
    c.removeEventListener('pointermove', move)
    c.removeEventListener('pointerup', up)
    c.removeEventListener('pointercancel', up)
  }
}

function reset(): void {
  dirty = false
  count = Math.min(MAX, Math.round(values.many * 1000 * (small ? 0.4 : 1)))
  spacing = Math.cbrt(WATER / count)
  const [d, data] = [spacing, new Float32Array(count * 4)]
  let n = 0
  const fill = (x0: number, y0: number, z0: number, x1: number, z1: number, many: number) => {
    const [a, c] = [Math.max(1, Math.floor((x1 - x0) / d)), Math.max(1, Math.floor((z1 - z0) / d))]
    const [ox, oz] = [(x1 - x0 - a * d) / 2, (z1 - z0 - c * d) / 2]
    for (let k = 0; k < many && n < count; k++, n++) {
      const [i, rest] = [k % a, Math.floor(k / a)]
      const [j, l] = [rest % c, Math.floor(rest / c)]
      const wiggle = () => (Math.random() - 0.5) * d * 0.1
      data.set([x0 + ox + (i + 0.5) * d + wiggle(), y0 + (l + 0.5) * d + wiggle(), z0 + oz + (j + 0.5) * d + wiggle(), 1], n * 4)
    }
  }
  if (values.scene === 0) fill(0, 0, 0, 0.95, TANK[2], count)
  else if (values.scene === 1) fill(0, 0, 0, TANK[0], TANK[2], count)
  else {
    fill(0, 0, 0, TANK[0], TANK[2], Math.floor(count * 0.72))
    fill(0.75, 0.75, 0.2, 1.45, 0.9, count)
  }
  device!.queue.writeBuffer(gear!.list[0]!, 0, data)
  device!.queue.writeBuffer(gear!.list[1]!, 0, new Float32Array(count * 4))
  clock = left = 0
}

function targets(w: number, h: number) {
  if (images && images.w === w && images.h === h) return images
  images?.list.forEach((t) => t.destroy())
  const usage = GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING
  const make = (format: GPUTextureFormat, k = 1) => device!.createTexture({ size: [Math.ceil(w / k), Math.ceil(h / k)], format, usage })
  const list = [make('r32float'), make('r32float'), make('r32float'), make('rgba8unorm'), make('rgba16float', 2), make('depth32float')]
  const [raw, a, b, color, thick, depth] = list.map((t) => t.createView()) as [GPUTextureView, GPUTextureView, GPUTextureView, GPUTextureView, GPUTextureView, GPUTextureView]
  return (images = { w, h, list, views: { raw, a, b, color, thick, depth }, groups: new Map() })
}

const info = (n: number, text: string, color = '#e6e8f0') => {
  let el = lines[n]
  if (!el) {
    el = document.createElement('div')
    overlay!.appendChild(el)
    lines[n] = el
  }
  if (el.textContent !== text) el.textContent = text
  el.style.cssText = `position:absolute;left:14px;top:${48 + n * 20}px;color:${color}`
}

export function frame(time: number): void {
  if (!device || !gear || !canvas || !gpu) return
  const [d, g] = [device, gear]
  const [w, h] = [canvas.width, canvas.height]
  const dt = Math.max(0, Math.min(time - last, 0.05))
  last = time
  if (dirty) reset()

  // 카메라
  const m = Math.min(w, h)
  const look: V3 = [1.3, 0.5, 0.55]
  const yaw = 0.45 + turn
  const pitch = 0.3 + tilt
  const eye = add(look, [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)], 3.45 * Math.max(1, (h / w) * 1.5))
  const f = unit(add(look, eye, -1))
  const r = unit(cross(f, [0, 1, 0]))
  const up = cross(r, f)
  const [tan, aspect] = [0.42, w / h]

  // 공을 잡고 끌거나, 빈 곳을 끌어 둘러본다
  if (pointer.down) {
    const v = add(ball, eye, -1)
    const z = dot(v, f)
    const [sx, sy] = [((dot(v, r) / (z * tan * aspect)) * 0.5 + 0.5) * w, (0.5 - (dot(v, up) / (z * tan)) * 0.5) * h]
    hold ??= values.ball === 1 && Math.hypot(pointer.x - sx, pointer.y - sy) < (RADIUS / (z * tan)) * h * 0.5 + 24 ? 'ball' : 'view'
    if (hold === 'ball') {
      const k = (2 * z * tan) / h
      const to = add(add(ball, r, Math.max(-60, Math.min(60, pointer.dx)) * k), up, -Math.max(-60, Math.min(60, pointer.dy)) * k)
      ball = to.map((x, i) => Math.max(RADIUS + 0.02, Math.min(TANK[i]! - RADIUS - 0.02, x))) as V3
    } else {
      turn = Math.max(-1.4, Math.min(1.4, turn - (pointer.dx / m) * 2))
      tilt = Math.max(-0.22, Math.min(0.9, tilt + (pointer.dy / m) * 1.6))
    }
  } else hold = null
  pointer.dx = pointer.dy = 0

  // 물리
  const reach = spacing * 2
  const cells = TANK.map((x) => Math.ceil(x / reach)) as V3
  const M = cells[0] * cells[1] * cells[2]
  const H = 1 / 60
  left = Math.min(left + dt * values.slow, H * 2)
  const go = left >= H - 1e-4
  const encoder = d.createCommandEncoder()
  const paddle = values.scene === 1 ? 0.28 * (0.5 - 0.5 * Math.cos(clock * 3.1)) : 0
  if (go) {
    left -= H
    clock += H
    const data = new ArrayBuffer(80)
    new Uint32Array(data, 0, 4).set([count, ...cells])
    new Float32Array(data, 16).set([reach, spacing, H / PARTS, 9.8, ...TANK, paddle, ...ball, values.ball === 1 ? RADIUS : 0, values.apart, values.thick, values.sticky, 0.6])
    d.queue.writeBuffer(g.sim, 0, data)
    for (let part = 0; part < PARTS; part++) {
      encoder.clearBuffer(g.list[6]!, 0, (2 * M + 1) * 4)
      const pass = encoder.beginComputePass()
      pass.setBindGroup(0, g.group)
      const run = (p: GPUComputePipeline, n = Math.ceil(count / 64)) => {
        pass.setPipeline(p)
        pass.dispatchWorkgroups(n)
      }
      run(g.guess)
      run(g.scan, 1)
      run(g.sort)
      for (let k = 0; k < values.turns; k++) for (const p of [g.measure, g.fix, g.settle]) run(p)
      if (values.turns === 0) run(g.measure)
      run(g.derive)
      run(g.finish)
      pass.end()
    }
  }

  // 그리기
  const t = targets(w, h)
  const radius = spacing * (values.view === 1 ? 0.52 : 0.95)
  const uniforms = (way: number) =>
    new Float32Array([...eye, tan, ...f, values.view, ...r, aspect, ...up, radius, w, h, spacing * 2.2 * values.smooth, values.color, ...TANK, paddle, ...ball, values.ball === 1 ? RADIUS : 0, reach, 0.28, clock, way])
  d.queue.writeBuffer(g.views[0]!, 0, uniforms(0))
  d.queue.writeBuffer(g.views[1]!, 0, uniforms(1))
  const clear = { loadOp: 'clear' as const, storeOp: 'store' as const }
  const a = encoder.beginRenderPass({
    colorAttachments: [{ view: t.views.raw, clearValue: [100, 0, 0, 0], ...clear }, { view: t.views.color, ...clear }],
    depthStencilAttachment: { view: t.views.depth, depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' },
  })
  a.setPipeline(g.balls)
  a.setBindGroup(0, g.look[0]!)
  a.draw(6, count)
  a.end()
  const b = encoder.beginRenderPass({ colorAttachments: [{ view: t.views.thick, ...clear }] })
  b.setPipeline(g.thick)
  b.setBindGroup(0, g.look[0]!)
  b.draw(6, count)
  b.end()
  const full = (pipeline: GPURenderPipeline, from: 'raw' | 'a' | 'b', to: GPUTextureView, way: number) => {
    let group = t.groups.get(from)
    if (!group) t.groups.set(from, (group = d.createBindGroup({ layout: g.second, entries: [t.views[from], t.views.color, t.views.thick].map((resource, binding) => ({ binding, resource })) })))
    const pass = encoder.beginRenderPass({ colorAttachments: [{ view: to, ...clear }] })
    pass.setPipeline(pipeline)
    pass.setBindGroup(0, g.look[way]!)
    pass.setBindGroup(1, group)
    pass.draw(3)
    pass.end()
  }
  const rough = values.smooth === 0 || values.view === 1 || values.view === 2
  if (!rough) {
    full(g.smooth, 'raw', t.views.a, 0)
    full(g.smooth, 'a', t.views.b, 1)
    full(g.smooth, 'b', t.views.a, 0)
    full(g.smooth, 'a', t.views.b, 1)
  }
  full(g.show, rough ? 'raw' : 'b', gpu.context.getCurrentTexture().createView(), 0)
  d.queue.submit([encoder.finish()])

  info(0, `알갱이 ${count.toLocaleString()}개`)
  const names = ['빠를수록 하얗게', '밀도: 파랑 모자람 · 하양 알맞음 · 빨강 넘침', '같은 칸이면 같은 색']
  const seen = ['', '', '공으로 그린 깊이', '다듬은 깊이', '면의 방향', '두께']
  info(1, values.view === 0 ? (values.ball ? '공을 끌어 보자' : '') : values.view === 1 ? names[values.color]! : seen[values.view]!, '#9ea8c2')
}

export function dispose(): void {
  stop?.()
  stop = null
  overlay?.remove()
  overlay = null
  images?.list.forEach((t) => t.destroy())
  images = null
  for (const b of [...(gear?.list ?? []), gear?.sim, ...(gear?.views ?? [])]) b?.destroy()
  gear = null
  device = null
}
export const _state = () => ({ gear, count, device })
