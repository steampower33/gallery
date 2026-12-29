// 디퓨전: 온통 잡음인 것에서 시작해 조금씩 맑게 하며 그림을 만든다.
//   diffusion.ts  잡음의 크기, 맑은 모습 맞히기, 한 걸음 (글 끝에 실린다)
//   trained.ts    미리 배워 둔 신경망 둘 (숫자 그림, 평면의 점)
//   index.ts      장면과 그림
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import { escapeHtml, fade, fit, frameBox, gray, info, pixels, rect, under, type Box } from '../_shared/figure'
import { unpackKnobs } from '../_shared/pack'
import { N, write } from '../cnn/digits'
import { ask, blank, guided, ideal, schedule, stride, type Cleaner, type Net } from './diffusion'
import code from './diffusion.ts?raw'
import notesHtml from './notes.md'
import { DIGIT, POINT } from './trained'

export const notes = notesHtml.replace('{{code}}', () => escapeHtml(code.trim()))

const values = { scene: 0, steps: 24, push: 2, digit: -1, view: 0, again: 0, sigma: 0.6, who: 0, kind: 2, pick: 5 }

export const params: readonly ParamDef[] = [
  { key: 'scene', label: '장면 (0 잡음에서 숫자로 · 1 잡음 섞기 · 2 어느 쪽이 맑은가 · 3 점들의 길)', min: 0, max: 3, step: 1, value: values.scene },
  { key: 'steps', label: '걸음 수', min: 1, max: 60, step: 1, value: values.steps },
  { key: 'push', label: '갈래 쪽으로 미는 정도', min: 0, max: 8, step: 0.5, value: values.push },
  { key: 'digit', label: '만들 숫자 (-1 은 0부터 9까지)', min: -1, max: 9, step: 1, value: values.digit },
  { key: 'view', label: '보기 (0 지금 그림 · 1 맞힌 맑은 모습)', min: 0, max: 1, step: 1, value: values.view },
  { key: 'again', label: '다른 잡음에서 (바꿀 때마다)', min: 0, max: 20, step: 1, value: values.again },
  { key: 'pick', label: '잡음 섞기: 숫자', min: 0, max: 9, step: 1, value: values.pick },
  { key: 'sigma', label: '어느 쪽이 맑은가: 잡음의 크기', min: 0.05, max: 4, step: 0.05, value: values.sigma },
  { key: 'who', label: '맞히는 쪽 (0 신경망 · 1 자료를 다 외운 셈)', min: 0, max: 1, step: 1, value: values.who },
  { key: 'kind', label: '점의 갈래 (0 파랑 · 1 주황 · 2 아무거나)', min: 0, max: 2, step: 1, value: values.kind },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 잡음에서 숫자로
  noise: { scene: 1 }, // 잡음 섞기
  guess: { view: 1 }, // 맑은 모습 맞히기
  field: { scene: 2 }, // 어느 쪽이 맑은가
  walk: { scene: 3 }, // 조금씩 여러 번
  few: { steps: 1, digit: 3 }, // 걸음을 줄이면
  copy: { scene: 3, who: 1 }, // 베끼지 않는 까닭
  push: { digit: 8, push: 6 }, // 말 듣게 밀기
  free: { digit: 7 },
}

let d: Draw | null = null
let last = 0
let clock = 0

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
  if (key !== 'view' && key !== 'sigma') [batch, swarm, album] = [null, null, null]
}
export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  d = createDraw(canvas, device, gpu)
  last = 0
}

const ORANGE: Color = [1, 0.66, 0.3]
const SIDES: [Color, Color, Color] = [[0.42, 0.62, 0.95], ORANGE, COLORS.green]
type Lines = [string, string]
const area = (d: Draw): Box => {
  const top = under(d, 2)
  return { x: 12 * d.dpr, y: top, w: d.w - 24 * d.dpr, h: d.h - top - 12 * d.dpr }
}
const dicer = (seed: number) => {
  let s = seed
  return () => (s = (s * 48271) % 2147483647) / 2147483647
}
const beller = (seed: number) => {
  const dice = dicer(seed)
  return () => Math.sqrt(-2 * Math.log(dice() + 1e-12)) * Math.cos(2 * Math.PI * dice())
}
let nets: { digit: Net; point: Net } | null = null
const ready = () => (nets ??= { digit: unpackKnobs(blank(256, 224, 10, DIGIT.spread), DIGIT.knobs), point: unpackKnobs(blank(2, 64, 2, POINT.spread), POINT.knobs) })
const M = 16
/** 잡음이 커도 밝기가 넘치지 않게 크기를 맞춰 칠한다 */
const paint = (x: Float64Array, sigma: number) => pixels(x.map((v) => ((v * DIGIT.spread) / Math.hypot(sigma, DIGIT.spread) + 1) / 2), gray)
const level = (v: number) => (v < 0.095 ? v.toFixed(2) : v.toFixed(1))

// ---- 잡음에서 숫자로 ----
interface One { x: Float64Array; clean: Float64Array | null; how: Cleaner }
let batch: { all: One[]; plan: number[]; at: number; due: number } | null = null
function drawDigits(d: Draw): Lines {
  const net = ready().digit
  if (!batch) {
    const plan = schedule(values.steps)
    const bell = beller(77 + values.again * 131)
    batch = {
      plan,
      at: 0,
      due: clock + 0.9,
      all: Array.from({ length: 10 }, (_, i) => ({ x: Float64Array.from({ length: M * M }, () => bell() * plan[0]!), clean: null, how: guided(net, values.digit < 0 ? i : values.digit, values.push) })),
    }
  }
  const s = batch
  const done = s.at >= values.steps
  if (clock > s.due) {
    if (done) {
      batch = null
      values.again = (values.again + 1) % 21
      return drawDigits(d)
    }
    for (const o of s.all) {
      o.clean = o.how(o.x, s.plan[s.at]!)
      o.x = stride(o.x, o.clean, s.plan[s.at]!, s.plan[s.at + 1]!)
    }
    s.at++
    s.due = clock + (s.at >= values.steps ? 3.2 : Math.max(0.1, 3 / values.steps))
  }
  const b = area(d)
  const grid: Box = { ...b, h: b.h - 34 * d.dpr }
  const cols = grid.w > grid.h * 1.6 ? 5 : grid.w > grid.h * 0.9 ? 4 : 3
  const rows = cols === 4 ? 3 : Math.ceil(10 / cols)
  const u = Math.min(grid.w / cols, grid.h / rows)
  s.all.forEach((o, i) => {
    const q = { x: grid.x + (grid.w - u * cols) / 2 + (i % cols) * u, y: grid.y + (grid.h - u * rows) / 2 + Math.floor(i / cols) * u, w: u * 0.94, h: u * 0.94 }
    const guess = values.view && o.clean
    d.image(`d${i}`, guess ? paint(o.clean!, 0) : paint(o.x, s.plan[s.at]!), M, M, q)
  })
  // 남은 잡음
  const y = b.y + b.h - 12 * d.dpr
  rect(d, { x: b.x, y, w: b.w, h: 5 * d.dpr }, [0.13, 0.14, 0.19])
  rect(d, { x: b.x, y, w: (b.w * s.at) / values.steps, h: 5 * d.dpr }, COLORS.green)
  return [`${s.at} / ${values.steps}걸음 · 남은 잡음 ${level(s.plan[s.at]!)}`, `${values.view ? '지금 신경망이 맞힌 맑은 모습' : '잡음에서 시작해 맑아지는 그림'} · 숫자 ${values.digit < 0 ? '0부터 9까지' : values.digit} · 미는 정도 ${values.push}`]
}

// ---- 잡음 섞기 ----
const LEVELS = [0, 0.2, 0.5, 1, 2, 5]
let album: { mixed: Float64Array[]; guess: Float64Array[] } | null = null
function drawNoise(d: Draw): Lines {
  if (!album) {
    const wide = write(values.pick, dicer(41 + values.again * 57), 0.8)
    const clean = Float64Array.from({ length: M * M }, (_, i) => wide[(Math.floor(i / M) + 2) * N + (i % M) + 2]! * 2 - 1)
    const bell = beller(9 + values.again)
    const noise = clean.map(() => bell())
    const mixed = LEVELS.map((s) => clean.map((v, i) => v + s * noise[i]!))
    const net = ready().digit
    album = { mixed, guess: mixed.map((x, i) => (i ? ask(net, 10)(x, LEVELS[i]!) : clean)) }
  }
  const b = area(d)
  const wide = b.w > b.h
  const cols = wide ? 6 : 2
  const rows = wide ? 2 : 6
  const u = Math.min(b.w / cols, (b.h - 40 * d.dpr) / (wide ? 2.3 : 6.2))
  const ox = b.x + (b.w - u * cols - (wide ? 0 : 50 * d.dpr)) / 2 + (wide ? 0 : 50 * d.dpr)
  const oy = b.y + (b.h - u * rows * (wide ? 1.12 : 1)) / 2
  LEVELS.forEach((s, i) => {
    const put = (row: number): Box => (wide ? { x: ox + i * u, y: oy + row * u * 1.16, w: u * 0.93, h: u * 0.93 } : { x: ox + row * u, y: oy + i * u, w: u * 0.93, h: u * 0.93 })
    const [p, q] = [put(0), put(1)]
    d.image(`m${i}`, paint(album!.mixed[i]!, s), M, M, p)
    d.image(`g${i}`, paint(album!.guess[i]!, 0), M, M, q)
    if (i) frameBox(d, q, COLORS.green, 1.5)
    if (wide) d.label(p.x + p.w / 2, p.y - 11 * d.dpr, d.compact ? `${s}` : `잡음 ${s}`, COLORS.dim)
    else d.label(p.x - 8 * d.dpr, p.y + p.h / 2, `${s}`, COLORS.dim, 'r')
  })
  return [`숫자 ${values.pick}에 잡음을 점점 크게 섞는다`, `${wide ? '아랫줄' : '오른쪽'}(초록 테)은 그것만 보고 신경망이 맞힌 맑은 모습`]
}

// ---- 평면의 점 ----
/** 두 갈래 소용돌이 */
function spiral(count: number, seed: number): { x: [number, number]; kind: number }[] {
  const dice = dicer(seed)
  const bell = beller(seed + 1)
  return Array.from({ length: count }, (_, i) => {
    const r = dice() ** 0.6
    const a = r * 4.4 + Math.PI * (i % 2) + 0.5
    const s = 0.25 + 1.45 * r
    return { x: [Math.cos(a) * s + bell() * 0.03, Math.sin(a) * s + bell() * 0.03], kind: i % 2 }
  })
}
const FEW = spiral(60, 21)
const MANY = spiral(500, 5)
const cleaner = (kind: number): Cleaner => (values.who ? ideal(FEW.filter((p) => kind === 2 || p.kind === kind).map((p) => p.x)) : guided(ready().point, kind, kind === 2 ? 1 : values.push))
/** 잡음이 클수록 판을 줄여, 흩어진 점이 화면에 들어오게 한다 */
const plane = (b: Box, sigma: number) => {
  const k = (b.w / 4.5) / Math.hypot(1, sigma)
  return { at: (x: ArrayLike<number>): [number, number] => [b.x + b.w / 2 + x[0]! * k, b.y + b.h / 2 + x[1]! * k], k }
}
const inside = (b: Box, [x, y]: [number, number]) => x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h

function drawField(d: Draw): Lines {
  const b = fit(area(d), 1.25)
  rect(d, b, [0.06, 0.065, 0.095])
  const s = values.sigma
  const { at, k } = plane(b, s)
  for (const p of values.who ? FEW : MANY) if (values.kind === 2 || p.kind === values.kind) d.circle(...at(p.x), 2.4, fade(SIDES[p.kind]!, 0.8))
  const how = cleaner(values.kind)
  const cell = b.w / 17
  for (let j = 0; j * cell < b.h - cell * 0.3; j++) for (let i = 0; i < 17; i++) {
    const [px, py] = [b.x + (i + 0.5) * cell, b.y + (j + 0.5) * cell]
    const x = Float64Array.of((px - b.x - b.w / 2) / k, (py - b.y - b.h / 2) / k)
    const c = how(x, s)
    const [dx, dy] = [(c[0]! - x[0]!) * k, (c[1]! - x[1]!) * k]
    const l = Math.hypot(dx, dy)
    if (l < 2 * d.dpr) continue
    const m = Math.min(l, cell * 0.72) / l
    d.arrow(px - (dx * m) / 2, py - (dy * m) / 2, px + (dx * m) / 2, py + (dy * m) / 2, [0.5, 0.55, 0.68], 1.4)
  }
  const p = d.pointer
  const q: [number, number] = inside(b, [p.x, p.y]) ? [p.x, p.y] : [b.x + b.w * (0.5 + 0.3 * Math.cos(clock * 0.5)), b.y + b.h * (0.5 + 0.34 * Math.sin(clock * 0.5))]
  const x = Float64Array.of((q[0] - b.x - b.w / 2) / k, (q[1] - b.y - b.h / 2) / k)
  const c = at(how(x, s))
  d.line(...q, ...c, COLORS.yellow, 2.5)
  d.circle(...q, 6, COLORS.yellow)
  d.ring(...c, 8, COLORS.green, 3)
  frameBox(d, b, COLORS.grid)
  return [`잡음의 크기가 ${s.toFixed(2)}일 때, 자리마다 맑은 쪽이 어디인가`, '노란 점을 옮겨 보자 · 초록 고리가 그 점의 맑은 모습으로 맞힌 자리']
}

const CROWD = 160
let swarm: { x: Float64Array[]; trail: Float64Array[][]; how: Cleaner; plan: number[]; at: number; due: number } | null = null
function drawWalk(d: Draw): Lines {
  if (!swarm) {
    const plan = schedule(values.steps)
    const bell = beller(31 + values.again * 17)
    const x = Array.from({ length: CROWD }, () => Float64Array.of(bell() * plan[0]!, bell() * plan[0]!))
    swarm = { x, trail: x.map((p) => [p]), how: cleaner(values.kind), plan, at: 0, due: clock + 0.8 }
  }
  const s = swarm
  if (clock > s.due) {
    if (s.at >= values.steps) {
      swarm = null
      values.again = (values.again + 1) % 21
      return drawWalk(d)
    }
    s.x = s.x.map((x) => stride(x, s.how(x, s.plan[s.at]!), s.plan[s.at]!, s.plan[s.at + 1]!))
    s.x.forEach((x, i) => s.trail[i]!.push(x))
    s.at++
    s.due = clock + (s.at >= values.steps ? 3.5 : Math.max(0.07, 2.6 / values.steps))
  }
  const b = fit(area(d), 1.25)
  rect(d, b, [0.06, 0.065, 0.095])
  const now = plane(b, s.plan[s.at]!)
  const data = values.who ? FEW : MANY
  const mine = data.filter((p) => values.kind === 2 || p.kind === values.kind)
  for (const p of mine) values.who ? d.ring(...now.at(p.x), 6, fade(SIDES[p.kind]!, 0.9), 1.5) : d.circle(...now.at(p.x), 2, fade(SIDES[p.kind]!, 0.45))
  // 지나온 길: 그때의 판 크기로 그린다
  for (let i = 0; i < CROWD; i += 5) {
    const line = s.trail[i]!.map((x, k) => plane(b, s.plan[k]!).at(x)).filter((q) => inside(b, q)).flat()
    if (line.length > 2) d.polyline(line, [0.36, 0.38, 0.3], 1.2)
  }
  let same = 0
  for (const x of s.x) {
    if (mine.some((p) => Math.hypot(p.x[0] - x[0]!, p.x[1] - x[1]!) < 0.004)) same++
    const q = now.at(x)
    if (inside(b, q)) d.circle(...q, 3.2, COLORS.yellow)
  }
  frameBox(d, b, COLORS.grid)
  return [`${s.at} / ${values.steps}걸음 · 남은 잡음 ${level(s.plan[s.at]!)}`, `노란 점 ${CROWD}개 가운데 자료와 똑같은 자리에 온 것 ${same}개 · ${values.who ? '자료 60개를 다 외운 셈' : '신경망'}`]
}

export function frame(time: number): void {
  if (!d) return
  const dt = Math.max(0, Math.min(time - last, 0.05))
  last = time
  clock += dt
  d.begin()
  const [title, second] = [drawDigits, drawNoise, drawField, drawWalk][values.scene]!(d)
  info(d, 0, title)
  info(d, 1, second)
  d.end()
}

export function dispose(): void {
  d?.dispose()
  d = null
}
