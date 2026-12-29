// 데칼. 이미 그려 둔 면 위에 그림을 붙인다.
//   decal.wgsl   깊이에서 자리를 되찾아 붙이기 (글 끝에 실린다)
//   yard.ts, yard.wgsl  골목과 데칼의 자리, G-버퍼 그리기
//   stickers.ts  데칼 그림 만들기
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { createFullscreen, type Fullscreen } from '../_shared/fullscreen'
import shaderCode from './decal.wgsl?raw'
import notesHtml from './notes.md'
import { LAYERS, makeStickers, SIZE } from './stickers'
import { add, COLORS, cross, dot, hit, scatter, SOLIDS, stick, unit, type Decal, type V3 } from './yard'
import yardCode from './yard.wgsl?raw'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const listing = shaderCode.slice(shaderCode.indexOf('struct Surface'), shaderCode.indexOf('fn world('))
export const notes = notesHtml.replace('{{shader}}', () => escapeHtml(listing.trim()))

const values = {
  view: 0, // 0 그림, 1 바탕색, 2 법선, 3 거칠기, 4 상자 안의 자리, 5 살펴본 데칼의 수
  on: 1,
  set: 0, // 0 골목의 데칼, 1 모서리에 걸친 하나, 2 바둑판 하나, 3 벽돌 위의 페인트
  boxes: 0,
  angle: 60,
  change: 2,
  blend: 2,
  mip: 1,
  mask: 1,
  tiles: 1,
  ball: 0,
  close: 0,
  lens: 1,
}

export const params: readonly ParamDef[] = [
  { key: 'view', label: '보기 (0 그림 · 1 바탕색 · 2 법선 · 3 거칠기 · 4 상자 안의 자리 · 5 살펴본 수)', min: 0, max: 5, step: 1, value: values.view },
  { key: 'on', label: '데칼', min: 0, max: 1, step: 1, value: values.on },
  { key: 'set', label: '데칼 묶음 (0 골목 · 1 모서리 · 2 바둑판 · 3 두꺼운 페인트)', min: 0, max: 3, step: 1, value: values.set },
  { key: 'boxes', label: '상자의 테두리', min: 0, max: 1, step: 1, value: values.boxes },
  { key: 'angle', label: '붙는 면의 기울기 한계 (도)', min: 10, max: 180, step: 5, value: values.angle },
  { key: 'change', label: '바꾸는 것 (0 색 · 1 색과 법선 · 2 거칠기까지)', min: 0, max: 2, step: 1, value: values.change },
  { key: 'blend', label: '법선 섞기 (0 갈아 끼움 · 1 그냥 섞음 · 2 돌려 얹음)', min: 0, max: 2, step: 1, value: values.blend },
  { key: 'mip', label: '밉 고르기 (0 이웃 픽셀로 · 1 면으로 셈해서)', min: 0, max: 1, step: 1, value: values.mip },
  { key: 'mask', label: '움직이는 것에는 안 붙이기', min: 0, max: 1, step: 1, value: values.mask },
  { key: 'tiles', label: '타일마다 추려 두기', min: 0, max: 1, step: 1, value: values.tiles },
  { key: 'ball', label: '구르는 공', min: 0, max: 1, step: 1, value: values.ball },
  { key: 'lens', label: '돋보기 (배)', min: 1, max: 16, step: 1, value: values.lens },
  { key: 'close', label: '가까이', min: 0, max: 1, step: 1, value: values.close },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 골목
  box: { boxes: 1 }, // 데칼은 상자다
  local: { view: 4, boxes: 1 }, // 상자 안의 자리
  stretch: { set: 1, angle: 180, boxes: 1, close: 1 }, // 늘어진다
  angle: { set: 1, close: 1 }, // 기운 면은 버린다
  gbuffer: { view: 1 }, // 빛보다 먼저
  change: { set: 3, change: 0, close: 1 }, // 색만으로는
  normal: { set: 3, blend: 1, close: 1 }, // 울퉁불퉁함을 얹기
  edge: { set: 2, mip: 0, close: 1, lens: 9 }, // 가장자리의 줄
  moving: { ball: 1, mask: 0 }, // 움직이는 것
  tiles: { view: 5, tiles: 0 }, // 많아지면
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

const DIM = [0.62, 0.66, 0.76] as const
const WARN = [1, 0.55, 0.45] as const
const FLOATS = 16 + 16 + 4 * 8
const MAX = 64
const TILE = 32
const SHADOW = 1024

let device: GPUDevice | null = null
let screen: Fullscreen | null = null
let gear: ReturnType<typeof build> | null = null
let painted: Decal[] = []
let last = 0
let clock = 0
let turn = 0
let tilt = 0
let pressed: { x: number; y: number; far: number } | null = null

function build(d: GPUDevice, format: GPUTextureFormat) {
  const module = d.createShaderModule({ code: yardCode })
  const both = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT
  const layout = d.createBindGroupLayout({ entries: [{ binding: 0, visibility: both, buffer: {} }, { binding: 1, visibility: both, buffer: { type: 'read-only-storage' } }] })
  const pipelineLayout = d.createPipelineLayout({ bindGroupLayouts: [layout] })
  const yard = d.createRenderPipeline({
    layout: pipelineLayout,
    vertex: { module, entryPoint: 'vs' },
    fragment: { module, entryPoint: 'fs', targets: [{ format: 'rgba8unorm' }, { format: 'rgba8unorm' }, { format: 'rgba8unorm' }] },
    depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'greater' },
  })
  const shadow = d.createRenderPipeline({
    layout: pipelineLayout,
    vertex: { module, entryPoint: 'vsShadow' },
    depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less' },
  })
  const lines = d.createShaderModule({ code: shaderCode })
  const boxes = d.createRenderPipeline({
    layout: 'auto',
    vertex: { module: lines, entryPoint: 'vsBox' },
    fragment: { module: lines, entryPoint: 'fsBox', targets: [{ format }] },
    primitive: { topology: 'line-list' },
  })
  const buffer = (size: number, usage: number) => d.createBuffer({ size, usage: usage | GPUBufferUsage.COPY_DST })
  const U = GPUBufferUsage
  const uniform = buffer(FLOATS * 4, U.UNIFORM)
  const solids = buffer((SOLIDS.length + 1) * 48, U.STORAGE)
  const decals = buffer(MAX * 80, U.STORAGE)
  const images = makeStickers()
  const texture = (mips: Uint8Array[]) => {
    const t = d.createTexture({ size: [SIZE, SIZE, LAYERS], mipLevelCount: mips.length, format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST })
    mips.forEach((data, mipLevel) => {
      const n = SIZE >> mipLevel
      d.queue.writeTexture({ texture: t, mipLevel }, data as Uint8Array<ArrayBuffer>, { bytesPerRow: n * 4, rowsPerImage: n }, [n, n, LAYERS])
    })
    return t
  }
  return {
    yard, shadow, boxes, uniform, solids, decals,
    group: d.createBindGroup({ layout, entries: [{ binding: 0, resource: { buffer: uniform } }, { binding: 1, resource: { buffer: solids } }] }),
    boxGroup: d.createBindGroup({ layout: boxes.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: uniform } }, { binding: 9, resource: { buffer: decals } }] }),
    color: texture(images.color),
    bump: texture(images.bump),
    shadowMap: d.createTexture({ size: [SHADOW, SHADOW], format: 'depth32float', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING }),
    sampler: d.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', maxAnisotropy: 8 }),
    targets: null as null | { list: GPUTexture[]; depth: GPUTexture; tiles: GPUBuffer; across: number; down: number; group: GPUBindGroup },
  }
}

export function init(canvas: HTMLCanvasElement, gpuDevice: GPUDevice, gpu: GpuContext): void {
  device = gpuDevice
  screen = createFullscreen(canvas, device, gpu, shaderCode, FLOATS)
  gear = build(device, gpu.format)
  painted = []
  last = clock = turn = tilt = 0
  pressed = null
}

function targets(w: number, h: number) {
  const [g, d] = [gear!, device!]
  if (g.targets && g.targets.depth.width === w && g.targets.depth.height === h) return g.targets
  g.targets?.list.forEach((t) => t.destroy())
  g.targets?.depth.destroy()
  g.targets?.tiles.destroy()
  const make = (format: GPUTextureFormat) => d.createTexture({ size: [w, h], format, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING })
  const list = [make('rgba8unorm'), make('rgba8unorm'), make('rgba8unorm')]
  const depth = make('depth32float')
  const [across, down] = [Math.ceil(w / TILE), Math.ceil(h / TILE)]
  const tiles = d.createBuffer({ size: across * down * 8, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST })
  const array = { dimension: '2d-array' as const }
  return (g.targets = {
    list, depth, tiles, across, down,
    group: screen!.bindGroup([
      ...list.map((t, i) => ({ binding: 1 + i, resource: t.createView() })),
      { binding: 4, resource: depth.createView() },
      { binding: 5, resource: g.shadowMap.createView() },
      { binding: 6, resource: g.color.createView(array) },
      { binding: 7, resource: g.bump.createView(array) },
      { binding: 8, resource: g.sampler },
      { binding: 9, resource: { buffer: g.decals } },
      { binding: 10, resource: { buffer: tiles } },
    ]),
  })
}

function chosen(): Decal[] {
  const wall: V3 = [0, 0, 1]
  if (values.set === 1) return [stick([1.93, 1.1, 1.2], [-0.2, 0.32, 0.95], 6, 0.75, [1, 1, 1], 0.2, 0.75)]
  if (values.set === 2) return [stick([2.0, 1.35, 0], wall, 7, 1.25, [1, 1, 1], 0, 0.3), stick([2.15, 0.5, 1.25], [0.18, 0, 0.98], 7, 0.46, [1, 0.8, 0.6], 0, 0.2)]
  if (values.set === 3) return [stick([1.0, 1.55, 0], wall, 0, 0.62, COLORS[1], 0.3), stick([1.75, 2.2, 0], wall, 1, 0.3), stick([0.75, 2.35, 0], wall, 2, 0.6, [1, 1, 1], 1.2)]
  return scatter()
}

export function frame(time: number): void {
  if (!screen || !device || !gear) return
  const [s, d, g] = [screen, device, gear]
  const dt = Math.max(0, Math.min(time - last, 0.05))
  last = time
  clock += dt

  // 카메라와 해
  const m = Math.min(s.w, s.h)
  turn = Math.max(-0.9, Math.min(1.0, turn - (s.pointer.dx / m) * 1.6))
  tilt = Math.max(-0.18, Math.min(0.7, tilt + (s.pointer.dy / m) * 1.2))
  const close = values.close === 1
  const look: V3 = close ? [values.set === 3 ? 1.1 : 1.95, values.set === 3 ? 1.75 : 1.1, 0.4] : [-0.1, 1.2, 0.3]
  const a = (close ? -0.42 : 0.2) + turn + 0.05 * Math.sin(clock * 0.3)
  const b = 0.17 + tilt
  const wide = Math.max(1, (s.h / s.w) * (close ? 1.2 : 1.55))
  const far = (close ? 3.1 : 5.4) * wide
  const eye = add(look, [Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b)], far)
  const f = unit(add(look, eye, -1))
  const right = unit(cross(f, [0, 1, 0]))
  const up = cross(right, f)
  const [tan, aspect] = [0.42, s.w / s.h]
  const rows = [
    [...right.map((v) => v / (tan * aspect)), -dot(right, eye) / (tan * aspect)],
    [...up.map((v) => v / tan), -dot(up, eye) / tan],
    [0, 0, 0, 0.05],
    [...f, -dot(f, eye)],
  ]
  const columns = (r: number[][]) => [0, 1, 2, 3].flatMap((c) => r.map((row) => row[c]!))
  const sa = 0.75 + 0.35 * Math.sin(clock * 0.25)
  const sun = unit([Math.sin(sa) * 0.9, 1.05, Math.cos(sa) * 0.9])
  const lx = unit(cross([0, 1, 0], sun))
  const ly = cross(sun, lx)
  const middle: V3 = [0, 1.4, 1.6]
  const light = columns([
    [...lx.map((v) => v / 5.4), -dot(lx, middle) / 5.4],
    [...ly.map((v) => v / 4.6), -dot(ly, middle) / 4.6],
    [...sun.map((v) => -v / 16), 0.5 + dot(sun, middle) / 16],
    [0, 0, 0, 1],
  ])

  // 눌렀다가 거의 안 움직이고 떼면 페인트를 던진다
  const ptr = s.pointer
  if (ptr.down) {
    pressed ??= { x: ptr.x, y: ptr.y, far: 0 }
    pressed.far = Math.max(pressed.far, Math.hypot(ptr.x - pressed.x, ptr.y - pressed.y))
  } else if (pressed) {
    if (pressed.far < 8 * s.dpr) {
      const q = [((pressed.x / s.w) * 2 - 1) * tan * aspect, (1 - (pressed.y / s.h) * 2) * tan]
      const found = hit(eye, add(add(f, right, q[0]!), up, q[1]!))
      if (found) painted.push(stick(found.at, found.normal, 0, 0.22 + Math.random() * 0.2, COLORS[painted.length % COLORS.length], Math.random() * 6.3, 0.12))
      if (painted.length > 34) painted.shift()
    }
    pressed = null
  }
  const decals = values.on === 1 ? [...chosen(), ...painted].slice(0, MAX) : []
  const packed = new Float32Array(MAX * 20)
  decals.forEach((e, i) => packed.set([...e.at, e.layer, ...e.x, e.half[0], ...e.y, e.half[1], ...e.z, e.half[2], ...e.tint, 0], i * 20))
  d.queue.writeBuffer(g.decals, 0, packed)

  // 물체들. 공은 바닥의 데칼 위를 굴러간다.
  const ball: V3 = [2.6 * Math.sin(clock * 0.55) - 0.2, 0.42, 2.1 + 0.3 * Math.cos(clock * 0.55)]
  const list = [...SOLIDS, { shape: 2 as const, at: ball, half: [0.42, 0.42, 0.42] as V3, yaw: 0, material: 4 }]
  d.queue.writeBuffer(g.solids, 0, new Float32Array(list.flatMap((o) => [...o.at, o.yaw, ...o.half, o.material, 0, 0, 0, o.shape])))

  const t = targets(s.w, s.h)
  // 타일마다 걸치는 데칼의 목록을 비트로 적는다
  const masks = new Uint32Array(t.across * t.down * 2)
  decals.forEach((e, i) => {
    let [x0, y0, x1, y1] = [1e9, 1e9, -1e9, -1e9]
    for (let k = 0; k < 8; k++) {
      let p = add(e.at, e.x, (k & 1 ? 1 : -1) * e.half[0])
      p = add(p, e.y, (k & 2 ? 1 : -1) * e.half[1])
      p = add(p, e.z, (k & 4 ? 1 : -1) * e.half[2])
      const v = add(p, eye, -1)
      const z = dot(v, f)
      if (z < 0.05) return void ([x0, y0, x1, y1] = [0, 0, s.w, s.h])
      const [x, y] = [((dot(v, right) / (z * tan * aspect)) * 0.5 + 0.5) * s.w, (0.5 - (dot(v, up) / (z * tan)) * 0.5) * s.h]
      ;[x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)]
    }
    for (let y = Math.max(0, Math.floor(y0 / TILE)); y <= Math.min(t.down - 1, Math.floor(y1 / TILE)); y++)
      for (let x = Math.max(0, Math.floor(x0 / TILE)); x <= Math.min(t.across - 1, Math.floor(x1 / TILE)); x++) masks[(y * t.across + x) * 2 + (i >> 5)]! |= 1 << (i & 31)
  })
  d.queue.writeBuffer(t.tiles, 0, masks)

  // 돋보기가 보는 곳: 아래 상자의 비스듬한 윗모서리와 뒷벽이 겹치는 자리
  const corner = add([1.62, 1.0, 0.62], eye, -1)
  const spot = [((dot(corner, right) / (dot(corner, f) * tan * aspect)) * 0.5 + 0.5) * s.w, (0.5 - (dot(corner, up) / (dot(corner, f) * tan)) * 0.5) * s.h]
  const u = new Float32Array(FLOATS)
  u.set([...columns(rows), ...light, ...eye, values.lens, ...sun, 0, s.w, s.h, t.across, s.dpr])
  u.set([values.view, decals.length, Math.cos((values.angle * Math.PI) / 180), values.blend, values.change, values.mip, values.mask, values.tiles, ...f, tan, ...right, spot[0]!, ...up, spot[1]!], 44)
  d.queue.writeBuffer(g.uniform, 0, u)

  const encoder = d.createCommandEncoder()
  const shapes = (pass: GPURenderPassEncoder) => {
    pass.setBindGroup(0, g.group)
    list.forEach((o, i) => {
      if (o.shape !== 2 || values.ball === 1) pass.draw(o.shape === 0 ? 36 : 32 * 16 * 6, 1, 0, i)
    })
    pass.end()
  }
  const shade = encoder.beginRenderPass({ colorAttachments: [], depthStencilAttachment: { view: g.shadowMap.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' } })
  shade.setPipeline(g.shadow)
  shapes(shade)
  const pass = encoder.beginRenderPass({
    colorAttachments: t.list.map((x) => ({ view: x.createView(), clearValue: [0, 0, 0, 0], loadOp: 'clear' as const, storeOp: 'store' as const })),
    depthStencilAttachment: { view: t.depth.createView(), depthClearValue: 0, depthLoadOp: 'clear', depthStoreOp: 'store' },
  })
  pass.setPipeline(g.yard)
  shapes(pass)
  d.queue.submit([encoder.finish()])

  const names = ['', 'G-버퍼: 바탕색', 'G-버퍼: 법선', 'G-버퍼: 거칠기 (검을수록 매끈)', '상자 안의 자리를 색으로', '픽셀마다 살펴본 데칼의 수']
  s.info(0, values.view > 0 ? names[values.view]! : `데칼 ${decals.length}장`)
  if (values.view === 5) {
    let sum = 0
    for (const v of masks) for (let b = v; b; b &= b - 1) sum++
    s.info(1, `평균 ${(values.tiles === 1 ? sum / (masks.length / 2) : decals.length).toFixed(1)}장`, values.tiles === 1 ? DIM : WARN)
  } else if (values.view === 0 && values.set === 0) s.info(1, '벽이나 바닥을 누르면 페인트가 튄다', DIM)
  else if (values.set === 2) s.info(1, values.mip === 0 ? '밉을 이웃 픽셀로 고른다' : '밉을 면으로 셈해서 고른다', DIM)
  else if (values.set === 1) s.info(1, values.angle >= 90 ? '옆면에서 죽 늘어난다' : `${values.angle}도보다 기운 면은 버린다`, values.angle >= 90 ? WARN : DIM)
  else if (values.set === 3) s.info(1, values.change === 0 ? '색만 바꾼다' : ['법선을 갈아 끼운다', '법선을 그냥 섞는다', '바탕의 법선 위에 돌려 얹는다'][values.blend]!, DIM)
  s.draw(u, t.group, (after) => {
    if (values.boxes === 0 || values.lens > 1 || decals.length === 0) return
    after.setPipeline(g.boxes)
    after.setBindGroup(0, g.boxGroup)
    after.draw(24, decals.length)
  })
}

export function dispose(): void {
  const g = gear
  if (g) {
    for (const b of [g.uniform, g.solids, g.decals, g.targets?.tiles]) b?.destroy()
    for (const t of [g.color, g.bump, g.shadowMap, g.targets?.depth, ...(g.targets?.list ?? [])]) t?.destroy()
  }
  screen?.dispose()
  screen = null
  gear = null
  device = null
}
