// 가상 그림자 맵. 화면에 필요한 조각만 그려 두고 다시 쓴다.
//   pages.ts     페이지를 맡는 관리인 (글 끝에 실린다)
//   shade.wgsl   페이지 표를 거쳐 그림자를 읽기 (글 끝에 실린다)
//   mark.wgsl    필요한 페이지에 표시하기 (글 끝에 실린다)
//   common.wgsl, town.wgsl, town.ts  함께 쓰는 것, 마을 그리기, 마을
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { createFullscreen, type Fullscreen } from '../_shared/fullscreen'
import commonCode from './common.wgsl?raw'
import markCode from './mark.wgsl?raw'
import notesHtml from './notes.md'
import { LEVELS, PAGE, PageCache, pageSize, SIDE, type Box2 } from './pages'
import pagesCode from './pages.ts?raw'
import shadeCode from './shade.wgsl?raw'
import { BOX, movers, town, type V3 } from './town'
import townCode from './town.wgsl?raw'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml
  .replace('{{code}}', () => escapeHtml(pagesCode.trim()))
  .replace('{{shader}}', () => escapeHtml(shadeCode.slice(shadeCode.indexOf('/// 페이지 표를 읽는다'), shadeCode.indexOf('/// 보통의 그림자 맵')).trim()))
  .replace('{{mark}}', () => escapeHtml(markCode.trim()))

const values = {
  kind: 1, // 0 보통 한 장, 1 가상
  view: 0, // 0 그림, 1 단계, 2 페이지, 3 다시 그린 것, 4 페이지 표, 5 저장소
  plain: 1024,
  bias: 0,
  slots: 576,
  cache: 1,
  walk: 1,
  turn: 0,
  things: 1,
  sun: 0,
  budget: 48,
}

export const params: readonly ParamDef[] = [
  { key: 'kind', label: '방법 (0 보통 그림자 맵 한 장 · 1 가상)', min: 0, max: 1, step: 1, value: values.kind },
  { key: 'view', label: '보기 (0 그림 · 1 단계 · 2 페이지 · 3 다시 그린 것 · 4 페이지 표 · 5 저장소)', min: 0, max: 5, step: 1, value: values.view },
  { key: 'plain', label: '보통 그림자 맵의 한 변', min: 512, max: 4096, step: 512, value: values.plain },
  { key: 'bias', label: '단계 치우침 (+ 거칠게)', min: -1, max: 4, step: 0.5, value: values.bias },
  { key: 'slots', label: '저장소의 칸 수', min: 16, max: 576, step: 16, value: values.slots },
  { key: 'cache', label: '그린 페이지를 다시 쓰기', min: 0, max: 1, step: 1, value: values.cache },
  { key: 'walk', label: '걷기', min: 0, max: 1, step: 1, value: values.walk },
  { key: 'turn', label: '고개 돌리는 빠르기', min: 0, max: 4, step: 0.5, value: values.turn },
  { key: 'things', label: '풍차와 수레 움직이기', min: 0, max: 1, step: 1, value: values.things },
  { key: 'sun', label: '해가 움직이는 빠르기', min: 0, max: 2, step: 0.25, value: values.sun },
  { key: 'budget', label: '한 프레임에 그릴 페이지의 한도', min: 1, max: 200, step: 1, value: values.budget },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 가까운 울타리와 먼 탑
  plain: { kind: 0 }, // 한 장으로는
  levels: { view: 1 }, // 거리에 맞춘 단계
  pages: { view: 2 }, // 조각내기
  table: { view: 4 }, // 필요한 것만
  pool: { view: 5, slots: 256 }, // 저장소
  lookup: { view: 2, bias: 2 }, // 표를 거쳐 찾기
  cache: { view: 3, things: 0 }, // 다시 쓰기
  moving: { view: 3, walk: 0 }, // 움직이는 것
  sun: { view: 3, sun: 1 }, // 해가 움직이면
  late: { turn: 3, budget: 2, view: 1 }, // 늦게 오는 페이지
  full: { slots: 32, view: 1 }, // 저장소가 모자라면
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

const DIM = [0.62, 0.66, 0.76] as const
const WARN = [1, 0.55, 0.45] as const
const POOL = 24 // 저장소 한 변의 페이지 수
const FLOATS = 16 + 4 * 10 + 4 * LEVELS
const MAX_PICK = 60000
const STRIDE = 256
const TABLE = LEVELS * SIDE * SIDE

let device: GPUDevice | null = null
let screen: Fullscreen | null = null
let gpuStuff: ReturnType<typeof build> | null = null
let cache = new PageCache()
let statics: number[] = []
let bounds: Float32Array = new Float32Array() // 상자마다, 빛에서 본 네모
let staticCount = 0
let last = 0
let clock = 0
let thingClock = 3
let sunClock = 0
let walked = 0
let yaw = 0
let pitch = 0
let spinning = 0
let sunKey = ''
let average = 0
let missed = 0
let frames = 0

function build(d: GPUDevice) {
  const module = d.createShaderModule({ code: commonCode + townCode })
  const both = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT
  const main = d.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: both, buffer: {} },
      { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
      { binding: 2, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
    ],
  })
  const perPage = d.createBindGroupLayout({ entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { hasDynamicOffset: true, minBindingSize: 16 } }] })
  const layout = d.createPipelineLayout({ bindGroupLayouts: [main, perPage] })
  const camera = d.createRenderPipeline({
    layout,
    vertex: { module, entryPoint: 'vsCamera' },
    fragment: { module, entryPoint: 'fsCamera', targets: [{ format: 'rgba8unorm' }, { format: 'rgba8unorm' }] },
    primitive: { cullMode: 'back' },
    depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'greater' },
  })
  const page = d.createRenderPipeline({
    layout,
    vertex: { module, entryPoint: 'vsPage' },
    depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less' },
  })
  const wipe = d.createRenderPipeline({
    layout,
    vertex: { module, entryPoint: 'vsClear' },
    depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'always' },
  })
  const mark = d.createComputePipeline({ layout: 'auto', compute: { module: d.createShaderModule({ code: commonCode + markCode }), entryPoint: 'main' } })
  const buffer = (size: number, usage: number) => d.createBuffer({ size, usage: usage | GPUBufferUsage.COPY_DST })
  const U = GPUBufferUsage
  const uniform = buffer(FLOATS * 4, U.UNIFORM)
  const boxes = buffer((statics.length + 64 * BOX) * 4, U.STORAGE)
  const picked = buffer(MAX_PICK * 4, U.STORAGE)
  const rects = buffer(STRIDE * 260, U.UNIFORM)
  const table = buffer(TABLE * 4, U.STORAGE)
  const marks = buffer(TABLE * 4, U.STORAGE | U.COPY_SRC)
  const depth = (n: number) => d.createTexture({ size: [n, n], format: 'depth32float', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING })
  return {
    camera, page, wipe, mark, uniform, boxes, picked, rects, table, marks,
    pool: depth(POOL * PAGE),
    plain: depth(1),
    plainSize: 1,
    reads: [0, 1, 2].map(() => ({ buffer: d.createBuffer({ size: TABLE * 4, usage: U.MAP_READ | U.COPY_DST }), busy: false })),
    group: d.createBindGroup({ layout: main, entries: [uniform, boxes, picked].map((b, binding) => ({ binding, resource: { buffer: b } })) }),
    pageGroup: d.createBindGroup({ layout: perPage, entries: [{ binding: 0, resource: { buffer: rects, size: 16 } }] }),
    targets: null as null | { color: GPUTexture; normal: GPUTexture; depth: GPUTexture; shade: GPUBindGroup; mark: GPUBindGroup; plainSize: number },
  }
}

export function init(canvas: HTMLCanvasElement, gpuDevice: GPUDevice, gpu: GpuContext): void {
  device = gpuDevice
  statics = town()
  staticCount = statics.length / BOX
  screen = createFullscreen(canvas, device, gpu, commonCode + shadeCode, FLOATS)
  gpuStuff = build(device)
  device.queue.writeBuffer(gpuStuff.boxes, 0, new Float32Array(statics))
  cache = new PageCache()
  last = clock = sunClock = walked = yaw = pitch = spinning = average = frames = missed = 0
  thingClock = 3
  sunKey = ''
}

const dot = (a: readonly number[], b: readonly number[]) => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (a: V3): V3 => {
  const l = Math.hypot(...a)
  return [a[0] / l, a[1] / l, a[2] / l]
}

/** 상자가 빛에서 보아 차지하는 네모. */
function shadowBox(b: ArrayLike<number>, o: number, lx: V3, ly: V3): [number, number, number, number] {
  const c: V3 = [b[o]!, b[o + 1]!, b[o + 2]!]
  const [x, y, z, w] = [b[o + 8]!, b[o + 9]!, b[o + 10]!, b[o + 11]!]
  // 돌린 세 축을 빛의 가로축과 세로축에 비춘다
  const axes: V3[] = [
    [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w)],
    [2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w)],
    [2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y)],
  ]
  let [rx, ry] = [0, 0]
  axes.forEach((a, i) => {
    const h = b[o + 4 + i]!
    rx += Math.abs(dot(a, lx)) * h
    ry += Math.abs(dot(a, ly)) * h
  })
  const [u, v] = [dot(c, lx), dot(c, ly)]
  return [u - rx, v - ry, u + rx, v + ry]
}

function targets(w: number, h: number) {
  const g = gpuStuff!
  const d = device!
  const t = g.targets
  if (t && t.color.width === w && t.color.height === h && t.plainSize === g.plainSize) return t
  t?.color.destroy()
  t?.normal.destroy()
  t?.depth.destroy()
  const make = (format: GPUTextureFormat) => d.createTexture({ size: [w, h], format, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING })
  const [color, normal, depth] = [make('rgba8unorm'), make('rgba8unorm'), make('depth32float')]
  return (g.targets = {
    color, normal, depth,
    plainSize: g.plainSize,
    shade: screen!.bindGroup([
      { binding: 1, resource: color.createView() },
      { binding: 2, resource: normal.createView() },
      { binding: 3, resource: depth.createView() },
      { binding: 4, resource: { buffer: g.table } },
      { binding: 5, resource: g.pool.createView() },
      { binding: 6, resource: g.plain.createView() },
    ]),
    mark: d.createBindGroup({
      layout: g.mark.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: g.uniform } }, { binding: 1, resource: depth.createView() }, { binding: 2, resource: { buffer: g.marks } }],
    }),
  })
}

export function frame(time: number): void {
  if (!screen || !device || !gpuStuff) return
  const [s, d, g] = [screen, device, gpuStuff]
  const dt = Math.max(0, Math.min(time - last, 0.05))
  last = time
  clock += dt
  frames++
  if (values.walk === 1) walked += dt
  if (values.things === 1) thingClock += dt
  sunClock += dt * values.sun
  spinning += dt * values.turn
  const m = Math.min(s.w, s.h)
  yaw += (s.pointer.dx / m) * 1.6
  pitch = Math.max(-0.7, Math.min(0.5, pitch + (s.pointer.dy / m) * 1.2))

  // 카메라와 해
  const eye: V3 = [-0.55 + 0.25 * Math.sin(walked * 0.31), 1.45, 1.5 + 5 * (1 - Math.cos(walked * 0.16))]
  const a = 0.12 + yaw + 0.05 * Math.sin(walked * 0.23) + 0.9 * Math.sin(spinning)
  const b = -0.13 + pitch
  const f: V3 = [Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b)]
  const right = unit(cross(f, [0, 1, 0]))
  const up = cross(right, f)
  const tan = 0.5 * Math.max(1, Math.min(1.5, (s.h / s.w) * 1.1))
  const aspect = s.w / s.h
  const sa = -2.72 + 0.5 * Math.sin(sunClock * 0.5)
  const sun = unit([Math.sin(sa) * 0.95, 0.8, -Math.cos(sa) * 0.95])
  const lx = unit(cross([0, 0, 1], sun))
  const ly = cross(sun, lx)
  // 깊이는 뒤집어 적는다: 가까우면 1, 끝없이 멀면 0. 깊이 = 0.05 / 거리
  const near = 0.05
  const rows = [
    [...right.map((v) => v / (tan * aspect)), -dot(right, eye) / (tan * aspect)],
    [...up.map((v) => v / tan), -dot(up, eye) / tan],
    [0, 0, 0, near],
    [...f, -dot(f, eye)],
  ]
  const camera = [0, 1, 2, 3].flatMap((c) => rows.map((r) => r[c]!))

  // 움직이는 상자
  const moving = movers(thingClock)
  const before = bounds
  const count = staticCount + moving.length / BOX
  const newSun = sun.map((v) => v.toFixed(5)).join()
  if (newSun !== sunKey) {
    sunKey = newSun
    bounds = new Float32Array(count * 4)
    for (let i = 0; i < staticCount; i++) bounds.set(shadowBox(statics, i * BOX, lx, ly), i * 4)
    cache.invalidateAll()
  }
  d.queue.writeBuffer(g.boxes, statics.length * 4, new Float32Array(moving))

  cache.resize(values.slots)
  cache.follow(dot(eye, lx), dot(eye, ly))
  for (let i = 0; i < moving.length / BOX; i++) {
    const o = (staticCount + i) * 4
    const next = shadowBox(moving, i * BOX, lx, ly)
    if (values.things === 1) {
      if (before === bounds) cache.invalidate([bounds[o]!, bounds[o + 1]!, bounds[o + 2]!, bounds[o + 3]!]) // 있던 자리
      cache.invalidate(next) // 새 자리
    }
    bounds.set(next, o)
  }
  if (values.cache === 0) cache.invalidateAll()

  // 그릴 페이지마다, 걸치는 상자를 골라 둔다
  const jobs: { rect: Box2; x: number; y: number; size: number; first: number; count: number }[] = []
  const picks = new Uint32Array(MAX_PICK)
  let used = 0
  const gather = (rect: Box2, x: number, y: number, size: number) => {
    const first = used
    for (let i = 0; i < count && used < MAX_PICK; i++) {
      const o = i * 4
      if (bounds[o]! < rect[2] && bounds[o + 2]! > rect[0] && bounds[o + 1]! < rect[3] && bounds[o + 3]! > rect[1]) picks[used++] = i
    }
    jobs.push({ rect, x, y, size, first, count: used - first })
  }
  const span = 60
  if (values.kind === 1) {
    for (const p of cache.toDraw(values.cache === 0 ? 250 : values.budget)) {
      const w = pageSize(p.level)
      gather([p.x * w, p.y * w, (p.x + 1) * w, (p.y + 1) * w], (p.slot % POOL) * PAGE, Math.floor(p.slot / POOL) * PAGE, PAGE)
    }
    average += (jobs.length - average) * 0.05
  } else {
    if (g.plainSize !== values.plain) {
      g.plain.destroy()
      g.plain = d.createTexture({ size: [values.plain, values.plain], format: 'depth32float', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING })
      g.plainSize = values.plain
    }
    const c: V3 = [eye[0], eye[1], eye[2] + span * 0.36]
    const [u, v] = [dot(c, lx), dot(c, ly)]
    gather([u - span / 2, v - span / 2, u + span / 2, v + span / 2], 0, 0, values.plain)
  }
  d.queue.writeBuffer(g.picked, 0, picks, 0, Math.max(1, used))
  const rects = new Float32Array((STRIDE / 4) * Math.max(1, jobs.length))
  jobs.forEach((j, i) => rects.set([j.rect[0], j.rect[1], j.rect[2] - j.rect[0], j.rect[3] - j.rect[1]], (i * STRIDE) / 4))
  d.queue.writeBuffer(g.rects, 0, rects)
  d.queue.writeBuffer(g.table, 0, cache.write() as Uint32Array<ArrayBuffer>)

  const U = new Float32Array(FLOATS)
  U.set([...camera, ...eye, clock, ...f, tan, ...right, 0, ...up, 0, ...lx, 0, ...ly, 0, ...sun, 0])
  U.set([s.w, s.h, (2 * tan) / s.h, values.bias, values.kind, values.view, frames % 16, span, POOL, values.plain, values.slots, s.dpr], 44)
  const ints = new Int32Array(U.buffer)
  for (let k = 0; k < LEVELS; k++) ints.set([cache.origins[k * 2]!, cache.origins[k * 2 + 1]!], 56 + k * 4)
  d.queue.writeBuffer(g.uniform, 0, U)

  const t = targets(s.w, s.h)
  const encoder = d.createCommandEncoder()
  // 1. 카메라에서 본 마을
  const pass = encoder.beginRenderPass({
    colorAttachments: [t.color, t.normal].map((x) => ({ view: x.createView(), clearValue: [0, 0, 0, 0], loadOp: 'clear' as const, storeOp: 'store' as const })),
    depthStencilAttachment: { view: t.depth.createView(), depthClearValue: 0, depthLoadOp: 'clear', depthStoreOp: 'store' },
  })
  pass.setPipeline(g.camera)
  pass.setBindGroup(0, g.group)
  pass.setBindGroup(1, g.pageGroup, [0])
  pass.draw(36, count)
  pass.end()
  // 2. 필요한 페이지에 표시하고, 몇 프레임 뒤에 읽는다
  const read = values.kind === 1 ? g.reads.find((r) => !r.busy) : undefined
  if (read) {
    encoder.clearBuffer(g.marks)
    const c = encoder.beginComputePass()
    c.setPipeline(g.mark)
    c.setBindGroup(0, t.mark)
    c.dispatchWorkgroups(Math.ceil(s.w / 32), Math.ceil(s.h / 32))
    c.end()
    encoder.copyBufferToBuffer(g.marks, 0, read.buffer, 0, TABLE * 4)
  }
  // 3. 고른 페이지를 그린다
  if (jobs.length > 0) {
    const shadow = encoder.beginRenderPass({
      colorAttachments: [],
      depthStencilAttachment: { view: (values.kind === 1 ? g.pool : g.plain).createView(), depthLoadOp: 'load', depthStoreOp: 'store' },
    })
    shadow.setBindGroup(0, g.group)
    jobs.forEach((j, i) => {
      shadow.setBindGroup(1, g.pageGroup, [i * STRIDE])
      shadow.setViewport(j.x, j.y, j.size, j.size, 0, 1)
      shadow.setScissorRect(j.x, j.y, j.size, j.size)
      shadow.setPipeline(g.wipe)
      shadow.draw(3)
      if (j.count > 0) {
        shadow.setPipeline(g.page)
        shadow.draw(36, j.count, 0, j.first)
      }
    })
    shadow.end()
  }
  d.queue.submit([encoder.finish()])
  if (read) {
    read.busy = true
    const mine = cache
    read.buffer.mapAsync(GPUMapMode.READ).then(
      () => {
        const marks = new Uint32Array(read.buffer.getMappedRange().slice(0))
        read.buffer.unmap()
        read.busy = false
        mine.request(marks)
        missed = mine.missed
      },
      () => {},
    )
  }

  if (values.kind === 0) {
    s.info(0, `그림자 맵 한 장 ${values.plain} × ${values.plain}`)
    s.info(1, `텍셀 하나가 땅에서 ${((span / values.plain) * 100).toFixed(1)}cm`, DIM)
  } else {
    s.info(0, `페이지 ${cache.count}장 · 이번에 그린 것 ${average < 9.5 ? average.toFixed(1) : Math.round(average)}장`)
    const mb = (cache.count * PAGE * PAGE * 4) / 2 ** 20
    if (values.view === 1) s.info(1, '빨강이 가장 고운 단계, 노랑, 초록, 파랑으로 갈수록 거칠다', DIM)
    else if (values.view === 4) s.info(1, `단계 ${LEVELS}개 · 칸은 모두 ${TABLE.toLocaleString()}개`, DIM)
    else s.info(1, `쓰는 메모리 ${mb.toFixed(0)}MB · 다 만들었다면 ${((TABLE * PAGE * PAGE * 4) / 2 ** 20).toFixed(0)}MB`, DIM)
    if (missed > 0) s.info(2, `자리가 없어 못 준 페이지 ${missed}장`, WARN)
  }
  s.draw(U, t.shade)
}

export function dispose(): void {
  const g = gpuStuff
  if (g) {
    for (const b of [g.uniform, g.boxes, g.picked, g.rects, g.table, g.marks, ...g.reads.map((r) => r.buffer)]) b.destroy()
    for (const t of [g.pool, g.plain, g.targets?.color, g.targets?.normal, g.targets?.depth]) t?.destroy()
  }
  screen?.dispose()
  screen = null
  gpuStuff = null
  device = null
  statics = []
}
