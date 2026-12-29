// 텍스처 압축. 가로세로 네 텍셀씩 묶어, 두 색과 그 사이로 나타낸다.
//   codec.ts     BC1, BC4, BC7 만들기와 풀기 (글 끝에 실린다)
//   pictures.ts  압축해 볼 그림들
//   view.wgsl    견주어 보기
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { createFullscreen, type Fullscreen } from '../_shared/fullscreen'
import { decodeBC1, decodeBC4, decodeBC7, encodeBC1, encodeBC4, encodeBC7, from565, palette1, type Block, type Color } from './codec'
import codecCode from './codec.ts?raw'
import notesHtml from './notes.md'
import { pictures, SIDE } from './pictures'
import shaderCode from './view.wgsl?raw'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{code}}', () => escapeHtml(codecCode.trim()))

const values = {
  view: 0, // 0 그림, 1 블록 하나, 2 색의 공간, 3 용량
  image: 0, // 0 풍경, 1 물들임, 2 법선, 3 스티커
  format: 1, // 0 원본, 1 BC1, 2 BC3, 3 BC5, 4 BC7
  how: 2,
  block: 1058,
  zoom: 1,
  grid: 0,
  error: 0,
  gpu: 0,
}

export const params: readonly ParamDef[] = [
  { key: 'view', label: '보기 (0 그림 · 1 블록 하나 · 2 색의 공간 · 3 용량)', min: 0, max: 3, step: 1, value: values.view },
  { key: 'image', label: '그림 (0 풍경 · 1 물들임 · 2 법선 맵 · 3 스티커)', min: 0, max: 3, step: 1, value: values.image },
  { key: 'format', label: '형식 (0 원본 · 1 BC1 · 2 BC3 · 3 BC5 · 4 BC7)', min: 0, max: 4, step: 1, value: values.format },
  { key: 'how', label: '끝점 고르기 (0 채널마다 최소와 최대 · 1 늘어선 방향 · 2 다듬기까지)', min: 0, max: 2, step: 1, value: values.how },
  { key: 'block', label: '블록의 번호', min: 0, max: 4095, step: 1, value: values.block },
  { key: 'zoom', label: '확대', min: 1, max: 8, step: 1, value: values.zoom },
  { key: 'grid', label: '블록의 경계', min: 0, max: 1, step: 1, value: values.grid },
  { key: 'error', label: '다른 만큼 (여덟 배)', min: 0, max: 1, step: 1, value: values.error },
  { key: 'gpu', label: '푸는 이 (0 이 장의 코드 · 1 GPU)', min: 0, max: 1, step: 1, value: values.gpu },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 여덟 배 작다
  grid: { zoom: 4, grid: 1 }, // 네 텍셀씩
  block: { view: 1, block: 3429 }, // 블록 하나
  line: { view: 2, block: 3429 }, // 색의 공간에서는 선분
  choose: { view: 2, how: 0 }, // 끝점 고르기
  refine: { zoom: 2, error: 1 }, // 다듬기
  fail: { view: 1, block: 3160 }, // 색이 셋이면
  fade: { image: 1, error: 1 }, // 매끄러운 물들임
  alpha: { image: 3, format: 1 }, // 투명
  normal: { image: 2, format: 1 }, // 법선 맵
  better: { image: 1, format: 4, error: 1 }, // 더 좋은 형식
  sizes: { view: 3 }, // 용량
  free: { gpu: 1 },
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

const DIM = [0.62, 0.66, 0.76] as const
const WARN = [1, 0.55, 0.45] as const
const GOLD = [1, 0.82, 0.4] as const
const NAMES = ['원본', 'BC1', 'BC3', 'BC5', 'BC7']
const BITS = [32, 4, 8, 8, 8]
const GPU_FORMATS: GPUTextureFormat[] = ['rgba8unorm', 'bc1-rgba-unorm', 'bc3-rgba-unorm', 'bc5-rg-unorm', 'bc7-rgba-unorm']
const MAX = 320

let device: GPUDevice | null = null
let screen: Fullscreen | null = null
let shapeBuffer: GPUBuffer | null = null
let images: Uint8Array[] = []
let originals: GPUTexture[] = []
let packed: { key: string; texture: GPUTexture; group: GPUBindGroup; quality: number; error: number; done: number; bytes: Uint8Array; out: Uint8Array } | null = null
let split = 0.5
let pan: [number, number] = [0, 0]
let shapes: number[] = []
let clock = 0
let last = 0
let spin = 0.7

export function init(canvas: HTMLCanvasElement, gpuDevice: GPUDevice, gpu: GpuContext): void {
  device = gpuDevice
  screen = createFullscreen(canvas, device, gpu, shaderCode, 16)
  shapeBuffer = device.createBuffer({ size: MAX * 32, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST })
  images = pictures()
  originals = images.map((p) => upload(p))
  packed = null
  split = 0.5
  pan = [0, 0]
  clock = last = 0
  spin = 0.7
}
function upload(data: Uint8Array): GPUTexture {
  const t = device!.createTexture({ size: [SIDE, SIDE], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST })
  write(t, data, SIDE * 4)
  return t
}
const write = (texture: GPUTexture, data: Uint8Array, bytesPerRow: number) => device!.queue.writeTexture({ texture }, data as Uint8Array<ArrayBuffer>, { bytesPerRow }, [SIDE, SIDE])

const readBlock = (p: Uint8Array, n: number): Block => {
  const [bx, by] = [(n % (SIDE / 4)) * 4, Math.floor(n / (SIDE / 4)) * 4]
  return Array.from({ length: 16 }, (_, i) => {
    const o = ((by + (i >> 2)) * SIDE + bx + (i & 3)) * 4
    return [p[o]!, p[o + 1]!, p[o + 2]!, p[o + 3]!]
  })
}
export function encode(t: Block, format: number, how: number): Uint8Array {
  if (format === 1) return encodeBC1(t, how, true)
  if (format === 4) return encodeBC7(t)
  const out = new Uint8Array(16)
  if (format === 2) {
    out.set(encodeBC4(t.map((c) => c[3]!)))
    out.set(encodeBC1(t, how), 8)
  } else {
    out.set(encodeBC4(t.map((c) => c[0]!)))
    out.set(encodeBC4(t.map((c) => c[1]!)), 8)
  }
  return out
}
export function decode(b: Uint8Array, format: number): Block {
  if (format === 1) return decodeBC1(b)
  if (format === 4) return decodeBC7(b)
  const first = decodeBC4(b)
  if (format === 2) return decodeBC1(b.subarray(8), true).map((c, i) => [c[0]!, c[1]!, c[2]!, first[i]!])
  const second = decodeBC4(b.subarray(8))
  return first.map((r, i) => [r, second[i]!, 0, 255])
}

/** 그림 하나를 압축하고, 풀어서 원본과 견준다. 화면이 멈추지 않게 프레임마다 조금씩 한다. */
function pack(): void {
  const key = [values.image, values.format, values.how, values.gpu].join()
  if (!screen || !device) return
  const from = images[values.image]!
  const size = BITS[values.format]! * 2
  const real = values.gpu === 1 && values.format > 0 && device.features.has('texture-compression-bc')
  if (packed?.key !== key) {
    packed?.texture.destroy()
    const format = real ? GPU_FORMATS[values.format]! : 'rgba8unorm'
    const texture = device.createTexture({ size: [SIDE, SIDE], format, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST })
    packed = {
      key, texture, quality: 0, error: 0,
      done: values.format === 0 ? COUNT : 0,
      bytes: new Uint8Array(COUNT * size),
      out: values.format === 0 ? new Uint8Array(from) : from.map((v, i) => ((i & 3) === 3 ? v : v * 0.3)),
      group: screen.bindGroup([
        { binding: 1, resource: originals[values.image]!.createView() },
        { binding: 2, resource: texture.createView() },
        { binding: 3, resource: { buffer: shapeBuffer! } },
      ]),
    }
    if (values.format === 0) write(texture, packed.out, SIDE * 4)
  }
  if (packed.done === COUNT) return
  const p = packed
  const until = performance.now() + 12
  while (p.done < COUNT && performance.now() < until) {
    const n = p.done++
    const t = readBlock(from, n)
    const b = encode(t, values.format, values.how)
    p.bytes.set(b, n * size)
    const [bx, by] = [(n % (SIDE / 4)) * 4, Math.floor(n / (SIDE / 4)) * 4]
    decode(b, values.format).forEach((c, i) => {
      p.out.set(c.map(Math.round), ((by + (i >> 2)) * SIDE + bx + (i & 3)) * 4)
      const s = t[i]!
      if (values.image === 2) {
        // 법선은 어긋난 각으로 잰다
        const n1 = [0, 1, 2].map((k) => s[k]! / 127.5 - 1)
        const n2 = [0, 1, 2].map((k) => c[k]! / 127.5 - 1)
        if (values.format === 3) n2[2] = Math.sqrt(Math.max(0, 1 - n2[0]! ** 2 - n2[1]! ** 2))
        const l = Math.hypot(...n1) * Math.hypot(...n2)
        p.error += (Math.acos(Math.min(1, (n1[0]! * n2[0]! + n1[1]! * n2[1]! + n1[2]! * n2[2]!) / l)) * 180) / Math.PI
      } else for (let k = 0; k < 3; k++) p.error += (over(s, k) - over(c, k)) ** 2 / 3
    })
  }
  const error = p.error / (p.done * 16)
  p.quality = values.image === 2 ? error : 10 * Math.log10((255 * 255) / Math.max(error, 1e-6))
  if (real) write(p.texture, p.bytes, (SIDE / 4) * size)
  else write(p.texture, p.out, SIDE * 4)
}
const COUNT = (SIDE / 4) ** 2
/** 투명한 그림은 회색 바탕에 얹어 견준다. */
const over = (c: Color, k: number) => (c[k]! * c[3]! + 50 * (255 - c[3]!)) / 255

type Tone = readonly number[]
const unit = (c: Tone): Tone => [c[0]! / 255, c[1]! / 255, c[2]! / 255]
const rect = (x: number, y: number, w: number, h: number, c: Tone) => shapes.push(x, y, x + w, y + h, c[0]!, c[1]!, c[2]!, 0)
const line = (x: number, y: number, x1: number, y1: number, w: number, c: Tone) => shapes.push(x, y, x1, y1, c[0]!, c[1]!, c[2]!, w)
const disc = (x: number, y: number, r: number, c: Tone) => shapes.push(x, y, 0, 0, c[0]!, c[1]!, c[2]!, -r)

/** 블록 하나: 원본, 두 색과 네 색, 번호, 푼 결과, 그리고 64비트. */
function drawBlock(s: Fullscreen): void {
  const t = readBlock(images[values.image]!, values.block)
  const b = encodeBC1(t, values.how)
  const v = new DataView(b.buffer)
  const [c0, c1, bits] = [v.getUint16(0, true), v.getUint16(2, true), v.getUint32(4, true)]
  const palette = palette1(c0, c1)
  const u = s.dpr
  const top = Math.max(s.h * 0.17, 74 * u)
  const cell = Math.min(s.w / 10.4, (s.h - top) / 7.6)
  const x0 = (s.w - cell * 9.4) / 2
  const put = (x: number, colors: Block, numbers: boolean) =>
    colors.forEach((c, i) => {
      const [px, py] = [x + (i & 3) * cell, top + (i >> 2) * cell]
      rect(px, py, cell - u, cell - u, unit(c))
      if (numbers) s.label(px + cell / 2, py + cell / 2, String((bits >>> (i * 2)) & 3), dot3(c) > 140 ? [0.05, 0.06, 0.1] : [1, 1, 1])
    })
  put(x0, t, false)
  put(x0 + cell * 5.4, decodeBC1(b), true)
  s.label(x0 + cell * 2, top - 14 * u, '원본 48바이트', DIM)
  s.label(x0 + cell * 7.4, top - 14 * u, '푼 것 8바이트', GOLD)
  // 네 색
  const y = top + cell * 4.75
  const order = c0 > c1 ? [0, 2, 3, 1] : [0, 1, 2]
  const w = (cell * 9.4) / order.length
  order.forEach((k, i) => {
    rect(x0 + i * w, y, w - 2 * u, cell * 0.85, unit(palette[k]!))
    s.label(x0 + (i + 0.5) * w, y + cell * 0.42, `${k}${k < 2 ? ' · 적어 둔 색' : ''}`, dot3(palette[k]!) > 140 ? [0.05, 0.06, 0.1] : [1, 1, 1])
  })
  // 64비트
  const z = y + cell * 1.25
  const e = (cell * 9.4) / 64
  for (let i = 0; i < 64; i++) {
    const word = i < 16 ? (c0 >> (15 - i)) & 1 : i < 32 ? (c1 >> (31 - i)) & 1 : (bits >>> (i - 32)) & 1
    const tone = i < 32 ? unit(i < 16 ? from565(c0) : from565(c1)).map((q) => 0.25 + q * 0.75) : [0.5, 0.56, 0.7]
    rect(x0 + i * e, z + (word ? 0 : cell * 0.2), e - u, word ? cell * 0.45 : cell * 0.25, tone.map((q) => q * (word ? 1 : 0.55)))
  }
  s.label(x0 + e * 8, z + cell * 0.7, '색 16비트', DIM)
  s.label(x0 + e * 24, z + cell * 0.7, '색 16비트', DIM)
  s.label(x0 + e * 48, z + cell * 0.7, '번호 2비트 × 16', DIM)
}
const dot3 = (c: Color) => c[0]! * 0.3 + c[1]! * 0.6 + c[2]! * 0.1

/** 빨강, 초록, 파랑을 세 축으로 놓고 블록의 색 16개와 선분을 본다. */
function drawSpace(s: Fullscreen): void {
  const t = readBlock(images[values.image]!, values.block)
  const b = encodeBC1(t, values.how)
  const v = new DataView(b.buffer)
  const palette = palette1(v.getUint16(0, true), v.getUint16(2, true))
  const lo = [0, 1, 2].map((k) => Math.min(...t.map((c) => c[k]!), palette[0]![k]!, palette[1]![k]!))
  const hi = [0, 1, 2].map((k) => Math.max(...t.map((c) => c[k]!), palette[0]![k]!, palette[1]![k]!))
  const span = Math.max(24, ...hi.map((h, k) => h - lo[k]!)) * 1.15
  const mid = lo.map((l, k) => (l + hi[k]!) / 2)
  const R = Math.min(s.w * 0.55, s.h * 0.56)
  const [cs, sn] = [Math.cos(spin), Math.sin(spin)]
  const P = (c: Tone): [number, number] => {
    const [r, g, b2] = [0, 1, 2].map((k) => (c[k]! - mid[k]!) / span)
    const [x, z] = [r! * cs + b2! * sn, -r! * sn + b2! * cs]
    return [s.w / 2 + x * R, s.h * 0.56 - (g! * 0.94 - z * 0.34) * R]
  }
  const corner = (r: number, g: number, b2: number) => [mid[0]! + (r - 0.5) * span, mid[1]! + (g - 0.5) * span, mid[2]! + (b2 - 0.5) * span]
  const u = s.dpr
  for (const [i, j] of [[0, 0], [0, 1], [1, 0], [1, 1]])
    for (const k of [0, 1, 2]) {
      const e = (w: number) => corner(...([[w, i, j], [i, w, j], [i, j, w]][k] as [number, number, number]))
      const strong = i === 0 && j === 0
      line(...P(e(0)), ...P(e(1)), strong ? 2.5 * u : u, strong ? [[1, 0.35, 0.35], [0.35, 0.85, 0.4], [0.4, 0.6, 1]][k]! : [0.2, 0.23, 0.32])
    }
  ;(['빨강', '초록', '파랑'] as const).forEach((name, k) => {
    const q = P(corner(...([[1.08, 0, 0], [0, 1.08, 0], [0, 0, 1.08]][k] as [number, number, number])))
    s.label(q[0], q[1], name, [[1, 0.45, 0.45], [0.45, 0.9, 0.5], [0.5, 0.68, 1]][k] as [number, number, number])
  })
  const wanted = decodeBC1(b)
  t.forEach((c, i) => line(...P(c), ...P(wanted[i]!), 1.2 * u, [0.55, 0.58, 0.68]))
  line(...P(palette[0]!), ...P(palette[1]!), 3 * u, [0.95, 0.95, 0.95])
  for (const c of t) {
    disc(...P(c), 7 * u, [0.02, 0.02, 0.03])
    disc(...P(c), 5.5 * u, unit(c))
  }
  palette.slice(0, v.getUint16(0, true) > v.getUint16(2, true) ? 4 : 3).forEach((c, k) => {
    disc(...P(c), (k < 2 ? 13 : 10) * u, [1, 1, 1])
    disc(...P(c), (k < 2 ? 10.5 : 8) * u, unit(c))
  })
  const e = t.reduce((sum, c, i) => sum + [0, 1, 2].reduce((q, k) => q + (c[k]! - wanted[i]![k]!) ** 2, 0), 0) / 48
  s.info(0, `끝점: ${['채널마다 최소와 최대', '늘어선 방향의 양 끝', '최소 제곱으로 다듬음'][values.how]}`)
  s.info(1, `평균 오차 ${Math.sqrt(e).toFixed(1)}`, Math.sqrt(e) > 12 ? WARN : DIM)
}

/** 4096 x 4096 텍스처 한 장의 용량. */
function drawSizes(s: Fullscreen): void {
  const rows: [string, number, Tone][] = [
    ['그냥 32비트', 32, [0.36, 0.39, 0.5]],
    ['BC7 · ASTC 4×4', 8, [0.4, 0.65, 1]],
    ['BC1 · ETC2', 4, [0.35, 0.8, 0.7]],
    ['ASTC 6×6', 3.56, [0.45, 0.85, 0.45]],
    ['ASTC 8×8', 2, [1, 0.8, 0.35]],
    ['ASTC 12×12', 0.89, [1, 0.55, 0.4]],
  ]
  const top = s.h * 0.22
  const h = (s.h * 0.7) / rows.length
  const x = s.w * (s.w < s.h * 1.2 ? 0.34 : 0.26)
  rows.forEach(([name, bits, c], i) => {
    const mb = (4096 * 4096 * bits * 4) / 3 / 8 / 2 ** 20
    const w = ((s.w * 0.88 - x) * bits) / 32
    rect(x, top + i * h, w, h * 0.62, c)
    s.label(x - 10 * s.dpr, top + (i + 0.31) * h, name, [0.9, 0.91, 0.94], 'r')
    const text = `${mb < 10 ? mb.toFixed(1) : Math.round(mb)}MB`
    if (bits === 32) s.label(x + w - 10 * s.dpr, top + (i + 0.31) * h, text, [0.98, 0.98, 1], 'r')
    else s.label(x + w + 10 * s.dpr, top + (i + 0.31) * h, text, GOLD, 'l')
  })
  s.info(0, '가로세로 4096 텍스처 한 장 (밉맵까지)')
}

export function frame(time: number): void {
  if (!screen || !device || !shapeBuffer) return
  const s = screen
  const dt = Math.max(0, Math.min(time - last, 0.05))
  last = time
  clock += dt
  pack()
  if (!packed) return
  shapes = []
  const top = 52 * s.dpr
  const base = Math.min(s.w * 0.96, s.h - top * 1.2) / SIDE
  const scale = Math.max(1, Math.round(base * values.zoom)) >= 2 ? Math.round(base * values.zoom) : base * values.zoom
  let line0 = s.w / 2
  if (values.view === 0) {
    // 나눔선 가까이를 끌면 선이, 아니면 그림이 움직인다. 확대하지 않았을 때는 언제나 선이다.
    if (s.pointer.down) {
      if (values.zoom === 1 || Math.abs(s.pointer.x - split * s.w) < 40 * s.dpr) split = Math.max(0, Math.min(1, s.pointer.x / s.w))
      else pan = [pan[0] + s.pointer.dx / scale, pan[1] + s.pointer.dy / scale]
    }
    line0 = split * s.w
  } else if (values.view === 2) spin += dt * 0.25 + s.pointer.dx * 0.006
  // 확대했을 때 볼 만한 곳
  const focus = values.zoom === 1 ? [128, 128] : values.image === 0 ? [88, 172] : [96, 100]
  const x = s.w / 2 - (focus[0]! - pan[0]) * scale
  const y = (values.zoom === 1 ? top + (s.h - top) / 2 : s.h / 2) - (focus[1]! - pan[1]) * scale

  if (values.view === 1) {
    drawBlock(s)
    s.info(0, `BC1 · 블록 ${values.block}번`)
  } else if (values.view === 2) drawSpace(s)
  else if (values.view === 3) drawSizes(s)
  else {
    const rate = 32 / BITS[values.format]!
    s.info(0, values.format === 0 ? '원본' : `왼쪽 원본 · 오른쪽 ${NAMES[values.format]} (${rate}분의 1)`)
    if (values.format > 0) {
      const hard = values.gpu === 1 ? (device.features.has('texture-compression-bc') ? ' · GPU가 직접 푼다' : ' · 이 기기의 GPU는 BC를 모른다') : ''
      s.info(1, (values.image === 2 ? `법선이 평균 ${packed.quality.toFixed(1)}도 어긋남` : `PSNR ${packed.quality.toFixed(1)}dB`) + hard, DIM)
    }
  }
  device.queue.writeBuffer(shapeBuffer, 0, new Float32Array(shapes.length > 0 ? shapes.slice(0, MAX * 8) : [0, 0, 0, 0, 0, 0, 0, 0]))
  s.draw(new Float32Array([s.w, s.h, s.dpr, values.view, Math.round(x), Math.round(y), scale, line0, values.image, values.format, shapes.length / 8, values.error, values.grid, clock, 0, 0]), packed.group)
}

export function dispose(): void {
  screen?.dispose()
  packed?.texture.destroy()
  originals.forEach((t) => t.destroy())
  shapeBuffer?.destroy()
  screen = null
  packed = null
  device = null
}
