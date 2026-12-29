// 레벨셋: 표면을 점이 아니라 높이 판으로 들고 다니며 깎는다.
//   field.ts  높이 판과 그것을 움직이는 셈 (글 끝에 실린다)
//   index.ts  장면과 그림
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import { diverge, escapeHtml, fade, fit, frameBox, info, mix, rect, under, type Box } from '../_shared/figure'
import { advance, carry, central, contour, hollow, make, redistance, solidPart, steepness, type Field, type Speed } from './field'
import code from './field.ts?raw'
import notesHtml from './notes.md'

export const notes = notesHtml.replace('{{code}}', () => escapeHtml(code.trim()))

const values = { scene: 0, view: 0, cells: 96, upwind: 1, stride: 0.5, fix: 1, side: 1, gap: 0.3, band: 0, slow: 1, again: 0 }

export const params: readonly ParamDef[] = [
  { key: 'scene', label: '장면 (0 식각 · 1 점으로 들고 있기 · 2 두 구멍 · 3 물결 · 4 돌리기)', min: 0, max: 4, step: 1, value: values.scene },
  { key: 'view', label: '보기 (0 재료 · 1 높이 · 2 기울기)', min: 0, max: 2, step: 1, value: values.view },
  { key: 'cells', label: '가로 칸 수', min: 24, max: 160, step: 8, value: values.cells },
  { key: 'upwind', label: '차이 (0 양쪽 고르게 · 1 소식이 오는 쪽)', min: 0, max: 1, step: 1, value: values.upwind },
  { key: 'stride', label: '한 걸음에 가는 거리 (칸)', min: 0.1, max: 2, step: 0.1, value: values.stride },
  { key: 'fix', label: '거리로 되돌리기', min: 0, max: 1, step: 1, value: values.fix },
  { key: 'side', label: '옆으로 깎이는 빠르기 (아래쪽이 1)', min: 0, max: 1, step: 0.05, value: values.side },
  { key: 'gap', label: '마스크 구멍의 너비', min: 0.05, max: 0.45, step: 0.05, value: values.gap },
  { key: 'band', label: '표면 근처만 (칸, 0은 전부)', min: 0, max: 12, step: 1, value: values.band },
  { key: 'slow', label: '시간의 빠르기 (배)', min: 0, max: 2, step: 0.1, value: values.slow },
  { key: 'again', label: '다시 (바꿀 때마다)', min: 0, max: 1, step: 1, value: values.again },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 깎아 보기
  points: { scene: 1 }, // 점으로 들고 있으면
  height: { scene: 2, view: 1, slow: 0 }, // 높이로 적기
  merge: { scene: 2, view: 1 }, // 저절로 합쳐진다
  move: { scene: 3, view: 1 }, // 높이를 내린다
  upwind: { scene: 2, view: 1, upwind: 0, stride: 0.9, fix: 0 }, // 소식이 오는 쪽
  stride: { scene: 2, view: 1, stride: 1.5, fix: 0, cells: 160 }, // 한 걸음의 한도
  fix: { scene: 0, view: 2, fix: 0 }, // 거리로 되돌리기
  speed: { side: 0 }, // 빠르기가 모양을 정한다
  lose: { scene: 4 }, // 닳는 모서리
  band: { view: 1, band: 4 }, // 표면 근처만
  free: {},
}

let dirty = true
export function setParam(key: string, value: number): void {
  if (!(key in values)) return
  const k = key as keyof typeof values
  if (values[k] !== value && k !== 'view' && k !== 'slow') dirty = true
  values[k] = value
}

const W = 2
const H = 1.25
const TOP = 0.2 // 마스크의 윗면
const MASK = 0.34 // 마스크의 밑면
const HOLES = [0.62, 1.38]
const circle = (cx: number, cy: number, r: number) => (x: number, y: number) => Math.hypot(x - cx, y - cy) - r
const twoHoles = (x: number, y: number) => Math.min(circle(0.65, 0.62, 0.15)(x, y), circle(1.35, 0.62, 0.15)(x, y))
const wave = (x: number, y: number) => (y - 0.4 - 0.13 * Math.cos(x * Math.PI * 3)) / 1.25
const slotted = (x: number, y: number) => Math.max(circle(1, 0.36, 0.24)(x, y), -Math.max(Math.abs(x - 1) - 0.06, 0.32 - y))
const inMask = (x: number, y: number) => y > TOP - 0.01 && y < MASK && HOLES.every((c) => Math.abs(x - c) > values.gap / 2)
/** 마스크 속으로 얼마나 깊은가. 깎이지 않는 재료는 높이를 따로 적어 두고, 둘 가운데 큰 쪽을 남긴다. */
const mask = (x: number, y: number) => {
  const wall = Math.min(...HOLES.map((c) => Math.abs(x - c) - values.gap / 2))
  return Math.min(wall, y - TOP, MASK - y)
}
const trench = (x: number, y: number) => {
  // 마스크 위쪽과 두 구멍 속이 비어 있다
  const box = (c: number) => Math.max(Math.abs(x - c) - values.gap / 2, y - MASK)
  return Math.min(y - TOP, ...HOLES.map(box))
}

let d: Draw | null = null
let f: Field | null = null
let ropes: [number, number][][] = [] // 점으로 들고 있는 표면
let age = 0
let left = 0
let last = 0
let start = 0 // 처음 넓이
let touched = 0
let bent = 0
let turnedBy = 0

function build(): void {
  const n = values.cells
  const h = W / (n - 1)
  const scene = values.scene
  f = make(n, Math.round(H / h) + 1, h, scene === 0 ? trench : scene === 3 ? wave : scene === 4 ? slotted : twoHoles)
  if (scene === 0) redistance(f, 40)
  ropes = []
  if (scene === 1) {
    for (const cx of [0.65, 1.35]) ropes.push(Array.from({ length: 90 }, (_, i) => [cx + 0.15 * Math.cos((i / 90) * 2 * Math.PI), 0.62 + 0.15 * Math.sin((i / 90) * 2 * Math.PI)]))
  }
  if (scene === 3 || scene === 1) ropes.push(Array.from({ length: 200 }, (_, i) => [(i / 199) * W, (scene === 3 ? 0.4 : 0.14) + (scene === 3 ? 0.13 : 0.07) * Math.cos((i / 199) * W * Math.PI * (scene === 3 ? 3 : 4))]))
  age = left = turnedBy = 0
  start = hollow(f)
  touched = f.phi.length
  dirty = false
}

// 마스크는 깎이지 않는다. 곧게 내리꽂히는 몫은 마스크의 구멍 아래에만 닿는다.
const etch: Speed = (x, y) => (inMask(x, y) ? [0, 0] : [values.side, HOLES.some((c) => Math.abs(x - c) < values.gap / 2) ? 1 - values.side : 0])

function step(h: number): number {
  const field = f!
  const scene = values.scene
  const band = values.band > 0 && scene !== 4 ? values.band * h : Infinity
  const dt = scene === 4 ? Math.min(values.stride, 0.5) * h : values.stride * h
  if (scene === 4) {
    carry(field, dt, (x, y) => [-(y - H / 2), x - W / 2])
    turnedBy += dt
  } else if (scene !== 1) touched = advance(field, dt, scene === 0 ? etch : () => [1, 0], values.upwind === 1, band)
  if (scene === 0) for (let k = 0; k < field.phi.length; k++) field.phi[k] = Math.max(field.phi[k]!, mask((k % field.nx) * h, Math.floor(k / field.nx) * h))
  if (values.fix === 1 || band < Infinity) redistance(field, scene === 4 ? 1 : 2, band)
  for (const rope of ropes) {
    // 점마다 이웃 둘로 법선을 어림하고 그쪽으로 옮긴다
    const closed = rope.length === 90
    const old = rope.map((p) => [...p] as [number, number])
    old.forEach((_, i) => {
      const n = old.length
      const a = old[closed ? (i + n - 1) % n : Math.max(0, i - 1)]!
      const b = old[closed ? (i + 1) % n : Math.min(n - 1, i + 1)]!
      const [tx, ty] = [b[0] - a[0], b[1] - a[1]]
      const l = Math.hypot(tx, ty) || 1
      const s = closed ? 1 : -1
      rope[i]![0] += ((s * ty) / l) * dt
      rope[i]![1] -= ((s * tx) / l) * dt
    })
  }
  return dt
}

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  d = createDraw(canvas, device, gpu)
  last = 0
  dirty = true
}

const SILICON: Color = [0.36, 0.42, 0.56]
const LAYER: Color = [0.86, 0.62, 0.3]
const EMPTY: Color = [0.07, 0.08, 0.12]

export function frame(time: number): void {
  if (!d) return
  if (dirty || !f) build()
  const field = f!
  const { nx, ny, h, phi } = field
  const scene = values.scene
  d.begin()
  const lines = 2
  const top = under(d, lines) + 4 * d.dpr
  const box: Box = fit({ x: 8 * d.dpr, y: top, w: d.w - 16 * d.dpr, h: d.h - top - 10 * d.dpr }, W / H)
  const k = box.w / W
  const X = (x: number) => box.x + x * k
  const Y = (y: number) => box.y + y * k

  // 손가락으로 파기: 원 하나의 거리와 견줘 작은 쪽을 남긴다
  const [px, py] = [(d.pointer.x - box.x) / k, (d.pointer.y - box.y) / k]
  const digging = d.pointer.down && scene !== 1
  if (digging) {
    const hole = circle(px, py, 0.07)
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) phi[j * nx + i] = Math.min(phi[j * nx + i]!, Math.max(hole(i * h, j * h), inMask(i * h, j * h) && scene === 0 ? 0.001 : -9))
  }

  const dt = Math.max(0, Math.min(time - last, 0.05))
  last = time
  const pace = [0.13, 0.09, 0.09, 0.11, 0.9][scene]!
  const until = [0.62, 0.34, 0.42, 0.45, 2 * Math.PI][scene]!
  if (age < until) {
    left += dt * pace * values.slow
    const size = (scene === 4 ? Math.min(values.stride, 0.5) : values.stride) * h
    for (let n = 0; left >= size && n < 12; n++) {
      step(h)
      left -= size
      age += size
    }
    left = Math.min(left, size)
  } else {
    left += dt
    if (left > 3.5 && values.slow > 0) build()
  }

  // 바탕
  rect(d, box, EMPTY)
  const view = scene === 1 ? 0 : values.view
  const cell = (i: number, j: number) => [X(i * h), Y(j * h), X((i + 1) * h), Y((j + 1) * h)] as const
  if (view === 0) {
    if (scene !== 1)
      for (let j = 0; j < ny - 1; j++)
        for (let i = 0; i < nx - 1; i++) {
          const part = solidPart(field, i, j)
          if (part.length < 3) continue
          const y = (j + 0.5) * h
          const mask = scene === 0 && inMask((i + 0.5) * h, y)
          d.fill(part.flatMap(([a, b]) => [X(a * h), Y(b * h)]), mask ? LAYER : scene === 0 ? mix(SILICON, [0.2, 0.24, 0.36], y / H) : SILICON)
        }
  } else {
    const tone = (i: number, j: number): Color => {
      const v = phi[j * nx + i]!
      if (!Number.isFinite(v)) return [1, 0, 1]
      if (view === 1) return values.band > 0 && Math.abs(v) >= values.band * h * 0.999 ? [0.09, 0.1, 0.14] : diverge(v * 2.2)
      const g = values.upwind ? steepness(field, i, j, 1) : central(field, i, j)
      return g > 1 ? mix([0.13, 0.15, 0.2], [1, 0.75, 0.3], Math.min(1, (g - 1) * 1.2)) : mix([0.13, 0.15, 0.2], [0.35, 0.6, 1], Math.min(1, (1 - g) * 1.6))
    }
    let row = Array.from({ length: nx }, (_, i) => tone(i, 0))
    for (let j = 0; j < ny - 1; j++) {
      const below = Array.from({ length: nx }, (_, i) => tone(i, j + 1))
      for (let i = 0; i < nx - 1; i++) {
        const [x0, y0, x1, y1] = cell(i, j)
        d.tri(x0, y0, x1, y0, x1, y1, row[i]!, row[i + 1]!, below[i + 1]!)
        d.tri(x0, y0, x1, y1, x0, y1, row[i]!, below[i + 1]!, below[i]!)
      }
      row = below
    }
    if (scene === 0) for (const [a, b] of [[0, HOLES[0]! - values.gap / 2], [HOLES[0]! + values.gap / 2, HOLES[1]! - values.gap / 2], [HOLES[1]! + values.gap / 2, W]] as const) frameBox(d, { x: X(a), y: Y(TOP), w: (b - a) * k, h: (MASK - TOP) * k }, fade(LAYER, 0.8), 1.5)
  }
  const draw = d
  const trace = (level: number, color: Color, width: number) =>
    contour(field, level, (x0, y0, x1, y1) => draw.line(X(x0 * h), Y(y0 * h), X(x1 * h), Y(y1 * h), color, width))
  if (view > 0) for (let l = -0.4; l <= 0.65; l += 0.1) if (Math.abs(l) > 0.01 && (values.band === 0 || Math.abs(l) < values.band * h)) trace(l, [1, 1, 1, 0.22], 1)
  if (scene !== 1) trace(0, view === 0 ? [0.95, 0.97, 1] : COLORS.yellow, view === 0 ? 2 : 3)

  for (const rope of ropes) {
    const list = rope.flatMap(([x, y]) => [X(x), Y(y)])
    draw.polyline(list, scene === 3 ? fade(COLORS.red, 0.85) : COLORS.red, scene === 3 ? 1.6 : 2.2, rope.length === 90)
    if (scene === 1) rope.forEach(([x, y], i) => i % 2 === 0 && draw.circle(X(x), Y(y), 2.4, COLORS.text))
  }
  if (scene === 4) draw.ring(X(W / 2), Y(H / 2), (0.265 * k) / draw.dpr, [1, 1, 1, 0.12], 1)
  if (digging) draw.ring(d.pointer.x, d.pointer.y, (0.07 * k) / d.dpr, COLORS.yellow, 1.5)
  frameBox(d, box, COLORS.axis, 1)

  // 판에서 기울기가 1 에서 가장 많이 벗어난 자리 (표면 근처만)
  bent = 0
  if (view === 2) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) if (Math.abs(phi[j * nx + i]!) < 3 * h) bent = Math.max(bent, Math.abs(steepness(field, i, j, 1) - 1))
  const area = hollow(field)
  const name = ['식각: 마스크 아래를 깎는다', '점을 이어 표면을 들고 있기', '커지는 두 구멍', '내려가는 물결 (빨강은 점으로 옮긴 것)', '제자리에서 한 바퀴 돌리기'][scene]!
  info(d, 0, name + (scene === 1 ? '' : ` · ${nx}×${ny}칸`))
  const second =
    scene === 1 ? `점 ${ropes.reduce((s, r) => s + r.length, 0)}개`
    : scene === 4 ? `${Math.min(360, (turnedBy * 180) / Math.PI).toFixed(0)}도 · 빈 곳의 넓이 ${((area / start) * 100).toFixed(0)}%`
    : view === 2 ? `기울기 (파랑 1보다 작다 · 주황 크다) · 표면 근처에서 최대 ${bent.toFixed(2)} 벗어남`
    : values.band > 0 ? `한 걸음에 고친 칸 ${touched.toLocaleString()} / ${phi.length.toLocaleString()}`
    : view === 1 ? '파랑 빈 곳(음수) · 빨강 재료 속(양수) · 노랑 표면'
    : `빈 곳의 넓이 ${area.toFixed(2)} · 끌면 파인다`
  info(d, 1, second)
  d.end()
}

export function dispose(): void {
  d?.dispose()
  d = null
  f = null
}
