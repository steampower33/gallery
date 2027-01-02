// 컬러맵과 스칼라장: 숫자판을 색으로 칠할 때 무엇이 보이고 무엇이 숨는가.
//   colormap.ts  표와 그것을 재는 자 (글 끝에 실린다)
//   index.ts     장면과 그림
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import { chart, escapeHtml, fade, fit, frameBox, info, rect, split as halve, under, type Box } from '../_shared/figure'
import { contour } from '../level-set/field'
import { band, blend, fire, gray, greenless, lightness, oklab, place, rainbow, rank, split, strides, traffic, turns, twins, viridis, wheel, type Ramp, type RGB } from './colormap'
import code from './colormap.ts?raw'
import notesHtml from './notes.md'

export const notes = notesHtml.replace('{{code}}', () => escapeHtml(code.trim()))

const values = { scene: 0, map: 2, kind: 1, mid: 0, wrap: 0, range: 0, bands: 0, lines: 0, pair: 0, eye: 0 }

export const params: readonly ParamDef[] = [
  { key: 'scene', label: '장면 (0 지도 · 1 잔물결 · 2 밝기 · 3 걸음 · 4 위아래 · 5 방향 · 6 범위 · 7 띠 · 8 잇는 순서 · 9 다른 눈)', min: 0, max: 9, step: 1, value: values.scene },
  { key: 'map', label: '표 (0 무지개 · 1 회색 · 2 viridis · 3 달군 쇠)', min: 0, max: 3, step: 1, value: values.map },
  { key: 'kind', label: '위아래 (0 한 줄 표 · 1 가른 표)', min: 0, max: 1, step: 1, value: values.kind },
  { key: 'mid', label: '위아래: 가른 표의 가운데에 놓을 값', min: -0.6, max: 0.6, step: 0.05, value: values.mid },
  { key: 'wrap', label: '방향 (0 한 줄 표 · 1 도는 표)', min: 0, max: 1, step: 1, value: values.wrap },
  { key: 'range', label: '범위 (0 가장 작은 값부터 큰 값까지 · 1 양 끝 2%를 버리고 · 2 몇 배인지로)', min: 0, max: 2, step: 1, value: values.range },
  { key: 'bands', label: '띠의 수 (0이면 끊지 않는다)', min: 0, max: 16, step: 1, value: values.bands },
  { key: 'lines', label: '같은 값을 잇는 줄', min: 0, max: 1, step: 1, value: values.lines },
  { key: 'pair', label: '다른 눈: 가른 표 (0 초록과 빨강 · 1 파랑과 빨강)', min: 0, max: 1, step: 1, value: values.pair },
  { key: 'eye', label: '다른 눈 (0 그대로 · 1 초록을 못 느끼는 눈)', min: 0, max: 1, step: 1, value: values.eye },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: { map: 0 }, // 같은 숫자, 다른 그림
  ripple: { scene: 1, map: 0 }, // 숨는 잔물결
  light: { scene: 2, map: 0 }, // 밝기
  even: { scene: 3, map: 0 }, // 고른 걸음
  sign: { scene: 4 }, // 위아래가 있는 값
  wheel: { scene: 5 }, // 돌아오는 값
  range: { scene: 6 }, // 범위
  bands: { scene: 7, bands: 8, lines: 1 }, // 띠와 줄
  order: { scene: 8 }, // 잇는 순서
  eye: { scene: 9, eye: 1 }, // 다른 눈
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

let d: Draw | null = null
export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  d = createDraw(canvas, device, gpu)
}

type Lines = [string, string]
type Pixels = Uint8ClampedArray<ArrayBuffer>
const MAPS: readonly { name: string; map: Ramp }[] = [
  { name: '무지개', map: rainbow },
  { name: '회색', map: gray },
  { name: 'viridis', map: viridis },
  { name: '달군 쇠', map: fire },
]
const chosen = () => MAPS[values.map]!
const same = (c: RGB) => c

// ── 숫자판 ───────────────────────────────────────────────
const [W, H] = [192, 108]
const SPAN = W / H // 판의 가로 (세로가 1)
const grid = (f: (x: number, y: number) => number, w = W, h = H) => Float32Array.from({ length: w * h }, (_, k) => f((((k % w) + 0.5) / w) * SPAN, (Math.floor(k / w) + 0.5) / h))
const bump = (x: number, y: number, cx: number, cy: number, r: number) => Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (r * r))
const hill = (x: number, y: number) => 0.95 * bump(x, y, 0.5, 0.46, 0.3) + 0.6 * bump(x, y, 1.18, 0.62, 0.22) + 0.3 * bump(x, y, 1.45, 0.2, 0.16) + 0.1 * x
const made = new Map<string, unknown>()
const keep = <T>(key: string, make: () => T): T => {
  if (made.size > 60) made.clear()
  if (!made.has(key)) made.set(key, make())
  return made.get(key) as T
}
/** 0~1 로 맞춘 언덕. */
const hills = () =>
  keep('hills', () => {
    const g = grid(hill)
    const [lo, hi] = [rank(g, 0), rank(g, 1)]
    return g.map((v) => (v - lo) / (hi - lo))
  })

const paint = (t: ArrayLike<number>, map: Ramp, look: (c: RGB) => RGB = same): Pixels => {
  const out = new Uint8ClampedArray(t.length * 4)
  for (let k = 0; k < t.length; k++) {
    const c = look(map(t[k]!))
    out.set([c[0] * 255, c[1] * 255, c[2] * 255, 255], k * 4)
  }
  return out
}
const area = (d: Draw, foot = 8): Box => {
  const top = under(d, 2)
  return { x: 12 * d.dpr, y: top, w: d.w - 24 * d.dpr, h: d.h - top - foot * d.dpr }
}
/** 그림 칸과 그 아래의 색 띠. */
function layout(d: Draw, aspect = SPAN): [Box, Box] {
  const a = area(d)
  const bar = 14 * d.dpr
  const b = fit({ ...a, h: a.h - bar - 8 * d.dpr }, aspect)
  return [b, { x: b.x, y: b.y + b.h + 8 * d.dpr, w: b.w, h: bar }]
}
/** 표를 왼쪽에서 오른쪽으로 펼친 띠. at 에 지금 가리키는 값을 표시한다. */
function strip(d: Draw, b: Box, key: string, map: Ramp, at: number | null = null, look = same, cuts = 0): void {
  d.image(`strip`, keep(`strip ${key} ${cuts}`, () => paint(Float32Array.from({ length: 256 }, (_, i) => band(i / 255, cuts)), map, look)), 256, 1, b)
  frameBox(d, b, COLORS.axis, 1)
  if (at === null) return
  const x = b.x + Math.max(0, Math.min(1, at)) * b.w
  d.line(x, b.y - 4 * d.dpr, x, b.y + b.h + 4 * d.dpr, COLORS.bg, 5)
  d.line(x, b.y - 4 * d.dpr, x, b.y + b.h + 4 * d.dpr, COLORS.text, 2)
}
/** 손가락이 가리키는 칸. 그림 밖이면 -1. */
function probe(d: Draw, b: Box, w = W, h = H): number {
  const [i, j] = [Math.floor(((d.pointer.x - b.x) / b.w) * w), Math.floor(((d.pointer.y - b.y) / b.h) * h)]
  return i < 0 || j < 0 || i >= w || j >= h ? -1 : j * w + i
}
/** 같은 값을 잇는 줄을 그림 위에 긋는다. */
function isolines(d: Draw, b: Box, phi: Float32Array, levels: number[], color: Color, width = 1.2): void {
  const [sx, sy] = [b.w / W, b.h / H]
  for (const level of levels) contour({ nx: W, ny: H, h: 1, phi: phi as unknown as Float64Array }, level, (x0, y0, x1, y1) => d.line(b.x + (x0 + 0.5) * sx, b.y + (y0 + 0.5) * sy, b.x + (x1 + 0.5) * sx, b.y + (y1 + 0.5) * sy, color, width))
}

// ── 0: 같은 숫자, 다른 그림 ──────────────────────────────
function drawMap(d: Draw): Lines {
  const [b, bar] = layout(d)
  const { name, map } = chosen()
  const t = hills()
  d.image('field', keep(`map ${name}`, () => paint(t, map)), W, H, b)
  frameBox(d, b, COLORS.axis, 1)
  const k = probe(d, b)
  strip(d, bar, name, map, k < 0 ? null : t[k]!)
  return [`언덕 셋의 높이를 ${name} 표로 칠했다`, k < 0 ? '아래 띠가 표다: 왼쪽이 낮은 값, 오른쪽이 높은 값 · 그림을 짚으면 값을 읽는다' : `이 자리의 높이 ${t[k]!.toFixed(2)}`]
}

// ── 1: 숨는 잔물결 ───────────────────────────────────────
function drawRipple(d: Draw): Lines {
  const [b, bar] = layout(d)
  const { name, map } = chosen()
  // 왼쪽에서 오른쪽으로 고르게 오르는 비탈에, 아래로 갈수록 약해지는 잔물결을 얹는다
  const t = keep('ripple', () => grid((x, y) => 0.05 + 0.9 * (x / SPAN) + 0.05 * (1 - y) ** 2 * Math.sin((x / SPAN) * W * ((2 * Math.PI) / 8))))
  d.image('field', keep(`ripple ${name}`, () => paint(t, map)), W, H, b)
  frameBox(d, b, COLORS.axis, 1)
  strip(d, bar, name, map)
  return [`고른 비탈에 잔물결을 얹었다 · ${name}`, '물결의 세기는 가로로 어디서나 같다 · 아래로 갈수록 약해질 뿐이다']
}

// ── 2: 밝기 ──────────────────────────────────────────────
function drawLight(d: Draw): Lines {
  const a = area(d)
  const bar = 14 * d.dpr
  const top = { ...a, h: a.h - 2 * bar - 14 * d.dpr }
  const c = chart(d, top, [0, 1], [0, 1], [0.25, 0.5, 0.75])
  const curve = (map: Ramp) => Array.from({ length: 101 }, (_, i) => [i / 100, lightness(map(i / 100))] as const)
  MAPS.forEach((m, i) => i !== values.map && c.curve(curve(m.map), fade(COLORS.dim, 0.45), 1.5))
  const { name, map } = chosen()
  c.curve(curve(map), COLORS.text, 3.5)
  d.label(top.x + 6 * d.dpr, top.y + 11 * d.dpr, '눈에 보이는 밝기', COLORS.dim, 'l')
  const one = { x: a.x, y: top.y + top.h + 6 * d.dpr, w: a.w, h: bar }
  strip(d, one, name, map)
  const two = { ...one, y: one.y + bar + 6 * d.dpr }
  d.image('gray', keep(`light ${name}`, () => paint(Float32Array.from({ length: 256 }, (_, i) => lightness(map(i / 255))), gray)), 256, 1, two)
  frameBox(d, two, COLORS.axis, 1)
  const n = turns(map)
  return [`${name} 표의 밝기 (아래 띠는 색을 빼고 밝기만 남긴 것)`, n ? `밝기가 오르내린다: 꺾이는 곳 ${n}군데 · 밝기만 보면 서로 다른 값이 같아 보인다` : '밝기가 한쪽으로만 간다 · 색을 빼도 차례가 남는다']
}

// ── 3: 고른 걸음 ─────────────────────────────────────────
function drawEven(d: Draw): Lines {
  const a = area(d)
  const bar = 14 * d.dpr
  const top = { ...a, h: a.h - bar - 8 * d.dpr }
  const { name, map } = chosen()
  const N = 32
  const s = strides(map, N)
  rect(d, top, [0.075, 0.085, 0.12])
  const w = top.w / N
  const scale = (top.h - 22 * d.dpr) / 0.14
  s.forEach((v, i) => {
    const c = map((i + 0.5) / N)
    const h = Math.min(top.h, v * scale)
    rect(d, { x: top.x + i * w + w * 0.1, y: top.y + top.h - h, w: w * 0.8, h }, [c[0], c[1], c[2]])
    d.line(top.x + i * w + w * 0.1, top.y + top.h - h, top.x + i * w + w * 0.9, top.y + top.h - h, COLORS.text, 1.5)
  })
  d.line(top.x, top.y + top.h, top.x + top.w, top.y + top.h, COLORS.axis, 1.5)
  d.label(top.x + 6 * d.dpr, top.y + 11 * d.dpr, '한 걸음에 색이 달라 보이는 정도', COLORS.dim, 'l')
  strip(d, { x: a.x, y: top.y + top.h + 8 * d.dpr, w: a.w, h: bar }, name, map, null, same, N)
  const ratio = Math.max(...s) / Math.min(...s)
  return [`${name} 표를 똑같이 서른두 걸음으로 나눴다`, `가장 큰 걸음이 가장 작은 걸음의 ${ratio.toFixed(1)}배${ratio > 2 ? ' · 같은 차이가 자리에 따라 크게도 작게도 보인다' : ' · 같은 차이는 어디서나 같게 보인다'}`]
}

// ── 4: 위아래가 있는 값 ──────────────────────────────────
const signed = () => keep('signed', () => grid((x, y) => Math.sin(3.2 * x + 0.4) * Math.cos(2.8 * y - 0.3) * (0.55 + 0.25 * x) + 0.3 * (y - 0.5)))
function drawSign(d: Draw): Lines {
  const [b, bar] = layout(d)
  const g = signed()
  const [lo, hi] = [rank(g, 0), rank(g, 1)]
  const reach = Math.max(hi - values.mid, values.mid - lo)
  const to = (v: number) => (values.kind ? 0.5 + (v - values.mid) / (2 * reach) : (v - lo) / (hi - lo))
  const map = values.kind ? split : viridis
  const key = `${values.kind} ${values.mid}`
  d.image('field', keep(`sign ${key}`, () => paint(g.map(to), map)), W, H, b)
  isolines(d, b, g, [0], values.kind ? [0.1, 0.1, 0.14] : COLORS.text, 1.6)
  frameBox(d, b, COLORS.axis, 1)
  const k = probe(d, b)
  strip(d, bar, values.kind ? 'split' : 'viridis', map, k < 0 ? to(0) : to(g[k]!))
  const at = k < 0 ? '' : ` · 이 자리 ${g[k]! > 0 ? '+' : ''}${g[k]!.toFixed(2)}`
  if (!values.kind) return ['0보다 큰 곳과 작은 곳이 섞인 판을 한 줄 표로 칠했다', `가는 줄이 0이다 · 줄이 없으면 어디가 0인지 알 수 없다${at}`]
  return [`가른 표: 가운데의 밝은 색이 ${values.mid.toFixed(2)}에 놓였다`, Math.abs(values.mid) < 0.01 ? `밝은 색이 0과 겹친다 · 빛깔이 곧 부호다${at}` : `밝은 색이 0(가는 줄)에서 벗어났다 · 빛깔이 부호와 어긋난다${at}`]
}

// ── 5: 돌아오는 값 ───────────────────────────────────────
const wind = (x: number, y: number): [number, number] => {
  // 언덕을 끼고 도는 바람: 높이가 같은 줄을 따라 분다
  const e = 1e-3
  return [-(hill(x, y + e) - hill(x, y - e)), hill(x + e, y) - hill(x - e, y)]
}
function drawWheel(d: Draw): Lines {
  const [b, bar] = layout(d)
  const t = keep('angle', () =>
    grid((x, y) => {
      const [u, v] = wind(x, y)
      return (Math.atan2(-v, u) / (2 * Math.PI) + 1) % 1 // 화면은 아래가 +y 이므로 뒤집어 잰다
    }),
  )
  const map = values.wrap ? wheel : viridis
  d.image('field', keep(`angle ${values.wrap}`, () => paint(t, map)), W, H, b)
  for (let j = 0; j < 6; j++)
    for (let i = 0; i < 10; i++) {
      const [x, y] = [((i + 0.5) / 10) * SPAN, (j + 0.5) / 6]
      const [u, v] = wind(x, y)
      const n = Math.hypot(u, v) || 1
      const [px, py] = [b.x + (x / SPAN) * b.w, b.y + y * b.h]
      const r = b.w * 0.028
      d.arrow(px - (u / n) * r, py - (v / n) * r, px + (u / n) * r, py + (v / n) * r, fade(COLORS.bg, 0.8), 2)
    }
  frameBox(d, b, COLORS.axis, 1)
  const k = probe(d, b)
  strip(d, bar, values.wrap ? 'wheel' : 'viridis', map, k < 0 ? null : t[k]!)
  const at = k < 0 ? '' : ` · 이 자리 ${Math.round(t[k]! * 360)}도`
  return ['바람이 부는 방향을 0도에서 360도까지의 숫자로 적고 칠했다', values.wrap ? `도는 표: 끝 색이 처음 색과 같다 · 솔기가 없다${at}` : `한 줄 표: 359도 옆에 0도가 오면 없는 금이 생긴다${at}`]
}

// ── 6: 범위 ──────────────────────────────────────────────
function drawRange(d: Draw): Lines {
  const [b, bar] = layout(d)
  const { name, map } = chosen()
  const g = keep('spike', () => grid((x, y) => 0.04 + 0.96 * ((hill(x, y) - 0.02) / 1.1) + 14 * bump(x, y, 1.55, 0.78, 0.035)))
  const [lo, hi] = values.range === 1 ? [rank(g, 0.02), rank(g, 0.98)] : [rank(g, 0), rank(g, 1)]
  const to = (v: number) => place(v, lo, hi, values.range === 2)
  d.image('field', keep(`range ${name} ${values.range}`, () => paint(g.map(to), map)), W, H, b)
  frameBox(d, b, COLORS.axis, 1)
  const k = probe(d, b)
  strip(d, bar, name, map, k < 0 ? null : to(g[k]!))
  const used = keep(`used ${values.range}`, () => to(rank(g, 0.98)) - to(rank(g, 0.02)))
  const over = keep(`over ${values.range}`, () => g.reduce((n, v) => n + (v < lo || v > hi ? 1 : 0), 0) / g.length)
  const how = ['가장 작은 값부터 가장 큰 값까지', '양 끝 2%를 버리고', '몇 배인지로 (로그)'][values.range]!
  const at = k < 0 ? '' : ` · 이 자리 ${g[k]!.toFixed(2)}`
  return [`오른쪽 아래에 혼자 튀는 값이 있다 · 범위: ${how}`, `표가 맡은 값 ${lo.toFixed(2)} ~ ${hi.toFixed(2)} · 칸의 96%가 표의 ${Math.round(used * 100)}%를 쓴다${over ? ` · 넘친 칸 ${(over * 100).toFixed(0)}%` : ''}${at}`]
}

// ── 7: 띠와 줄 ───────────────────────────────────────────
function drawBands(d: Draw): Lines {
  const [b, bar] = layout(d)
  const { name, map } = chosen()
  const t = hills()
  const n = values.bands
  d.image('field', keep(`bands ${name} ${n}`, () => paint(t.map((v) => band(v, n)), map)), W, H, b)
  const count = n || 10
  if (values.lines) isolines(d, b, t, Array.from({ length: count - 1 }, (_, i) => (i + 1) / count), fade(values.map === 1 || values.map === 3 ? COLORS.blue : COLORS.bg, 0.85))
  frameBox(d, b, COLORS.axis, 1)
  const k = probe(d, b)
  strip(d, bar, name, map, k < 0 ? null : t[k]!, same, n)
  const i = k < 0 ? 0 : Math.min(count - 1, Math.floor(t[k]! * count))
  return [n ? `표를 ${n}개의 띠로 끊었다` : '끊지 않고 매끄럽게 칠했다', k < 0 ? '그림을 짚어 값을 읽어 보자' : n || values.lines ? `이 자리는 ${(i / count).toFixed(2)}에서 ${((i + 1) / count).toFixed(2)} 사이 (정확히는 ${t[k]!.toFixed(3)})` : `이 자리의 값 ${t[k]!.toFixed(3)} · 눈으로는 이만큼 읽을 수 없다`]
}

// ── 8: 잇는 순서 ─────────────────────────────────────────
const [CX, CY, PW, PH] = [7, 5, 108, 72]
function drawOrder(d: Draw): Lines {
  const a = area(d, 8)
  const title = 18 * d.dpr
  const boxes = halve({ ...a, y: a.y + title, h: a.h - title }, 0.5, 12 * d.dpr).map((x) => fit(x, PW / PH))
  const { name, map } = chosen()
  // 성긴 자리에서만 값을 안다. 이웃끼리 값이 크게 다르다
  const corner = keep('corner', () => {
    let s = 7
    return Array.from({ length: CX * CY }, () => [((s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff) as number])
  })
  const at = (k: number): [number, number] => [(((k % PW) + 0.5) / PW) * (CX - 1) * 0.9999, ((Math.floor(k / PW) + 0.5) / PH) * (CY - 1) * 0.9999]
  const byColor = keep(`order color ${name}`, () => {
    const colors = corner.map(([v]) => map(v!) as number[])
    const out = new Uint8ClampedArray(PW * PH * 4)
    for (let k = 0; k < PW * PH; k++) out.set([...blend(colors, CX, ...at(k)).map((v) => v * 255), 255], k * 4)
    return out
  })
  const byValue = keep(`order value ${name}`, () => paint(Float32Array.from({ length: PW * PH }, (_, k) => blend(corner, CX, ...at(k))[0]!), map))
  const far = keep(`order far ${name}`, () => {
    const labs = Array.from({ length: 256 }, (_, i) => oklab(map(i / 255)))
    let worst = 0
    for (let k = 0; k < PW * PH; k++) {
      const c = oklab([byColor[k * 4]! / 255, byColor[k * 4 + 1]! / 255, byColor[k * 4 + 2]! / 255])
      worst = Math.max(worst, Math.min(...labs.map((q) => Math.hypot(c[0] - q[0], c[1] - q[1], c[2] - q[2]))))
    }
    return worst
  })
  ;[byColor, byValue].forEach((p, n) => {
    const b = boxes[n]!
    d.image(`order${n}`, p, PW, PH, b)
    frameBox(d, b, COLORS.axis, 1)
    for (let k = 0; k < CX * CY; k++) d.circle(b.x + ((k % CX) / (CX - 1)) * b.w, b.y + (Math.floor(k / CX) / (CY - 1)) * b.h, 2.5, COLORS.text)
    d.label(b.x + b.w / 2, b.y - title / 2, n ? '숫자를 이은 다음 색을 찾았다' : '색을 찾은 다음 색을 이었다', n ? COLORS.green : COLORS.red)
  })
  const whole = strides(map, 64).reduce((s, v) => s + v, 0)
  return [`흰 점에서만 값을 안다 · 그 사이를 두 가지로 메웠다 (${name})`, far > 0.02 ? `왼쪽에는 표에 없는 색이 있다 · 가장 먼 것은 표에서 ${far.toFixed(2)} 떨어졌다 (표 전체의 길이 ${whole.toFixed(2)})` : '이 표는 색이 곧은 줄 위에 있어서 두 방법이 거의 같다']
}

// ── 9: 다른 눈 ───────────────────────────────────────────
function drawEye(d: Draw): Lines {
  const [b, bar] = layout(d)
  const g = signed()
  const reach = Math.max(rank(g, 1), -rank(g, 0))
  const map = values.pair ? split : traffic
  const look = values.eye ? greenless : same
  const key = `${values.pair} ${values.eye}`
  d.image('field', keep(`eye ${key}`, () => paint(g.map((v) => 0.5 + v / (2 * reach)), map, look)), W, H, b)
  frameBox(d, b, COLORS.axis, 1)
  const k = probe(d, b)
  strip(d, bar, `eye ${key}`, map, k < 0 ? null : 0.5 + g[k]! / (2 * reach), look)
  const [far, p, q] = keep(`twins ${key}`, () => twins((t) => look(map(t))))
  const name = values.pair ? '파랑과 빨강' : '초록과 빨강'
  return [`${name}으로 가른 표 · ${values.eye ? '초록을 못 느끼는 눈에 보이는 모습' : '그대로'}`, `표의 ${Math.round(p * 100)}% 자리와 ${Math.round(q * 100)}% 자리가 가장 헷갈린다 · 색 차이 ${far.toFixed(2)}${far < 0.06 ? ' · 0보다 큰지 작은지를 가릴 수 없다' : ''}`]
}

export function frame(): void {
  if (!d) return
  d.begin()
  const [a, b] = [drawMap, drawRipple, drawLight, drawEven, drawSign, drawWheel, drawRange, drawBands, drawOrder, drawEye][values.scene]!(d)
  info(d, 0, a)
  info(d, 1, b)
  d.end()
}

export function dispose(): void {
  d?.dispose()
  d = null
  made.clear()
}
