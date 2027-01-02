// 공간 해시와 모턴 순서: 가까운 점 찾기를 칸, 해시, 줄 세우기로 빠르게 한다.
//   neighbors.ts  모두와 견주기, 세어서 줄 세우기, 칸, 해시, 모턴과 힐베르트 (글 끝에 실린다)
//   index.ts      장면과 그림
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import { chart, escapeHtml, fade, fit, frameBox, info, rect, under, type Box } from '../_shared/figure'
import { viridis } from '../colormaps/colormap'
import { bin, brute, grid, hash, jumps, morton, near, nearHashed, pairs, path, rank, reorder, spans, table, type Curve, type Points } from './neighbors'
import code from './neighbors.ts?raw'
import notesHtml from './notes.md'

export const notes = notesHtml.replace('{{code}}', () => escapeHtml(code.trim()))

const values = { scene: 0, way: 1, count: 1200, near: 8, cell: 1, stage: 3, table: 8, level: 3, curve: 1 }

export const params: readonly ParamDef[] = [
  { key: 'scene', label: '장면 (0 이웃 찾기 · 1 모두와 견주기 · 2 칸의 크기 · 3 세어서 줄 세우기 · 4 해시 · 5 모턴 순서 · 6 차례와 자리 · 7 빠르기)', min: 0, max: 7, step: 1, value: values.scene },
  { key: 'way', label: '이웃 찾기 (0 모두와 견준다 · 1 칸에 담는다 · 2 해시 표에 담는다)', min: 0, max: 2, step: 1, value: values.way },
  { key: 'count', label: '점의 수', min: 100, max: 4000, step: 100, value: values.count },
  { key: 'near', label: '반지름: 이웃이 평균 몇 개가 되게 잡나', min: 2, max: 40, step: 1, value: values.near },
  { key: 'cell', label: '칸의 한 변 (반지름의 몇 배)', min: 0.5, max: 4, step: 0.5, value: values.cell },
  { key: 'stage', label: '세어서 줄 세우기 (0 칸 번호 · 1 센다 · 2 더한다 · 3 넣는다)', min: 0, max: 3, step: 1, value: values.stage },
  { key: 'table', label: '해시: 표의 자리 수 (2의 몇 제곱 바로 위의 소수)', min: 4, max: 12, step: 1, value: values.table },
  { key: 'level', label: '모턴 순서: 한 변의 칸 수 (2의 몇 제곱)', min: 1, max: 6, step: 1, value: values.level },
  { key: 'curve', label: '차례 (0 한 줄씩 · 1 모턴 · 2 힐베르트)', min: 0, max: 2, step: 1, value: values.curve },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 이웃 찾기
  all: { scene: 1, count: 300 }, // 모두와 견주기
  cell: { scene: 2 }, // 칸에 담기
  sort: { scene: 3, stage: 0 }, // 세어서 줄 세우기
  hash: { scene: 4 }, // 해시
  morton: { scene: 5 }, // 비트를 번갈아 끼운다
  local: { scene: 6 }, // 차례와 자리
  speed: { scene: 7 }, // 빠르기
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

let canvasRef: HTMLCanvasElement
let deviceRef: GPUDevice
let gpuRef: GpuContext
let d: Draw | null = null
let last = 0
let clock = 0

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  canvasRef = canvas
  deviceRef = device
  gpuRef = gpu
  last = clock = 0
}

// ── 떠다니는 점들 ────────────────────────────────────────
let seed = 11
const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
function scatter(n: number): Points {
  return { x: Float32Array.from({ length: n }, random), y: Float32Array.from({ length: n }, random), n }
}
let cloud: Points = scatter(0)
let drift = new Float32Array(0)
function points(n: number, dt: number): Points {
  if (cloud.n !== n) {
    seed = 11
    cloud = scatter(n)
    drift = Float32Array.from({ length: 2 * n }, () => (random() - 0.5) * 0.05)
  }
  for (let i = 0; i < n; i++) {
    for (const [at, k] of [[cloud.x, 2 * i], [cloud.y, 2 * i + 1]] as const) {
      at[i] = at[i]! + drift[k]! * dt
      if (at[i]! < 0 || at[i]! > 1) {
        drift[k] = -drift[k]!
        at[i] = Math.max(0, Math.min(1, at[i]!))
      }
    }
  }
  return cloud
}
const radius = (n: number) => Math.sqrt(values.near / (Math.PI * n))

const NIGHT: Color = [0.075, 0.085, 0.12]
type Lines = [string, string]
const board = (dr: Draw, lines = 2): Box => {
  const top = under(dr, lines)
  return fit({ x: 12 * dr.dpr, y: top, w: dr.w - 24 * dr.dpr, h: dr.h - top - 10 * dr.dpr }, 1)
}
/** 손가락이 판 위에 있으면 그 자리, 아니면 천천히 돌아다니는 자리. */
function finger(dr: Draw, b: Box): [number, number] {
  const [x, y] = [(dr.pointer.x - b.x) / b.w, (dr.pointer.y - b.y) / b.h]
  if (x >= 0 && x <= 1 && y >= 0 && y <= 1) return [x, y]
  return [0.5 + 0.34 * Math.cos(clock * 0.31), 0.5 + 0.34 * Math.sin(clock * 0.47)]
}
const num = (v: number) => Math.round(v).toLocaleString('ko-KR')

/** 2의 4제곱부터 12제곱까지, 그 바로 위의 소수. 표의 크기가 소수일 때 칸이 고르게 퍼진다. */
const PRIMES = [17, 37, 67, 131, 257, 521, 1031, 2053, 4099]

// ── 0, 2, 4: 한 점의 이웃 찾기 ───────────────────────────
function drawSearch(dr: Draw, dt: number): Lines {
  const b = board(dr)
  rect(dr, b, NIGHT)
  const n = values.count
  const p = points(n, dt)
  const r = radius(n)
  const [qx, qy] = finger(dr, b)
  const way = values.scene === 2 ? 1 : values.scene === 4 ? 2 : values.way
  const cell = r * (values.scene === 2 ? values.cell : 1)
  const state = new Uint8Array(n) // 0 보지 않음 · 1 견줌 · 2 이웃
  const tried = (i: number) => (state[i] = Math.max(state[i]!, 1))
  const found = (i: number) => (state[i] = 2)
  const g = grid(p, cell, 1, 1)
  const reach = Math.ceil(r / cell)
  const X = (v: number) => b.x + v * b.w
  const Y = (v: number) => b.y + v * b.h
  let tests = 0
  let lines: Lines
  if (way === 0) {
    for (let i = 0; i < n; i++) {
      tried(i)
      if (Math.hypot(p.x[i]! - qx, p.y[i]! - qy) < r) found(i)
    }
    tests = n
    lines = [`점 ${num(n)}개 · 모두와 견준다`, '']
  } else if (way === 1) {
    tests = near(g, p, qx, qy, r, found, tried)
    // 칸의 줄과 살펴본 칸
    if (g.nx <= 90) for (let k = 1; k < g.nx; k++) {
      dr.line(X(k * cell), b.y, X(k * cell), b.y + b.h, fade(COLORS.grid, 0.8), 1)
      dr.line(b.x, Y(k * cell), b.x + b.w, Y(k * cell), fade(COLORS.grid, 0.8), 1)
    }
    const [cx, cy] = [Math.min(g.nx - 1, Math.floor(qx / cell)), Math.min(g.ny - 1, Math.floor(qy / cell))]
    const [x0, y0, x1, y1] = [Math.max(0, cx - reach) * cell, Math.max(0, cy - reach) * cell, Math.min(1, (cx + reach + 1) * cell), Math.min(1, (cy + reach + 1) * cell)]
    rect(dr, { x: X(x0), y: Y(y0), w: (x1 - x0) * b.w, h: (y1 - y0) * b.h }, fade(COLORS.blue, 0.13))
    frameBox(dr, { x: X(x0), y: Y(y0), w: (x1 - x0) * b.w, h: (y1 - y0) * b.h }, fade(COLORS.blue, 0.8), 1.5)
    const side = 2 * reach + 1
    lines = [values.scene === 2 ? `칸의 한 변 = 반지름의 ${values.cell}배 · 둘레 ${side}×${side}칸을 본다 · 칸은 모두 ${num(g.nx * g.ny)}개` : `점 ${num(n)}개 · 칸에 담아 둘레 ${side}×${side}칸만 본다`, '']
  } else {
    const size = PRIMES[values.table - 4]!
    const t = table(p, cell, size)
    tests = nearHashed(t, p, qx, qy, r, found, tried)
    // 손가락이 있는 칸과 같은 자리를 쓰는 칸들
    const [cx, cy] = [Math.floor(qx / cell), Math.floor(qy / cell)]
    const slot = hash(cx, cy, size)
    let twins = 0
    for (let iy = 0; iy < g.ny; iy++)
      for (let ix = 0; ix < g.nx; ix++)
        if (hash(ix, iy, size) === slot) {
          const own = ix === cx && iy === cy
          if (!own) twins++
          rect(dr, { x: X(ix * cell), y: Y(iy * cell), w: cell * b.w, h: cell * b.h }, fade(own ? COLORS.blue : COLORS.purple, own ? 0.3 : 0.38))
        }
    const honest = near(g, p, qx, qy, r, () => undefined)
    lines = [`표의 자리 ${num(size)}개 · 보라색은 손가락이 있는 칸과 같은 자리에 든 먼 칸 (${twins}개)`, `견준 점 ${num(tests)}개 · 그 가운데 먼 칸에서 섞여 든 점 ${num(Math.max(0, tests - honest))}개`]
  }
  let hits = 0
  for (let i = 0; i < n; i++) {
    const s = state[i]!
    if (s === 2) hits++
    const big = n > 2500 ? 0.75 : 1
    dr.circle(X(p.x[i]!), Y(p.y[i]!), (s === 2 ? 3.4 : s === 1 ? 2.6 : 1.7) * big, s === 2 ? COLORS.yellow : s === 1 ? COLORS.blue : fade(COLORS.dim, 0.75))
  }
  dr.ring(X(qx), Y(qy), (r * b.w) / dr.dpr, COLORS.text, 1.5)
  frameBox(dr, b, COLORS.axis, 1)
  if (!lines[1]) lines[1] = `견준 점 ${num(tests)}개(파랑) · 그 가운데 이웃 ${num(hits)}개(노랑)`
  else lines[1] += ` · 이웃 ${num(hits)}개`
  return lines
}

// ── 1: 모두와 견주기 ─────────────────────────────────────
function drawAll(dr: Draw, dt: number): Lines {
  const b = board(dr)
  rect(dr, b, NIGHT)
  const n = values.count
  const p = points(n, dt)
  const r = radius(n)
  const g = grid(p, r, 1, 1)
  let found = 0
  for (let i = 0; i < n; i++)
    near(g, p, p.x[i]!, p.y[i]!, r, (j) => {
      if (j <= i) return
      found++
      dr.line(b.x + p.x[i]! * b.w, b.y + p.y[i]! * b.h, b.x + p.x[j]! * b.w, b.y + p.y[j]! * b.h, fade(COLORS.yellow, 0.75), 1.2)
    })
  for (let i = 0; i < n; i++) dr.circle(b.x + p.x[i]! * b.w, b.y + p.y[i]! * b.h, n > 1500 ? 1.4 : 2.2, COLORS.text)
  frameBox(dr, b, COLORS.axis, 1)
  const tests = (n * (n - 1)) / 2
  return [`점 ${num(n)}개 · 모두와 견주면 ${num(tests)}번`, `그 가운데 이웃인 쌍(노란 줄)은 ${num(found)}개 · 견준 것의 ${((100 * found) / tests).toFixed(2)}%`]
}

// ── 3: 세어서 줄 세우기 ──────────────────────────────────
const TOY = { nx: 4, ny: 3, at: [[0.62, 0.2], [0.1, 0.7], [0.88, 0.85], [0.3, 0.12], [0.55, 0.55], [0.15, 0.25], [0.7, 0.62], [0.93, 0.1], [0.35, 0.9], [0.66, 0.3], [0.05, 0.1], [0.8, 0.45]] as const }
const TINT: readonly Color[] = [COLORS.blue, COLORS.green, COLORS.yellow, COLORS.red, COLORS.purple, [0.4, 0.85, 0.85], [0.95, 0.6, 0.3], [0.7, 0.75, 0.9], [0.55, 0.9, 0.55], [0.95, 0.5, 0.75], [0.6, 0.7, 1], [0.9, 0.9, 0.5]]
function drawSort(dr: Draw): Lines {
  const top = under(dr, 2)
  const area: Box = { x: 12 * dr.dpr, y: top, w: dr.w - 24 * dr.dpr, h: dr.h - top - 10 * dr.dpr }
  const wide = area.w > area.h * 1.3
  const field = wide ? fit({ ...area, w: area.w * 0.42 }, 4 / 3) : fit({ ...area, h: area.h * 0.38 }, 4 / 3)
  const rows: Box = wide ? { x: area.x + area.w * 0.46, y: area.y, w: area.w * 0.54, h: area.h } : { x: area.x, y: area.y + area.h * 0.42, w: area.w, h: area.h * 0.58 }
  const keys = Int32Array.from(TOY.at, ([x, y]) => Math.floor(y * TOY.ny) * TOY.nx + Math.floor(x * TOY.nx))
  const { start, order } = bin(keys, TOY.nx * TOY.ny)
  const small = dr.compact ? 0.72 : 0.85
  rect(dr, field, NIGHT)
  for (let c = 0; c < 12; c++) {
    const box: Box = { x: field.x + ((c % 4) / 4) * field.w, y: field.y + (Math.floor(c / 4) / 3) * field.h, w: field.w / 4, h: field.h / 3 }
    rect(dr, box, fade(TINT[c]!, 0.13))
    frameBox(dr, box, COLORS.grid, 1)
    dr.label(box.x + 5 * dr.dpr, box.y + 10 * dr.dpr, `${c}`, fade(TINT[c]!, 0.9), 'l', small)
  }
  TOY.at.forEach(([x, y], i) => {
    dr.circle(field.x + x * field.w, field.y + y * field.h, 8, TINT[keys[i]!]!)
    dr.label(field.x + x * field.w, field.y + y * field.h, String.fromCharCode(97 + i), COLORS.bg, 'c', small)
  })
  // 배열 넷: 칸 번호, 센 수, 첫 자리, 줄 세운 결과
  const line = rows.h / 4
  const cellW = Math.min(rows.w / 13.2, line * 0.62)
  const strip = (row: number, title: string, items: readonly { text: string; color: Color; head?: string }[], on: boolean) => {
    const y = rows.y + row * line
    dr.label(rows.x, y + 9 * dr.dpr, title, on ? COLORS.text : fade(COLORS.dim, 0.5), 'l', small)
    if (!on) return
    items.forEach((item, k) => {
      const box: Box = { x: rows.x + k * cellW, y: y + line * 0.34, w: cellW - 2, h: Math.min(cellW, line * 0.46) }
      rect(dr, box, fade(item.color, 0.3))
      dr.label(box.x + box.w / 2, box.y + box.h / 2, item.text, COLORS.text, 'c', small)
      if (item.head) dr.label(box.x + box.w / 2, box.y + box.h + 8 * dr.dpr, item.head, COLORS.dim, 'c', small * 0.85)
    })
  }
  const stage = values.stage
  strip(0, '점마다 칸 번호 (놓인 차례 그대로)', [...keys].map((k, i) => ({ text: `${k}`, color: TINT[k]!, head: String.fromCharCode(97 + i) })), true)
  strip(1, '칸마다 몇 개인지 센다', Array.from({ length: 12 }, (_, c) => ({ text: `${start[c + 1]! - start[c]!}`, color: TINT[c]!, head: `${c}` })), stage >= 1)
  strip(2, '앞에서부터 더한다: 칸마다 첫 자리', Array.from({ length: 12 }, (_, c) => ({ text: `${start[c]!}`, color: TINT[c]!, head: `${c}` })), stage >= 2)
  strip(3, '그 자리에 차례로 넣는다', [...order].map((i, k) => ({ text: String.fromCharCode(97 + i), color: TINT[keys[i]!]!, head: `${k}` })), stage >= 3)
  return [
    ['점 12개, 칸 12개 · 점마다 자기가 든 칸의 번호를 적는다', '칸 번호마다 점이 몇 개인지 센다 · 점을 한 번 훑으면 된다', '센 수를 앞에서부터 더하면 칸마다 첫 자리가 나온다', '점을 다시 훑으며 자기 칸의 자리에 넣는다 · 같은 칸의 점이 한데 모였다'][stage]!,
    stage >= 3 ? `칸 6의 점은 ${start[6]}번 자리부터 ${start[7]}번 자리 앞까지 · 크기를 한 번도 견주지 않았다` : '단계를 하나씩 넘겨 보자',
  ]
}

// ── 5, 6: 차례를 따라 긋는 줄 ────────────────────────────
const cache = new Map<string, { mean: number; max: number; spans: number }>()
function drawCurve(dr: Draw): Lines {
  const b = board(dr)
  rect(dr, b, NIGHT)
  const compare = values.scene === 6
  const curve = (compare ? values.curve : 1) as Curve
  const side = 2 ** (compare ? 5 : values.level)
  const total = side * side
  const p = path(curve, side)
  const c = b.w / side
  const X = (ix: number) => b.x + (ix + 0.5) * c
  const Y = (iy: number) => b.y + (iy + 0.5) * c
  const [fx, fy] = finger(dr, b)
  const [hx, hy] = [Math.min(side - 1, Math.floor(fx * side)), Math.min(side - 1, Math.floor(fy * side))]
  let lines: Lines
  if (compare) {
    // 차례에서 이어진 64칸 (메모리의 한 토막) 이 판에서 어디인가
    const block = 64
    const here = Math.floor(rank(curve, side, hx, hy) / block)
    for (let k = here * block; k < (here + 1) * block; k++) rect(dr, { x: b.x + p[2 * k]! * c, y: b.y + p[2 * k + 1]! * c, w: c, h: c }, fade(COLORS.yellow, 0.32))
    const seen = new Set<number>()
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const [ix, iy] = [hx + dx, hy + dy]
        if (ix < 0 || iy < 0 || ix >= side || iy >= side) continue
        seen.add(Math.floor(rank(curve, side, ix, iy) / block))
      }
    frameBox(dr, { x: b.x + Math.max(0, hx - 1) * c, y: b.y + Math.max(0, hy - 1) * c, w: (Math.min(side, hx + 2) - Math.max(0, hx - 1)) * c, h: (Math.min(side, hy + 2) - Math.max(0, hy - 1)) * c }, COLORS.text, 2)
    const key = `${curve}`
    if (!cache.has(key)) cache.set(key, { ...jumps(curve, 64), spans: spans(curve, 64, block) })
    const m = cache.get(key)!
    lines = [`${['한 줄씩', '모턴 순서', '힐베르트 순서'][curve]} · 노란 칸은 차례에서 이어진 64칸 · 흰 네모 둘레 3×3칸은 지금 ${seen.size}토막에 걸친다`, `64×64칸에서: 둘레 3×3칸이 걸치는 토막 평균 ${m.spans.toFixed(2)} · 차례에서 이웃한 칸의 거리 평균 ${m.mean.toFixed(2)}칸, 가장 먼 것 ${m.max.toFixed(0)}칸`]
  } else {
    rect(dr, { x: b.x + hx * c, y: b.y + hy * c, w: c, h: c }, fade(COLORS.yellow, 0.35))
    const bits = Math.log2(side)
    const bin2 = (v: number) => v.toString(2).padStart(bits, '0')
    const code = morton(hx, hy)
    lines = [`가로 ${hx} = ${bin2(hx)} · 세로 ${hy} = ${bin2(hy)}`, `세로, 가로의 비트를 번갈아 끼우면 ${code.toString(2).padStart(2 * bits, '0')} = ${code}번째`]
  }
  for (let k = 1; k < total; k++) {
    const far = Math.abs(p[2 * k]! - p[2 * k - 2]!) + Math.abs(p[2 * k + 1]! - p[2 * k - 1]!) > 1
    dr.line(X(p[2 * k - 2]!), Y(p[2 * k - 1]!), X(p[2 * k]!), Y(p[2 * k + 1]!), fade(viridis(0.15 + (0.85 * k) / total) as unknown as Color, far && compare ? 0.45 : 0.95), side > 32 ? 1 : side > 8 ? 1.6 : 2.6)
  }
  if (side <= 8) for (let k = 0; k < total; k++) dr.label(X(p[2 * k]!), Y(p[2 * k + 1]!) - (side <= 4 ? 14 : 9) * dr.dpr, `${k}`, COLORS.dim, 'c', side <= 4 ? 0.9 : 0.68)
  frameBox(dr, b, COLORS.axis, 1)
  return lines
}

// ── 7: 실제로 재 본 빠르기 ───────────────────────────────
const SIZES = [1000, 2000, 4000, 8000, 16000, 32000, 64000, 128000, 256000]
type Way = 'all' | 'grid' | 'sorted'
const timed = new Map<string, number>()
const todo: { n: number; way: Way }[] = []
for (const way of ['grid', 'sorted', 'all'] as const) for (const n of SIZES) if (way !== 'all' || n <= 16000) todo.push({ n, way })
let made: { n: number; p: Points; s: Points } | null = null
function measure(): void {
  const job = todo.shift()
  if (!job) return
  const { n, way } = job
  if (made?.n !== n) {
    seed = 5
    const p = scatter(n)
    made = { n, p, s: reorder(p, Math.sqrt(8 / (Math.PI * n))) }
  }
  const r = Math.sqrt(8 / (Math.PI * n))
  let best = Infinity
  for (let k = 0; k < (n <= 16000 && way !== 'all' ? 5 : way === 'all' && n > 4000 ? 1 : 2); k++) {
    const t = performance.now()
    if (way === 'all') brute(made.p, r)
    else if (way === 'grid') pairs(grid(made.p, r, 1, 1), made.p, r)
    else pairs(grid(made.s, r, 1, 1), made.s, r)
    best = Math.min(best, performance.now() - t)
  }
  timed.set(`${way}${n}`, Math.max(best, 0.005))
  if (!todo.length) made = null
}
function drawSpeed(dr: Draw): Lines {
  measure()
  const top = under(dr, 2)
  const b: Box = { x: 44 * dr.dpr, y: top + 6 * dr.dpr, w: dr.w - 58 * dr.dpr, h: dr.h - top - 34 * dr.dpr }
  const c = chart(dr, b, [3, 5.45], [-2.2, 4.8], [-2, -1, 0, 1, 2, 3, 4])
  for (const e of [-2, -1, 0, 1, 2, 3, 4]) dr.label(b.x - 5 * dr.dpr, c.Y(e), e < 0 ? `${10 ** e}` : e >= 3 ? `${10 ** (e - 3)}초` : `${10 ** e}`, COLORS.dim, 'r', 0.75)
  for (const [e, text] of [[3, '1천'], [4, '1만'], [5, '10만']] as const) {
    dr.line(c.X(e), b.y, c.X(e), b.y + b.h, COLORS.grid, 1)
    dr.label(c.X(e), b.y + b.h + 11 * dr.dpr, text, COLORS.dim, 'c', 0.78)
  }
  dr.label(b.x + b.w, b.y + b.h + 11 * dr.dpr, '점의 수', COLORS.dim, 'r', 0.78)
  dr.label(b.x + 4 * dr.dpr, b.y + 9 * dr.dpr, '걸린 시간 (밀리초)', COLORS.dim, 'l', 0.78)
  const series = (way: Way) => SIZES.filter((n) => timed.has(`${way}${n}`)).map((n) => [Math.log10(n), Math.log10(timed.get(`${way}${n}`)!)] as const)
  // 모두와 견주기: 잰 곳까지는 실선, 그 뒤는 제곱으로 늘려 어림한 점선
  const all = series('all')
  const tail = all[all.length - 1]
  if (tail && timed.has('all16000')) {
    const dots: number[] = []
    for (let x = tail[0]; x <= 5.41; x += 0.03) dots.push(x)
    dots.forEach((x, k) => k % 2 || dr.line(c.X(x), c.Y(tail[1] + 2 * (x - tail[0])), c.X(x + 0.03), c.Y(tail[1] + 2 * (x + 0.03 - tail[0])), fade(COLORS.red, 0.7), 2))
  }
  c.curve(all, COLORS.red, 2.5)
  c.curve(series('grid'), COLORS.blue, 2.5)
  c.curve(series('sorted'), COLORS.green, 2.5)
  for (const [way, color] of [['all', COLORS.red], ['grid', COLORS.blue], ['sorted', COLORS.green]] as const) for (const [x, y] of series(way)) dr.circle(c.X(x), c.Y(y), 3, color)
  const ms = (v: number | undefined) => (v === undefined ? '재는 중' : v >= 1000 ? `${(v / 1000).toFixed(1)}초` : `${v >= 10 ? v.toFixed(0) : v.toFixed(1)}밀리초`)
  const top16 = timed.get('all16000')
  const guess = top16 === undefined ? undefined : top16 * (256000 / 16000) ** 2
  return [
    todo.length ? `재는 중 · ${todo.length}개 남았다 · 이웃은 평균 8개가 되게 반지름을 잡았다` : '빨강 모두와 견주기 · 파랑 칸에 담기 · 초록 모턴 순서로 놓고 칸에 담기 · 두 축 모두 열 배씩 는다',
    `점 25만 6천 개: 칸 ${ms(timed.get('grid256000'))} · 모턴 순서로 놓으면 ${ms(timed.get('sorted256000'))} · 모두와 견주면 어림 ${ms(guess)} (점선)`,
  ]
}

export function frame(time: number): void {
  const dt = Math.max(0, Math.min(time - last, 0.05))
  clock += dt
  last = time
  d ??= createDraw(canvasRef, deviceRef, gpuRef)
  d.begin()
  const s = values.scene
  const [a, b] = s === 1 ? drawAll(d, dt) : s === 3 ? drawSort(d) : s === 5 || s === 6 ? drawCurve(d) : s === 7 ? drawSpeed(d) : drawSearch(d, dt)
  info(d, 0, a)
  info(d, 1, b)
  d.end()
}

export function dispose(): void {
  d?.dispose()
  d = null
}
