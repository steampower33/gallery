// 빠른 행진법: 표면이 언제 닿는지를 칸마다 한 번씩만 셈한다.
//   march.ts  셈의 전부 (글 끝에 실린다)
//   index.ts  장면과 그림
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import { chart, escapeHtml, fade, fit, frameBox, info, mix, rect, split, under, type Box } from '../_shared/figure'
import { gridIn } from '../_shared/grid'
import { contour } from '../level-set/field'
import { advance, alongEdges, arrive, begin, DONE, FRONT, fromNeighbours, marchAll, sweep, trace, type Land, type March } from './march'
import code from './march.ts?raw'
import notesHtml from './notes.md'

export const notes = notesHtml.replace('{{code}}', () => escapeHtml(code.trim()))

const values = { scene: 0, mud: 0.35, a: 0.35, b: 0.6, way: 0, glass: 0.6, land: 0, again: 0 }

export const params: readonly ParamDef[] = [
  { key: 'scene', label: '장면 (0 번지는 불 · 1 언덕 · 2 칸 하나 · 3 차례 · 4 견주기 · 5 빠르기 · 6 길 · 7 거리 · 8 훑기)', min: 0, max: 8, step: 1, value: values.scene },
  { key: 'mud', label: '언덕: 가운데의 빠르기', min: 0.15, max: 1, step: 0.05, value: values.mud },
  { key: 'a', label: '칸 하나: 왼쪽 이웃이 닿은 때', min: 0, max: 1.2, step: 0.05, value: values.a },
  { key: 'b', label: '칸 하나: 아래 이웃이 닿은 때', min: 0, max: 1.2, step: 0.05, value: values.b },
  { key: 'way', label: '견주기 (0 행진법 · 1 네 방향으로만)', min: 0, max: 1, step: 1, value: values.way },
  { key: 'glass', label: '렌즈 속의 빠르기', min: 0.3, max: 1.8, step: 0.1, value: values.glass },
  { key: 'land', label: '훑기 (0 들판 · 1 미로)', min: 0, max: 1, step: 1, value: values.land },
  { key: 'again', label: '다시 (바꿀 때마다)', min: 0, max: 1, step: 1, value: values.again },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 번지는 불
  hill: { scene: 1 }, // 닿은 때의 언덕
  cell: { scene: 2 }, // 칸 하나
  order: { scene: 3 }, // 이른 것부터
  compare: { scene: 4, way: 1 }, // 칸을 따라 걷기와 견주기
  speed: { scene: 5 }, // 빠르기가 다르면
  path: { scene: 6 }, // 길 찾기
  shape: { scene: 7 }, // 거리 재기
  sweep: { scene: 8 }, // 줄 세우지 않기
  free: {},
}

let restart = true
export function setParam(key: string, value: number): void {
  if (!(key in values)) return
  const k = key as keyof typeof values
  if (values[k] !== value) restart = true
  values[k] = value
}

let d: Draw | null = null
let last = 0
let clock = 0
let m: March | null = null // 이 장면의 판
let spot: [number, number] = [0, 0] // 손가락으로 고른 자리 (칸)
let picture: Uint8ClampedArray<ArrayBuffer> | null = null
let count = 0
let changed: number[] = []
let blobs: [number, number][] = []

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  d = createDraw(canvas, device, gpu)
  last = clock = 0
  restart = true
}

type Lines = [string, string]
const area = (d: Draw, foot = 8): Box => {
  const top = under(d, 2)
  return { x: 12 * d.dpr, y: top, w: d.w - 24 * d.dpr, h: d.h - top - foot * d.dpr }
}
const NX = 200
const NY = 120
const H = 1 / 100 // 판의 가로가 2
const land = (speed: (i: number, j: number) => number, nx = NX, ny = NY, h = H): Land => ({ nx, ny, h, speed: Float32Array.from({ length: nx * ny }, (_, k) => speed(k % nx, Math.floor(k / nx))) })

/** 누르고 있으면 판의 그 칸을 고른다. */
function pick(d: Draw, b: Box, nx = NX, ny = NY): boolean {
  const p = d.pointer
  const [i, j] = [Math.floor(((p.x - b.x) / b.w) * nx), Math.floor(((p.y - b.y) / b.h) * ny)]
  if (!p.down || i < 0 || j < 0 || i >= nx || j >= ny || (i === spot[0] && j === spot[1])) return false
  spot = [i, j]
  return true
}

const NIGHT: Color = [0.08, 0.1, 0.15]
const WALL: Color = [0.42, 0.45, 0.53]
/** 닿은 때를 띠로 칠한다. now 보다 늦은 곳은 땅의 색 그대로 둔다. */
function paint(march: March, now: number, band: number, ground: (k: number) => Color): Uint8ClampedArray<ArrayBuffer> {
  const { time } = march
  const out = new Uint8ClampedArray(time.length * 4)
  for (let k = 0; k < time.length; k++) {
    const t = time[k]!
    let c = ground(k)
    if (t <= now) {
      const f = t / band
      const line = f - Math.floor(f)
      const base = mix([1, 0.86, 0.42], [0.45, 0.12, 0.4], Math.min(1, t / 2.6))
      c = mix(mix(c, base, 0.72), [0.05, 0.05, 0.09], line < 0.14 ? 0.55 : 0)
      if (now - t < 0.035) c = [1, 0.97, 0.8]
    }
    for (let n = 0; n < 3; n++) out[k * 4 + n] = c[n]! * 255
    out[k * 4 + 3] = 255
  }
  return out
}

// ── 0: 번지는 불 ─────────────────────────────────────────
const forest = () =>
  land((i, j) => {
    const [x, y] = [i / NX, j / NY]
    // 세로로 선 강 둘. 다리가 하나씩 있다
    if (Math.abs(x - 0.34) < 0.018 && Math.abs(y - 0.72) > 0.07) return 0
    if (Math.abs(x - 0.68 - 0.04 * Math.sin(y * 7)) < 0.018 && Math.abs(y - 0.25) > 0.07) return 0
    const swamp = Math.hypot((x - 0.51) * 1.7, y - 0.45) < 0.19 + 0.03 * Math.sin(Math.atan2(y - 0.45, x - 0.51) * 5)
    return swamp ? 0.35 : 1
  })
function drawFire(d: Draw): Lines {
  const b = fit(area(d), NX / NY)
  if (!m) spot = [24, 60]
  if (pick(d, b) || !m) {
    const ground = m?.land ?? forest()
    const k = spot[1] * NX + spot[0]
    if (ground.speed[k]! > 0 || !m) {
      m = marchAll(ground, [[k, 0]])
      clock = 0
    }
  }
  const { speed } = m!.land
  const end = m!.time.reduce((a, v) => (Number.isFinite(v) ? Math.max(a, v) : a), 0)
  const now = Math.min(end, (clock * 0.55) % (end + 1.4))
  picture = paint(m!, now, 0.12, (k) => (speed[k] === 0 ? [0.2, 0.42, 0.66] : speed[k]! < 1 ? [0.17, 0.26, 0.2] : [0.12, 0.2, 0.16]))
  d.image('fire', picture, NX, NY, b)
  d.circle(b.x + ((spot[0] + 0.5) / NX) * b.w, b.y + ((spot[1] + 0.5) / NY) * b.h, 5, COLORS.red)
  frameBox(d, b, COLORS.axis, 1)
  return ['불이 번진다 (파랑은 강 · 어두운 풀밭에서는 느리다)', `지금 ${now.toFixed(2)} · 누르면 거기서 불이 붙는다 · 띠 하나가 같은 시간`]
}

// ── 1: 닿은 때의 언덕 ────────────────────────────────────
function drawHill(d: Draw): Lines {
  const b = area(d, 24)
  const slow = (x: number) => (x > 1.2 && x < 2.2 ? values.mud : 1)
  const pts: [number, number][] = [[0, 0]]
  for (let x = 0, t = 0; x < 4; x += 0.02) {
    t += 0.02 / slow(x + 0.01)
    pts.push([x + 0.02, t])
  }
  const end = pts.at(-1)![1]
  const [top, road] = split(b, 0.76, 6 * d.dpr, false)
  const c = chart(d, top, [0, 4], [0, 10], [])
  const now = Math.min(end, (clock * 1.7) % (end + 1.5))
  rect(d, { x: c.X(1.2), y: b.y, w: c.X(2.2) - c.X(1.2), h: b.h }, fade(COLORS.purple, 0.16))
  c.curve(pts, COLORS.yellow, 3)
  const at = pts.find((p) => p[1] >= now) ?? pts.at(-1)!
  d.line(top.x, c.Y(now), c.X(at[0]), c.Y(now), fade(COLORS.text, 0.4), 1.2)
  d.line(c.X(at[0]), c.Y(now), c.X(at[0]), road.y + road.h, fade(COLORS.text, 0.4), 1.2)
  d.circle(c.X(at[0]), c.Y(now), 5, COLORS.text)
  rect(d, road, [0.12, 0.2, 0.16])
  rect(d, { x: c.X(1.2), y: road.y, w: c.X(2.2) - c.X(1.2), h: road.h }, [0.24, 0.2, 0.33])
  rect(d, { ...road, w: c.X(at[0]) - road.x }, fade([1, 0.62, 0.3], 0.75))
  d.label(top.x + 6 * d.dpr, top.y + 11 * d.dpr, '닿은 때', COLORS.dim, 'l')
  d.label(b.x + b.w - 4 * d.dpr, b.y + b.h + 11 * d.dpr, '자리', COLORS.dim, 'r')
  d.label((c.X(1.2) + c.X(2.2)) / 2, b.y + b.h + 11 * d.dpr, `빠르기 ${values.mud.toFixed(2)}`, COLORS.purple)
  return ['불의 앞머리가 지나간 때를 자리마다 적는다', `느린 곳에서는 언덕이 가파르다 · 비탈 ${(1 / slow(at[0])).toFixed(1)} = 1 ÷ 빠르기 ${slow(at[0]).toFixed(2)}`]
}

// ── 2: 칸 하나 ───────────────────────────────────────────
function drawCell(d: Draw): Lines {
  const b = area(d, 10)
  const s = Math.min(b.h * 0.72, b.w * 0.34)
  const x0 = b.x + b.w * 0.32
  const y1 = b.y + b.h - 20 * d.dpr
  const { a, b: low } = values
  const t = arrive(a, low, 1)
  const both = Math.abs(a - low) < 1
  // 왼쪽 이웃 (0, 1), 아래 이웃 (1, 0), 구할 칸 (1, 1). 줄은 왼쪽 위를 뺀 셋
  const P = (x: number, y: number): [number, number] => [x0 + x * s, y1 - y * s]
  const [gx, gy] = both ? [t - a, t - low] : a < low ? [1, 0] : [0, 1]
  // 물결의 앞머리: 닿은 때가 now 인 곧은 줄
  const now = Math.min(a, low) - 0.4 + ((clock * 0.45) % (t - Math.min(a, low) + 0.9))
  const line = (level: number, color: Color, w: number) => {
    // gx*(x-1) + gy*(y-1) = level - t
    const [cx, cy] = [1 + gx * (level - t), 1 + gy * (level - t)]
    const [p, q] = [P(cx - gy * 1.5, cy + gx * 1.5), P(cx + gy * 1.5, cy - gx * 1.5)]
    d.line(p[0], p[1], q[0], q[1], color, w)
  }
  for (let k = -8; k <= 4; k++) line(t + k * 0.25, fade(COLORS.blue, 0.16), 1.2)
  if (now <= t + 0.1) line(now, COLORS.blue, 3)
  rect(d, { x: 0, y: 0, w: d.w, h: b.y - 4 * d.dpr }, COLORS.bg) // 설명 글자 위로 지나간 줄을 덮는다
  const [me, left, down] = [P(1, 1), P(0, 1), P(1, 0)]
  d.line(left[0], left[1], me[0], me[1], COLORS.axis, 2)
  d.line(down[0], down[1], me[0], me[1], COLORS.axis, 2)
  const len = Math.hypot(gx, gy)
  d.arrow(me[0] - (gx / len) * s * 0.55, me[1] + (gy / len) * s * 0.55, me[0] - (gx / len) * s * 0.1, me[1] + (gy / len) * s * 0.1, COLORS.yellow, 2.5)
  const dot = (p: [number, number], text: string, color: Color, align: 'l' | 'r') => {
    d.circle(p[0], p[1], 8, color)
    d.label(p[0] + (align === 'l' ? 14 : -14) * d.dpr, p[1], text, color, align)
  }
  dot(left, `왼쪽 ${a.toFixed(2)}`, COLORS.green, 'r')
  dot(down, `아래 ${low.toFixed(2)}`, COLORS.green, 'l')
  dot(me, `나 ${t.toFixed(2)}`, COLORS.yellow, 'l')
  const one = Math.min(a, low) + 1
  return ['이웃 둘이 닿은 때에서 내가 닿을 때를 셈한다', both ? `둘을 다 보면 ${t.toFixed(2)} · 빠른 이웃 하나만 보면 ${one.toFixed(2)}` : `때가 너무 벌어져 빠른 이웃 하나만 본다: ${t.toFixed(2)}`]
}

// ── 3: 이른 것부터 ───────────────────────────────────────
const [CX, CY] = [26, 13]
function drawOrder(d: Draw): Lines {
  if (!m) {
    const ground = land((i, j) => (i === 9 && j < 9 ? 0 : i > 15 && i < 21 && j > 5 ? 0.45 : 1), CX, CY, 1)
    m = begin(ground, [[6 * CX + 4, 0]])
    count = 0
  }
  while (count < clock * 14 - 4 && m.heap.length) {
    advance(m)
    count++
  }
  if (!m.heap.length && clock * 14 - 4 > count + 40) {
    m = null
    clock = 0
    return drawOrder(d)
  }
  const b = area(d)
  const g = gridIn(CX, CY, b.x, b.y, b.w, b.h)
  const gap = Math.min(d.dpr, g.cell * 0.08)
  // 힙의 맨 앞은 굳은 칸일 수도 있으므로 어림한 칸에서 가장 이른 것을 찾는다
  let first = -1
  m.state.forEach((s, k) => s === FRONT && (first < 0 || m!.time[k]! < m!.time[first]!) && (first = k))
  for (let k = 0; k < CX * CY; k++) {
    const [x, y] = g.toPx(k % CX, Math.floor(k / CX))
    const s = m.state[k]
    const wall = m.land.speed[k] === 0
    const slow = m.land.speed[k]! < 1
    const c: Color = wall ? WALL : k === first ? COLORS.text : s === DONE ? fade(COLORS.green, 0.62) : s === FRONT ? fade(COLORS.yellow, 0.75) : slow ? [0.17, 0.14, 0.24] : [0.1, 0.11, 0.16]
    rect(d, { x: x + gap, y: y + gap, w: g.cell - 2 * gap, h: g.cell - 2 * gap }, c)
    if (s !== 0 && !wall && g.cell > 22 * d.dpr) d.label(x + g.cell / 2, y + g.cell / 2, m.time[k]!.toFixed(1), k === first ? COLORS.bg : COLORS.text, 'c', g.cell > 30 * d.dpr ? 0.85 : 0.7)
  }
  return ['초록은 굳었다 · 노랑은 어림 · 흰 칸이 다음에 굳을 가장 이른 칸', `굳은 칸 ${m.done} / ${m.land.speed.filter((v) => v > 0).length} · 보라색 땅은 느리다`]
}

// ── 4: 칸을 따라 걷기와 견주기 ───────────────────────────
function drawCompare(d: Draw): Lines {
  const n = 81
  if (!m) m = marchAll(land(() => 1, n, n, 2 / (n - 1)), [[40 * n + 40, 0]], values.way ? alongEdges : fromNeighbours)
  const b = fit(area(d), 1)
  rect(d, b, NIGHT)
  const k = b.w / (n - 1)
  const field = { nx: n, ny: n, h: 1, phi: m.time }
  for (let r = 0.2; r < 1; r += 0.2) {
    d.ring(b.x + b.w / 2, b.y + b.h / 2, (r * b.w) / 2 / d.dpr, fade(COLORS.text, 0.4), 1.5)
    contour(field, r, (x0, y0, x1, y1) => d.line(b.x + x0 * k, b.y + y0 * k, b.x + x1 * k, b.y + y1 * k, values.way ? COLORS.red : COLORS.green, 2.4))
  }
  frameBox(d, b, COLORS.axis, 1)
  let worst = 0
  m.time.forEach((t, q) => {
    const r = Math.hypot((q % n) - 40, Math.floor(q / n) - 40) / 40
    if (r > 0.3) worst = Math.max(worst, t / r - 1)
  })
  return [values.way ? '칸을 따라서만 걸으면 마름모가 된다' : '이웃 둘을 함께 보면 동그랗다', `흐린 동그라미가 정답 · 가장 많이 늦은 곳 ${(worst * 100).toFixed(1)}%`]
}

// ── 5: 빠르기가 다르면 ───────────────────────────────────
const inLens = (i: number, j: number) => Math.hypot((i - 78) / 24, (j - 60) / 42) < 1
function drawSpeed(d: Draw): Lines {
  if (!m) {
    const flat = Array.from({ length: NY }, (_, j) => [j * NX, 0] as const)
    m = marchAll(land((i, j) => (inLens(i, j) ? values.glass : 1)), flat)
  }
  const b = fit(area(d), NX / NY)
  const end = 2.2
  const now = Math.min(end, (clock * 0.6) % (end + 0.8))
  d.image('lens', paint(m, now, 0.1, (k) => (inLens(k % NX, Math.floor(k / NX)) ? [0.22, 0.34, 0.44] : NIGHT)), NX, NY, b)
  // 물결의 앞머리에 늘 곧은 줄, 곧 길
  for (let j = 18; j <= 102; j += 14) {
    const path = trace(m.land, m.time, NX - 3, j)
    d.polyline(path.flatMap(([x, y]) => [b.x + ((x + 0.5) / NX) * b.w, b.y + ((y + 0.5) / NY) * b.h]), fade(COLORS.text, 0.75), 1.6)
  }
  frameBox(d, b, COLORS.axis, 1)
  return [`가운데 렌즈에서는 빠르기가 ${values.glass.toFixed(1)}배`, `왼쪽에서 곧은 물결이 들어온다 · 흰 줄은 가장 빨리 온 길`]
}

// ── 6: 길 찾기 ───────────────────────────────────────────
/** 늘 같은 미로. 통로와 벽이 번갈아 있고, 몇 군데를 더 터 둔다. */
function maze(cols: number, rows: number): boolean[] {
  const w = cols * 2 + 1
  const open = new Array<boolean>(w * (rows * 2 + 1)).fill(false)
  let s = 11
  const dice = () => (s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff
  const stack = [0]
  const seen = new Set([0])
  const at = (c: number) => (Math.floor(c / cols) * 2 + 1) * w + (c % cols) * 2 + 1
  open[at(0)] = true
  while (stack.length) {
    const c = stack.at(-1)!
    const [x, y] = [c % cols, Math.floor(c / cols)]
    const next = [x > 0 ? c - 1 : -1, x < cols - 1 ? c + 1 : -1, y > 0 ? c - cols : -1, y < rows - 1 ? c + cols : -1].filter((q) => q >= 0 && !seen.has(q))
    if (!next.length) {
      stack.pop()
      continue
    }
    const q = next[Math.floor(dice() * next.length) % next.length]!
    open[(at(c) + at(q)) / 2] = open[at(q)] = true
    seen.add(q)
    stack.push(q)
  }
  for (let n = 0; n < 14; n++) {
    const y = 1 + Math.floor(dice() * (rows * 2 - 1))
    const x = 1 + Math.floor(dice() * (cols * 2 - 1))
    if (x % 2 !== y % 2) open[y * w + x] = true
  }
  return open
}
const mazeLand = () => {
  const [cols, rows] = [10, 6]
  const open = maze(cols, rows)
  const w = cols * 2 + 1
  // 벽은 얇게, 통로는 넓게
  const cell = (v: number, size: number, n: number) => {
    const u = (v / size) * n
    const f = u - Math.floor(u)
    return f < 0.12 ? Math.floor(u) * 2 : f > 0.88 ? Math.floor(u) * 2 + 2 : Math.floor(u) * 2 + 1
  }
  return land((i, j) => (open[cell(j + 0.5, NY, rows) * w + cell(i + 0.5, NX, cols)] ? 1 : 0))
}
function drawPath(d: Draw): Lines {
  if (!m) {
    m = marchAll(mazeLand(), [[Math.floor(NY / 12) * NX + 10, 0]])
    spot = [NX - 11, NY - 11]
  }
  const b = fit(area(d), NX / NY)
  pick(d, b)
  const { speed } = m.land
  if (!picture) picture = paint(m, 1e9, 0.25, (k) => (speed[k] ? NIGHT : WALL))
  d.image('maze', picture, NX, NY, b)
  const path = trace(m.land, m.time, spot[0], spot[1])
  const flat = path.flatMap(([x, y]) => [b.x + ((x + 0.5) / NX) * b.w, b.y + ((y + 0.5) / NY) * b.h])
  d.polyline(flat, COLORS.bg, 5)
  d.polyline(flat, COLORS.text, 2.6)
  d.circle(b.x + (10.5 / NX) * b.w, b.y + ((Math.floor(NY / 12) + 0.5) / NY) * b.h, 6, COLORS.green)
  d.circle(flat[0]!, flat[1]!, 6, COLORS.red)
  const walker = Math.floor((clock * 90) % path.length)
  const [px, py] = path[path.length - 1 - walker]!
  d.circle(b.x + ((px + 0.5) / NX) * b.w, b.y + ((py + 0.5) / NY) * b.h, 4.5, COLORS.yellow)
  const t = m.time[spot[1] * NX + spot[0]]!
  return ['초록에서 판 전체에 닿는 때를 한 번 셈해 두었다', Number.isFinite(t) ? `붉은 점까지 ${t.toFixed(2)} · 누른 곳에서 비탈을 거꾸로 내려가면 가장 빠른 길` : '벽 속이다 · 통로를 눌러 보자']
}

// ── 7: 거리 재기 ─────────────────────────────────────────
function drawShape(d: Draw): Lines {
  const b = fit(area(d), NX / NY)
  if (!m) blobs = Array.from({ length: 40 }, (_, k) => [64 + k * 1.8, 62 - 26 * Math.sin((k / 39) * Math.PI * 2)])
  if (pick(d, b) || !m) {
    if (m) blobs.push([...spot])
    if (blobs.length > 400) blobs.shift()
    const near = new Map<number, number>()
    const R = 7
    for (const [x, y] of blobs)
      for (let j = Math.max(0, Math.ceil(y - R)); j <= Math.min(NY - 1, y + R); j++) for (let i = Math.max(0, Math.ceil(x - R)); i <= Math.min(NX - 1, x + R); i++) if (Math.hypot(i - x, j - y) <= R) near.set(j * NX + i, 0)
    m = marchAll(land(() => 1), [...near])
    const inside = near
    picture = paint(m, 1e9, 0.08, () => NIGHT)
    for (const k of inside.keys()) picture.set([244, 246, 252, 255], k * 4)
  }
  d.image('shape', picture!, NX, NY, b)
  frameBox(d, b, COLORS.axis, 1)
  const p = d.pointer
  const [i, j] = [Math.floor(((p.x - b.x) / b.w) * NX), Math.floor(((p.y - b.y) / b.h) * NY)]
  const on = i >= 0 && j >= 0 && i < NX && j < NY
  return ['흰 모양의 칸을 모두 0에서 출발시킨다', on ? `이 자리에서 모양까지 ${m!.time[j * NX + i]!.toFixed(2)} · 끌면 덧그린다` : '빠르기가 1이면 닿은 때가 곧 거리다 · 끌면 덧그린다']
}

// ── 8: 줄 세우지 않기 ────────────────────────────────────
function drawSweep(d: Draw): Lines {
  if (!m) {
    const ground = values.land ? mazeLand() : forest()
    const k = values.land ? Math.floor(NY / 12) * NX + 10 : 60 * NX + 100
    m = { ...begin(ground, []), time: new Float64Array(NX * NY).fill(Infinity) }
    m.time[k] = 0
    count = 0
    changed = []
    picture = null
  }
  const pace = values.land ? 3 : 1.1
  while (changed.at(-1) !== 0 && count < clock * pace - 0.6) changed.push(sweep(m.land, m.time, count++ % 4))
  if (changed.at(-1) === 0 && clock * pace > count + 5) {
    m = null
    clock = 0
    return drawSweep(d)
  }
  const boxes = split(area(d), 0.72, 12 * d.dpr)
  const b = fit(boxes[0], NX / NY)
  const { speed } = m.land
  d.image('sweep', paint(m, 1e9, 0.12, (k) => (speed[k] === 0 ? WALL : NIGHT)), NX, NY, b)
  frameBox(d, b, COLORS.axis, 1)
  // 지금 훑는 방향
  const way = (count + 3) % 4
  const [sx, sy] = [[1, 1], [-1, 1], [-1, -1], [1, -1]][way]!
  const [mx, my] = [b.x + b.w / 2, b.y + b.h / 2]
  if (count && changed.at(-1) !== 0) d.arrow(mx - sx! * b.w * 0.28, my - sy! * b.h * 0.28, mx + sx! * b.w * 0.28, my + sy! * b.h * 0.28, COLORS.text, 4)
  const c = boxes[1]
  const shown = changed.slice(-24)
  const w = c.w / Math.max(6, shown.length)
  rect(d, c, [0.075, 0.085, 0.12])
  shown.forEach((v, i) => {
    const h = (c.h - 18 * d.dpr) * (Math.log10(v + 1) / Math.log10(NX * NY))
    rect(d, { x: c.x + i * w + w * 0.12, y: c.y + c.h - h, w: w * 0.76, h }, fade(COLORS.yellow, 0.75))
  })
  d.label(c.x + c.w / 2, c.y + 9 * d.dpr, '바뀐 칸 수', COLORS.dim)
  return [`판 전체를 네 방향으로 번갈아 훑는다 · ${count}번째`, changed.at(-1) === 0 ? `더 바뀌는 칸이 없다: ${count - 1}번 만에 끝` : `이번에 바뀐 칸 ${(changed.at(-1) ?? 0).toLocaleString()}`]
}

export function frame(time: number): void {
  if (!d) return
  clock += Math.max(0, Math.min(time - last, 0.05))
  last = time
  if (restart) {
    m = null
    picture = null
    clock = 0
    restart = false
  }
  d.begin()
  const [a, b] = [drawFire, drawHill, drawCell, drawOrder, drawCompare, drawSpeed, drawPath, drawShape, drawSweep][values.scene]!(d)
  info(d, 0, a)
  info(d, 1, b)
  d.end()
}

export function dispose(): void {
  d?.dispose()
  d = null
  m = null
  picture = null
}
