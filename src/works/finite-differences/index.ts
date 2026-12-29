// 유한차분과 안정성: 칸의 차이로 열과 물결을 풀고, 언제 터지는지 본다.
//   grid.ts   열, 물결, 나르기의 한 걸음 (글 끝에 실린다)
//   index.ts  장면과 그림
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import { chart, diverge, escapeHtml, fade, fit, frameBox, info, rect, split, under, type Box } from '../_shared/figure'
import { ahead, carry, central, growth, heat, heatSolve, pool, wave, type Edge } from './grid'
import code from './grid.ts?raw'
import notesHtml from './notes.md'

export const notes = notesHtml.replace('{{code}}', () => escapeHtml(code.trim()))

const values = { scene: 0, h: 0.8, r: 0.4, way: 0, c: 0.9, edge: 0, carry: 0, pool: 0.5 }

export const params: readonly ParamDef[] = [
  { key: 'scene', label: '장면 (0 막대 셋 · 1 기울기 재기 · 2 열 · 3 무늬마다 · 4 물결 · 5 나르기 · 6 연못)', min: 0, max: 6, step: 1, value: values.scene },
  { key: 'h', label: '기울기: 두 점의 간격', min: 0.05, max: 1.6, step: 0.05, value: values.h },
  { key: 'r', label: '열: 걸음의 크기 r', min: 0.05, max: 8, step: 0.01, value: values.r },
  { key: 'way', label: '열 (0 지금 값으로 · 1 새 값으로 · 2 반씩)', min: 0, max: 2, step: 1, value: values.way },
  { key: 'c', label: '물결과 나르기: 한 걸음에 가는 칸 수 c', min: 0.1, max: 1.1, step: 0.01, value: values.c },
  { key: 'edge', label: '물결의 끝 (0 묶음 · 1 놓아둠 · 2 열어 둠)', min: 0, max: 2, step: 1, value: values.edge },
  { key: 'carry', label: '나르기 (0 양쪽 · 1 흘러오는 쪽 · 2 락스-벤드로프)', min: 0, max: 2, step: 1, value: values.carry },
  { key: 'pool', label: '연못: 한 걸음에 가는 칸 수', min: 0.1, max: 0.8, step: 0.01, value: values.pool },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 막대 셋
  slope: { scene: 1 }, // 기울기를 재는 법
  heat: { scene: 2 }, // 열은 평균이다
  blow: { scene: 2, r: 0.52 }, // 반을 넘으면
  waves: { scene: 3, r: 0.52 }, // 무늬마다 몇 배
  implicit: { scene: 2, way: 1, r: 4 }, // 새 값으로 푼다
  half: { scene: 3, way: 2, r: 4 }, // 반씩
  wave: { scene: 4 }, // 물결
  edge: { scene: 4, edge: 2 }, // 끝에서 일어나는 일
  carry: { scene: 5, c: 0.5 }, // 나르기
  pool: { scene: 6 }, // 연못
  free: { scene: 6, pool: 0.65 },
}

let d: Draw | null = null
let last = 0
let clock = 0
let owed = 0
let count = 0
let rods: Float64Array[] = []
let old: Float64Array = new Float64Array(0)
let water: { a: Float32Array; b: Float32Array; nx: number; ny: number; next: number } | null = null
let was = false

const restart = () => {
  rods = []
  water = null
  count = owed = 0
}
export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
  if (key !== 'pool' && key !== 'h') restart()
  else if (key === 'pool' && water && water.a.some((v) => !(Math.abs(v) < 50))) restart()
}
export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  d = createDraw(canvas, device, gpu)
  last = 0
  restart()
}

type Lines = [string, string]
const area = (d: Draw): Box => {
  const top = under(d, 2)
  return { x: 12 * d.dpr, y: top, w: d.w - 24 * d.dpr, h: d.h - top - 12 * d.dpr }
}
/** dt 동안 rate 번 빠르기로 step 을 부른다 */
function tick(dt: number, rate: number, step: () => void): void {
  owed += dt * rate
  while (owed >= 1) {
    owed--
    count++
    step()
  }
}
const most = (u: ArrayLike<number>): number => {
  let m = 0
  for (let i = 0; i < u.length; i++) m = Math.max(m, Math.abs(u[i]!))
  return m
}

const N = 48
/** 한쪽은 넓은 덩어리, 한쪽은 좁은 덩어리 */
const lump = () => Float64Array.from({ length: N }, (_, i) => (i > 8 && i < 22) || (i > 32 && i < 36) ? 1 : 0)
/** 열의 빛깔: 0 은 어둡고 1 은 밝다. 범위를 벗어나면 보라와 흰색 */
function hot(v: number): Color {
  if (v < -0.02) return [0.55, 0.3, 0.95]
  if (v > 1.02) return [1, 1, 1]
  return v < 0.5 ? [0.1 + v * 1.5, 0.11 + v * 0.3, 0.2 - v * 0.1] : [0.85 + (v - 0.5) * 0.3, 0.26 + (v - 0.5) * 1.1, 0.15 + (v - 0.5) * 0.4]
}

function drawRods(d: Draw, dt: number): Lines {
  const kinds = [0.2, 0.5, 0.52]
  if (!rods.length) rods = kinds.map(lump)
  tick(dt, 26, () => (rods = rods.map((u, i) => (most(u) > 1e4 ? u : heat(u, kinds[i]!)))))
  if (count > 330) restart()
  const b = area(d)
  const h = b.h / 3
  rods.forEach((u, k) => {
    const y = b.y + k * h
    const name = ['한 걸음 0.20', '한 걸음 0.50', '한 걸음 0.52'][k]!
    d.label(b.x + 2 * d.dpr, y + 11 * d.dpr, name, [COLORS.green, COLORS.yellow, COLORS.red][k]!, 'l')
    const bar = { x: b.x, y: y + 22 * d.dpr, w: b.w, h: h * 0.24 }
    for (let i = 0; i < N; i++) rect(d, { x: bar.x + (i * bar.w) / N, y: bar.y, w: bar.w / N + 0.6, h: bar.h }, hot(u[i]!))
    const g = { x: b.x, y: bar.y + bar.h + 4 * d.dpr, w: b.w, h: h - 34 * d.dpr - bar.h }
    const c = chart(d, g, [0, N - 1], [-0.45, 1.45], [0])
    c.curve([...u].map((v, i) => [i, Math.max(-9, Math.min(9, v))]), [COLORS.green, COLORS.yellow, COLORS.red][k]!, 2.4)
  })
  const m = most(rods[2]!)
  return ['같은 식, 걸음의 크기만 다르다', `${count}걸음 · 맨 아래 막대의 가장 큰 값 ${m < 100 ? m.toFixed(2) : m.toExponential(0)}`]
}

function drawSlope(d: Draw): Lines {
  const [l, r] = split(area(d), 0.55, 14 * d.dpr)
  const f = (x: number) => Math.sin(x) + 0.25 * x
  const real = (x: number) => Math.cos(x) + 0.25
  const p = d.pointer
  const inside = p.down && p.x < l.x + l.w && p.y > l.y
  const x = inside ? Math.max(0.3, Math.min(4.2, ((p.x - l.x) / l.w) * 4.6)) : 1.1
  const h = values.h
  const c = chart(d, l, [0, 4.6], [-0.6, 2], [])
  c.curve(Array.from({ length: 200 }, (_, i) => [(i / 199) * 4.6, f((i / 199) * 4.6)] as [number, number]), COLORS.text, 2.4)
  const line = (k: number, through: number, color: Color, w: number) => {
    const y0 = f(through)
    c.curve([[x - 1.3, y0 + k * (x - 1.3 - through)], [x + 1.3, y0 + k * (x + 1.3 - through)]], color, w)
  }
  line(real(x), x, fade(COLORS.text, 0.4), 1.6)
  line(ahead(f, x, h), x, COLORS.red, 2.6)
  line(central(f, x, h), x - h, COLORS.green, 2.6)
  for (const [at, color] of [[x + h, COLORS.red], [x - h, COLORS.green], [x, COLORS.yellow]] as const) d.circle(c.X(at), c.Y(f(at)), 5.5, color)
  // 오른쪽: 간격을 줄여 가며 잰 오차
  const inner = { x: r.x, y: r.y + 4 * d.dpr, w: r.w, h: r.h - 20 * d.dpr }
  const e = chart(d, inner, [-14, 0.3], [-12, 0.5], [-10, -5, 0])
  const run = (way: typeof ahead, color: Color) => {
    const list: [number, number][] = []
    for (let k = -14; k <= 0.3; k += 0.1) list.push([k, Math.log10(Math.max(1e-13, Math.abs(way(f, 1.1, 10 ** k) - real(1.1))))])
    e.curve(list, color, 2.4)
    d.circle(e.X(Math.log10(h)), e.Y(Math.log10(Math.max(1e-13, Math.abs(way(f, 1.1, h) - real(1.1))))), 5, color)
  }
  run(ahead, COLORS.red)
  run(central, COLORS.green)
  d.label(inner.x + 6 * d.dpr, inner.y + 12 * d.dpr, '오차', COLORS.dim, 'l')
  for (const [k, name] of [[-12, '1조분의 1'], [-6, '100만분의 1'], [-0.6, '간격 1']] as const) d.label(e.X(k), inner.y + inner.h + 9 * d.dpr, name, COLORS.dim)
  return [`빨강: 앞의 점과 · 초록: 앞뒤 두 점`, `정답 ${real(x).toFixed(4)} · 앞만 ${ahead(f, x, h).toFixed(4)} · 앞뒤로 ${central(f, x, h).toFixed(4)}`]
}

const WAYS = ['지금 값으로', '새 값으로', '반씩']
function drawHeat(d: Draw, dt: number): Lines {
  if (!rods.length) rods = [lump()]
  const rate = values.way === 0 ? 24 : 5
  tick(dt, rate, () => {
    if (most(rods[0]!) < 1e8) rods = [values.way === 0 ? heat(rods[0]!, values.r) : heatSolve(rods[0]!, values.r, values.way === 1 ? 1 : 0.5)]
  })
  if (count > rate * 14) restart()
  const u = rods[0] ?? lump()
  const b = area(d)
  const bar = { x: b.x, y: b.y, w: b.w, h: b.h * 0.13 }
  for (let i = 0; i < N; i++) rect(d, { x: bar.x + (i * bar.w) / N, y: bar.y, w: bar.w / N + 0.6, h: bar.h }, hot(u[i]!))
  const g = { x: b.x, y: bar.y + bar.h + 8 * d.dpr, w: b.w, h: b.h - bar.h - 8 * d.dpr }
  const c = chart(d, g, [0, N], [-0.5, 1.5], [0, 1])
  for (let i = 0; i < N; i++) {
    const v = Math.max(-0.5, Math.min(1.5, u[i]!))
    d.fill([c.X(i + 0.08), c.Y(0), c.X(i + 0.92), c.Y(0), c.X(i + 0.92), c.Y(v), c.X(i + 0.08), c.Y(v)], fade(hot(u[i]!), 0.95))
  }
  c.curve([...lump()].map((v, i) => [i + 0.5, v]), fade(COLORS.dim, 0.7), 1.2)
  const m = most(u)
  return [`${WAYS[values.way]} · r = ${values.r.toFixed(2)}`, `${count}걸음 · 가장 큰 값 ${m < 1000 ? m.toFixed(3) : m.toExponential(1)}`]
}

function drawGrowth(d: Draw): Lines {
  const b = area(d)
  const [top, low] = split(b, 0.6, 26 * d.dpr, false)
  const share = [0, 1, 0.5][values.way]!
  const r = values.r
  const c = chart(d, top, [0, Math.PI], [-1.6, 1.2], [0])
  d.fill([c.X(0), c.Y(-1), c.X(Math.PI), c.Y(-1), c.X(Math.PI), c.Y(1), c.X(0), c.Y(1)], fade(COLORS.green, 0.09))
  d.label(top.x + 6 * d.dpr, c.Y(1) + 11 * d.dpr, '여기 안이면 줄어든다', COLORS.green, 'l')
  d.label(top.x + 6 * d.dpr, c.Y(-1) + 12 * d.dpr, '−1보다 아래면 뒤집히며 커진다', COLORS.red, 'l')
  const curve = (fn: (a: number) => number, color: Color, w: number) => c.curve(Array.from({ length: 160 }, (_, i) => [(i / 159) * Math.PI, Math.max(-9, fn((i / 159) * Math.PI))] as [number, number]), color, w)
  curve((a) => Math.exp(-r * a * a), fade(COLORS.text, 0.55), 1.8)
  const tone = [COLORS.red, COLORS.blue, COLORS.green][values.way]!
  curve((a) => growth(a, r, share), tone, 3)
  const p = d.pointer
  const at = p.down && p.y < top.y + top.h ? Math.max(0.05, Math.min(Math.PI, ((p.x - top.x) / top.w) * Math.PI)) : Math.PI * (0.55 + 0.45 * Math.sin(clock * 0.45))
  const g = growth(at, r, share)
  d.line(c.X(at), top.y, c.X(at), top.y + top.h, fade(COLORS.text, 0.35), 1.2)
  d.circle(c.X(at), c.Y(Math.max(-1.55, g)), 6, tone)
  d.label(top.x + 4 * d.dpr, top.y + top.h + 11 * d.dpr, '느긋한 무늬', COLORS.dim, 'l')
  d.label(top.x + top.w - 4 * d.dpr, top.y + top.h + 11 * d.dpr, '한 칸마다 뒤집히는 톱니', COLORS.dim, 'r')
  // 아래: 그 무늬와 한 걸음 뒤
  const q = chart(d, low, [0, 32], [-1.7, 1.7], [0])
  const teeth = (k: number): [number, number][] => Array.from({ length: 33 }, (_, i) => [i, k * Math.cos(at * i)])
  q.curve(teeth(1), COLORS.yellow, 2)
  q.curve(teeth(Math.max(-9, g)), tone, 2.8)
  for (const [x, y] of teeth(Math.max(-1.6, g))) d.circle(q.X(x), q.Y(y), 3, tone)
  if (!d.compact) d.label(low.x + 6 * d.dpr, low.y + 12 * d.dpr, '노랑: 지금 무늬 · 굵은 줄: 한 걸음 뒤', COLORS.dim, 'l')
  return [`${WAYS[values.way]} · r = ${values.r.toFixed(2)} · 흰 줄이 정답`, `이 무늬는 한 걸음에 ${g.toFixed(2)}배 · 정답은 ${Math.exp(-r * at * at).toFixed(2)}배`]
}

const EDGES: Edge[] = ['fixed', 'free', 'open']
const M = 160
const pulse = () => Float64Array.from({ length: M }, (_, i) => Math.exp(-(((i - 45) / 7) ** 2)))
function drawWave(d: Draw, dt: number): Lines {
  if (!rods.length) {
    rods = [pulse()]
    // 처음에 가만히 있었던 것으로 둔다: 물결이 양쪽으로 갈라진다
    old = pulse()
  }
  tick(dt, 60, () => {
    if (most(rods[0]!) > 1e6) return
    const next = wave(rods[0]!, old, values.c, EDGES[values.edge]!)
    old = rods[0]!
    rods = [next]
  })
  if (count > 720) restart()
  const u = rods[0] ?? pulse()
  const b = area(d)
  const c = chart(d, b, [0, M - 1], [-1.3, 1.3], [0])
  c.curve([...u].map((v, i) => [i, Math.max(-9, Math.min(9, v))]), COLORS.blue, 3)
  for (const i of [0, M - 1]) d.circle(c.X(i) + (i ? -4 : 4) * d.dpr, c.Y(Math.max(-1.3, Math.min(1.3, u[i]!))), 6, [COLORS.red, COLORS.yellow, COLORS.green][values.edge]!)
  const m = most(u)
  return [`끝을 ${['묶었다', '놓아두었다', '열어 두었다'][values.edge]} · 한 걸음에 ${values.c.toFixed(2)}칸`, `${count}걸음 · 가장 높은 곳 ${m < 1000 ? m.toFixed(2) : m.toExponential(1)}`]
}

const L = 120
const shape = () => Float64Array.from({ length: L }, (_, i) => (i > 12 && i < 38 ? 1 : i > 55 && i < 95 ? 0.5 - 0.5 * Math.cos(((i - 55) / 40) * 2 * Math.PI) : 0))
function drawCarry(d: Draw, dt: number): Lines {
  if (!rods.length) rods = [shape()]
  const way = (['central', 'upwind', 'second'] as const)[values.carry]!
  tick(dt, 40, () => {
    if (most(rods[0]!) < 1e6) rods = [carry(rods[0]!, values.c, way)]
  })
  if (count * values.c > L * 2.2) restart()
  const u = rods[0] ?? shape()
  const b = area(d)
  const c = chart(d, b, [0, L], [-0.7, 1.7], [0])
  // 정답: 처음 모양을 그대로 옮긴 것
  const gone = count * values.c
  const first = shape()
  const truth: [number, number][] = []
  for (let i = 0; i <= L; i += 0.5) truth.push([i, first[Math.floor((((i - gone) % L) + L) % L)]!])
  c.curve(truth, fade(COLORS.text, 0.45), 1.6)
  c.curve([...u].map((v, i) => [i + 0.5, Math.max(-9, Math.min(9, v))]), [COLORS.red, COLORS.blue, COLORS.green][values.carry]!, 3)
  const m = most(u)
  return [`${['양쪽을 똑같이 본다', '흘러오는 쪽만 본다', '락스-벤드로프'][values.carry]} · 한 걸음에 ${values.c.toFixed(2)}칸`, `${Math.round(gone)}칸 옮긴 뒤 가장 높은 곳 ${m < 1000 ? m.toFixed(2) : m.toExponential(1)} · 흰 줄이 정답`]
}

function drawPool(d: Draw, dt: number): Lines {
  const b = area(d)
  const tall = b.h > b.w * 1.05
  const [nx, ny] = tall ? [56, 72] : [96, 64]
  if (!water || water.nx !== nx) water = { a: new Float32Array(nx * ny), b: new Float32Array(nx * ny), nx, ny, next: 0 }
  const w = water
  const box = fit(b, nx / ny)
  const s = box.w / nx
  const drop = (x: number, y: number, k: number) => {
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const v = k * Math.exp(-((i - x) ** 2 + (j - y) ** 2) / 5)
        w.a[j * nx + i]! += v
        w.b[j * nx + i]! += v
      }
  }
  const p = d.pointer
  if (p.down && !was && p.x > box.x && p.x < box.x + box.w && p.y > box.y && p.y < box.y + box.h) drop((p.x - box.x) / s, (p.y - box.y) / s, 1.6)
  was = p.down
  w.next -= dt
  if (w.next <= 0) {
    drop(nx * (0.2 + 0.6 * Math.random()), ny * (0.2 + 0.6 * Math.random()), 1.3)
    w.next = 2.2
  }
  tick(dt, 90, () => {
    if (most(w.a) > 1e5) return
    pool(w.a, w.b, nx, ny, values.pool, 0.997)
    ;[w.a, w.b] = [w.b, w.a]
  })
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const v = Math.max(-1, Math.min(1, w.a[j * nx + i]! * 1.6))
      rect(d, { x: box.x + i * s, y: box.y + j * s, w: s + 0.6, h: s + 0.6 }, diverge(v))
    }
  frameBox(d, box, COLORS.grid)
  const m = most(w.a)
  if (m > 1e5 && w.next < 0.6) restart()
  return [`연못 · 한 걸음에 ${values.pool.toFixed(2)}칸 · 누르면 돌이 떨어진다`, m > 50 ? '터졌다. 0.70을 넘으면 이렇게 된다' : `${nx} × ${ny}칸 · 0.70까지는 멀쩡하다`]
}

export function frame(time: number): void {
  if (!d) return
  const dt = Math.max(0, Math.min(time - last, 0.05))
  last = time
  clock += dt
  d.begin()
  const [title, second] = [drawRods, drawSlope, drawHeat, drawGrowth, drawWave, drawCarry, drawPool][values.scene]!(d, dt)
  info(d, 0, title)
  info(d, 1, second)
  d.end()
}

export function dispose(): void {
  d?.dispose()
  d = null
}
