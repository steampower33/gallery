// 물질점법(MPM): 알갱이와 격자를 오가며 젤리와 눈과 물과 모래를 한 방법으로 움직인다.
//   mpm.ts    셈의 전부 (글 끝에 실린다)
//   index.ts  장면과 그림
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import { chart, diverge, escapeHtml, fade, info, mix, rect, split, under, type Box } from '../_shared/figure'
import { EDGE, JELLY, onGrid, put, SAND, SNOW, step, toGrid, toParticles, WATER, weights, world, type World } from './mpm'
import code from './mpm.ts?raw'
import notesHtml from './notes.md'

export const notes = notesHtml.replace('{{code}}', () => escapeHtml(code.trim()))

const values = { scene: 0, stiff: 120, kind: 0, harden: 10, dt: 1, pull: 0.5, again: 0 }

export const params: readonly ParamDef[] = [
  { key: 'scene', label: '장면 (0 네 가지 · 1 한 걸음 · 2 아홉 칸 · 3 돌기 · 4 모양 · 5 재료 · 6 눈덩이 · 7 갈라짐 · 8 걸음의 크기)', min: 0, max: 8, step: 1, value: values.scene },
  { key: 'stiff', label: '뻣뻣함', min: 20, max: 160, step: 10, value: values.stiff },
  { key: 'kind', label: '재료 (0 젤리 · 1 눈 · 2 물 · 3 모래)', min: 0, max: 3, step: 1, value: values.kind },
  { key: 'harden', label: '눈: 눌리면 단단해지는 정도', min: 0, max: 20, step: 1, value: values.harden },
  { key: 'pull', label: '갈라짐: 당기는 빠르기', min: 0.1, max: 1, step: 0.1, value: values.pull },
  { key: 'dt', label: '걸음의 크기 (보통의 몇 배)', min: 1, max: 4, step: 0.25, value: values.dt },
  { key: 'again', label: '다시 (바꿀 때마다)', min: 0, max: 1, step: 1, value: values.again },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 네 가지를 한 통에
  loop: { scene: 1 }, // 한 걸음
  weight: { scene: 2 }, // 아홉 칸
  spin: { scene: 3 }, // 도는 원판
  shape: { scene: 4 }, // 들고 다니는 모양
  stuff: { scene: 5 }, // 재료만 바꾸기
  snow: { scene: 6 }, // 눈덩이
  tear: { scene: 7 }, // 저절로 갈라진다
  step: { scene: 8 }, // 걸음의 크기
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
let w: World | null = null
let other: World | null = null // 견줄 때의 둘째 통
let owed = 0
let marks: [number, number][][] = []
let burst = -1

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
const DT = 0.0008
/** 화면의 시간만큼 걸음을 나눠 간다. 느린 기기에서는 화면이 끊기는 대신 천천히 흐른다. */
function run(w: World, dt: number, hand?: Parameters<typeof step>[2], one = DT): void {
  owed = Math.min(owed + dt, 0.024)
  const until = performance.now() + 10 // 한 화면에 10ms 넘게 셈하지 않는다
  while (owed >= one) {
    step(w, one, hand)
    owed -= one
    if (performance.now() > until) break
  }
}
const DX = 1 / 40
const tank = (nx = 84, ny = 42): World => {
  const t = world(nx, ny, DX)
  t.E = values.stiff
  t.harden = values.harden
  return t
}

const TONES: readonly Color[] = [
  [0.98, 0.5, 0.45], // 젤리
  [0.9, 0.94, 1], // 눈
  [0.3, 0.6, 1], // 물
  [0.93, 0.76, 0.42], // 모래
]
interface View {
  X(x: number): number
  Y(y: number): number
  k: number
  box: Box
}
/** 벽 안쪽이 네모에 꼭 맞게 놓는다. */
function view(d: Draw, w: World, b: Box): View {
  const [x0, x1, y0, y1] = [EDGE * w.dx, (w.nx - EDGE) * w.dx, EDGE * w.dx, (w.ny - EDGE) * w.dx]
  const k = Math.min(b.w / (x1 - x0), b.h / (y1 - y0))
  const box = { x: b.x + (b.w - k * (x1 - x0)) / 2, y: b.y + (b.h - k * (y1 - y0)) / 2, w: k * (x1 - x0), h: k * (y1 - y0) }
  rect(d, box, [0.075, 0.085, 0.13])
  return { X: (x) => box.x + (x - x0) * k, Y: (y) => box.y + (y - y0) * k, k, box }
}
/** 알갱이를 작은 네모로 그린다. */
function dots(d: Draw, w: World, v: View, color: (p: number) => Color, scale = 1): void {
  const s = Math.max(1.1 * d.dpr, w.dx * 0.27 * v.k * scale)
  const [lx, ly, hx, hy] = [v.box.x, v.box.y, v.box.x + v.box.w, v.box.y + v.box.h]
  for (let p = 0; p < w.count; p++) {
    const x = v.X(w.x[p * 2]!)
    const y = v.Y(w.x[p * 2 + 1]!)
    if (!(x > lx - s && x < hx + s && y > ly - s && y < hy + s)) continue
    const c = color(p)
    d.tri(x - s, y - s, x + s, y - s, x + s, y + s, c)
    d.tri(x - s, y - s, x + s, y + s, x - s, y + s, c)
  }
}
const plain = (w: World) => (p: number) => {
  const c = TONES[w.kind[p]!]!
  return p % 3 ? c : mix(c, [0, 0, 0], 0.14)
}

// ── 0: 네 가지를 한 통에 ─────────────────────────────────
let was: [number, number] = [0, 0]
let drops = 0
function drawAll(d: Draw, dt: number): Lines {
  if (!w) {
    w = tank()
    put(w, WATER, [0.08, 0.62, 0.62, 0.975])
    put(w, SAND, [1.45, 0.65, 2.0, 0.975], (x, y) => y > 0.975 - (x - 1.45) * 0.6)
    drops = 0
  }
  const s = w
  const v = view(d, s, area(d))
  // 젤리와 눈을 차례로 떨어뜨린다
  if (clock > 0.6 + drops * 1.5 && drops < 4) {
    const x = [0.35, 1.05, 1.6, 1.0][drops]!
    if (drops % 2) put(s, SNOW, [x - 0.13, 0.1, x + 0.13, 0.36], (a, b) => Math.hypot(a - x, b - 0.23) < 0.125)
    else put(s, JELLY, [x - 0.1, 0.1, x + 0.1, 0.3])
    drops++
  }
  const p = d.pointer
  const now: [number, number] = [(p.x - v.box.x) / v.k + EDGE * s.dx, (p.y - v.box.y) / v.k + EDGE * s.dx]
  const speed = p.down && dt > 0 ? [(now[0] - was[0]) / dt, (now[1] - was[1]) / dt].map((q) => Math.max(-4, Math.min(4, q))) : [0, 0]
  was = now
  run(s, dt, p.down ? (x, y, gv, at) => {
    const near = Math.exp(-((x - now[0]) ** 2 + (y - now[1]) ** 2) / 0.008) * 0.25
    gv[at]! += (speed[0]! - gv[at]!) * near
    gv[at + 1]! += (speed[1]! - gv[at + 1]!) * near
  } : undefined)
  dots(d, s, v, plain(s))
  if (p.down) d.ring(p.x, p.y, (0.1 * v.k) / d.dpr, fade(COLORS.text, 0.6), 1.5)
  return ['물 · 모래 · 젤리 · 눈이 한 통에서 부딪힌다', `알갱이 ${s.count.toLocaleString()}개, 셈은 모두 한 가지 · 끌어서 휘저어 보자`]
}

// ── 1: 한 걸음을 넷으로 ──────────────────────────────────
function drawLoop(d: Draw): Lines {
  const b = area(d)
  const NX = 14
  if (!w) {
    // 성긴 격자에 알갱이 몇 개
    w = world(NX, 11, 0.1)
    w.gravity = 2
    w.E = 20
    put(w, JELLY, [0.45, 0.35, 0.85, 0.65], () => true, 0.9, 0.6)
    marks = []
  }
  const s = w
  const phase = (clock / 1.5) % 4
  const stage = Math.floor(phase)
  const t = Math.min(1, (phase - stage) * 1.6)
  // 넷째 단계가 끝날 때마다 실제로 한 걸음 나아간다
  const turn = Math.floor(clock / 6)
  if (turn > marks.length) {
    toGrid(s, 0.05)
    onGrid(s, 0.05)
    toParticles(s, 0.05)
    marks.push([])
    if (marks.length > 4) {
      w = null
      clock = 0
      return drawLoop(d)
    }
  }
  const c = Math.min(b.w / 13, b.h / 7.4)
  const ox = b.x + (b.w - c * 13) / 2 + c * 0.5
  const oy = b.y + (b.h - c * 7) / 2
  const X = (x: number) => ox + (x / s.dx - 1) * c
  const Y = (y: number) => oy + (y / s.dx - 2) * c
  for (let i = 1; i <= 13; i++) d.line(ox + (i - 1) * c, oy, ox + (i - 1) * c, oy + 7 * c, COLORS.grid, 1)
  for (let j = 2; j <= 9; j++) d.line(ox, oy + (j - 2) * c, ox + 12 * c, oy + (j - 2) * c, COLORS.grid, 1)
  const h = 0.05
  toGrid(s, h)
  const before = Float64Array.from(s.gv)
  onGrid(s, h)
  const far = c * 0.9
  const ghost = stage === 1 || stage === 2
  // 알갱이
  const next = { ...s, x: Float64Array.from(s.x), v: Float64Array.from(s.v), C: Float64Array.from(s.C), F: Float64Array.from(s.F), J: Float64Array.from(s.J) }
  if (stage === 3) toParticles(next, h)
  for (let p = 0; p < s.count; p++) {
    const go = stage === 3 ? t : 0
    const [x, y] = [X(s.x[p * 2]! + (next.x[p * 2]! - s.x[p * 2]!) * go), Y(s.x[p * 2 + 1]! + (next.x[p * 2 + 1]! - s.x[p * 2 + 1]!) * go)]
    d.circle(x, y, 3.4, ghost ? fade(TONES[0]!, 0.28) : TONES[0]!)
    if (stage === 0 || stage === 3) {
      const q = stage === 0 ? s.v : next.v
      d.line(x, y, x + q[p * 2]! * far * 0.6, y + q[p * 2 + 1]! * far * 0.6, fade(COLORS.yellow, 0.8), 1.5)
    }
  }
  // 격자
  if (stage < 3 || t < 1)
    for (let g = 0; g < s.gm.length; g++) {
      const m = s.gm[g]! / s.size
      const [i, j] = [g % (s.nx + 1), Math.floor(g / (s.nx + 1))]
      if (m < 0.01 || j > 9) continue
      const [x, y] = [X(i * s.dx), Y(j * s.dx)]
      const show = stage === 0 ? t : stage === 3 ? 1 - t : 1
      d.circle(x, y, (1.5 + Math.sqrt(m) * 2.2) * show, fade(COLORS.blue, 0.85))
      if (stage === 1 || stage === 2) {
        const k = stage === 2 ? t : 0
        const v0 = [before[g * 2]! / s.gm[g]!, before[g * 2 + 1]! / s.gm[g]!]
        const v = [v0[0]! + (s.gv[g * 2]! - v0[0]!) * k, v0[1]! + (s.gv[g * 2 + 1]! - v0[1]!) * k]
        d.arrow(x, y, x + v[0]! * far * 0.8, y + v[1]! * far * 0.8, COLORS.text, 1.6)
      }
    }
  const say = ['1. 알갱이가 무게와 빠르기를 둘레의 격자점에 나눠 싣는다', '2. 격자점마다 무게로 나누면 빠르기가 된다', '3. 격자에서 힘과 중력과 벽을 셈한다', '4. 빠르기를 되받아 옮겨 가고, 격자는 지운다']
  return [say[stage]!, '붉은 점은 재료를 든 알갱이 · 파란 점은 잠깐 쓰고 버리는 격자']
}

// ── 2: 아홉 칸 ───────────────────────────────────────────
const wx = new Float64Array(3)
const wy = new Float64Array(3)
function drawWeight(d: Draw): Lines {
  const [a, b] = split(area(d, 20), 0.5, 20 * d.dpr)
  const c = Math.min(a.w / 4.4, a.h / 4.4)
  const [ox, oy] = [a.x + (a.w - c * 4) / 2, a.y + (a.h - c * 4) / 2]
  const p = d.pointer
  let [px, py] = [(p.x - ox) / c, (p.y - oy) / c]
  if (px < 1 || px > 3 || py < 1 || py > 3) [px, py] = [2 + 0.95 * Math.sin(clock * 0.8), 2 + 0.95 * Math.sin(clock * 1.13 + 1)]
  for (let k = 0; k <= 4; k++) {
    d.line(ox + k * c, oy, ox + k * c, oy + 4 * c, COLORS.grid, 1)
    d.line(ox, oy + k * c, ox + 4 * c, oy + k * c, COLORS.grid, 1)
  }
  const [i, j] = [Math.floor(px - 0.5), Math.floor(py - 0.5)]
  weights(px - i, wx)
  weights(py - j, wy)
  let top = 0
  for (let r = 0; r < 3; r++)
    for (let q = 0; q < 3; q++) {
      const s = wx[q]! * wy[r]!
      top = Math.max(top, s)
      const [x, y] = [ox + (i + q) * c, oy + (j + r) * c]
      d.circle(x, y, (3 + Math.sqrt(s) * c * 0.46) / d.dpr, fade(COLORS.blue, 0.75))
      if (c > 24 * d.dpr) d.label(x, y, (s * 100).toFixed(0), COLORS.text, 'c', 0.78)
    }
  d.circle(ox + px * c, oy + py * c, 5, TONES[0]!)
  // 가로로 자른 모습
  const g = chart(d, b, [0, 4], [0, 1], [0.5])
  for (let n = 0; n <= 4; n++) {
    const on = n >= i && n < i + 3
    const pts: [number, number][] = []
    for (let x = Math.max(0, n - 1.5); x <= Math.min(4, n + 1.5) + 1e-9; x += 0.05) {
      const r = Math.abs(x - n)
      pts.push([x, r < 0.5 ? 0.75 - r * r : 0.5 * (1.5 - r) ** 2])
    }
    g.curve(pts, on ? COLORS.blue : fade(COLORS.dim, 0.35), on ? 2.2 : 1.2)
  }
  d.line(g.X(px), b.y, g.X(px), b.y + b.h, fade(TONES[0]!, 0.7), 1.5)
  for (let q = 0; q < 3; q++) d.circle(g.X(px), g.Y(wx[q]!), 4, COLORS.yellow)
  d.label(b.x + b.w / 2, b.y + b.h + 10 * d.dpr, `${[...wx].map((v) => v.toFixed(2)).join(' + ')} = 1`, COLORS.yellow)
  return ['알갱이 하나는 둘레 아홉 점에 제 몫을 나눠 준다', `가까운 점에 더 많이 · 가장 큰 몫 ${(top * 100).toFixed(0)}%`]
}

// ── 3: 도는 원판 ─────────────────────────────────────────
function disc(affine: boolean): World {
  const s = tank(36, 36)
  s.gravity = 0
  s.affine = affine
  const [cx, cy] = [0.45, 0.45]
  put(s, JELLY, [0.1, 0.1, 0.8, 0.8], (x, y) => Math.hypot(x - cx, y - cy) < 0.28)
  for (let p = 0; p < s.count; p++) {
    s.v[p * 2] = -(s.x[p * 2 + 1]! - cy) * 4
    s.v[p * 2 + 1] = (s.x[p * 2]! - cx) * 4
    if (affine) s.C.set([0, -4, 4, 0], p * 4)
  }
  return s
}
function spinOf(s: World): number {
  let l = 0
  for (let p = 0; p < s.count; p++) l += (s.x[p * 2]! - 0.45) * s.v[p * 2 + 1]! - (s.x[p * 2 + 1]! - 0.45) * s.v[p * 2]!
  return l
}
let first = 1
let paint: Uint8Array = new Uint8Array(0)
function drawSpin(d: Draw, dt: number): Lines {
  if (!w || clock > 7) {
    w = disc(true)
    other = disc(false)
    first = spinOf(w)
    paint = Uint8Array.from({ length: w.count }, (_, p) => (w!.x[p * 2]! > 0.45 === w!.x[p * 2 + 1]! > 0.45 ? 1 : 0))
    marks = [[], []]
    clock = 0
  }
  const both = [other!, w]
  const n = Math.min(24, Math.round(dt / DT))
  for (let k = 0; k < n; k++) for (const s of both) step(s, DT)
  const turns = both.map((s) => spinOf(s) / first)
  turns.forEach((v, k) => marks[k]!.push([clock, v]))
  const [a, b] = split(area(d, 20), 0.64, 16 * d.dpr)
  const boxes = split(a, 0.5, 8 * d.dpr, true)
  both.forEach((s, k) => {
    const v = view(d, s, { ...boxes[k]!, h: a.h })
    dots(d, s, v, (p) => (paint[p] ? TONES[0]! : [0.45, 0.24, 0.3]))
    d.label(boxes[k]!.x + boxes[k]!.w / 2, a.y + a.h + 10 * d.dpr, k ? '비탈까지 나른다' : '빠르기만 나른다', k ? COLORS.green : COLORS.red)
  })
  const c = chart(d, b, [0, 7], [0, 1.15], [0.5, 1])
  marks.forEach((m, k) => c.curve(m, k ? COLORS.green : COLORS.red))
  d.label(b.x + b.w / 2, b.y + b.h + 10 * d.dpr, '남은 돌기', COLORS.dim)
  return ['똑같이 돌던 젤리 원판 둘 (중력 없음)', `남은 돌기: 왼쪽 ${Math.max(0, turns[0]! * 100).toFixed(0)}% · 오른쪽 ${(turns[1]! * 100).toFixed(0)}%`]
}

// ── 4: 들고 다니는 모양 ──────────────────────────────────
function drawShape(d: Draw, dt: number): Lines {
  if (!w || clock > 6) {
    w = tank()
    w.E = 40
    put(w, JELLY, [0.75, 0.15, 1.35, 0.6])
    clock = 0
    owed = 0
  }
  const s = w
  run(s, dt)
  const v = view(d, s, area(d))
  const wideOf = (p: number) => s.F[p * 4]! * s.F[p * 4 + 3]! - s.F[p * 4 + 1]! * s.F[p * 4 + 2]!
  dots(d, s, v, (p) => fade(diverge((wideOf(p) - 1) * 6), 0.45))
  // 처음 자리에서 다섯 알갱이마다 하나씩: 처음에 네모이던 것이 지금 어떤 모양인가
  const cols = 48
  const r = 0.03 * v.k
  let least = 1
  for (let p = 0; p < s.count; p++) {
    least = Math.min(least, wideOf(p))
    if (p % cols % 6 !== 3 || Math.floor(p / cols) % 6 !== 3) continue
    const [x, y] = [v.X(s.x[p * 2]!), v.Y(s.x[p * 2 + 1]!)]
    const [a, b, c, e] = [s.F[p * 4]! * r, s.F[p * 4 + 1]! * r, s.F[p * 4 + 2]! * r, s.F[p * 4 + 3]! * r]
    d.polyline([x - a - b, y - c - e, x + a - b, y + c - e, x + a + b, y + c + e, x - a + b, y - c + e], COLORS.text, 1.6, true)
  }
  return ['흰 네모가 알갱이마다 들고 다니는 "처음에서 달라진 모양"', `파랑은 눌린 곳, 주황은 벌어진 곳 · 가장 눌린 곳은 처음 넓이의 ${(least * 100).toFixed(0)}%`]
}

// ── 5: 재료만 바꾸기 ─────────────────────────────────────
function drawStuff(d: Draw, dt: number): Lines {
  if (!w || clock > 6) {
    w = tank()
    put(w, values.kind, [0.8, 0.18, 1.3, 0.62])
    clock = 0
    owed = 0
  }
  const s = w
  // 바닥의 둥근 언덕: 안으로 들어가는 빠르기를 지운다
  const [bx, by, br] = [1.05, 1.06, 0.22]
  run(s, dt, (x, y, gv, at) => {
    const [ox, oy] = [x - bx, y - by]
    const r = Math.hypot(ox, oy)
    if (r > br) return
    const into = Math.min(0, (gv[at]! * ox + gv[at + 1]! * oy) / r)
    gv[at]! -= (into * ox) / r
    gv[at + 1]! -= (into * oy) / r
  })
  const v = view(d, s, area(d))
  const hill: number[] = []
  const from = Math.asin((by - (s.ny - EDGE) * s.dx) / br)
  for (let k = 0; k <= 24; k++) {
    const a = from + ((Math.PI - 2 * from) * k) / 24
    hill.push(v.X(bx + br * Math.cos(a)), v.Y(by - br * Math.sin(a)))
  }
  d.fill(hill, [0.33, 0.37, 0.46])
  dots(d, s, v, plain(s))
  const say = ['젤리: 달라진 모양을 기억했다가 되돌아간다', '눈: 조금만 눌려도 그대로 굳고, 벌어지면 부서진다', '물: 모양은 잊고 빽빽한지만 본다', '모래: 서로 누르는 만큼만 버틴다']
  return [say[values.kind]!, `같은 덩이, 같은 격자. 되돌아가려는 힘을 셈하는 몇 줄만 다르다`]
}

// ── 6: 눈덩이 ────────────────────────────────────────────
function drawSnow(d: Draw, dt: number): Lines {
  if (!w || clock > 4.5) {
    w = tank()
    put(w, SNOW, [0.2, 0.2, 0.7, 0.8], (x, y) => Math.hypot(x - 0.42, y - 0.5) < 0.17, 2.6, -0.5)
    put(w, SNOW, [1.4, 0.2, 1.9, 0.8], (x, y) => Math.hypot(x - 1.68, y - 0.46) < 0.17, -2.6, -0.5)
    clock = 0
    owed = 0
  }
  const s = w
  run(s, dt)
  const v = view(d, s, area(d))
  let hard = 0
  for (let p = 0; p < s.count; p++) if (s.J[p]! < 0.99) hard++
  dots(d, s, v, (p) => (s.J[p]! < 1 ? mix([0.9, 0.94, 1], [0.25, 0.5, 1], Math.min(1, (1 - s.J[p]!) * 6)) : mix([0.9, 0.94, 1], [0.55, 0.6, 0.7], Math.min(1, (s.J[p]! - 1) * 1.5))))
  return ['눈덩이 둘이 부딪힌다', `파랑은 다져져 단단해진 눈 ${((hard / s.count) * 100).toFixed(0)}% · 회색은 벌어져 흩어진 눈`]
}

// ── 7: 저절로 갈라진다 ───────────────────────────────────
let pulled = 0
let from = new Float64Array(0)
function drawTear(d: Draw, dt: number): Lines {
  const full = 1.24 / values.pull + 1.5
  if (!w || clock > full) {
    w = tank(84, 30)
    w.gravity = 0
    // 가운데가 잘록한 띠
    put(w, JELLY, [0.75, 0.27, 1.35, 0.49], (x, y) => Math.abs(y - 0.38) < 0.034 + 0.071 * Math.min(1, Math.max(0, (Math.abs(x - 1.05) - 0.03) / 0.14)))
    from = Float64Array.from(w.x.subarray(0, w.count * 2))
    clock = pulled = 0
    owed = 0
  }
  const s = w
  const LIMIT = 0.62
  // 양 끝에서 두 칸 안의 알갱이는 손이 쥐고 나란히 끈다
  owed = Math.min(owed + dt, 0.024)
  while (owed >= DT) {
    owed -= DT
    pulled += DT
    const speed = (values.pull * pulled) / 2 < LIMIT ? values.pull / 2 : 0
    const out = Math.min(LIMIT, (values.pull * pulled) / 2)
    for (let p = 0; p < s.count; p++) {
      const x = from[p * 2]!
      const side = x < 0.82 ? -1 : x > 1.28 ? 1 : 0
      if (!side) continue
      s.x[p * 2] = x + side * out
      s.x[p * 2 + 1] = from[p * 2 + 1]!
      s.v[p * 2] = side * speed
      s.v[p * 2 + 1] = 0
      s.C.fill(0, p * 4, p * 4 + 4)
    }
    step(s, DT, (x, _y, gv, at) => {
      const side = x < 0.82 - out ? -1 : x > 1.28 + out ? 1 : 0
      if (!side) return
      gv[at] = side * speed
      gv[at + 1] = 0
    })
  }
  const out = Math.min(LIMIT, (values.pull * pulled) / 2)
  const [l, r] = [0.75 - out, 1.35 + out]
  const b = area(d)
  const v = view(d, s, b)
  if (v.k * s.dx > 6 * d.dpr) {
    for (let x = EDGE; x <= s.nx - EDGE; x++) d.line(v.X(x * s.dx), v.box.y, v.X(x * s.dx), v.box.y + v.box.h, fade(COLORS.grid, 0.6), 1)
    for (let y = EDGE; y <= s.ny - EDGE; y++) d.line(v.box.x, v.Y(y * s.dx), v.box.x + v.box.w, v.Y(y * s.dx), fade(COLORS.grid, 0.6), 1)
  }
  dots(d, s, v, plain(s))
  for (const [x, dir] of [[l, -1], [r, 1]] as const) d.arrow(v.X(x), v.Y(0.38), v.X(x + dir * 0.1), v.Y(0.38), COLORS.yellow, 3)
  // 가로로 가장 넓은 빈틈
  const xs = [...Array(s.count).keys()].map((p) => s.x[p * 2]!).sort((p, q) => p - q)
  let gap = 0
  for (let k = 1; k < xs.length; k++) gap = Math.max(gap, xs[k]! - xs[k - 1]!)
  return ['젤리를 양쪽으로 당긴다. 찢어지라는 규칙은 어디에도 없다', `처음 길이의 ${((r - l) / 0.6).toFixed(1)}배 · 가장 벌어진 틈 ${(gap / s.dx).toFixed(1)}칸${gap > 1.5 * s.dx ? ' · 끊어졌다' : ''}`]
}

// ── 8: 걸음의 크기 ───────────────────────────────────────
function drawStep(d: Draw, dt: number): Lines {
  if (!w || (burst >= 0 && clock > burst + 1.6) || clock > 8) {
    w = tank()
    put(w, JELLY, [0.85, 0.2, 1.25, 0.6])
    clock = 0
    owed = 0
    burst = -1
    was = [0, 0]
  }
  const s = w
  const one = DT * values.dt
  // 소리가 재료 속을 지나는 빠르기 (ν = 0.25 일 때 √(1.2 E))
  const cells = (Math.sqrt(1.2 * values.stiff) * one) / s.dx
  if (burst < 0) {
    owed = Math.min(owed + dt, 0.024)
    while (owed >= one && burst < 0) {
      const keep = Float64Array.from(s.x)
      step(s, one)
      owed -= one
      for (let p = 0; p < s.count; p++)
        if (!(Math.abs(s.v[p * 2]!) + Math.abs(s.v[p * 2 + 1]!) < 40)) {
          burst = clock
          s.x.set(keep)
          break
        }
    }
  }
  const v = view(d, s, area(d))
  dots(d, s, v, burst < 0 ? plain(s) : () => COLORS.red)
  if (burst >= 0) d.label(v.box.x + v.box.w / 2, v.box.y + 16 * d.dpr, '터졌다', COLORS.red)
  return [`한 걸음을 보통의 ${values.dt}배로`, `흔들림이 한 걸음에 ${cells.toFixed(2)}칸을 간다 · 뻣뻣함 ${values.stiff}`]
}

export function frame(time: number): void {
  if (!d) return
  const dt = Math.max(0, Math.min(time - last, 0.033))
  clock += dt
  last = time
  if (restart) {
    w = other = null
    clock = owed = 0
    burst = -1
    marks = []
    restart = false
  }
  d.begin()
  const [a, b] = [drawAll, drawLoop, drawWeight, drawSpin, drawShape, drawStuff, drawSnow, drawTear, drawStep][values.scene]!(d, dt)
  info(d, 0, a)
  info(d, 1, b)
  d.end()
}

export function dispose(): void {
  d?.dispose()
  d = null
  w = other = null
}
