// 미분방정식 적분기: 시간을 뚝뚝 끊어 가는 여러 방법과, 그 방법이 터지는 까닭.
//   ode.ts    적분기 여섯 가지, 걸음 조절, 안정성 (글 끝에 실린다)
//   index.ts  장면과 그림
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import { chart, escapeHtml, fade, fit, frameBox, info, mix, rect, split, under, type Box } from '../_shared/figure'
import { adaptive, backward, euler, growth, midpoint, orbit, rk4, spring, symplectic, type Slope, type State } from './ode'
import code from './ode.ts?raw'
import notesHtml from './notes.md'

export const notes = notesHtml.replace('{{code}}', () => escapeHtml(code.trim()))

const values = { scene: 0, steps: 60, method: 0, dt: 0.5, stiff: 20, re: -1, im: 1, allow: 5 }

export const params: readonly ParamDef[] = [
  { key: 'scene', label: '장면 (0 행성 · 1 기울기 따라 걷기 · 2 걸음과 오차 · 3 용수철 · 4 뻣뻣한 식 · 5 안정한 구역 · 6 걸음 조절)', min: 0, max: 6, step: 1, value: values.scene },
  { key: 'steps', label: '행성: 한 바퀴를 몇 걸음에', min: 15, max: 240, step: 5, value: values.steps },
  { key: 'method', label: '방법 (0 앞으로 오일러 · 1 가운데 점 · 2 룽게-쿠타 · 3 뒤로 오일러 · 4 심플렉틱)', min: 0, max: 4, step: 1, value: values.method },
  { key: 'dt', label: '한 걸음의 시간', min: 0.02, max: 1.5, step: 0.01, value: values.dt },
  { key: 'stiff', label: '뻣뻣한 정도', min: 1, max: 100, step: 1, value: values.stiff },
  { key: 're', label: '안정한 구역: 가로 (줄어드는 빠르기 × 걸음)', min: -4, max: 1.5, step: 0.05, value: values.re },
  { key: 'im', label: '안정한 구역: 세로 (흔들리는 빠르기 × 걸음)', min: -3.2, max: 3.2, step: 0.05, value: values.im },
  { key: 'allow', label: '걸음 조절: 봐줄 오차 (10의 몇 제곱분의 1)', min: 2, max: 8, step: 0.5, value: values.allow },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 네 행성
  slope: { scene: 1 }, // 기울기를 따라 걷기
  middle: { scene: 1, method: 1, dt: 1 }, // 가운데를 미리 본다
  four: { scene: 1, method: 2, dt: 1 }, // 네 번 본다
  order: { scene: 2 }, // 걸음을 반으로 줄이면
  energy: { scene: 3, dt: 0.2 }, // 에너지가 샌다
  swap: { scene: 3, dt: 0.4, method: 4 }, // 순서만 바꾼다
  stiff: { scene: 4, dt: 0.11 }, // 뻣뻣한 식
  back: { scene: 4, dt: 0.4, method: 3 }, // 도착한 자리의 기울기
  region: { scene: 5 }, // 안정한 구역
  adapt: { scene: 6 }, // 걸음을 스스로 정한다
  free: { steps: 30 },
}

let d: Draw | null = null
let last = 0
let clock = 0
let since = 0 // 값을 바꾼 뒤로 지난 시간

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
  since = 0
  stars = null
}
export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  d = createDraw(canvas, device, gpu)
  last = 0
  since = 0
  stars = null
}

const METHODS = [euler, midpoint, rk4, backward, symplectic] as const
const NAMES = ['앞으로 오일러', '가운데 점', '룽게-쿠타 4차', '뒤로 오일러', '심플렉틱 오일러']
const TONES: readonly Color[] = [COLORS.red, [1, 0.66, 0.3], COLORS.yellow, COLORS.blue, COLORS.green]

type Lines = [string, string]
const area = (d: Draw): Box => {
  const top = under(d, 2)
  return { x: 12 * d.dpr, y: top, w: d.w - 24 * d.dpr, h: d.h - top - 12 * d.dpr }
}

// ---- 행성 ----

interface Star { y: State; trail: number[]; lost: boolean }
let stars: Star[] | null = null
let owed = 0
let turns = 0
const RUN = [0, 3, 2, 4]

function drawPlanets(d: Draw, dt: number): Lines {
  stars ??= RUN.map(() => ({ y: [1, 0, 0, 1], trail: [1, 0], lost: false }))
  if (since < dt * 1.5) turns = owed = 0
  const h = (2 * Math.PI) / values.steps
  owed += (dt * values.steps) / 4 // 한 바퀴에 4초
  while (owed >= 1) {
    owed--
    turns += 1 / values.steps
    stars.forEach((s, i) => {
      if (s.lost) return
      s.y = METHODS[RUN[i]!]!(orbit, 0, s.y, h)
      const [x, y] = s.y
      if (!Number.isFinite(x) || Math.hypot(x!, y!) > 40) s.lost = true
      s.trail.push(x!, y!)
      if (s.trail.length > 2400) s.trail.splice(0, 2)
    })
  }
  if (turns > 14) {
    stars = null
    turns = 0
    return ['', '']
  }
  const b = area(d)
  const [top, bottom] = split(b, 0.5, 8 * d.dpr, false)
  const boxes = [...split(top, 0.5, 8 * d.dpr, true), ...split(bottom, 0.5, 8 * d.dpr, true)]
  stars.forEach((s, i) => {
    const q = boxes[i]!
    rect(d, q, [0.07, 0.08, 0.115])
    const k = Math.min(q.w, q.h) / 3.6
    const [cx, cy] = [q.x + q.w / 2, q.y + q.h / 2]
    const color = TONES[RUN[i]!]!
    d.polyline(Array.from({ length: 48 }, (_, j) => [cx + k * Math.cos((j / 48) * 2 * Math.PI), cy + k * Math.sin((j / 48) * 2 * Math.PI)]).flat(), fade(COLORS.dim, 0.45), 1, true)
    // 칸 밖으로 나간 점은 가장자리에서 끊는다
    const inside = (x: number, y: number) => x > q.x && x < q.x + q.w && y > q.y && y < q.y + q.h
    let run: number[] = []
    const flush = () => {
      if (run.length > 2) d.polyline(run, fade(color, 0.75), 1.8)
      run = []
    }
    for (let j = 0; j < s.trail.length; j += 2) {
      const [x, y] = [cx + s.trail[j]! * k, cy - s.trail[j + 1]! * k]
      if (inside(x, y)) run.push(x, y)
      else flush()
    }
    flush()
    d.circle(cx, cy, 8, [1, 0.85, 0.45])
    const [x, y] = [cx + s.trail.at(-2)! * k, cy - s.trail.at(-1)! * k]
    if (inside(x, y)) d.circle(x, y, 5, COLORS.text)
    else d.label(cx, q.y + q.h - 12 * d.dpr, '날아가 버렸다', COLORS.dim)
    d.label(q.x + 8 * d.dpr, q.y + 13 * d.dpr, NAMES[RUN[i]!]!, color, 'l')
  })
  return [`한 바퀴를 ${values.steps}걸음에 · 점선이 정답`, `${turns.toFixed(1)}바퀴째`]
}

// ---- 기울기 따라 걷기 ----

const field: Slope = (t, [y]) => [Math.sin(1.7 * t) * 1.5 - 0.55 * y!]
function exact(f: Slope, y0: State, to: number, n = 400): [number, number][] {
  let y = y0
  const list: [number, number][] = [[0, y[0]!]]
  for (let i = 0; i < n; i++) {
    y = rk4(f, (i * to) / n, y, to / n)
    list.push([((i + 1) * to) / n, y[0]!])
  }
  return list
}
function drawSlope(d: Draw): Lines {
  const b = area(d)
  const TO = 6
  const c = chart(d, b, [0, TO], [-1.7, 2.3], [])
  const nx = d.compact ? 18 : 26
  const ny = d.compact ? 9 : 14
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const [t, y] = [((i + 0.5) / nx) * TO, -1.7 + ((j + 0.5) / ny) * 4]
      const k = field(t, [y])[0]!
      const [ux, uy] = [c.X(1) - c.X(0), (c.Y(1) - c.Y(0)) * k]
      const l = Math.hypot(ux, uy)
      const r = (b.w / nx) * 0.34
      d.line(c.X(t) - (ux / l) * r, c.Y(y) - (uy / l) * r, c.X(t) + (ux / l) * r, c.Y(y) + (uy / l) * r, fade(COLORS.dim, 0.6), 1.4)
    }
  const truth = exact(field, [1.6], TO)
  c.curve(truth, fade(COLORS.text, 0.85), 2.2)
  const m = Math.min(3, values.method)
  const h = Math.max(0.05, values.dt)
  const color = TONES[m]!
  let y: State = [1.6]
  let t = 0
  const shown = Math.min(TO / h, since * 1.6)
  let worst = 0
  const list: [number, number][] = [[0, 1.6]]
  for (let i = 0; i < Math.floor(TO / h + 1e-9); i++) {
    const next = METHODS[m]!(field, t, y, h)
    if (i < shown) list.push([t + h, next[0]!])
    if (i === Math.min(Math.floor(shown), Math.floor(TO / h + 1e-9) - 1)) {
      // 이 걸음에서 미리 본 자리들
      const probe = (at: number, v: number, k: number, back = 0) => {
        d.line(c.X(at - back * 0.5), c.Y(v - back * 0.5 * k), c.X(at + 0.35), c.Y(v + 0.35 * k), COLORS.purple, 3)
        d.circle(c.X(at), c.Y(v), 5, COLORS.purple)
      }
      const a = field(t, y)[0]!
      if (m === 0) probe(t, y[0]!, a)
      if (m === 1 || m === 2) {
        const p = y[0]! + (h / 2) * a
        probe(t, y[0]!, a)
        const k2 = field(t + h / 2, [p])[0]!
        probe(t + h / 2, p, k2, 0.7)
        if (m === 2) {
          const q = y[0]! + (h / 2) * k2
          const k3 = field(t + h / 2, [q])[0]!
          probe(t + h / 2, q, k3, 0.7)
          probe(t + h, y[0]! + h * k3, field(t + h, [y[0]! + h * k3])[0]!, 0.7)
        }
      }
      if (m === 3) probe(t + h, next[0]!, field(t + h, next)[0]!, 0.9)
    }
    y = next
    t += h
    worst = Math.max(worst, Math.abs(y[0]! - truth[Math.min(400, Math.round((t / TO) * 400))]![1]))
  }
  c.curve(list, color, 3)
  for (const [x, v] of list) d.circle(c.X(x), c.Y(v), 4.5, color)
  if (shown > TO / h + 4) since = 0
  return [`${NAMES[m]} · 한 걸음 ${h.toFixed(2)}`, `흰 줄이 정답 · 가장 크게 벗어난 만큼 ${worst.toFixed(3)}`]
}

let table: number[][] | null = null
const COUNTS = [6, 8, 12, 16, 24, 32, 48, 64, 96, 128, 192, 256, 384, 512]
function drawOrder(d: Draw): Lines {
  if (!table) {
    const truth = exact(field, [1.6], 6, 6 * 512 * 2)
    table = [euler, midpoint, rk4].map((m) =>
      COUNTS.map((n) => {
        let y: State = [1.6]
        let worst = 0
        for (let i = 0; i < n; i++) {
          y = m(field, (i * 6) / n, y, 6 / n)
          worst = Math.max(worst, Math.abs(y[0]! - truth[Math.round(((i + 1) / n) * (truth.length - 1))]![1]))
        }
        return worst
      }),
    )
  }
  const b = area(d)
  const inner = { x: b.x + 4 * d.dpr, y: b.y + 6 * d.dpr, w: b.w - 8 * d.dpr, h: b.h - 24 * d.dpr }
  const c = chart(d, inner, [2.4, 9.2], [-11, 0.6], [-9, -6, -3, 0])
  for (const [v, name] of [[0, '1'], [-3, '1/1000'], [-6, '100만분의 1'], [-9, '10억분의 1']] as const) d.label(inner.x + 4 * d.dpr, c.Y(v) - 8 * d.dpr, name, COLORS.dim, 'l')
  for (const n of [8, 32, 128, 512]) d.label(c.X(Math.log2(n)), inner.y + inner.h + 10 * d.dpr, `${n}걸음`, COLORS.dim)
  const p = d.pointer
  const x = p.down ? 2.6 + ((p.x - inner.x) / inner.w) * 6.8 : 5.8 + 2.4 * Math.sin(clock * 0.4)
  const k = Math.max(0, Math.min(COUNTS.length - 1, COUNTS.findIndex((n) => Math.log2(n) >= x) < 0 ? COUNTS.length - 1 : COUNTS.findIndex((n) => Math.log2(n) >= x)))
  table.forEach((row, i) => {
    c.curve(row.map((e, j) => [Math.log2(COUNTS[j]!), Math.log10(e)]), TONES[i]!, 3)
    d.circle(c.X(Math.log2(COUNTS[k]!)), c.Y(Math.log10(row[k]!)), 5.5, TONES[i]!)
    d.label(c.X(8.4), c.Y(Math.log10(row[10]!)) - 26 * d.dpr, NAMES[i]!, TONES[i]!)
  })
  const say = (e: number) => (e >= 1e-3 ? e.toFixed(3) : e.toExponential(0))
  return [`${COUNTS[k]}걸음으로 갈 때 가장 크게 틀린 만큼`, table.map((row) => say(row[k]!)).join(' · ')]
}

// ---- 용수철의 위상 평면 ----

function drawSpring(d: Draw): Lines {
  const [l, r] = split(area(d), 0.56, 12 * d.dpr)
  const h = values.dt
  const m = METHODS[values.method === 0 ? 0 : values.method]!
  const color = TONES[values.method]!
  const count = Math.floor(since * 7) % 160
  let y: State = [1, 0]
  const path: number[] = [1, 0]
  const energy: [number, number][] = [[0, 1]]
  for (let i = 0; i < count; i++) {
    y = m(spring, 0, y, h)
    path.push(y[0]!, y[1]!)
    energy.push([i + 1, y[0]! ** 2 + y[1]! ** 2])
  }
  const b = fit(l, 1)
  rect(d, b, [0.075, 0.085, 0.12])
  const k = b.w / 4.4
  const [cx, cy] = [b.x + b.w / 2, b.y + b.h / 2]
  d.line(b.x, cy, b.x + b.w, cy, COLORS.grid, 1)
  d.line(cx, b.y, cx, b.y + b.h, COLORS.grid, 1)
  d.label(b.x + b.w - 6 * d.dpr, cy + 11 * d.dpr, '자리', COLORS.dim, 'r')
  d.label(cx + 6 * d.dpr, b.y + 11 * d.dpr, '속도', COLORS.dim, 'l')
  d.polyline(Array.from({ length: 64 }, (_, i) => [cx + k * Math.cos((i / 64) * 2 * Math.PI), cy + k * Math.sin((i / 64) * 2 * Math.PI)]).flat(), fade(COLORS.text, 0.5), 1.5, true)
  const keep = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
  const list = path.map((v, i) => (i % 2 ? keep(cy - v * k, b.y, b.y + b.h) : keep(cx + v * k, b.x, b.x + b.w)))
  d.polyline(list, fade(color, 0.6), 1.6)
  for (let i = Math.max(0, list.length - 80); i < list.length; i += 2) d.circle(list[i]!, list[i + 1]!, 3, color)
  const [x, v] = [list.at(-2)!, list.at(-1)!]
  d.circle(x, v, 6.5, COLORS.text)
  // 오른쪽: 에너지
  const inner = { x: r.x, y: r.y + 4 * d.dpr, w: r.w, h: r.h - 20 * d.dpr }
  const c = chart(d, inner, [0, 160], [0, 3], [1])
  c.curve(energy, color, 3)
  d.label(inner.x + 5 * d.dpr, c.Y(1) - 9 * d.dpr, '처음 에너지', COLORS.dim, 'l')
  d.label(inner.x + inner.w / 2, inner.y + inner.h + 9 * d.dpr, '걸음', COLORS.dim)
  const e = energy.at(-1)![1]
  return [`${NAMES[values.method]} · 한 걸음 ${h.toFixed(2)}`, `${count}걸음 뒤 에너지는 처음의 ${e < 1000 ? e.toFixed(2) : e.toExponential(1)}배`]
}

// ---- 뻣뻣한 식 ----

function drawStiff(d: Draw): Lines {
  const b = area(d)
  const k = values.stiff
  const h = values.dt
  const f: Slope = (t, [y]) => [-k * (y! - Math.cos(t))]
  const c = chart(d, b, [0, 7], [-2.2, 2.2], [0])
  // 흰 줄 주변의 기울기는 아주 가파르다
  const nx = d.compact ? 18 : 28
  for (let j = 0; j < 12; j++)
    for (let i = 0; i < nx; i++) {
      const [t, y] = [((i + 0.5) / nx) * 7, -2.2 + ((j + 0.5) / 12) * 4.4]
      const s = f(t, [y])[0]!
      const [ux, uy] = [c.X(1) - c.X(0), (c.Y(1) - c.Y(0)) * s]
      const l = Math.hypot(ux, uy)
      const r = (b.w / nx) * 0.34
      d.line(c.X(t) - (ux / l) * r, c.Y(y) - (uy / l) * r, c.X(t) + (ux / l) * r, c.Y(y) + (uy / l) * r, fade(COLORS.dim, 0.45), 1.2)
    }
  c.curve(exact(f, [0], 7, Math.max(700, k * 20)), fade(COLORS.text, 0.9), 2)
  const run = (m: typeof euler, color: Color, on: boolean) => {
    let y: State = [0]
    const list: [number, number][] = [[0, 0]]
    for (let i = 0; i * h < Math.min(7, since * 1.6); i++) {
      y = m(f, i * h, y, h)
      list.push([(i + 1) * h, Math.max(-1e6, Math.min(1e6, y[0]!))])
    }
    c.curve(list, on ? color : fade(color, 0.35), on ? 3 : 1.6)
    if (on) for (const [x, v] of list) if (Math.abs(v) < 2.2 && x <= 7) d.circle(c.X(x), c.Y(v), 4, color)
    return y[0]!
  }
  const back = values.method === 3
  run(back ? euler : backward, TONES[back ? 0 : 3]!, false)
  const y = run(back ? backward : euler, TONES[back ? 3 : 0]!, true)
  if (since > 9) since = 0
  const lose = Math.abs(1 - k * h)
  return [`${NAMES[back ? 3 : 0]} · 한 걸음 ${h.toFixed(2)} · 뻣뻣함 ${k}`, back ? `걸음마다 벗어난 만큼이 ${(1 / (1 + k * h)).toFixed(2)}배로 준다` : `걸음마다 벗어난 만큼이 ${lose.toFixed(2)}배${lose > 1 ? '로 커진다' : '로 준다'} · 지금 ${Math.abs(y) < 1000 ? y.toFixed(1) : y.toExponential(0)}`]
}

// ---- 안정한 구역 ----

const KINDS = ['euler', 'midpoint', 'rk4', 'backward'] as const
function drawRegion(d: Draw): Lines {
  const [l, r] = split(area(d), 0.62, 12 * d.dpr)
  const b = fit(l, 5.5 / 6.4)
  const m = Math.min(3, values.method)
  const kind = KINDS[m]!
  const X = (v: number) => b.x + ((v + 4) / 5.5) * b.w
  const Y = (v: number) => b.y + ((3.2 - v) / 6.4) * b.h
  const p = d.pointer
  if (p.down && p.x > b.x && p.x < b.x + b.w && p.y > b.y && p.y < b.y + b.h) {
    values.re = ((p.x - b.x) / b.w) * 5.5 - 4
    values.im = 3.2 - ((p.y - b.y) / b.h) * 6.4
  }
  const [nx, ny] = [66, 76]
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const g = growth(kind, -4 + ((i + 0.5) / nx) * 5.5, 3.2 - ((j + 0.5) / ny) * 6.4)
      const c: Color = g <= 1 ? mix([0.12, 0.34, 0.3], [0.2, 0.52, 0.42], 1 - g) : mix([0.2, 0.1, 0.12], [0.42, 0.13, 0.14], Math.min(1, (g - 1) / 4))
      rect(d, { x: b.x + (i * b.w) / nx, y: b.y + (j * b.h) / ny, w: b.w / nx + 0.6, h: b.h / ny + 0.6 }, c)
    }
  d.line(X(-4), Y(0), X(1.5), Y(0), fade(COLORS.text, 0.5), 1.2)
  d.line(X(0), Y(-3.2), X(0), Y(3.2), fade(COLORS.text, 0.5), 1.2)
  d.label(X(-3.95), Y(0) + 11 * d.dpr, '← 빨리 잦아드는 식', COLORS.text, 'l')
  d.label(X(0) - 5 * d.dpr, Y(3.0), '↑ 빨리 흔들리는 식', COLORS.text, 'r')
  const g = growth(kind, values.re, values.im)
  d.circle(X(values.re), Y(values.im), 7, g <= 1 ? COLORS.green : COLORS.red)
  d.ring(X(values.re), Y(values.im), 7, COLORS.text, 2)
  frameBox(d, b, COLORS.grid)
  // 오른쪽: 그 식을 실제로 걸어 본 모습
  const q = fit(r, 1)
  rect(d, q, [0.075, 0.085, 0.12])
  const [cx, cy, k] = [q.x + q.w / 2, q.y + q.h / 2, q.w / 4.2]
  d.ring(cx, cy, k / d.dpr, fade(COLORS.dim, 0.7), 1)
  const slope: Slope = (_, [x, y]) => [values.re * x! - values.im * y!, values.re * y! + values.im * x!]
  let y: State = [1, 0]
  const list: number[] = [cx + k, cy]
  for (let i = 0; i < Math.floor(clock * 4) % 26; i++) {
    y = METHODS[m]!(slope, 0, y, 1)
    if (Math.hypot(y[0]!, y[1]!) > 2.1) break
    list.push(cx + y[0]! * k, cy - y[1]! * k)
  }
  d.polyline(list, fade(TONES[m]!, 0.7), 2)
  for (let i = 0; i < list.length; i += 2) d.circle(list[i]!, list[i + 1]!, 4, TONES[m]!)
  frameBox(d, q, COLORS.grid)
  const truth = Math.exp(values.re)
  return [`${NAMES[m]}: 초록이면 잦아들고 빨강이면 커진다`, `걸음마다 ${g.toFixed(2)}배 · 정답은 ${truth.toFixed(2)}배 · 눌러서 옮긴다`]
}

// ---- 걸음 조절 ----

function drawAdaptive(d: Draw): Lines {
  const [l, r] = split(area(d), 0.62, 12 * d.dpr)
  const period = 2 * Math.PI * (1 / (2 - 0.16)) ** 1.5
  const allow = 10 ** -values.allow
  let [y, t, h]: [State, number, number] = [[1, 0, 0, 0.4], 0, 0.2]
  const path: number[] = [1, 0]
  const sizes: [number, number][] = []
  const now = (since * 0.5) % 2.6
  let n = 0
  while (t < Math.min(1, now) * period && n < 900) {
    const s = adaptive(orbit, t, y, h, allow)
    sizes.push([t / period, s.t - t], [s.t / period, s.t - t])
    ;[y, t, h] = [s.y, s.t, s.next]
    path.push(y[0]!, y[1]!)
    n++
  }
  rect(d, l, [0.075, 0.085, 0.12])
  const k = Math.min(l.w / 1.35, l.h / 0.95)
  const [cx, cy] = [l.x + l.w / 2 - 0.46 * k, l.y + l.h / 2]
  const list = path.map((v, i) => (i % 2 ? cy - v * k : cx + v * k))
  d.polyline(list, fade(COLORS.yellow, 0.5), 1.6)
  for (let i = 0; i < list.length; i += 2) d.circle(list[i]!, list[i + 1]!, 3.6, COLORS.yellow)
  d.circle(cx, cy, 9, [1, 0.85, 0.45])
  const inner = { x: r.x, y: r.y + 4 * d.dpr, w: r.w, h: r.h - 20 * d.dpr }
  const most = Math.max(0.02, ...sizes.map((s) => s[1])) * 1.15
  const c = chart(d, inner, [0, 1], [0, most], [])
  c.curve(sizes, COLORS.green, 2.5)
  d.label(inner.x + 6 * d.dpr, inner.y + 12 * d.dpr, '한 걸음의 시간', COLORS.green, 'l')
  d.label(inner.x + inner.w / 2, inner.y + inner.h + 9 * d.dpr, '한 바퀴', COLORS.dim)
  const all = sizes.map((s) => s[1])
  return ['해에 가까우면 잘게, 멀면 성큼', `${n}걸음 · 한 걸음이 ${Math.min(...all).toFixed(3)}에서 ${Math.max(...all).toFixed(3)}까지`]
}

export function frame(time: number): void {
  if (!d) return
  const dt = Math.max(0, Math.min(time - last, 0.05))
  last = time
  clock += dt
  since += dt
  d.begin()
  const [title, second] = values.scene === 0 ? drawPlanets(d, dt) : [drawSlope, drawOrder, drawSpring, drawStiff, drawRegion, drawAdaptive][values.scene - 1]!(d)
  info(d, 0, title)
  info(d, 1, second)
  d.end()
}

export function dispose(): void {
  d?.dispose()
  d = null
}
