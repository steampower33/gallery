// GPU 가 느려지는 까닭: 발맞춰 가는 줄, 메모리의 계단, 읽기와 셈의 균형, 재는 법.
//   bench.wgsl  시간을 재는 셰이더 넷 (글 끝에 실린다)
//   bench.ts    GPU 안의 시계로 재기 (글 끝에 실린다)
//   lanes.ts    줄이 얼마나 노는지 세기
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import { chart, escapeHtml, fade, fit, frameBox, info, mix, pixels, rect, split, under, type Box } from '../_shared/figure'
import { createBench, type Bench, type Knobs, type Test } from './bench'
import { escapeTime, share, tiles } from './lanes'
import shader from './bench.wgsl?raw'
import code from './bench.ts?raw'
import notesHtml from './notes.md'

export const notes = notesHtml.replace('{{shader}}', () => escapeHtml(shader.trim())).replace('{{code}}', () => escapeHtml(code.trim()))

const values = { scene: 0, mixed: 1, line: 1, sorted: 0, soa: 0, again: 0 }

export const params: readonly ParamDef[] = [
  { key: 'scene', label: '장면 (0 읽는 순서 · 1 발맞추기 · 2 노는 자리 · 3 다시 줄 세우기 · 4 재 보기 · 5 메모리의 계단 · 6 놓는 방법 · 7 읽기와 셈 · 8 나눠 시키기 · 9 재는 법)', min: 0, max: 9, step: 1, value: values.scene },
  { key: 'mixed', label: '갈림길 (0 모두 같은 쪽 · 1 섞여 있음)', min: 0, max: 1, step: 1, value: values.mixed },
  { key: 'line', label: '한 줄의 사람 수 (0 여덟 · 1 서른둘 · 2 백스물여덟)', min: 0, max: 2, step: 1, value: values.line },
  { key: 'sorted', label: '일이 비슷한 사람끼리', min: 0, max: 1, step: 1, value: values.sorted },
  { key: 'soa', label: '놓는 방법 (0 하나씩 묶어 · 1 같은 것끼리)', min: 0, max: 1, step: 1, value: values.soa },
  { key: 'again', label: '다시 재기 (바꿀 때마다)', min: 0, max: 1, step: 1, value: values.again },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 읽는 순서
  lanes: { scene: 1 }, // 발맞춰 가는 줄
  idle: { scene: 2 }, // 노는 자리
  sort: { scene: 3, sorted: 1 }, // 다시 줄 세우기
  test: { scene: 4 }, // 재 보기
  ladder: { scene: 5 }, // 메모리의 계단
  layout: { scene: 6 }, // 놓는 방법
  roof: { scene: 7 }, // 읽기와 셈
  calls: { scene: 8 }, // 나눠 시키기
  clock: { scene: 9 }, // 재는 법
  free: {},
}

let restart = true
export function setParam(key: string, value: number): void {
  if (!(key in values)) return
  const k = key as keyof typeof values
  if (values[k] !== value && (k === 'scene' || k === 'again')) restart = true
  values[k] = value
}

let d: Draw | null = null
let bench: Bench | null = null
let deviceRef: GPUDevice | null = null
let alive = 0
let last = 0
let clock = 0

// ── 재기 ────────────────────────────────────────────────
interface Item {
  test: Test
  knobs: Omit<Knobs, 'people'> & { people?: number }
  ms: number[]
}
let items: Item[] = []
let turn = 0
let busy = false
let people = 0 // 이 기기에 알맞은 사람 수. 느린 기기에서는 적게 시킨다
let trial = 2 ** 14
let tries: number[] = []
let nextAt = 0
const middle = (v: readonly number[]) => (v.length ? [...v].sort((a, b) => a - b)[v.length >> 1]! : NaN)
const plan = (test: Test, list: readonly Item['knobs'][]) => (items = list.map((knobs) => ({ test, knobs, ms: [] })))

/** 하나 재고, 끝나면 다음 것을 잰다. 화면이 멎지 않게 한 번에 하나만 시킨다. */
function measure(keep = 9): void {
  if (busy || !items.length || clock < nextAt) return
  bench ??= createBench(deviceRef!)
  const mine = alive
  busy = true
  nextAt = clock + 0.03
  if (!people) {
    // 가장 느린 일이 2ms 를 넘을 때까지 사람을 늘려 본다
    void bench.time('walk', { reads: 64, stride: 0, people: trial }).then((ms) => {
      if (mine !== alive || ms === null) return
      busy = false
      // 막 깨어난 GPU 는 느리므로, 여러 번 가운데 가장 빠른 것을 믿는다
      tries.push(ms)
      if (tries.length < 5) return
      if (Math.min(...tries) > 3 || trial >= 2 ** 20) people = trial
      else trial *= 2
      tries = []
    })
    return
  }
  const item = items[turn++ % items.length]!
  void bench.time(item.test, { people, ...item.knobs }).then((ms) => {
    if (mine !== alive || ms === null) return
    busy = false
    item.ms.push(ms)
    if (item.ms.length > keep) item.ms.shift()
    // GPU 가 다 깨어나서 너무 금방 끝나게 되었으면 사람을 늘려 처음부터 다시 잰다
    const enough = item.knobs.people || people >= 2 ** 20 || items.some((i) => i.ms.length < 3) || items.some((i) => middle(i.ms) > 4)
    if (enough) return
    people *= 2
    for (const i of items) i.ms = []
  })
}

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  d = createDraw(canvas, device, gpu)
  deviceRef = device
  bench = null
  alive++
  busy = false
  people = 0
  trial = 2 ** 14
  tries = []
  last = clock = nextAt = 0
  restart = true
}

type Lines = [string, string]
const area = (d: Draw, foot = 8): Box => {
  const top = under(d, 2)
  return { x: 12 * d.dpr, y: top, w: d.w - 24 * d.dpr, h: d.h - top - foot * d.dpr }
}
const say = (ms: number) => (!Number.isFinite(ms) ? '…' : ms < 0.1 ? '0.1ms 아래' : ms < 10 ? `${ms.toFixed(2)}ms` : `${ms.toFixed(1)}ms`)
const DARK: Color = [0.09, 0.1, 0.14]

/** 이름과 시간을 막대로 늘어놓는다. */
function bars(d: Draw, b: Box, names: readonly string[], colors: readonly Color[]): number[] {
  const ms = items.map((i) => middle(i.ms))
  const most = Math.max(0.2, ...ms.filter(Number.isFinite)) * 1.02
  const row = Math.min(b.h / names.length, 64 * d.dpr)
  const y0 = b.y + Math.max(0, (b.h - row * names.length) * 0.3)
  names.forEach((name, k) => {
    const box = { x: b.x, y: y0 + k * row + row * 0.1, w: b.w, h: row * 0.8 }
    rect(d, box, DARK)
    if (Number.isFinite(ms[k]!)) rect(d, { ...box, w: Math.max(2 * d.dpr, (b.w * ms[k]!) / most) }, fade(colors[k % colors.length]!, 0.7))
    d.label(box.x + 8 * d.dpr, box.y + box.h / 2, name, COLORS.text, 'l')
    d.label(box.x + box.w - 8 * d.dpr, box.y + box.h / 2, say(ms[k]!), COLORS.text, 'r')
  })
  return ms
}
const crowd = () => (people ? `${(people / 10000).toFixed(people < 100000 ? 1 : 0)}만 명` : '알맞은 양을 찾는 중')

// ── 0: 읽는 순서 ─────────────────────────────────────────
function drawOrder(d: Draw): Lines {
  if (!items.length) plan('walk', [{ reads: 64, stride: 1 }, { reads: 64, stride: 5 }, { reads: 64, stride: 17 }, { reads: 64, stride: 0 }])
  measure()
  const ms = bars(d, area(d), ['바로 옆 칸을', '다섯 칸 건너', '열일곱 칸 건너', '뒤죽박죽'], [COLORS.green, COLORS.yellow, COLORS.yellow, COLORS.red])
  const times = ms[3]! / ms[0]!
  return [`${crowd()}이 저마다 예순네 번 읽어 더한다`, Number.isFinite(times) ? `읽는 순서만 바꿔도 ${times < 10 ? times.toFixed(1) : times.toFixed(0)}배 · 이 기기에서 잰 가운데 값` : '이 기기의 GPU 에서 재는 중']
}

// ── 1: 발맞춰 가는 줄 ────────────────────────────────────
const KIND = [0, 1, 1, 0, 1, 0, 0, 1]
function drawLanes(d: Draw): Lines {
  const b = area(d)
  const n = 8
  const kinds = values.mixed ? KIND : KIND.map(() => 0)
  // 다 함께 하는 일 2, 갈림길의 왼쪽 4, 오른쪽 5, 다 함께 하는 일 2
  const parts: { len: number; who: (k: number) => boolean; color: Color; name: string }[] = [
    { len: 2, who: () => true, color: COLORS.blue, name: '함께' },
    ...(kinds.includes(0) ? [{ len: 4, who: (k: number) => kinds[k] === 0, color: COLORS.green, name: '맞으면' }] : []),
    ...(kinds.includes(1) ? [{ len: 5, who: (k: number) => kinds[k] === 1, color: COLORS.yellow, name: '아니면' }] : []),
    { len: 2, who: () => true, color: COLORS.blue, name: '함께' },
  ]
  const total = parts.reduce((s, p) => s + p.len, 0)
  const t = Math.min(total, (clock * 2.6) % (total + 3))
  const left = 44 * d.dpr
  const cell = (b.w - left) / 13
  const row = b.h / n
  let used = 0
  let at = 0
  for (const p of parts) {
    for (let s = 0; s < p.len; s++, at++) {
      if (at >= t) continue
      for (let k = 0; k < n; k++) {
        const on = p.who(k)
        if (on) used++
        const box = { x: b.x + left + at * cell + d.dpr, y: b.y + k * row + d.dpr, w: cell - 2 * d.dpr, h: row - 2 * d.dpr }
        rect(d, box, on ? fade(p.color, 0.75) : fade(COLORS.red, 0.14))
      }
    }
  }
  for (let k = 0; k < n; k++) d.label(b.x, b.y + (k + 0.5) * row, `${k + 1}번`, COLORS.dim, 'l')
  if (t < total) d.line(b.x + left + Math.ceil(t) * cell, b.y, b.x + left + Math.ceil(t) * cell, b.y + b.h, COLORS.text, 1.5)
  const seen = Math.min(at, Math.ceil(t)) * n
  return [values.mixed ? '갈림길에서 초록과 노랑을 차례로 모두 겪는다' : '모두 같은 쪽이면 다른 쪽은 통째로 건너뛴다', `가로가 시간 · 붉은 칸은 논다 · 일한 칸 ${seen ? ((used / seen) * 100).toFixed(0) : 100}%`]
}

// ── 2, 3: 픽셀마다 일의 양이 다르면 ───────────────────────
const [NX, NY, MOST] = [192, 128, 96]
let costs: Float32Array | null = null
const cost = () => (costs ??= Float32Array.from({ length: NX * NY }, (_, k) => escapeTime(-0.62 + (((k % NX) + 0.5) / NX - 0.5) * 3, ((Math.floor(k / NX) + 0.5) / NY - 0.5) * 2, MOST)))
const LINES = [[4, 2], [8, 4], [16, 8]] as const
const heat = (v: number): Color => (v >= MOST ? [0.05, 0.05, 0.08] : mix(mix([0.08, 0.14, 0.4], [0.9, 0.5, 0.25], Math.min(1, Math.sqrt(v / MOST) * 1.5)), [1, 0.95, 0.7], Math.max(0, Math.sqrt(v / MOST) * 1.5 - 1) * 2))
const views = new Map<string, Uint8ClampedArray<ArrayBuffer>>()
function drawIdle(d: Draw): Lines {
  const work = cost()
  const [w, h] = LINES[values.line]!
  const key = `idle${values.line}`
  if (!views.has('work')) views.set('work', pixels(work, heat))
  if (!views.has(key)) {
    // 줄마다: 가장 오래 걸린 사람에 견줘 이 사람이 논 몫
    const lost = new Float32Array(NX * NY)
    const order = tiles(NX, NY, w, h)
    for (let i = 0; i < order.length; i += w * h) {
      let longest = 0
      for (let k = i; k < i + w * h; k++) longest = Math.max(longest, work[order[k]!]!)
      for (let k = i; k < i + w * h; k++) lost[order[k]!] = (longest - work[order[k]!]!) / MOST
    }
    views.set(key, pixels(lost, (v) => mix([0.09, 0.1, 0.15], [1, 0.36, 0.28], Math.min(1, v * 1.4))))
  }
  const boxes = split(area(d), 0.5, 12 * d.dpr).map((box) => {
    const inner = { ...box, y: box.y + 16 * d.dpr, h: box.h - 16 * d.dpr }
    return fit(inner, NX / NY)
  })
  d.image('work', views.get('work')!, NX, NY, boxes[0]!)
  d.image(key, views.get(key)!, NX, NY, boxes[1]!)
  boxes.forEach((b, k) => {
    frameBox(d, b, COLORS.axis, 1)
    d.label(b.x + b.w / 2, b.y - 9 * d.dpr, k ? '붉을수록 오래 논다' : '밝을수록 일이 많다 (검정이 최대)', k ? COLORS.red : COLORS.text)
  })
  const order = tiles(NX, NY, w, h)
  const part = share(Float32Array.from(order, (k) => work[k]!), w * h)
  return [`픽셀 ${w}×${h} = ${w * h}명이 한 줄로 발맞춘다`, `일한 시간 ${(part * 100).toFixed(0)}% · 나머지는 줄에서 가장 느린 사람을 기다렸다`]
}

let from = -1
function drawSort(d: Draw): Lines {
  const work = cost()
  const line = 32
  const order = tiles(NX, NY, 8, 4)
  // 가장 많이 노는 여섯 줄을 골라 보여 준다
  if (from < 0) {
    let worst = 0
    for (let i = 0; i + 6 * line <= order.length; i += line) {
      const part = Float32Array.from({ length: 6 * line }, (_, k) => work[order[i + k]!]!)
      const lost = part.reduce((a, v) => a + v, 0) * (1 / share(part, line) - 1)
      if (lost > worst) [worst, from] = [lost, i]
    }
  }
  const shown = Array.from({ length: 6 * line }, (_, i) => work[order[from + i]!]!)
  const row = values.sorted ? [...shown].sort((a, b) => a - b) : shown
  const b = area(d)
  const c = chart(d, b, [0, row.length], [0, MOST * 1.04])
  for (let g = 0; g < 6; g++) {
    const part = row.slice(g * line, (g + 1) * line)
    const top = Math.max(...part)
    rect(d, { x: c.X(g * line) + d.dpr, y: c.Y(top), w: c.X(line) - c.X(0) - 2 * d.dpr, h: c.Y(0) - c.Y(top) }, fade(COLORS.red, 0.2))
    part.forEach((v, i) => rect(d, { x: c.X(g * line + i) + d.dpr * 0.5, y: c.Y(v), w: c.X(1) - c.X(0) - d.dpr * 0.5, h: c.Y(0) - c.Y(v) }, fade(COLORS.green, 0.8)))
    d.line(c.X(g * line), c.Y(top), c.X((g + 1) * line), c.Y(top), COLORS.red, 1.6)
  }
  const all = (sorted: boolean) => share(sorted ? [...work].sort((a, b) => a - b) : Array.from(order, (k) => work[k]!), line)
  return [values.sorted ? '일이 비슷한 사람끼리 다시 줄을 세웠다' : '이웃한 픽셀끼리 줄을 세웠다', `가장 많이 노는 여섯 줄 · 그림 전체에서 일한 시간 ${(all(values.sorted === 1) * 100).toFixed(0)}%`]
}

// ── 4: 재 보기 ───────────────────────────────────────────
function drawTest(d: Draw): Lines {
  const blocks = [1, 8, 32, 128, 1024]
  if (!items.length) plan('uneven', blocks.map((block) => ({ block, work: 4000 })))
  measure()
  const ms = bars(d, area(d), blocks.map((n) => (n === 1 ? '한 명 걸러 한 명' : `${n}명씩 모여서`)), [COLORS.red, COLORS.red, COLORS.yellow, COLORS.green, COLORS.green])
  const gain = ms[0]! / ms[4]!
  return ['절반만 일한다. 어떻게 모여 있느냐만 다르다', Number.isFinite(gain) ? `일의 양은 모두 같은데 ${gain.toFixed(1)}배 차이 · 이 기기에서 잰 값` : '이 기기의 GPU 에서 재는 중']
}

// ── 5: 메모리의 계단 ─────────────────────────────────────
const LADDER = Array.from({ length: 15 }, (_, i) => i + 10) // 4KB 부터 64MB 까지
const bytes = (e: number) => (e + 2 < 20 ? `${2 ** (e + 2 - 10)}KB` : `${2 ** (e + 2 - 20)}MB`)
function drawLadder(d: Draw): Lines {
  if (!items.length) plan('walk', LADDER.map((e) => ({ reads: 64, stride: 0, mask: 2 ** e - 1 })))
  measure(5)
  const b = area(d, 24)
  const got = items.map((i) => middle(i.ms) || NaN) // 시계의 눈금보다 짧아 0 이 나온 것은 뺀다
  const each = got.map((ms) => (ms * 1e6) / (people * 64)) // 읽기 하나에 나노초
  const ok = each.filter(Number.isFinite)
  const base = Math.max(1e-6, Math.min(...ok))
  const top = ok.length ? Math.max(...ok) / base : 10
  const c = chart(d, b, [9.5, 24.5], [0, Math.log2(top) * 1.12 + 0.3], [1, 2, 3, 4, 5, 6].filter((v) => v < Math.log2(top) * 1.1))
  const dots = LADDER.map((e, i) => [e, Math.log2(each[i]! / base)] as [number, number]).filter((p) => Number.isFinite(p[1]))
  c.curve(dots, COLORS.yellow, 2.6)
  for (const [x, y] of dots) d.circle(c.X(x), c.Y(y), d.compact ? 3.5 : 5, COLORS.yellow)
  for (const e of d.compact ? [10, 14, 18, 22] : [10, 12, 14, 16, 18, 20, 22, 24]) d.label(c.X(e), b.y + b.h + 11 * d.dpr, bytes(e), COLORS.dim)
  for (const v of [1, 2, 3, 4, 5, 6]) if (v < Math.log2(top) * 1.1) d.label(b.x + 5 * d.dpr, c.Y(v) - 8 * d.dpr, `${2 ** v}배`, COLORS.dim, 'l')
  return ['뒤죽박죽 읽되, 건드리는 넓이만 키운다', dots.length === LADDER.length ? `가로가 넓이 · 가장 넓을 때 ${top.toFixed(0)}배 느리다 · 이 기기에서 잰 값` : '이 기기의 GPU 에서 재는 중']
}

// ── 6: 놓는 방법 ─────────────────────────────────────────
const FIELDS = ['x', 'y', 'z', 'm', 'u', 'v', 'w', 'a']
const TINT: Color[] = [COLORS.blue, COLORS.blue, COLORS.blue, COLORS.yellow, COLORS.green, COLORS.green, COLORS.green, COLORS.purple]
function drawLayout(d: Draw): Lines {
  const b = area(d)
  const per = 16
  const rows = 8
  const cell = { w: b.w / per, h: Math.min(b.h / rows, 58 * d.dpr) }
  const n = 16
  const now = Math.floor(clock * 4) % (n + 5)
  const lines = new Set<number>()
  const spot = (who: number, f: number) => (values.soa ? f * n + who : who * 8 + f)
  for (let who = 0; who < Math.min(n, now + 1); who++) lines.add(Math.floor(spot(who, 3) / per))
  for (let who = 0; who < n; who++)
    for (let f = 0; f < 8; f++) {
      const at = spot(who, f)
      const r = Math.floor(at / per)
      const box = { x: b.x + (at % per) * cell.w + d.dpr, y: b.y + r * cell.h + d.dpr, w: cell.w - 2 * d.dpr, h: cell.h - 2 * d.dpr }
      const used = f === 3 && who <= now
      rect(d, box, fade(TINT[f]!, used ? 0.95 : lines.has(r) ? 0.36 : 0.13))
      d.label(box.x + box.w / 2, box.y + box.h / 2, FIELDS[f]!, used ? COLORS.bg : COLORS.dim)
    }
  for (const r of lines) frameBox(d, { x: b.x, y: b.y + r * cell.h, w: b.w, h: cell.h }, COLORS.text, 1.5)
  const used = Math.min(n, now + 1)
  return [values.soa ? '같은 것끼리 모아 두었다 (SoA)' : '알갱이 하나씩 묶어 두었다 (AoS)', `무게 m 만 읽는다 · 가져온 ${lines.size * 64}바이트 가운데 쓴 것 ${((used * 4 * 100) / (lines.size * 64)).toFixed(0)}%`]
}

// ── 7: 읽기와 셈 ─────────────────────────────────────────
const WORK = [0, 1, 2, 4, 8, 16, 32, 64, 128, 256, 512]
function drawRoof(d: Draw): Lines {
  // 앞의 절반은 뒤죽박죽 읽고, 뒤의 절반은 바로 옆 칸을 읽는다. 셈은 똑같다
  if (!items.length) plan('chew', [0, 1].flatMap((stride) => WORK.map((work) => ({ reads: 128, work, stride }))))
  measure(5)
  const b = area(d, 24)
  // 시계의 눈금보다 짧아 0 이 나온 것은 눈금의 절반으로 친다
  const ms = items.map((i) => Math.max(0.05, middle(i.ms)))
  const ok = ms.filter(Number.isFinite)
  const low = ok.length ? Math.min(...ok) : 0.1
  const top = ok.length ? Math.max(...ok) : 1
  const last = WORK.length - 1
  const c = chart(d, b, [-0.4, last + 0.4], [-0.35, Math.log2(top / low) * 1.1 + 0.5])
  const curve = (from: number) => ms.slice(from, from + WORK.length).map((v, i) => [i, Math.log2(v / low)] as [number, number]).filter((q) => Number.isFinite(q[1]))
  const [mixed, near] = [curve(0), curve(WORK.length)]
  const done = mixed.length + near.length === WORK.length * 2
  // 뒤죽박죽 읽을 때, 셈을 늘려도 시간이 그대로인 데까지 (1.25배 안쪽)
  const free = done ? mixed.filter((q) => q[1] - mixed[0]![1] < 0.32).at(-1)![0] : 0
  if (done && free > 0) {
    rect(d, { x: b.x, y: b.y, w: c.X(free + 0.5) - b.x, h: b.h }, fade(COLORS.blue, 0.08))
    d.label((b.x + c.X(free + 0.5)) / 2, b.y + 14 * d.dpr, '읽기를 기다린다', COLORS.blue)
    if (b.x + b.w - c.X(free + 0.5) > 64 * d.dpr) d.label((b.x + b.w + c.X(free + 0.5)) / 2, b.y + b.h - 14 * d.dpr, '셈이 바쁘다', COLORS.red)
  }
  for (const [p, color, name] of [[near, COLORS.green, '바로 옆 칸을 읽을 때'], [mixed, COLORS.yellow, '뒤죽박죽 읽을 때']] as const) {
    c.curve(p, fade(color, 0.55), 1.8)
    for (const [x, y] of p) d.circle(c.X(x), c.Y(y), d.compact ? 3 : 4.5, color)
    if (p.length) d.label(c.X(0) + 2 * d.dpr, c.Y(p[0]![1]) - 13 * d.dpr, name, color, 'l')
  }
  WORK.forEach((w, i) => i % 2 === 0 && d.label(c.X(i), b.y + b.h + 11 * d.dpr, i === 0 ? '셈 0번' : `${w}번`, COLORS.dim))
  const told = !done ? '이 기기의 GPU 에서 재는 중' : free > 0 ? `뒤죽박죽이면 셈 ${WORK[free]}번까지 거의 공짜 (${say(ms[0]!)} → ${say(ms[free]!)}) · 이 기기에서 잰 값` : '이 기기에서는 셈을 늘리는 대로 느려진다 · 이 기기에서 잰 값'
  return ['숫자 하나를 읽을 때마다 셈을 몇 번 하나', told]
}

// ── 8: 나눠 시키기 ───────────────────────────────────────
const CALLS = [1, 16, 256, 4096]
function drawCalls(d: Draw): Lines {
  if (!items.length) plan('small', CALLS.map((calls) => ({ calls, people: 2 ** 18 })))
  measure()
  const ms = bars(d, area(d), CALLS.map((n) => `${n.toLocaleString()}번에 나눠`), [COLORS.green, COLORS.green, COLORS.yellow, COLORS.red])
  const each = (ms[3]! * 1000) / 4096
  return ['아주 작은 일을 26만 명에게 시킨다', Number.isFinite(each) ? `한 번 시키고 기다리는 데 ${each.toFixed(1)}마이크로초쯤 · 이 기기에서 잰 값` : '이 기기의 GPU 에서 재는 중']
}

// ── 9: 재는 법 ───────────────────────────────────────────
function drawClock(d: Draw): Lines {
  const keep = 80
  if (!items.length) plan('walk', [{ reads: 64, stride: 0 }])
  measure(keep)
  const v = items[0]!.ms
  const b = area(d)
  if (v.length < 2) return ['똑같은 일을 여든 번 잰다', '이 기기의 GPU 에서 재는 중']
  const low = Math.min(...v)
  const top = Math.max(...v)
  const pad = Math.max((top - low) * 0.2, low * 0.02)
  const c = chart(d, b, [-1, keep], [low - pad, top + pad])
  const mid = middle(v)
  const mean = v.reduce((s, x) => s + x, 0) / v.length
  d.line(b.x, c.Y(mean), b.x + b.w, c.Y(mean), COLORS.red, 1.5)
  d.line(b.x, c.Y(mid), b.x + b.w, c.Y(mid), COLORS.green, 2)
  v.forEach((x, i) => d.circle(c.X(i), c.Y(x), d.compact ? 2.4 : 3.4, COLORS.yellow))
  return ['똑같은 일을 여든 번 잰다 (초록 가운데 값 · 빨강 평균)', `가장 빠른 ${say(low)} · 가운데 ${say(mid)} · 가장 느린 ${say(top)} · ${bench?.precise ? 'GPU 안의 시계' : '바깥의 시계'}`]
}

export function frame(time: number): void {
  if (!d) return
  clock += Math.max(0, Math.min(time - last, 0.05))
  last = time
  if (restart) {
    items = []
    turn = 0
    clock = nextAt = 0
    restart = false
  }
  d.begin()
  const [a, b] = [drawOrder, drawLanes, drawIdle, drawSort, drawTest, drawLadder, drawLayout, drawRoof, drawCalls, drawClock][values.scene]!(d)
  info(d, 0, a)
  info(d, 1, b)
  d.end()
}

export function dispose(): void {
  alive++
  d?.dispose()
  d = null
  bench = null
  items = []
}
