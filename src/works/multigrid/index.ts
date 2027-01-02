// 다중격자: 같은 훑기를 여러 크기의 격자에서 한다. 매끈한 오차는 성긴 격자에서 지운다.
//   multigrid.ts  한 줄짜리와 판의 훑기, 내려보내기와 올리기, V 사이클, 완전 다중격자, 켤레기울기 (글 끝에 실린다)
//   index.ts      장면과 그림
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import { chart, diverge, escapeHtml, fade, frameBox, info, pixels, rect, split, under, type Box } from '../_shared/figure'
import { viridis } from '../colormaps/colormap'
import { conjugate, damping, full, levels, prolong1, relax, relax1, residual, residual1, restrict1, vcycle, vcycle1, type Level } from './multigrid'
import code from './multigrid.ts?raw'
import notesHtml from './notes.md'

export const notes = notesHtml.replace('{{code}}', () => escapeHtml(code.trim()))

const values = { scene: 0, way: 1, sweeps: 10, omega: 67, wave: 4, level: 0, stage: 0 }

export const params: readonly ParamDef[] = [
  { key: 'scene', label: '장면 (0 판 풀기 · 1 훑으면 남는 것 · 2 물결마다 줄어드는 비율 · 3 성긴 격자에서 보면 · 4 한 바퀴 · 5 드는 시간)', min: 0, max: 5, step: 1, value: values.scene },
  { key: 'way', label: '판 풀기 (0 한 격자에서 훑기만 · 1 다중격자 · 2 성긴 데서 시작하는 다중격자)', min: 0, max: 2, step: 1, value: values.way },
  { key: 'sweeps', label: '훑은 횟수', min: 0, max: 100, step: 1, value: values.sweeps },
  { key: 'omega', label: '훑을 때 평균 쪽으로 가는 정도 (%)', min: 50, max: 100, step: 1, value: values.omega },
  { key: 'wave', label: '성긴 격자: 물결의 수', min: 1, max: 16, step: 1, value: values.wave },
  { key: 'level', label: '성긴 격자: 몇 번 성기게 했나', min: 0, max: 3, step: 1, value: values.level },
  { key: 'stage', label: '한 바퀴 (0 처음 · 1 훑는다 · 2 남은 것을 내려보낸다 · 3 아래서 푼다 · 4 올려서 더한다 · 5 다시 훑는다)', min: 0, max: 5, step: 1, value: values.stage },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 판 풀기
  slow: { scene: 0, way: 0 }, // 훑기만 하면
  smooth: { scene: 1 }, // 훑으면 남는 것
  factor: { scene: 2 }, // 물결마다 줄어드는 비율
  coarse: { scene: 3 }, // 성긴 격자에서 보면
  cycle: { scene: 4 }, // 한 바퀴
  full: { scene: 0, way: 2 }, // 성긴 데서 시작한다
  cost: { scene: 5 }, // 드는 시간
  free: {},
}

let dirty = true
export function setParam(key: string, value: number): void {
  if (!(key in values)) return
  const k = key as keyof typeof values
  if ((k === 'way' || k === 'scene') && values[k] !== value) dirty = true
  values[k] = value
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
  dirty = true
}

type Lines = [string, string]
const area = (dr: Draw): Box => {
  const top = under(dr, 2)
  return { x: 12 * dr.dpr, y: top, w: dr.w - 24 * dr.dpr, h: dr.h - top - 10 * dr.dpr }
}
const sci = (v: number) => {
  if (!(v > 0)) return '0'
  const e = Math.floor(Math.log10(v))
  return e > -3 ? v.toPrecision(2) : `${(v / 10 ** e).toFixed(1)}×10^${e}`
}

// ── 0: 판 풀기 ───────────────────────────────────────────
const N = 128
const work = levels(N) // 지금 풀고 있는 것
const ref = levels(N) // 견줄 참값
const HEAT = [[[0.3, 0.68, 1], [0.7, 0.3, -0.8], [0.72, 0.74, 0.5]], [[0.5, 0.5, 1], [0.2, 0.2, -0.6], [0.8, 0.25, 0.6]], [[0.25, 0.35, 0.9], [0.6, 0.7, -1], [0.82, 0.5, 0.5]]] as const
let layout = 0
let held: [number, number] | null = null
let peak = 1
let spent = 0
let credit = 0
let rest = 0
let started = false
const tracks: [number, number][][] = [[], [], []]
function load(): void {
  const f = ref[0]!.f
  const w = N + 1
  const spots = HEAT[layout % HEAT.length]!.map((s, k) => (k === 0 && held ? [held[0], held[1], s[2]] : s))
  for (let j = 1; j < N; j++)
    for (let i = 1; i < N; i++) {
      let v = 0
      for (const [x, y, a] of spots) v += a! * 900 * Math.exp(-((i / N - x!) ** 2 + (j / N - y!) ** 2) / 0.004)
      f[j * w + i] = v
    }
  full(ref)
  for (let k = 0; k < 8; k++) vcycle(ref)
  peak = ref[0]!.u.reduce((m, v) => Math.max(m, Math.abs(v)), 1e-12)
  work[0]!.f.set(f)
  work[0]!.u.fill(0)
  ;[spent, credit, rest, started] = [0, 0, 0, false]
  tracks[values.way] = []
}
const WAYS = ['한 격자에서 훑기만 한다', '다중격자', '성긴 격자에서 시작하는 다중격자'] as const
const TONE: readonly Color[] = [COLORS.red, COLORS.blue, COLORS.green]
function drawSolve(dr: Draw): Lines {
  const a = area(dr)
  // 그림 둘을 나란히 놓고 남는 자리를 모두 그래프에 준다. 낮고 넓은 판에서는 그래프가 오른쪽으로 간다
  const flat = a.w > a.h * 1.15
  const side = flat ? Math.min(a.w * 0.24, a.h - 22 * dr.dpr) : Math.min((a.w - 10 * dr.dpr) / 2, a.h * 0.5 - 18 * dr.dpr)
  const left: Box = { x: flat ? a.x : a.x + (a.w - 2 * side - 10 * dr.dpr) / 2, y: a.y + 18 * dr.dpr, w: side, h: side }
  const right: Box = { ...left, x: left.x + side + (flat ? 6 : 10) * dr.dpr }
  const bottom: Box = flat
    ? { x: right.x + side + 8 * dr.dpr, y: a.y, w: a.x + a.w - (right.x + side + 8 * dr.dpr), h: a.h }
    : { x: a.x, y: left.y + side + 16 * dr.dpr, w: a.w, h: a.y + a.h - (left.y + side + 16 * dr.dpr) }
  // 열원을 눌러 옮긴다
  for (const b of [left, right]) {
    const [x, y] = [(dr.pointer.x - b.x) / b.w, (dr.pointer.y - b.y) / b.h]
    if (dr.pointer.down && x > 0.08 && x < 0.92 && y > 0.08 && y < 0.92) {
      held = [x, y]
      dirty = true
    }
  }
  if (dirty) {
    load()
    dirty = false
  }
  const L = work[0]!
  const way = values.way
  const error = () => {
    let e = 0
    for (let c = 0; c < L.u.length; c++) e = Math.max(e, Math.abs(L.u[c]! - ref[0]!.u[c]!))
    return e / peak
  }
  // 한 프레임에 촘촘한 격자를 한 번 반 훑을 만큼만 일한다. V 사이클 한 번은 여섯 번 훑는 값으로 친다
  credit += 1.5
  const track = tracks[way]!
  if (!track.length) track.push([0, error()])
  let now = track[track.length - 1]![1]
  if (now > 1e-10 && spent < 240) {
    if (way === 2 && !started) {
      if (credit >= 8) {
        full(work)
        ;[credit, spent, started] = [credit - 8, spent + 8, true]
        track.push([spent, (now = error())])
      }
    } else
      while (credit >= (way ? 6 : 1)) {
        if (way) vcycle(work)
        else relax(L)
        credit -= way ? 6 : 1
        spent += way ? 6 : 1
        track.push([spent, (now = error())])
      }
  } else if (++rest > 150 && !dr.pointer.down) {
    // 잠깐 쉬었다가 열원을 바꿔 처음부터 다시
    layout++
    held = null
    load()
  }
  const size = N + 1
  dr.image('answer', pixels(L.u, (v) => viridis(0.5 + (0.5 * v) / peak) as unknown as Color), size, size, left)
  const shown = new Float64Array(L.u.length)
  for (let c = 0; c < shown.length; c++) {
    const e = (L.u[c]! - ref[0]!.u[c]!) / peak
    shown[c] = Math.sign(e) * Math.abs(e) ** 0.4 // 작아진 오차도 보이도록 눌러서 그린다
  }
  dr.image('error', pixels(shown, diverge), size, size, right)
  frameBox(dr, left, COLORS.axis, 1)
  frameBox(dr, right, COLORS.axis, 1)
  dr.label(left.x + left.w / 2, left.y - 9 * dr.dpr, '지금의 답', COLORS.dim, 'c', 0.8)
  dr.label(right.x + right.w / 2, right.y - 9 * dr.dpr, '참값과의 차이', COLORS.dim, 'c', 0.8)
  const b: Box = { x: bottom.x + 34 * dr.dpr, y: bottom.y, w: bottom.w - 40 * dr.dpr, h: bottom.h - 18 * dr.dpr }
  const c = chart(dr, b, [0, 240], [-10.5, 0.5], [-9, -6, -3, 0])
  for (const e of [-9, -6, -3, 0]) dr.label(b.x - 5 * dr.dpr, c.Y(e), e ? `10^${e}` : '1', COLORS.dim, 'r', 0.72)
  for (const v of [0, 60, 120, 180, 240]) dr.label(c.X(v), b.y + b.h + 11 * dr.dpr, `${v}`, COLORS.dim, 'c', 0.72)
  dr.label(b.x + b.w - 4 * dr.dpr, b.y + 9 * dr.dpr, flat ? '가로: 일한 양 · 세로: 남은 오차' : '가로: 촘촘한 격자를 훑은 횟수만큼의 일 · 세로: 남은 오차', COLORS.dim, 'r', 0.72)
  tracks.forEach((t, k) => k !== way && t.length > 1 && c.curve(t.map(([x, y]) => [x, Math.log10(Math.max(y, 1e-11))] as const), fade(TONE[k]!, 0.35), 1.5))
  c.curve(track.map(([x, y]) => [x, Math.log10(Math.max(y, 1e-11))] as const), TONE[way]!, 2.5)
  return [`${WAYS[way]} · ${N}×${N}칸 · 열원을 눌러 옮겨 보자`, `훑기 ${spent}번어치를 일했다 · 남은 오차 ${sci(now)}${now <= 1e-10 ? ' · 다 풀었다' : ''}`]
}

// ── 1: 훑으면 남는 것 ────────────────────────────────────
/** 평균 쪽으로 가는 정도. 67%는 꼭 3분의 2로 친다. */
const weight = () => (values.omega === 67 ? 2 / 3 : values.omega / 100)
const LINE = 64
const WAVES = [1, 8, 24] as const
function drawSmooth(dr: Draw): Lines {
  const a = area(dr)
  const [top, bottom] = split(a, 0.6, (a.w > a.h * 1.15 ? 10 : 26) * dr.dpr)
  const omega = weight()
  const zero = new Float64Array(LINE + 1)
  const first = Float64Array.from({ length: LINE + 1 }, (_, i) => (i % LINE ? WAVES.reduce((s, k) => s + Math.sin((k * Math.PI * i) / LINE), 0) : 0))
  const u = first.slice()
  for (let s = 0; s < values.sweeps; s++) relax1(u, zero, omega)
  const c = chart(dr, top, [0, LINE], [-3, 3], [0])
  c.curve([...first].map((v, i) => [i, v] as const), fade(COLORS.dim, 0.5), 1.5)
  c.curve([...u].map((v, i) => [i, v] as const), COLORS.text, 2.5)
  dr.label(top.x + 4 * dr.dpr, top.y + 9 * dr.dpr, '오차 (흐린 줄은 처음)', COLORS.dim, 'l', 0.78)
  // 물결 셋이 각각 얼마나 남았나
  const amp = (k: number) => {
    let s = 0
    for (let i = 1; i < LINE; i++) s += u[i]! * Math.sin((k * Math.PI * i) / LINE)
    return (2 * s) / LINE
  }
  rect(dr, bottom, [0.075, 0.085, 0.12])
  const names = ['느린 물결 (1개)', '중간 물결 (8개)', '빠른 물결 (24개)']
  const tones = [COLORS.red, COLORS.yellow, COLORS.green]
  const row = bottom.h / 3
  const left = amp(1)
  WAVES.forEach((k, n) => {
    const v = Math.abs(amp(k))
    const y = bottom.y + n * row
    rect(dr, { x: bottom.x, y: y + row * 0.52, w: Math.max(1, v * bottom.w), h: row * 0.34 }, tones[n]!)
    dr.label(bottom.x + 6 * dr.dpr, y + row * 0.26, `${names[n]} · ${(v * 100).toFixed(v < 0.01 ? 2 : 0)}% 남았다`, COLORS.text, 'l', 0.8)
  })
  return [`${values.sweeps}번 훑었다 · 점마다 두 이웃의 평균 쪽으로 ${values.omega}% 간다`, `빠른 물결은 금세 사라지고 느린 물결은 ${(Math.abs(left) * 100).toFixed(0)}% 남았다 · 남은 오차는 매끈하다`]
}

// ── 2: 물결마다 줄어드는 비율 ────────────────────────────
function drawFactor(dr: Draw): Lines {
  const top = under(dr, 2)
  const b: Box = { x: 40 * dr.dpr, y: top + 6 * dr.dpr, w: dr.w - 54 * dr.dpr, h: dr.h - top - 36 * dr.dpr }
  const c = chart(dr, b, [0, 1], [0, 1.02], [0.25, 0.5, 0.75, 1])
  rect(dr, { x: c.X(0.5), y: b.y, w: b.w / 2, h: b.h }, fade(COLORS.blue, 0.08))
  for (const v of [0, 0.25, 0.5, 0.75, 1]) dr.label(b.x - 5 * dr.dpr, c.Y(v), v.toFixed(2), COLORS.dim, 'r', 0.72)
  dr.label(c.X(0.25), b.y + b.h + 11 * dr.dpr, '매끈한 물결', COLORS.dim, 'c', 0.78)
  dr.label(c.X(0.75), b.y + b.h + 11 * dr.dpr, '출렁이는 물결', COLORS.dim, 'c', 0.78)
  dr.label(b.x + 4 * dr.dpr, b.y + 9 * dr.dpr, '한 번 훑으면 몇 배가 되나', COLORS.dim, 'l', 0.78)
  const omega = weight()
  const curve = (w: number) => Array.from({ length: 201 }, (_, k) => [k / 200, Math.abs(damping(k / 200, 1, w))] as const)
  c.curve(curve(1), fade(COLORS.red, 0.55), 1.5)
  c.curve(curve(omega), COLORS.blue, 3)
  let worst = 0
  for (let k = 100; k <= 200; k++) worst = Math.max(worst, Math.abs(damping(k / 200, 1, omega)))
  dr.line(c.X(0.5), c.Y(worst), c.X(1), c.Y(worst), COLORS.yellow, 2)
  dr.label(c.X(0.98), c.Y(worst) - 9 * dr.dpr, `${worst.toFixed(2)}배`, COLORS.yellow, 'r', 0.85)
  const slow = Math.abs(damping(1, LINE, omega))
  return [`평균 쪽으로 ${values.omega}% 간다 · 출렁이는 쪽 절반은 한 번에 ${worst.toFixed(2)}배 아래로 준다 (노란 줄)`, `가장 매끈한 물결은 ${slow.toFixed(4)}배 · 붉은 줄은 100% 갈 때: 가장 출렁이는 물결이 줄지 않는다`]
}

// ── 3: 성긴 격자에서 보면 ────────────────────────────────
function drawCoarse(dr: Draw): Lines {
  const top = under(dr, 2)
  const b: Box = { x: 14 * dr.dpr, y: top + 6 * dr.dpr, w: dr.w - 28 * dr.dpr, h: dr.h - top - 20 * dr.dpr }
  const c = chart(dr, b, [0, LINE], [-1.5, 1.5], [0])
  const k = values.wave
  const gap = 2 ** values.level
  c.curve(Array.from({ length: 321 }, (_, i) => [(i / 320) * LINE, Math.sin((k * Math.PI * i) / 320)] as const), fade(COLORS.dim, 0.5), 1.5)
  const seen: [number, number][] = []
  for (let i = 0; i <= LINE; i += gap) seen.push([i, Math.sin((k * Math.PI * i) / LINE)])
  c.curve(seen, COLORS.blue, 2.5)
  for (const [x, y] of seen) dr.circle(c.X(x), c.Y(y), gap > 2 ? 4.5 : 3, COLORS.yellow)
  const n = LINE / gap
  const per = n / k // 마루나 골 하나에 놓이는 점
  const rate = Math.abs(damping(k, n, 2 / 3))
  return [`물결 ${k}개 · 한 변에 ${n}칸 · 물결 하나에 점 ${per % 1 ? per.toFixed(1) : per}개`, k >= n ? '이 격자로는 이 물결을 담지 못한다' : `이 격자에서 한 번 훑으면 ${rate.toFixed(2)}배가 된다 · ${k >= n / 2 ? '이 격자에게는 출렁이는 물결이다' : '이 격자에게는 아직 매끈한 물결이다'}`]
}

// ── 4: 한 바퀴 ───────────────────────────────────────────
const TALE = (() => {
  const zero = new Float64Array(LINE + 1)
  const e0 = Float64Array.from({ length: LINE + 1 }, (_, i) => (i % LINE ? Math.sin((Math.PI * i) / LINE) + 0.45 * Math.sin((5 * Math.PI * i) / LINE) + 0.35 * Math.sin((19 * Math.PI * i) / LINE) + 0.25 * Math.sin((43 * Math.PI * i) / LINE) : 0))
  const e1 = e0.slice()
  relax1(e1, zero, 2 / 3)
  relax1(e1, zero, 2 / 3)
  const rc = restrict1(residual1(e1, zero))
  const ec = new Float64Array(rc.length)
  for (let k = 0; k < 12; k++) vcycle1(ec, rc)
  const up = prolong1(ec)
  const e2 = e1.map((v, i) => v + up[i]!)
  const e3 = e2.slice()
  relax1(e3, zero, 2 / 3)
  return { e0, e1, rc, ec, e2, e3, size: e0.reduce((m, v) => Math.max(m, Math.abs(v)), 0) }
})()
function drawCycle(dr: Draw): Lines {
  const a = area(dr)
  const [top, bottom] = split(a, 0.56, (a.w > a.h * 1.15 ? 10 : 26) * dr.dpr)
  const s = values.stage
  const now = [TALE.e0, TALE.e1, TALE.e1, TALE.e1, TALE.e2, TALE.e3][s]!
  const before = [null, TALE.e0, null, null, TALE.e1, TALE.e2][s]
  const c = chart(dr, top, [0, LINE], [-1.9, 1.9], [0])
  if (before) c.curve([...before].map((v, i) => [i, v] as const), fade(COLORS.dim, 0.5), 1.5)
  c.curve([...now].map((v, i) => [i, v] as const), COLORS.text, 2.5)
  if (s === 3) for (let i = 0; i <= LINE / 2; i++) dr.circle(c.X(2 * i), c.Y(-TALE.ec[i]!), 3.5, COLORS.yellow)
  dr.label(top.x + 4 * dr.dpr, top.y + 9 * dr.dpr, `촘촘한 격자 (${LINE}칸)의 오차`, COLORS.dim, 'l', 0.78)
  const g = chart(dr, bottom, [0, LINE / 2], [-1.9, 1.9], [0])
  dr.label(bottom.x + 4 * dr.dpr, bottom.y + 9 * dr.dpr, `성긴 격자 (${LINE / 2}칸)`, COLORS.dim, 'l', 0.78)
  if (s >= 2) {
    const scale = 1.6 / TALE.rc.reduce((m, v) => Math.max(m, Math.abs(v)), 1e-9)
    for (let i = 1; i < LINE / 2; i++) {
      dr.line(g.X(i), g.Y(0), g.X(i), g.Y(TALE.rc[i]! * scale), fade(COLORS.purple, s === 2 ? 0.95 : 0.35), 2)
      if (s === 2) dr.circle(g.X(i), g.Y(TALE.rc[i]! * scale), 2.5, COLORS.purple)
    }
  }
  if (s >= 3) {
    g.curve([...TALE.ec].map((v, i) => [i, -v] as const), COLORS.yellow, 2.5)
    for (let i = 0; i <= LINE / 2; i++) dr.circle(g.X(i), g.Y(-TALE.ec[i]!), 3, COLORS.yellow)
  }
  const size = now.reduce((m, v) => Math.max(m, Math.abs(v)), 0)
  return [
    ['처음의 오차 · 느린 물결과 빠른 물결이 섞여 있다', '촘촘한 격자에서 두 번 훑었다 · 빠른 물결이 사라지고 매끈한 오차가 남았다', '남은 것(보라)을 성긴 격자로 내려보낸다 · 점이 절반이다', '성긴 격자에서 그것으로 오차를 구한다 (노랑) · 촘촘한 격자의 오차와 꼭 닮았다', '그 오차를 촘촘한 격자로 올려서 뺀다 · 매끈한 오차가 사라졌다', '올리면서 생긴 잔주름을 한 번 더 훑어 지운다'][s]!,
    `오차의 크기 ${size.toFixed(size < 0.1 ? 3 : 2)} · 처음의 ${((100 * size) / TALE.size).toFixed(size < 0.1 ? 1 : 0)}%`,
  ]
}

// ── 5: 드는 시간 ─────────────────────────────────────────
type Way = 'sweep' | 'cg' | 'mg'
const SIDES = [16, 32, 64, 128, 256]
const LIMIT: Record<Way, number> = { sweep: 64, cg: 128, mg: 256 }
const timed = new Map<string, { ms: number; rounds: number }>()
const todo: { n: number; way: Way }[] = []
for (const way of ['mg', 'cg', 'sweep'] as const) for (const n of SIDES) if (n <= LIMIT[way]) todo.push({ n, way })
function fill(L: Level): void {
  const w = L.n + 1
  for (let j = 1; j < L.n; j++)
    for (let i = 1; i < L.n; i++) {
      const [x, y] = [i / L.n, j / L.n]
      L.f[j * w + i] = 2 * Math.PI ** 2 * Math.sin(Math.PI * x) * Math.sin(Math.PI * y) + 200 * Math.exp(-((x - 0.3) ** 2 + (y - 0.7) ** 2) / 0.005)
    }
}
function solve(way: Way, ls: Level[]): number {
  const goal = residual(ls[0]!) * 1e-8
  let rounds = 0
  if (way === 'mg') {
    while (rounds < 60) {
      vcycle(ls)
      rounds++
      if (residual(ls[0]!) < goal) break
    }
  } else if (way === 'cg') rounds = conjugate(ls[0]!, 1e-8)
  else
    while (rounds < 100000 && residual(ls[0]!) > goal) {
      relax(ls[0]!, 10)
      rounds += 10
    }
  return rounds
}
function measure(): void {
  const job = todo.shift()
  if (!job) return
  // 브라우저의 시계는 0.1밀리초까지만 알려 준다. 작은 판은 충분히 길어질 때까지 되풀이해서 나눈다
  let [reps, spent, rounds] = [1, 0, 0]
  for (;;) {
    const sets = Array.from({ length: reps }, () => {
      const ls = levels(job.n)
      fill(ls[0]!)
      return ls
    })
    const t0 = performance.now()
    for (const ls of sets) rounds = solve(job.way, ls)
    spent = performance.now() - t0
    if (spent >= 10 || reps >= 64) break
    reps *= 4
  }
  timed.set(`${job.way}${job.n}`, { ms: Math.max(0.02, spent / reps), rounds })
}
function drawCost(dr: Draw): Lines {
  measure()
  const top = under(dr, 2)
  const b: Box = { x: 46 * dr.dpr, y: top + 6 * dr.dpr, w: dr.w - 60 * dr.dpr, h: dr.h - top - 36 * dr.dpr }
  const c = chart(dr, b, [2.2, 5], [-1.8, 5.2], [-1, 0, 1, 2, 3, 4, 5])
  for (const e of [-1, 0, 1, 2, 3, 4, 5]) dr.label(b.x - 5 * dr.dpr, c.Y(e), e >= 3 ? `${10 ** (e - 3)}초` : `${10 ** e}`, COLORS.dim, 'r', 0.72)
  for (const n of SIDES) {
    dr.line(c.X(Math.log10(n * n)), b.y, c.X(Math.log10(n * n)), b.y + b.h, COLORS.grid, 1)
    dr.label(c.X(Math.log10(n * n)), b.y + b.h + 11 * dr.dpr, `${n}²`, COLORS.dim, 'c', 0.72)
  }
  dr.label(b.x + b.w, b.y + b.h + 24 * dr.dpr, '미지수의 수', COLORS.dim, 'r', 0.78)
  dr.label(b.x + 4 * dr.dpr, b.y + 9 * dr.dpr, '남은 것을 1억분의 1로 줄이는 데 걸린 시간 (밀리초)', COLORS.dim, 'l', 0.76)
  const series = (way: Way) => SIDES.filter((n) => timed.has(`${way}${n}`)).map((n) => [Math.log10(n * n), Math.log10(timed.get(`${way}${n}`)!.ms)] as const)
  // 재지 않은 곳은 마지막 두 점의 기울기로 이어 어림한다 (점선)
  const guess = (way: Way, n: number) => {
    const have = timed.get(`${way}${LIMIT[way]}`)
    return have ? have.ms * (n / LIMIT[way]) ** { sweep: 4, cg: 3, mg: 2 }[way] : undefined
  }
  for (const [way, color] of [['sweep', COLORS.red], ['cg', COLORS.yellow], ['mg', COLORS.blue]] as const) {
    const pts = series(way)
    c.curve(pts, color, 2.5)
    for (const [x, y] of pts) dr.circle(c.X(x), c.Y(y), 3, color)
    const end = guess(way, 256)
    const tail = pts[pts.length - 1]
    if (tail && end !== undefined && LIMIT[way] < 256) for (let k = 0; k < 12; k += 2) {
      const at = (t: number) => [tail[0] + ((Math.log10(256 * 256) - tail[0]) * t) / 12, tail[1] + ((Math.log10(end) - tail[1]) * t) / 12] as const
      dr.line(c.X(at(k)[0]), c.Y(at(k)[1]), c.X(at(k + 1)[0]), c.Y(at(k + 1)[1]), fade(color, 0.7), 2)
    }
  }
  const ms = (v: number | undefined) => (v === undefined ? '재는 중' : v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)}초` : `${v.toFixed(0)}밀리초`)
  const r = (way: Way, n: number) => timed.get(`${way}${n}`)?.rounds
  // 돈 횟수를 점 곁에 적는다
  for (const [way, color, unit] of [['sweep', COLORS.red, '번'], ['cg', COLORS.yellow, '번'], ['mg', COLORS.blue, '바퀴']] as const) {
    const have = timed.get(`${way}${LIMIT[way]}`)
    if (have) dr.label(c.X(Math.log10(LIMIT[way] ** 2)) - 7 * dr.dpr, c.Y(Math.log10(have.ms)) - 11 * dr.dpr, `${r(way, LIMIT[way])!.toLocaleString()}${unit}`, color, 'r', 0.78)
  }
  return [
    todo.length ? `재는 중 · ${todo.length}개 남았다` : '빨강 훑기만 · 노랑 켤레기울기 · 파랑 다중격자',
    `256×256칸: 다중격자 ${ms(timed.get('mg256')?.ms)} · 켤레기울기 어림 ${ms(guess('cg', 256))} · 훑기만 어림 ${ms(guess('sweep', 256))} (점선은 어림)`,
  ]
}

export function frame(time: number): void {
  clock += Math.max(0, Math.min(time - last, 0.05))
  last = time
  d ??= createDraw(canvasRef, deviceRef, gpuRef)
  d.begin()
  const [a, b] = [drawSolve, drawSmooth, drawFactor, drawCoarse, drawCycle, drawCost][values.scene]!(d)
  info(d, 0, a)
  info(d, 1, b)
  d.end()
}

export function dispose(): void {
  d?.dispose()
  d = null
}
