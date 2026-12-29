// 글자 그리기. 윤곽에서 거리장을 만들고, 거리장에서 다시 글자를 꺼낸다.
//   glyph.ts   윤곽, 안팎, 거리, 세 채널 거리 (글 끝에 실린다)
//   shapes.ts  글자 셋의 윤곽과 텍스처 만들기
//   text.wgsl  네 가지 방법으로 그리기 (글 끝에 실린다)
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { createFullscreen, type Fullscreen } from '../_shared/fullscreen'
import { crossings, type P } from './glyph'
import glyphCode from './glyph.ts?raw'
import { bake, bakeLines, GLYPHS, RANGE } from './shapes'
import shaderCode from './text.wgsl?raw'
import notesHtml from './notes.md'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{code}}', () => escapeHtml(glyphCode.trim())).replace('{{shader}}', () => escapeHtml(shaderCode.trim()))

const values = {
  view: 1, // 0 벽의 간판, 1 글자 하나, 2 여러 크기, 3 윤곽, 4 안팎
  glyph: 0,
  kind: 1, // 0 그림, 1 거리장, 2 세 채널, 3 곡선 바로
  texels: 32,
  edge: 1,
  cell: 0,
  field: 0,
  outline: 0,
  glow: 0,
  shadow: 0,
  weight: 0,
  zoom: 1,
  move: 1,
}

export const params: readonly ParamDef[] = [
  { key: 'view', label: '보기 (0 간판 · 1 글자 하나 · 2 여러 크기 · 3 윤곽 · 4 안팎)', min: 0, max: 4, step: 1, value: values.view },
  { key: 'glyph', label: '글자 (0 가 · 1 R · 2 e)', min: 0, max: 2, step: 1, value: values.glyph },
  { key: 'kind', label: '방법 (0 그림 · 1 거리장 · 2 세 채널 거리장 · 3 곡선을 바로)', min: 0, max: 3, step: 1, value: values.kind },
  { key: 'texels', label: '텍스처 한 변의 텍셀 수', min: 8, max: 64, step: 4, value: values.texels },
  { key: 'edge', label: '가장자리의 폭 (픽셀)', min: 0, max: 10, step: 0.5, value: values.edge },
  { key: 'cell', label: '굵은 픽셀 (0 이면 끔)', min: 0, max: 24, step: 1, value: values.cell },
  { key: 'field', label: '거리장 보기', min: 0, max: 1, step: 1, value: values.field },
  { key: 'outline', label: '테두리', min: 0, max: 0.08, step: 0.005, value: values.outline },
  { key: 'glow', label: '빛무리', min: 0, max: 1, step: 0.1, value: values.glow },
  { key: 'shadow', label: '그림자', min: 0, max: 1, step: 0.1, value: values.shadow },
  { key: 'weight', label: '굵기', min: -0.04, max: 0.06, step: 0.005, value: values.weight },
  { key: 'zoom', label: '확대', min: 1, max: 24, step: 1, value: values.zoom },
  { key: 'move', label: '움직이기', min: 0, max: 1, step: 1, value: values.move },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: { view: 0 }, // 벽의 간판
  outline: { view: 3 }, // 윤곽
  inside: { view: 4, glyph: 1 }, // 안과 밖
  bitmap: { kind: 0 }, // 그림으로 두면
  field: { field: 1 }, // 거리를 적는다
  threshold: {}, // 반을 넘는 곳
  edge: { cell: 14, glyph: 2 }, // 가장자리 한 픽셀
  effects: { outline: 0.04, glow: 0.8, shadow: 1 }, // 덤으로 얻는 것
  corner: { texels: 24, glyph: 1 }, // 모서리가 둥글어진다
  three: { texels: 24, glyph: 1, kind: 2 }, // 세 채널
  curves: { kind: 3, glyph: 2, zoom: 12 }, // 곡선을 바로
  small: { view: 2 }, // 작은 글자
  free: { view: 0 },
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

const DIM = [0.62, 0.66, 0.76] as const
const NAMES = ['그림', '거리장', '세 채널 거리장', '곡선을 바로']
const MOST = 64
const SPREAD = 230 // 큰 그림의 픽셀로 잰, 거리장 0..1 의 폭
const WIDE = 2048

let screen: Fullscreen | null = null
let device: GPUDevice | null = null
let textures: GPUTexture[] = []
let curveBuffer: GPUBuffer | null = null
let group: GPUBindGroup | null = null
let baked = 0
let poster: ReturnType<typeof bakeLines> | null = null
let clock = 0
let last = 0
let pan: P = [0, 0]
let probe: P | null = null
const starts: number[] = []

function drawPoster(c: CanvasRenderingContext2D): void {
  const [w, h] = [c.canvas.width, c.canvas.height]
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  const fit = (text: string, weight: number, size: number, y: number) => {
    c.font = `${weight} ${size}px "Pretendard Variable", Pretendard, "Noto Sans KR", "Malgun Gothic", sans-serif`
    const over = c.measureText(text).width / (w * 0.86)
    if (over > 1) c.font = c.font.replace(`${size}px`, `${Math.floor(size / over)}px`)
    c.fillText(text, w / 2, y)
  }
  fit('그래픽스', 800, h * 0.42, h * 0.31)
  fit('빛 · 그림자 · 물결 · 글자', 700, h * 0.13, h * 0.66)
  fit('SIGNED DISTANCE FIELD', 700, h * 0.09, h * 0.84)
}

export function init(canvas: HTMLCanvasElement, gpuDevice: GPUDevice, gpu: GpuContext): void {
  device = gpuDevice
  screen = createFullscreen(canvas, device, gpu, shaderCode, 24 + 4 * 3 + 32 + 4)
  const usage = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST
  poster ??= bakeLines(WIDE, WIDE / 2, 4, SPREAD, drawPoster)
  const wide = device.createTexture({ size: [poster.w, poster.h], format: 'rgba8unorm', usage })
  device.queue.writeTexture({ texture: wide }, poster.data, { bytesPerRow: poster.w * 4 }, [poster.w, poster.h])
  textures = [wide]
  const points: number[] = []
  starts.length = 0
  for (const g of GLYPHS) {
    starts.push(points.length / 6)
    for (const e of g) points.push(...e.a, ...e.b, ...e.c)
  }
  curveBuffer = device.createBuffer({ size: points.length * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST })
  device.queue.writeBuffer(curveBuffer, 0, new Float32Array(points))
  baked = 0
  clock = last = 0
  pan = [0, 0]
  probe = null
}

/** 텍셀 수가 바뀌면 글자 셋의 텍스처를 다시 만든다. */
function rebake(size: number): void {
  if (!device || !screen || !curveBuffer) return
  baked = size
  textures.slice(1).forEach((t) => t.destroy())
  const usage = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST
  const make = () => device!.createTexture({ size: [size, size, GLYPHS.length], format: 'rgba8unorm', usage })
  const [field, bitmap] = [make(), make()]
  GLYPHS.forEach((g, z) => {
    const out = bake(g, size)
    const put = (texture: GPUTexture, data: Uint8Array) =>
      device!.queue.writeTexture({ texture, origin: [0, 0, z] }, data as Uint8Array<ArrayBuffer>, { bytesPerRow: size * 4 }, [size, size])
    put(field, out.field)
    put(bitmap, out.bitmap)
  })
  textures = [textures[0]!, field, bitmap]
  group = screen.bindGroup([
    { binding: 1, resource: device.createSampler({ magFilter: 'linear', minFilter: 'linear' }) },
    { binding: 2, resource: field.createView({ dimension: '2d-array' }) },
    { binding: 3, resource: bitmap.createView({ dimension: '2d-array' }) },
    { binding: 4, resource: textures[0]!.createView() },
    { binding: 5, resource: { buffer: curveBuffer } },
  ])
}

export function frame(time: number): void {
  if (!screen) return
  const s = screen
  const dt = Math.max(0, Math.min(time - last, 0.05))
  last = time
  if (values.move === 1) clock += dt
  const size = Math.min(MOST, values.texels)
  if (size !== baked) rebake(size)
  if (!group) return

  const top = (s.compact ? 0.1 : 0.12) * s.h
  let em = Math.min(s.w * 0.9, s.h - top * 1.25)
  let [x, y] = [(s.w - em) / 2, top + em * 0.86]
  const curves = GLYPHS[values.glyph]!

  if (values.view === 4) {
    if (s.pointer.down) probe = [(s.pointer.x - x) / em, (y - s.pointer.y) / em]
  } else if (values.view === 1 || values.view === 0) {
    const m = Math.min(s.w, s.h)
    pan = [pan[0] + s.pointer.dx / m, pan[1] + s.pointer.dy / m]
  }
  if (values.view === 1 && values.zoom > 1) {
    // 글자의 볼 만한 곳으로 다가간다
    const focus: P = values.glyph === 2 ? [0.27, 0.25] : values.glyph === 1 ? [0.52, 0.31] : [0.44, 0.6]
    em *= values.zoom
    x = s.w / 2 - focus[0] * em + pan[0] * em / values.zoom
    y = s.h / 2 + focus[1] * em + pan[1] * em / values.zoom
  }
  const at: P = probe ?? [0.34 + 0.32 * Math.sin(clock * 0.45), 0.36 + 0.3 * Math.sin(clock * 0.31 + 1)]
  const hits = values.view === 4 ? crossings(curves, at).sort((a, b) => a.x - b.x) : []
  const turns = hits.reduce((n, h) => n + h.turn, 0)

  // 벽: 멀리서 다가갔다 물러난다
  const swing = 0.5 - 0.5 * Math.cos(clock * 0.35)
  const wide = Math.max(1, (s.h / s.w) * 1.35)
  const near = 1.55 * wide * Math.pow(0.09, swing * swing)
  const cam = [-0.46 * swing - pan[0] * near, 0.17 * swing + pan[1] * near, near, 0.42 * Math.sin(clock * 0.23) * (1 - swing * 0.6)]

  const u = new Float32Array(24 + 4 * 3 + 32 + 4)
  const range = values.view === 0 ? SPREAD / (WIDE / 2) : RANGE
  u.set([s.w, s.h, s.dpr, values.view, values.glyph, size, range, clock])
  u.set([values.kind, values.edge, values.view === 1 ? Math.round(values.cell * s.dpr) : 0, values.field], 8)
  u.set([values.outline, values.glow, values.shadow, values.weight, x, y, em, 0], 12)
  u.set([...at, Math.min(8, hits.length), turns !== 0 ? 1 : 0, ...cam], 20)
  GLYPHS.forEach((g, i) => u.set([starts[i]!, g.length], 28 + i * 4))
  hits.slice(0, 8).forEach((h, i) => u.set([h.x, h.turn], 40 + i * 4))

  if (values.view === 0) s.info(0, values.kind === 0 ? `${poster!.w} × ${poster!.h} 그림` : `${poster!.w} × ${poster!.h} 거리장 하나`)
  else if (values.view === 3) {
    const off = curves.filter((e) => Math.hypot(e.a[0] - 2 * e.b[0] + e.c[0], e.a[1] - 2 * e.b[1] + e.c[1]) > 0.01).length
    s.info(0, `곧은 선 ${curves.length - off}개 · 곡선 ${off}개`)
    s.info(1, '파랑: 지나는 점 · 주황: 당기는 점', DIM)
  } else if (values.view === 4) {
    s.info(0, `내려가며 +${hits.filter((h) => h.turn > 0).length} · 올라가며 -${hits.filter((h) => h.turn < 0).length} → ${turns}`)
    s.info(1, turns !== 0 ? '0이 아니다: 안' : '0이다: 밖', turns !== 0 ? [0.45, 0.85, 0.5] : [1, 0.5, 0.45])
  } else {
    s.info(0, values.kind === 3 ? `${NAMES[3]} · 곡선 ${curves.length}개` : `${NAMES[values.kind]} · ${size} × ${size} 텍셀`)
    if (values.view === 1 && values.zoom > 1) s.info(1, `${values.zoom}배 확대`, DIM)
    if (values.view === 2) s.info(1, '글자 하나의 크기: 9픽셀부터 1.45배씩', DIM)
  }
  s.draw(u, group)
}

export function dispose(): void {
  screen?.dispose()
  textures.forEach((t) => t.destroy())
  curveBuffer?.destroy()
  textures = []
  screen = null
  curveBuffer = null
  group = null
}
