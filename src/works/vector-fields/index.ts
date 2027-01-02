// 벡터장 보기: 화살표, 유선, 무늬, 멈춘 자리로 흐름을 읽는다.
//   flow.ts   판, 줄 긋기, 고르게 깔기, 무늬, 멈춘 자리 (글 끝에 실린다)
//   index.ts  장면과 그림
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import { escapeHtml, fade, fit, frameBox, info, mix, rect, under, type Box } from '../_shared/figure'
import { split, viridis } from '../colormaps/colormap'
import { axis, classify, curl, dividers, divergence, evenly, flow, jacobian, pathline, smear, stops, streakline, stride, trace, type Field, type Kind, type Swirl, type V2 } from './flow'
import code from './flow.ts?raw'
import notesHtml from './notes.md'

export const notes = notesHtml.replace('{{code}}', () => escapeHtml(code.trim()))

const values = { scene: 0, dense: 14, same: 0, order: 1, h: 0.1, seeds: 0, gap: 7, reach: 16, tint: 0, grow: 0, spin: 1, pull: 0, show: 0, steady: 0 }

export const params: readonly ParamDef[] = [
  { key: 'scene', label: '장면 (0 바람 · 1 화살표 · 2 줄 하나 · 3 줄 깔기 · 4 무늬 · 5 멈춘 자리 · 6 뼈대 · 7 샘과 맴돌이 · 8 바뀌는 바람)', min: 0, max: 8, step: 1, value: values.scene },
  { key: 'dense', label: '화살표: 가로에 놓는 수', min: 5, max: 40, step: 1, value: values.dense },
  { key: 'same', label: '화살표 (0 길이가 빠르기 · 1 길이는 같게, 색이 빠르기)', min: 0, max: 1, step: 1, value: values.same },
  { key: 'order', label: '줄 하나: 걷는 법 (1 오일러 · 2 중점 · 4 룽게-쿠타)', min: 1, max: 4, step: 1, value: values.order },
  { key: 'h', label: '줄 하나: 걸음의 크기', min: 0.05, max: 0.8, step: 0.05, value: values.h },
  { key: 'seeds', label: '줄 깔기 (0 격자에서 출발 · 1 고른 간격)', min: 0, max: 1, step: 1, value: values.seeds },
  { key: 'gap', label: '줄 깔기: 줄 사이 (판 세로의 %)', min: 3, max: 14, step: 1, value: values.gap },
  { key: 'reach', label: '무늬: 문지르는 길이 (픽셀)', min: 0, max: 30, step: 1, value: values.reach },
  { key: 'tint', label: '무늬 (0 회색 · 1 빠르기를 색으로)', min: 0, max: 1, step: 1, value: values.tint },
  { key: 'grow', label: '멈춘 자리: 퍼지는 정도', min: -1, max: 1, step: 0.1, value: values.grow },
  { key: 'spin', label: '멈춘 자리: 도는 정도', min: 0, max: 1.5, step: 0.1, value: values.spin },
  { key: 'pull', label: '멈춘 자리: 한쪽으로 늘이는 정도', min: 0, max: 1.5, step: 0.1, value: values.pull },
  { key: 'show', label: '샘과 맴돌이 (0 나가는 양 · 1 도는 양)', min: 0, max: 1, step: 1, value: values.show },
  { key: 'steady', label: '바뀌는 바람 (0 흔들린다 · 1 그대로다)', min: 0, max: 1, step: 1, value: values.steady },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 바람
  arrows: { scene: 1 }, // 화살표
  line: { scene: 2 }, // 줄 하나
  seeds: { scene: 3 }, // 어디서 출발할까
  lic: { scene: 4 }, // 무늬
  stop: { scene: 5 }, // 멈춘 자리
  bones: { scene: 6 }, // 뼈대
  source: { scene: 7 }, // 나가는 양과 도는 양
  time: { scene: 8 }, // 바뀌는 바람
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

let d: Draw | null = null
let last = 0
let clock = 0
export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  d = createDraw(canvas, device, gpu)
  last = clock = 0
  dust = []
}

type Lines = [string, string]
const SPAN = 16 / 9
const BOX = { x0: 0, y0: 0, x1: SPAN, y1: 1 }
const PARTS: readonly Swirl[] = [
  { x: 0.42, y: 0.4, spin: 0.09, push: 0, core: 0.1 },
  { x: 1.3, y: 0.62, spin: -0.08, push: 0, core: 0.1 },
  { x: 0.9, y: 0.22, spin: 0.02, push: 0.05, core: 0.06 },
  { x: 0.82, y: 0.8, spin: 0.03, push: -0.05, core: 0.06 },
]
const WIND: V2 = [0.03, 0]
const main = flow(PARTS, WIND)
const FAST = 0.45 // 이 판에서 빠른 축에 드는 빠르기
const speed = (f: Field, x: number, y: number) => Math.hypot(...f(x, y))

const made = new Map<string, unknown>()
const keep = <T>(key: string, make: () => T): T => {
  if (made.size > 40) made.clear()
  if (!made.has(key)) made.set(key, make())
  return made.get(key) as T
}
const area = (d: Draw, foot = 8): Box => {
  const top = under(d, 2)
  return fit({ x: 12 * d.dpr, y: top, w: d.w - 24 * d.dpr, h: d.h - top - foot * d.dpr }, SPAN)
}
const NIGHT: Color = [0.075, 0.085, 0.12]
/** 판의 자리를 화면으로, 화면을 판으로. */
const to = (b: Box, p: V2): V2 => [b.x + (p[0] / SPAN) * b.w, b.y + p[1] * b.h]
const from = (b: Box, x: number, y: number): V2 => [((x - b.x) / b.w) * SPAN, (y - b.y) / b.h]
const over = (d: Draw, b: Box): V2 | null => {
  const p = from(b, d.pointer.x, d.pointer.y)
  return p[0] < 0 || p[1] < 0 || p[0] > SPAN || p[1] > 1 ? null : p
}
/** 줄을 긋고, 가운데쯤에 흐르는 쪽을 가리키는 촉을 단다. */
function stroke(d: Draw, b: Box, line: readonly V2[], color: Color, width = 1.6, tip = true): void {
  d.polyline(line.flatMap((p) => to(b, p)), color, width)
  if (!tip || line.length < 8) return
  const k = Math.floor(line.length / 2)
  const [p, q] = [to(b, line[k - 1]!), to(b, line[k]!)]
  const n = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1
  const [ux, uy, s] = [(q[0] - p[0]) / n, (q[1] - p[1]) / n, 5 * d.dpr]
  d.tri(q[0] + ux * s, q[1] + uy * s, q[0] - ux * s - uy * s * 0.8, q[1] - uy * s + ux * s * 0.8, q[0] - ux * s + uy * s * 0.8, q[1] - uy * s - ux * s * 0.8, color)
}
const tone = (v: number): Color => {
  const c = viridis(Math.min(1, v))
  return [c[0], c[1], c[2]]
}

// ── 0: 바람 ──────────────────────────────────────────────
interface Mote {
  trail: number[] // 지나온 자리 [x, y, x, y, ...], 새것이 뒤
  left: number // 남은 목숨
}
let dust: Mote[] = []
let live: Swirl[] = []
function drawWind(d: Draw): Lines {
  const b = area(d)
  rect(d, b, NIGHT)
  if (!dust.length) {
    live = PARTS.map((p) => ({ ...p }))
    dust = Array.from({ length: d.compact ? 380 : 620 }, () => ({ trail: [Math.random() * SPAN, Math.random()], left: Math.random() * 4 }))
  }
  const finger = d.pointer.down ? over(d, b) : null
  if (finger) [live[0]!.x, live[0]!.y] = finger
  const f = flow(live, WIND)
  const dt = 1 / 60
  for (const m of dust) {
    const n = m.trail.length
    const p = stride(f, [m.trail[n - 2]!, m.trail[n - 1]!], dt * 1.6, 2)
    m.left -= dt
    if (m.left < 0 || p[0] < 0 || p[1] < 0 || p[0] > SPAN || p[1] > 1) {
      m.trail = [Math.random() * SPAN, Math.random()]
      m.left = 2 + Math.random() * 4
      continue
    }
    m.trail.push(p[0], p[1])
    if (m.trail.length > 28) m.trail.splice(0, 2)
    const c = mix([0.45, 0.62, 0.95], [1, 0.95, 0.8], Math.min(1, speed(f, p[0], p[1]) / FAST))
    for (let k = 0; k + 3 < m.trail.length; k += 2) {
      const [p0, p1] = [to(b, [m.trail[k]!, m.trail[k + 1]!]), to(b, [m.trail[k + 2]!, m.trail[k + 3]!])]
      d.line(p0[0], p0[1], p1[0], p1[1], fade(c, 0.75 * ((k + 2) / m.trail.length)), 1.5)
    }
  }
  const at = to(b, [live[0]!.x, live[0]!.y])
  d.ring(at[0], at[1], 9, fade(COLORS.yellow, 0.8), 1.5)
  frameBox(d, b, COLORS.axis, 1)
  return ['먼지 수백 알이 바람에 실려 간다', '노란 고리가 소용돌이 하나의 가운데다 · 누르고 끌면 따라온다']
}

// ── 1: 화살표 ────────────────────────────────────────────
function drawArrows(d: Draw): Lines {
  const b = area(d)
  rect(d, b, NIGHT)
  const cols = values.dense
  const rows = Math.max(3, Math.round(cols / SPAN))
  const cell = b.w / cols
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const p: V2 = [((i + 0.5) / cols) * SPAN, (j + 0.5) / rows]
      const [u, v] = main(p[0], p[1])
      const s = Math.hypot(u, v)
      const len = values.same ? cell * 0.42 : (cell * 0.95 * s) / 0.2 / 2
      const [x, y] = to(b, p)
      const [ux, uy] = [(u / s) * len, (v / s) * len]
      d.arrow(x - ux, y - uy, x + ux, y + uy, values.same ? tone(s / FAST) : COLORS.text, Math.max(1.2, Math.min(2.5, cell / d.dpr / 12)))
    }
  rect(d, { x: 0, y: 0, w: d.w, h: b.y - 2 * d.dpr }, COLORS.bg)
  rect(d, { x: 0, y: b.y + b.h + 2 * d.dpr, w: d.w, h: d.h }, COLORS.bg)
  frameBox(d, b, COLORS.axis, 1)
  const note = cols < 9 ? '성기다: 소용돌이 넷 가운데 몇이 보이는가' : cols > 26 ? '빽빽하다: 화살표끼리 겹쳐 방향을 읽기 어렵다' : '줄 하나를 눈으로 따라가 보자 · 화살표 사이는 스스로 이어야 한다'
  return [`자리 ${cols * rows}곳에 화살표를 세웠다 · ${values.same ? '색이 빠르기다' : '길이가 빠르기다'}`, note]
}

// ── 2: 줄 하나 ───────────────────────────────────────────
let seed: V2 = [SPAN / 2 + 0.26, 0.5]
function drawLine(d: Draw): Lines {
  const b = area(d)
  rect(d, b, NIGHT)
  const c: V2 = [SPAN / 2, 0.5]
  // 가운데를 축으로 도는 판. 어디서 출발하든 정답은 동그라미다
  const spin: Field = (x, y) => [y - c[1], -(x - c[0])]
  const finger = d.pointer.down ? over(d, b) : null
  if (finger && Math.hypot(finger[0] - c[0], finger[1] - c[1]) > 0.04) seed = finger
  const r = Math.hypot(seed[0] - c[0], seed[1] - c[1])
  const [cx, cy] = to(b, c)
  for (let k = 1; k <= 5; k++) d.ring(cx, cy, (k * 0.09 * b.h) / d.dpr, fade(COLORS.text, 0.1), 1)
  d.ring(cx, cy, (r * b.h) / d.dpr, fade(COLORS.green, 0.8), 2)
  const order = values.order === 3 ? 4 : values.order
  const n = Math.round((3 * 2 * Math.PI) / values.h)
  const line: V2[] = [seed]
  for (let k = 0; k < n; k++) line.push(stride(spin, line.at(-1)!, values.h, order))
  d.polyline(line.flatMap((p) => to(b, p)), COLORS.yellow, 2)
  if (n < 140) for (const p of line) d.circle(...to(b, p), 2.6, COLORS.yellow)
  d.circle(...to(b, seed), 5, COLORS.text)
  rect(d, { x: 0, y: 0, w: d.w, h: b.y - 2 * d.dpr }, COLORS.bg)
  rect(d, { x: 0, y: b.y + b.h + 2 * d.dpr, w: d.w, h: d.h }, COLORS.bg)
  frameBox(d, b, COLORS.axis, 1)
  const end = line.at(-1)!
  const ratio = Math.hypot(end[0] - c[0], end[1] - c[1]) / r
  const name = order === 1 ? '오일러' : order === 2 ? '중점' : '룽게-쿠타'
  return [`${name}${order === 2 ? '으로' : '로'} 세 바퀴 · 한 걸음에 ${Math.round((values.h * 180) / Math.PI)}도씩 ${n}걸음`, `초록이 정답 · 세 바퀴 뒤 가운데에서의 거리가 처음의 ${ratio > 100 ? '백 배 넘게' : ratio.toFixed(ratio < 1.1 ? 3 : 2) + '배'} · 누르면 출발점이 옮겨진다`]
}

// ── 3: 줄 깔기 ───────────────────────────────────────────
function drawSeeds(d: Draw): Lines {
  const b = area(d)
  rect(d, b, NIGHT)
  const gap = values.gap / 100
  const lines = keep(`seeds ${values.seeds} ${gap}`, () => {
    if (values.seeds) return evenly(main, BOX, gap, [0.3, 0.55])
    const out: V2[][] = []
    const go = (p: V2) => p[0] >= 0 && p[1] >= 0 && p[0] <= SPAN && p[1] <= 1
    const step = gap * 2.2
    for (let y = step / 2; y < 1; y += step) for (let x = step / 2; x < SPAN; x += step) out.push([...trace(main, [x, y], gap / 4, 500, -1, go).reverse(), ...trace(main, [x, y], gap / 4, 500, 1, go).slice(1)])
    return out
  })
  // 판을 줄 사이만 한 칸으로 나눠, 칸마다 지나가는 줄을 센다
  const [empty, busy] = keep(`count ${values.seeds} ${gap}`, () => {
    const cols = Math.ceil(SPAN / gap)
    const rows = Math.ceil(1 / gap)
    const seen = Array.from({ length: cols * rows }, () => new Set<number>())
    lines.forEach((line, n) => line.forEach((p) => seen[Math.min(rows - 1, Math.floor(p[1] / gap)) * cols + Math.min(cols - 1, Math.floor(p[0] / gap))]!.add(n)))
    return [seen.filter((s) => !s.size).length / seen.length, Math.max(...seen.map((s) => s.size))]
  })
  for (const line of lines) stroke(d, b, line, fade(COLORS.text, 0.85), 1.4)
  if (!values.seeds) {
    const step = gap * 2.2
    for (let y = step / 2; y < 1; y += step) for (let x = step / 2; x < SPAN; x += step) d.circle(...to(b, [x, y]), 3, COLORS.red)
  }
  frameBox(d, b, COLORS.axis, 1)
  return [values.seeds ? `줄 사이를 판 세로의 ${values.gap}%로 맞춰 깔았다 · 줄 ${lines.length}개` : `붉은 점 ${lines.length}곳에서 줄을 그었다`, `줄이 지나지 않는 칸 ${(empty * 100).toFixed(0)}% · 가장 붐비는 칸에 줄 ${busy}개`]
}

// ── 4: 무늬 ──────────────────────────────────────────────
const [LW, LH] = [240, 135]
function drawLic(d: Draw): Lines {
  const b = area(d)
  const noise = keep('noise', () => {
    let s = 3
    return Float32Array.from({ length: LW * LH }, () => (s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff)
  })
  const picture = keep(`lic ${values.reach} ${values.tint}`, () => {
    const g = values.reach ? smear(main, noise, LW, LH, BOX, values.reach) : noise
    const out = new Uint8ClampedArray(LW * LH * 4)
    for (let k = 0; k < LW * LH; k++) {
      const v = g[k]!
      const c = values.tint ? tone(speed(main, (((k % LW) + 0.5) / LW) * SPAN, (Math.floor(k / LW) + 0.5) / LH) / FAST).map((x) => x! * (0.3 + 0.8 * v)) : [v, v, v]
      out.set([c[0]! * 255, c[1]! * 255, c[2]! * 255, 255], k * 4)
    }
    return out
  })
  d.image('lic', picture, LW, LH, b)
  frameBox(d, b, COLORS.axis, 1)
  if (!values.reach) return ['아무렇게나 찍은 잡음이다', '문지르는 길이를 늘려 보자']
  return [`잡음을 흐름을 따라 앞뒤로 ${values.reach}픽셀씩 문질렀다`, values.tint ? '무늬가 방향, 색이 빠르기다 (노랑이 빠르다)' : '줄을 따라서는 밝기가 비슷하고 가로질러서는 제각각이다 · 어느 쪽으로 가는지는 알 수 없다']
}

// ── 5: 멈춘 자리 ─────────────────────────────────────────
const KIND_COLOR: Record<Kind, Color> = { 안장: COLORS.red, 샘: COLORS.yellow, '빠지는 곳': COLORS.blue, '풀리는 나선': COLORS.yellow, '감기는 나선': COLORS.blue, 맴돌이: COLORS.green }
function drawStop(d: Draw): Lines {
  const b = area(d)
  rect(d, b, NIGHT)
  const { grow, spin, pull } = values
  const j = [grow + pull, spin, -spin, grow - pull] as const
  const c: V2 = [SPAN / 2, 0.5]
  const local: Field = (x, y) => [j[0] * (x - c[0]) + j[1] * (y - c[1]), j[2] * (x - c[0]) + j[3] * (y - c[1])]
  const lines = keep(`stop ${j.join()}`, () => evenly(local, BOX, 0.075, [c[0] + 0.21, c[1] + 0.13]))
  for (const line of lines) stroke(d, b, line, fade(COLORS.text, 0.7), 1.4)
  const { kind, real, turn } = classify(j)
  if (!turn)
    real.forEach((k) => {
      if (Math.abs(k) < 1e-6) return
      const [ex, ey] = axis(j, k)
      const [p, q] = [to(b, [c[0] - ex * 2, c[1] - ey * 2]), to(b, [c[0] + ex * 2, c[1] + ey * 2])]
      d.line(p[0], p[1], q[0], q[1], k > 0 ? COLORS.red : COLORS.blue, 2.5)
    })
  d.circle(...to(b, c), 6, KIND_COLOR[kind])
  rect(d, { x: 0, y: 0, w: d.w, h: b.y - 2 * d.dpr }, COLORS.bg)
  rect(d, { x: 0, y: b.y + b.h + 2 * d.dpr, w: d.w, h: d.h }, COLORS.bg)
  frameBox(d, b, COLORS.axis, 1)
  const nums = turn ? `${real[0].toFixed(1)} ± ${turn.toFixed(1)}i` : `${real[0].toFixed(1)}, ${real[1].toFixed(1)}`
  const why = turn ? (kind === '맴돌이' ? '허수뿐이다: 돌기만 한다' : `허수가 있어 돈다 · 실수 쪽이 ${real[0] > 0 ? '+라 풀려 나간다' : '-라 감겨 든다'}`) : kind === '안장' ? '부호가 다르다: 빨간 줄로 밀려나고 파란 줄로 끌려온다' : `둘 다 ${real[0] > 0 ? '+: 어느 쪽으로든 밀려난다' : '-: 어느 쪽에서든 끌려온다'}`
  return [`가운데에서 빠르기가 0이다 · 이런 자리를 ${kind}${kind === '빠지는 곳' ? '이라' : kind.endsWith('선') || kind === '샘' || kind === '안장' ? '이라' : '라'} 한다`, `고윳값 ${nums} · ${why}`]
}

// ── 6: 뼈대 ──────────────────────────────────────────────
function drawBones(d: Draw): Lines {
  const b = area(d)
  rect(d, b, NIGHT)
  const lines = keep('bones lines', () => evenly(main, BOX, 0.05, [0.3, 0.55]))
  for (const line of lines) stroke(d, b, line, fade(COLORS.text, 0.16), 1.2, false)
  const found = keep('bones stops', () => stops(main, BOX, 60).map((p) => ({ p, kind: classify(jacobian(main, p[0], p[1])).kind })))
  const walls = keep('bones walls', () => found.filter((s) => s.kind === '안장').flatMap((s) => dividers(main, s.p, BOX, 0.004)))
  for (const line of walls) stroke(d, b, line, COLORS.text, 2.4)
  for (const { p, kind } of found) {
    const [x, y] = to(b, p)
    d.circle(x, y, 6.5, COLORS.bg)
    d.circle(x, y, 5, KIND_COLOR[kind])
    if (kind === '안장') d.label(x + 10 * d.dpr, y, kind, KIND_COLOR[kind], 'l', 0.85)
    else d.label(x, y - 15 * d.dpr, kind, KIND_COLOR[kind], 'c', 0.85)
  }
  frameBox(d, b, COLORS.axis, 1)
  return [`빠르기가 0인 자리 ${found.length}곳과, 안장에서 뻗은 줄 ${walls.length}개`, '굵은 줄은 넘어갈 수 없는 경계다 · 같은 구역의 줄은 같은 곳에서 나와 같은 곳으로 간다']
}

// ── 7: 나가는 양과 도는 양 ───────────────────────────────
const [SW, SH] = [192, 108]
function drawSource(d: Draw): Lines {
  const b = area(d)
  const g = keep(`source ${values.show}`, () => Float32Array.from({ length: SW * SH }, (_, k) => (values.show ? curl : divergence)(main, (((k % SW) + 0.5) / SW) * SPAN, (Math.floor(k / SW) + 0.5) / SH)))
  const reach = keep(`reach ${values.show}`, () => Float32Array.from(g, Math.abs).sort()[Math.floor(g.length * 0.995)]!)
  const picture = keep(`source picture ${values.show}`, () => {
    const out = new Uint8ClampedArray(SW * SH * 4)
    g.forEach((v, k) => {
      const c = split(0.5 + v / (2 * reach))
      out.set([c[0] * 255, c[1] * 255, c[2] * 255, 255], k * 4)
    })
    return out
  })
  d.image('source', picture, SW, SH, b)
  const lines = keep('source lines', () => evenly(main, BOX, 0.09, [0.3, 0.55]))
  for (const line of lines) stroke(d, b, line, fade([0.1, 0.1, 0.14], 0.7), 1.3)
  frameBox(d, b, COLORS.axis, 1)
  const p = over(d, b)
  const at = p ? ` · 이 자리 ${(values.show ? curl : divergence)(main, p[0], p[1]).toFixed(1)}` : ''
  return values.show ? ['자리마다 도는 양을 칠했다', `빨강은 시계 반대쪽, 파랑은 시계 쪽으로 돈다${at}`] : ['자리마다 나가는 양에서 들어오는 양을 뺀 값을 칠했다', `빨강은 솟는 곳, 파랑은 빠지는 곳, 밝은 곳은 지나갈 뿐이다${at}`]
}

// ── 8: 바뀌는 바람 ───────────────────────────────────────
function drawTime(d: Draw): Lines {
  const b = area(d)
  rect(d, b, NIGHT)
  const gust: Field = (_x, _y, t = 0) => [0.42, values.steady ? 0.1 : 0.34 * Math.sin(1.7 * t)]
  const chimney: V2 = [0.22, 0.5]
  const now = clock
  const frozen: Field = (x, y) => gust(x, y, now)
  const go = (p: V2) => p[0] >= 0 && p[1] >= 0 && p[0] <= SPAN && p[1] <= 1
  // 이 순간의 유선: 판 전체가 같은 쪽을 본다
  for (let k = -6; k <= 6; k++) {
    if (!k) continue
    const s: V2 = [chimney[0], chimney[1] + k * 0.14]
    stroke(d, b, [...trace(frozen, s, 0.02, 200, -1, go).reverse(), ...trace(frozen, s, 0.02, 200, 1, go).slice(1)], fade(COLORS.blue, 0.22), 1.2, false)
  }
  stroke(d, b, trace(frozen, chimney, 0.02, 200, 1, go), COLORS.blue, 2.5, false)
  // 굴뚝에서 이제까지 나온 연기
  const smoke = streakline(gust, chimney, now, 4, 80, 0.05)
  d.polyline(smoke.flatMap((p) => to(b, p)), COLORS.yellow, 2.5)
  smoke.forEach((p, k) => k % 4 === 0 && d.circle(...to(b, p), 2.4, COLORS.yellow))
  // 연기 한 알이 지나간 길. 4초마다 새 알을 본다
  const born = Math.floor(now / 4) * 4
  const path = pathline(gust, chimney, born, now, 0.05)
  d.polyline(path.flatMap((p) => to(b, p)), COLORS.green, 2.5)
  d.circle(...to(b, path.at(-1)!), 5.5, COLORS.green)
  d.circle(...to(b, chimney), 6, COLORS.text)
  rect(d, { x: 0, y: 0, w: d.w, h: b.y - 2 * d.dpr }, COLORS.bg)
  rect(d, { x: 0, y: b.y + b.h + 2 * d.dpr, w: d.w, h: d.h }, COLORS.bg)
  frameBox(d, b, COLORS.axis, 1)
  const [lx, ly] = [b.x + b.w - 8 * d.dpr, b.y + 12 * d.dpr]
  d.label(lx, ly, '파랑: 지금 이 순간의 유선', COLORS.blue, 'r', 0.85)
  d.label(lx, ly + 17 * d.dpr, '노랑: 굴뚝의 연기 (유맥선)', COLORS.yellow, 'r', 0.85)
  d.label(lx, ly + 34 * d.dpr, '초록: 연기 한 알의 길 (유적선)', COLORS.green, 'r', 0.85)
  return [values.steady ? '바람이 그대로다' : '바람이 위아래로 흔들린다', values.steady ? '세 줄이 하나로 겹친다' : '세 줄이 모두 다르다 · 연기의 모양은 바람의 모양이 아니다']
}

export function frame(time: number): void {
  if (!d) return
  clock += Math.max(0, Math.min(time - last, 0.05))
  last = time
  d.begin()
  const [a, b] = [drawWind, drawArrows, drawLine, drawSeeds, drawLic, drawStop, drawBones, drawSource, drawTime][values.scene]!(d)
  info(d, 0, a)
  info(d, 1, b)
  d.end()
}

export function dispose(): void {
  d?.dispose()
  d = null
  made.clear()
  dust = []
}
