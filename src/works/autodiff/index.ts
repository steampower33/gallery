// 자동 미분: 셈을 따라가며 미분을 함께 나른다. 공을 던져 과녁을 맞히며 배운다.
//   autodiff.ts  갈아 끼우는 수, 이원수, 테이프, 미분해 볼 식과 시뮬레이션 (글 끝에 실린다)
//   index.ts     장면과 그림
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import { chart, escapeHtml, fade, fit, frameBox, info, rect, split, under, type Box } from '../_shared/figure'
import { Tape, bounce, central, dual, example, flight, forward, miss, plain, swing, wiggle } from './autodiff'
import code from './autodiff.ts?raw'
import notesHtml from './notes.md'

export const notes = notesHtml.replace('{{code}}', () => escapeHtml(code.trim()))

const values = { scene: 0, rate: 2, h: -8, mode: 1, seed: 0, step: 7, toi: 0, span: 20 }

export const params: readonly ParamDef[] = [
  { key: 'scene', label: '장면 (0 과녁 맞히기 · 1 차분의 오차 · 2 셈의 그물 · 3 드는 시간 · 4 튀는 공 · 5 긴 시뮬레이션)', min: 0, max: 5, step: 1, value: values.scene },
  { key: 'rate', label: '과녁 맞히기: 한 번에 고치는 정도', min: 0.5, max: 8, step: 0.5, value: values.rate },
  { key: 'h', label: '차분: 옮기는 걸음 (10의 몇 제곱)', min: -16, max: -1, step: 1, value: values.h },
  { key: 'mode', label: '셈의 그물 (0 앞으로 나른다 · 1 거꾸로 되짚는다)', min: 0, max: 1, step: 1, value: values.mode },
  { key: 'seed', label: '앞으로 나를 때 (0 x 에 1을 싣는다 · 1 y 에 1을 싣는다)', min: 0, max: 1, step: 1, value: values.seed },
  { key: 'step', label: '셈의 그물: 몇째 마디까지 갔나', min: 0, max: 7, step: 1, value: values.step },
  { key: 'toi', label: '튀는 공 (0 걸음 끝에서 빠르기만 뒤집는다 · 1 닿는 때를 셈한다)', min: 0, max: 1, step: 1, value: values.toi },
  { key: 'span', label: '긴 시뮬레이션: 진자를 흔드는 시간 (초)', min: 10, max: 200, step: 10, value: values.span },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 과녁 맞히기
  numeric: { scene: 1 }, // 조금 옮겨 보기
  dual: { scene: 2, mode: 0 }, // 앞으로
  reverse: { scene: 2, mode: 1 }, // 거꾸로
  cost: { scene: 3 }, // 드는 시간
  kink: { scene: 4 }, // 튀는 공
  long: { scene: 5 }, // 긴 시뮬레이션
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

type Lines = [string, string]
const NIGHT: Color = [0.075, 0.085, 0.12]
const area = (dr: Draw, pad = 12): Box => {
  const top = under(dr, 2)
  return { x: pad * dr.dpr, y: top, w: dr.w - 2 * pad * dr.dpr, h: dr.h - top - 10 * dr.dpr }
}
const sci = (v: number) => {
  if (v === 0) return '0'
  const e = Math.floor(Math.log10(Math.abs(v)))
  return Math.abs(e) < 3 ? v.toPrecision(3) : `${(v / 10 ** e).toFixed(1)}×10^${e}`
}

// ── 0: 과녁 맞히기 ───────────────────────────────────────
const FIELD = { w: 10, h: 9, low: 3, steps: 80, dt: 0.02, drag: 0.05 } // 던지는 곳은 왼쪽, 바닥에서 low 만큼 위
const SPOTS = [[7.5, 2], [4.5, 4.5], [8.5, -1], [3, -1.5], [8, 4.5], [6, 0]] as const
let aim = [3, 9]
let target = [7.5, 2]
let spot = 0
let calm = 0
let tries = 0
const trail: number[][] = []
function drawThrow(dr: Draw): Lines {
  const b = fit(area(dr), FIELD.w / FIELD.h)
  rect(dr, b, NIGHT)
  const X = (x: number) => b.x + (x / FIELD.w) * b.w
  const Y = (y: number) => b.y + b.h - ((y + FIELD.low) / FIELD.h) * b.h
  const [px, py] = [((dr.pointer.x - b.x) / b.w) * FIELD.w, ((b.y + b.h - dr.pointer.y) / b.h) * FIELD.h - FIELD.low]
  if (dr.pointer.down && px > 0.8 && px < FIELD.w && py > -FIELD.low && py < FIELD.h - FIELD.low) {
    target = [px, py]
    calm = 0
  }
  // 던져 보고, 빗나간 만큼을 처음 빠르기로 미분해서, 줄어드는 쪽으로 조금 고친다
  const t = new Tape()
  const [vx, vy] = [t.lift(aim[0]!), t.lift(aim[1]!)]
  const path: number[] = []
  const loss = miss(t, flight(t, vx, vy, FIELD.steps, FIELD.dt, FIELD.drag, undefined, path), target[0]!, target[1]!)
  const g = t.grad(loss)
  const off = Math.sqrt(t.value(loss))
  const [gx, gy] = [g[vx]!, g[vy]!]
  const size = Math.hypot(gx, gy)
  const clip = Math.min(1, 60 / (size || 1)) // 너무 큰 기울기는 줄여서 쓴다
  aim = [aim[0]! - values.rate * 0.01 * gx * clip, aim[1]! - values.rate * 0.01 * gy * clip]
  tries++
  if (tries % 5 === 0) trail.push(path)
  if (trail.length > 10) trail.shift()
  if (off < 0.05) {
    if (++calm > 80 && !dr.pointer.down) {
      target = [...SPOTS[++spot % SPOTS.length]!]
      calm = 0
    }
  } else calm = 0
  const line = (p: readonly number[], color: Color, width: number) => {
    const pts = [X(0), Y(0)]
    for (let k = 0; k < p.length; k += 2) pts.push(X(p[k]!), Y(p[k + 1]!))
    dr.polyline(pts, color, width)
  }
  trail.forEach((p, k) => line(p, fade(COLORS.blue, 0.08 + 0.05 * k), 1.5))
  line(path, COLORS.text, 2.5)
  dr.ring(X(target[0]!), Y(target[1]!), 9, COLORS.red, 2.5)
  dr.circle(X(target[0]!), Y(target[1]!), 3, COLORS.red)
  dr.circle(X(path[path.length - 2]!), Y(path[path.length - 1]!), 6, COLORS.yellow)
  // 처음 빠르기(흰 화살표)와 고칠 쪽(노란 화살표: 기울기의 반대)
  const s = b.w / FIELD.w / 5
  dr.arrow(X(0), Y(0), X(0) + aim[0]! * s, Y(0) - aim[1]! * s, COLORS.text, 2.5)
  const k = (Math.min(size * 0.08, 2.2) / (size || 1)) * (b.w / FIELD.w) // 길이는 크기를 따르되 너무 길지 않게
  if (off > 0.05) dr.arrow(X(0) + aim[0]! * s, Y(0) - aim[1]! * s, X(0) + aim[0]! * s - gx * k, Y(0) - aim[1]! * s + gy * k, COLORS.yellow, 2.5)
  dr.circle(X(0), Y(0), 4, COLORS.text)
  // 판 밖으로 나간 줄을 가린다
  for (const o of [{ x: 0, y: 0, w: dr.w, h: b.y - 1 }, { x: 0, y: b.y + b.h + 1, w: dr.w, h: dr.h }, { x: 0, y: 0, w: b.x - 1, h: dr.h }, { x: b.x + b.w + 1, y: 0, w: dr.w, h: dr.h }]) rect(dr, o, COLORS.bg)
  frameBox(dr, b, COLORS.axis, 1)
  return [`${tries}번째 던지기 · 1.6초 뒤 과녁에서 ${off.toFixed(2)}m 떨어져 있다 · 과녁을 눌러 옮겨 보자`, `빗나간 정도를 처음 빠르기로 미분한 값 (${gx.toFixed(1)}, ${gy.toFixed(1)}) · 테이프에 적은 셈 ${t.size.toLocaleString('ko-KR')}개를 한 번 되짚어 얻었다`]
}

// ── 1: 차분의 오차 ───────────────────────────────────────
const AT = 1.5
const f = (x: number) => wiggle(plain, x, Math.exp(x))
const truth = (() => {
  const [s, c, e] = [Math.sin(AT), Math.cos(AT), Math.exp(AT)]
  const g = s ** 3 + c ** 3
  return (e * (g - (3 * s * s * c - 3 * c * c * s))) / (g * g)
})()
const auto = wiggle(dual, { v: AT, d: 1 }, { v: Math.exp(AT), d: Math.exp(AT) }).d
function drawError(dr: Draw): Lines {
  const top = under(dr, 2)
  const b: Box = { x: 46 * dr.dpr, y: top + 6 * dr.dpr, w: dr.w - 60 * dr.dpr, h: dr.h - top - 36 * dr.dpr }
  const c = chart(dr, b, [-16, 0], [-17, 1], [-16, -12, -8, -4, 0])
  for (const e of [-16, -12, -8, -4, 0]) {
    dr.label(b.x - 5 * dr.dpr, c.Y(e), `10^${e}`, COLORS.dim, 'r', 0.72)
    dr.line(c.X(e), b.y, c.X(e), b.y + b.h, COLORS.grid, 1)
    dr.label(c.X(e), b.y + b.h + 11 * dr.dpr, `10^${e}`, COLORS.dim, 'c', 0.72)
  }
  dr.label(b.x + b.w, b.y + b.h + 24 * dr.dpr, '옮기는 걸음 h', COLORS.dim, 'r', 0.78)
  dr.label(b.x + 4 * dr.dpr, b.y + 9 * dr.dpr, '참값과의 차이', COLORS.dim, 'l', 0.78)
  const err = (rule: typeof forward, e: number) => Math.max(1e-17, Math.abs(rule(f, AT, 10 ** e) - truth))
  const curve = (rule: typeof forward) => Array.from({ length: 129 }, (_, k) => [-16 + k / 8, Math.log10(err(rule, -16 + k / 8))] as const)
  c.curve(curve(forward), COLORS.red, 2.5)
  c.curve(curve(central), COLORS.blue, 2.5)
  const own = Math.max(1e-17, Math.abs(auto - truth))
  dr.line(b.x, c.Y(Math.log10(own)), b.x + b.w, c.Y(Math.log10(own)), COLORS.green, 2.5)
  dr.line(c.X(values.h), b.y, c.X(values.h), b.y + b.h, fade(COLORS.text, 0.5), 1.5)
  dr.circle(c.X(values.h), c.Y(Math.log10(err(forward, values.h))), 5, COLORS.red)
  dr.circle(c.X(values.h), c.Y(Math.log10(err(central, values.h))), 5, COLORS.blue)
  dr.label(c.X(-15.6), c.Y(-8.2), '반올림이 이긴다', COLORS.dim, 'l', 0.75)
  dr.label(c.X(-0.3), c.Y(-5.5), '걸음이 커서 틀린다', COLORS.dim, 'r', 0.75)
  return [`걸음 h = 10^${values.h} · 빨강 앞쪽 차분의 오차 ${sci(err(forward, values.h))} · 파랑 가운데 차분 ${sci(err(central, values.h))}`, `초록 자동 미분의 오차 ${own <= 1e-17 ? '0' : sci(own)} · 고를 걸음이 없다`]
}

// ── 2: 셈의 그물 ─────────────────────────────────────────
const NODES = [
  { name: 'x', at: [0.09, 0.27] },
  { name: 'y', at: [0.09, 0.73] },
  { name: 'ln', at: [0.36, 0.12] },
  { name: '×', at: [0.36, 0.5] },
  { name: '+', at: [0.63, 0.3] },
  { name: 'sin', at: [0.36, 0.88] },
  { name: '−', at: [0.88, 0.58] },
] as const
function drawGraph(dr: Draw): Lines {
  const whole = area(dr)
  const b = fit(whole, whole.w > whole.h * 1.15 ? 2.1 : 1.25) // 낮고 넓은 판에서는 옆으로 펼친다
  rect(dr, b, NIGHT)
  // 같은 식을 테이프에 적는다. 줄 번호가 곧 마디 번호다
  const t = new Tape()
  const [x, y] = [t.lift(2), t.lift(5)]
  const out = example(t, x, y)
  const back = t.grad(out)
  const seed = values.seed
  const carry = [seed ? 0 : 1, seed ? 1 : 0]
  const tangent = (() => {
    const [X0, Y0] = [{ v: 2, d: carry[0]! }, { v: 5, d: carry[1]! }]
    const [l, m, s] = [dual.log(X0), dual.mul(X0, Y0), dual.sin(Y0)]
    const p = dual.add(l, m)
    return [X0.d, Y0.d, l.d, m.d, p.d, s.d, dual.sub(p, s).d] // 테이프에 적히는 차례와 같다
  })()
  const forwardMode = !values.mode
  const shown = (i: number) => (forwardMode ? i < Math.max(2, values.step) : 6 - i < values.step) // 앞으로는 왼쪽부터, 거꾸로는 오른쪽부터
  const P = (i: number): [number, number] => [b.x + NODES[i]!.at[0] * b.w, b.y + NODES[i]!.at[1] * b.h]
  const r = Math.min(b.w, b.h) * 0.058
  const tone = forwardMode ? COLORS.blue : COLORS.yellow
  for (let i = 2; i < 7; i++)
    for (const from of t.parents(i)) {
      if (from < 0) continue
      const [a, c] = [P(from), P(i)]
      const len = Math.hypot(c[0] - a[0], c[1] - a[1])
      const [ux, uy] = [(c[0] - a[0]) / len, (c[1] - a[1]) / len]
      const live = forwardMode ? shown(i) : shown(i)
      const ends: [number, number, number, number] = [a[0] + ux * r, a[1] + uy * r, c[0] - ux * r, c[1] - uy * r]
      if (forwardMode) dr.arrow(...ends, live ? fade(tone, 0.8) : COLORS.axis, 2)
      else dr.arrow(ends[2], ends[3], ends[0], ends[1], live ? fade(tone, 0.8) : COLORS.axis, 2)
    }
  const small = dr.compact ? 0.7 : 0.82
  NODES.forEach((node, i) => {
    const [px, py] = P(i)
    dr.circle(px, py, r / dr.dpr, [0.16, 0.18, 0.26])
    dr.ring(px, py, r / dr.dpr, shown(i) ? tone : COLORS.axis, 2)
    dr.label(px, py, node.name, COLORS.text, 'c', 0.95)
    dr.label(px, py - r - 9 * dr.dpr, t.value(i).toFixed(3), COLORS.dim, 'c', small)
    if (shown(i)) dr.label(px, py + r + 10 * dr.dpr, (forwardMode ? tangent[i]! : back[i]!).toFixed(3), tone, 'c', small * 1.08)
  })
  frameBox(dr, b, COLORS.axis, 1)
  const done = values.step >= 7
  if (forwardMode)
    return [`ln(x) + x·y − sin(y) · 앞으로: ${seed ? 'y' : 'x'} 에 1을 싣고 셈을 따라 흘려보낸다 (파랑)`, done ? `끝에 나온 ${tangent[6]!.toFixed(3)}이 ${seed ? 'y' : 'x'} 쪽 미분이다 · ${seed ? 'x' : 'y'} 쪽을 알려면 처음부터 한 번 더 흘려야 한다` : '회색 수는 값, 파란 수는 그 값이 입력을 따라 바뀌는 비율']
  return ['ln(x) + x·y − sin(y) · 거꾸로: 끝에 1을 놓고 셈을 되짚어 나눠 준다 (노랑)', done ? `한 번 되짚어 x 쪽 ${back[0]!.toFixed(3)}과 y 쪽 ${back[1]!.toFixed(3)}이 함께 나왔다` : '회색 수는 값, 노란 수는 끝의 값이 그 마디를 따라 바뀌는 비율']
}

// ── 3: 드는 시간 ─────────────────────────────────────────
const SIZES = [4, 8, 16, 32, 64, 128, 256] // 걸음 수. 입력은 그 두 배 (걸음마다 가로, 세로로 미는 힘)
type Way = 'numeric' | 'forward' | 'reverse' | 'once'
const timed = new Map<string, number>()
const todo: { steps: number; way: Way }[] = []
for (const way of ['once', 'reverse', 'numeric', 'forward'] as const) for (const n of SIZES) todo.push({ steps: n, way })
let tapeSize = 0
function measure(): void {
  const job = todo.shift()
  if (!job) return
  const { steps: n, way } = job
  const push = new Array<number>(2 * n).fill(0)
  const dt = 2.4 / n
  const loss = (p: readonly number[]) => miss(plain, flight(plain, 8, 9, n, dt, 0.05, p), 9, 2)
  const run = {
    once: () => {
      for (let k = 0; k < 50; k++) loss(push)
    },
    numeric: () => {
      const base = loss(push)
      for (let i = 0; i < 2 * n; i++) {
        push[i]! += 1e-6
        void ((loss(push) - base) / 1e-6)
        push[i]! -= 1e-6
      }
    },
    forward: () => {
      for (let i = 0; i < 2 * n; i++) miss(dual, flight(dual, { v: 8, d: 0 }, { v: 9, d: 0 }, n, dt, 0.05, push.map((v, k) => ({ v, d: k === i ? 1 : 0 }))), 9, 2)
    },
    reverse: () => {
      const t = new Tape()
      t.grad(miss(t, flight(t, t.lift(8), t.lift(9), n, dt, 0.05, push.map((v) => t.lift(v))), 9, 2))
      if (n === 256) tapeSize = t.size
    },
  }[way]
  // 브라우저의 시계는 0.1밀리초까지만 알려 준다. 충분히 길어질 때까지 되풀이해서 나눈다
  let [reps, spent] = [1, 0]
  for (;;) {
    const t0 = performance.now()
    for (let k = 0; k < reps; k++) run()
    spent = performance.now() - t0
    if (spent >= 12) break
    reps *= 4
  }
  timed.set(`${way}${n}`, spent / reps / (way === 'once' ? 50 : 1))
}
function drawCost(dr: Draw): Lines {
  measure()
  const top = under(dr, 2)
  const b: Box = { x: 46 * dr.dpr, y: top + 6 * dr.dpr, w: dr.w - 60 * dr.dpr, h: dr.h - top - 36 * dr.dpr }
  const c = chart(dr, b, [0.8, 2.8], [-3.4, 2.2], [-3, -2, -1, 0, 1, 2])
  for (const e of [-3, -2, -1, 0, 1, 2]) dr.label(b.x - 5 * dr.dpr, c.Y(e), `${10 ** e}`, COLORS.dim, 'r', 0.72)
  for (const n of [8, 32, 128, 512]) {
    dr.line(c.X(Math.log10(n)), b.y, c.X(Math.log10(n)), b.y + b.h, COLORS.grid, 1)
    dr.label(c.X(Math.log10(n)), b.y + b.h + 11 * dr.dpr, `${n}`, COLORS.dim, 'c', 0.75)
  }
  dr.label(b.x + b.w, b.y + b.h + 24 * dr.dpr, '입력의 수', COLORS.dim, 'r', 0.78)
  dr.label(b.x + 4 * dr.dpr, b.y + 9 * dr.dpr, '기울기를 다 얻는 데 걸린 시간 (밀리초)', COLORS.dim, 'l', 0.78)
  const series = (way: Way) => SIZES.filter((n) => timed.has(`${way}${n}`)).map((n) => [Math.log10(2 * n), Math.log10(timed.get(`${way}${n}`)!)] as const)
  for (const [way, color] of [['once', COLORS.dim], ['numeric', COLORS.red], ['forward', COLORS.blue], ['reverse', COLORS.yellow]] as const) {
    c.curve(series(way), color, way === 'once' ? 1.5 : 2.5)
    for (const [px, py] of series(way)) dr.circle(c.X(px), c.Y(py), 3, color)
  }
  const ms = (way: Way) => (timed.has(`${way}256`) ? `${timed.get(`${way}256`)! >= 10 ? timed.get(`${way}256`)!.toFixed(0) : timed.get(`${way}256`)!.toFixed(2)}밀리초` : '재는 중')
  const ratio = timed.has('reverse256') && timed.has('once256') ? ` (한 번 셈하기의 ${(timed.get('reverse256')! / timed.get('once256')!).toFixed(0)}배)` : ''
  return [
    todo.length ? `재는 중 · ${todo.length}개 남았다` : '빨강 차분 · 파랑 앞으로 · 노랑 거꾸로 · 회색 그냥 한 번 셈하기 · 두 축 모두 눈금 하나가 열 배',
    `입력 512개: 차분 ${ms('numeric')} · 앞으로 ${ms('forward')} · 거꾸로 ${ms('reverse')}${ratio}${tapeSize ? ` · 테이프 ${tapeSize.toLocaleString('ko-KR')}줄` : ''}`,
  ]
}

// ── 4: 튀는 공 ───────────────────────────────────────────
const DROP = { speed: 1, steps: 50, dt: 0.03 }
function drawBounce(dr: Draw): Lines {
  const top = under(dr, 2)
  const b: Box = { x: 46 * dr.dpr, y: top + 6 * dr.dpr, w: dr.w - 60 * dr.dpr, h: dr.h - top - 36 * dr.dpr }
  const c = chart(dr, b, [0.3, 0.9], [0.5, 1.3], [0.6, 0.8, 1.0, 1.2])
  for (const v of [0.6, 0.8, 1.0, 1.2]) dr.label(b.x - 5 * dr.dpr, c.Y(v), v.toFixed(1), COLORS.dim, 'r', 0.75)
  for (const v of [0.3, 0.5, 0.7, 0.9]) dr.label(c.X(v), b.y + b.h + 11 * dr.dpr, v.toFixed(1), COLORS.dim, 'c', 0.75)
  dr.label(b.x + b.w, b.y + b.h + 24 * dr.dpr, '처음 높이', COLORS.dim, 'r', 0.78)
  dr.label(b.x + 4 * dr.dpr, b.y + 9 * dr.dpr, '마지막 높이', COLORS.dim, 'l', 0.78)
  const exact = !!values.toi
  const run = (h: number, how: boolean) => bounce(plain, h, DROP.speed, DROP.steps, DROP.dt, how)
  for (const how of [!exact, exact]) {
    // 뚝 떨어지는 곳에서 줄을 잇지 않는다
    let piece: [number, number][] = []
    const flush = () => {
      c.curve(piece, how === exact ? (exact ? COLORS.green : COLORS.red) : fade(COLORS.dim, 0.5), how === exact ? 2.5 : 1.5)
      piece = []
    }
    for (let k = 0; k <= 600; k++) {
      const h = 0.3 + (0.6 * k) / 600
      const v = run(h, how)
      if (piece.length && Math.abs(v - piece[piece.length - 1]![1]) > 0.02) flush()
      piece.push([h, v])
    }
    flush()
  }
  const inside = dr.pointer.x >= b.x && dr.pointer.x <= b.x + b.w
  const h0 = inside ? 0.3 + (0.6 * (dr.pointer.x - b.x)) / b.w : 0.6 + 0.22 * Math.sin(clock * 0.5)
  const end = bounce(dual, { v: h0, d: 1 }, DROP.speed, DROP.steps, DROP.dt, exact)
  const reach = 0.07
  dr.line(c.X(h0 - reach), c.Y(end.v - end.d * reach), c.X(h0 + reach), c.Y(end.v + end.d * reach), COLORS.yellow, 3)
  dr.circle(c.X(h0), c.Y(end.v), 5, COLORS.yellow)
  return [
    `처음 높이 ${h0.toFixed(2)} → 마지막 높이 ${end.v.toFixed(2)} · 노란 줄이 자동 미분이 말하는 기울기 ${end.d > 0 ? '+' : '−'}${Math.abs(end.d).toFixed(0)}`,
    exact ? '닿는 때를 셈했다 · 높이 올리면 그만큼 낮게 끝난다 · 미분도 그렇게 말한다' : '걸음 끝에서 빠르기만 뒤집었다 · 곡선은 내려가는데 미분은 올라간다고 한다',
  ]
}

// ── 5: 긴 시뮬레이션 ─────────────────────────────────────
const SWING = { dt: 0.01, from: 0.9, to: 1.1, samples: 160, tops: 200 }
const ratios = new Map<number, number>()
const lands = new Map<number, { y: Float32Array; filled: number }>()
let growth: [number, number][] | null = null
function drawLong(dr: Draw): Lines {
  const top = under(dr, 2)
  const whole: Box = { x: 46 * dr.dpr, y: top + 6 * dr.dpr, w: dr.w - 60 * dr.dpr, h: dr.h - top - 30 * dr.dpr }
  const [upper, lower] = split(whole, 0.5, (whole.w > whole.h * 1.15 ? 44 : 34) * dr.dpr) // 낮고 넓은 판에서는 좌우로
  const span = values.span
  const n = Math.round(span / SWING.dt)
  // 위: 처음 각을 조금씩 바꿔 가며 마지막 높이를 잰다. 한 프레임에 몇 개씩 채운다
  let land = lands.get(span)
  if (!land) lands.set(span, (land = { y: new Float32Array(SWING.samples + 1), filled: 0 }))
  for (let k = 0; k < 2 && land.filled <= SWING.samples; k++) {
    const a0 = SWING.from + ((SWING.to - SWING.from) * land.filled) / SWING.samples
    land.y[land.filled++] = -Math.cos(swing(plain, a0, n, SWING.dt))
  }
  const c = chart(dr, upper, [SWING.from, SWING.to], [-1.15, 1.15], [-1, 0, 1])
  c.curve(Array.from({ length: land.filled }, (_, k) => [SWING.from + ((SWING.to - SWING.from) * k) / SWING.samples, land.y[k]!] as const), COLORS.blue, 2)
  dr.label(upper.x + 4 * dr.dpr, upper.y + 9 * dr.dpr, `${span}초 뒤 추의 높이`, COLORS.dim, 'l', 0.78)
  dr.label(upper.x + upper.w, upper.y + upper.h + 11 * dr.dpr, '처음 각 (0.9 ~ 1.1)', COLORS.dim, 'r', 0.75)
  // 아래: 마지막 각을 처음 각으로 미분한 값이 시간에 따라 자라는 모습
  if (!growth) {
    growth = []
    swing(dual, { v: 1, d: 1 }, Math.round(SWING.tops / SWING.dt), SWING.dt, (t, a) => {
      if (Math.round(t / SWING.dt) % 50 === 0) growth!.push([t, Math.log10(Math.max(1e-3, Math.abs(a.d)))])
    })
  }
  const g = chart(dr, lower, [0, SWING.tops], [-2, 13], [0, 4, 8, 12])
  for (const e of [0, 4, 8, 12]) dr.label(lower.x - 5 * dr.dpr, g.Y(e), e ? `10^${e}` : '1', COLORS.dim, 'r', 0.72)
  for (const t of [0, 50, 100, 150, 200]) dr.label(g.X(t), lower.y + lower.h + 11 * dr.dpr, `${t}초`, COLORS.dim, 'c', 0.72)
  g.curve(growth, COLORS.yellow, 2)
  dr.line(g.X(span), lower.y, g.X(span), lower.y + lower.h, fade(COLORS.text, 0.6), 1.5)
  dr.label(lower.x + 4 * dr.dpr, lower.y + 9 * dr.dpr, '마지막 각을 처음 각으로 미분한 크기', COLORS.dim, 'l', 0.78)
  if (!ratios.has(span)) ratios.set(span, Math.abs(swing(dual, { v: 1, d: 1 }, n, SWING.dt).d))
  return [`진자를 ${span}초 동안 흔든다 · 처음 각이 달라진 것의 ${sci(ratios.get(span)!)}배만큼 마지막 각이 달라진다`, span <= 30 ? '파란 곡선이 매끈하다 · 기울기를 따라 내려갈 수 있다' : '파란 곡선이 톱니처럼 됐다 · 기울기는 맞지만 한 발만 옮겨도 다른 골짜기다']
}

export function frame(time: number): void {
  clock += Math.max(0, Math.min(time - last, 0.05))
  last = time
  d ??= createDraw(canvasRef, deviceRef, gpuRef)
  d.begin()
  const [a, b] = [drawThrow, drawError, drawGraph, drawCost, drawBounce, drawLong][values.scene]!(d)
  info(d, 0, a)
  info(d, 1, b)
  d.end()
}

export function dispose(): void {
  d?.dispose()
  d = null
}
