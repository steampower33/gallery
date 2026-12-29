// 경사하강과 역전파: 작은 신경망이 눈앞에서 배운다.
//   net.ts    신경망, 역전파, 걷는 방법 셋 (글 끝에 실린다)
//   data.ts   가를 점들
//   index.ts  장면과 그림
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import { chart, escapeHtml, fade, fit, frameBox, info, mix, pixels, rect, split, under, type Box } from '../_shared/figure'
import { dicer, scatter } from './data'
import { chance, forward, gradient, learn, loss, network, Walker, type Bend, type Dot, type Net, type Way } from './net'
import code from './net.ts?raw'
import notesHtml from './notes.md'

export const notes = notesHtml.replace('{{code}}', () => escapeHtml(code.trim()))

const values = { scene: 0, kind: 2, width: 16, depth: 2, bend: 0, way: 2, rate: 0.01, batch: 32, count: 300, messy: 0.02, again: 0, stride: 0.1, gw: 0.4, layers: 8, moves: 60 }

export const params: readonly ParamDef[] = [
  { key: 'scene', label: '장면 (0 점 가르기 · 1 골짜기 · 2 되짚어 가기 · 3 층마다의 기울기 · 4 걷는 방법)', min: 0, max: 4, step: 1, value: values.scene },
  { key: 'kind', label: '점의 모양 (0 동그라미 · 1 엇갈림 · 2 소용돌이)', min: 0, max: 2, step: 1, value: values.kind },
  { key: 'width', label: '층의 폭', min: 1, max: 24, step: 1, value: values.width },
  { key: 'depth', label: '숨은 층의 수', min: 0, max: 4, step: 1, value: values.depth },
  { key: 'bend', label: '꺾는 함수 (0 tanh · 1 ReLU · 2 시그모이드)', min: 0, max: 2, step: 1, value: values.bend },
  { key: 'way', label: '걷는 방법 (0 그대로 · 1 관성 · 2 Adam)', min: 0, max: 2, step: 1, value: values.way },
  { key: 'rate', label: '배우는 보폭', min: 0.001, max: 1, step: 0.001, value: values.rate },
  { key: 'batch', label: '한 번에 보는 점의 수', min: 1, max: 300, step: 1, value: values.batch },
  { key: 'count', label: '점의 수', min: 20, max: 300, step: 10, value: values.count },
  { key: 'messy', label: '점이 흔들린 정도', min: 0, max: 0.3, step: 0.02, value: values.messy },
  { key: 'again', label: '처음부터 (바꿀 때마다)', min: 0, max: 1, step: 1, value: values.again },
  { key: 'stride', label: '골짜기: 보폭', min: 0.02, max: 1.1, step: 0.02, value: values.stride },
  { key: 'gw', label: '되짚어 가기: 무게 w', min: -1.5, max: 1.5, step: 0.1, value: values.gw },
  { key: 'layers', label: '층마다의 기울기: 층의 수', min: 2, max: 12, step: 1, value: values.layers },
  { key: 'moves', label: '걷는 방법: 걸음 수', min: 1, max: 120, step: 1, value: values.moves },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 눈앞에서 배운다
  valley: { scene: 1 }, // 골짜기 내려가기
  stride: { scene: 1, stride: 0.94 }, // 보폭
  graph: { scene: 2 }, // 되짚어 가기
  width: { kind: 0, width: 3, depth: 1, rate: 0.02 }, // 얼마나 커야 하나
  vanish: { scene: 3 }, // 사라지는 기울기
  batch: { way: 0, rate: 0.3, batch: 4 }, // 조금만 보고 걷기
  paths: { scene: 4 }, // 걷는 방법
  over: { kind: 0, width: 24, count: 20, messy: 0.16, batch: 300 }, // 외워 버리면
  free: { kind: 1 },
}

let d: Draw | null = null
let last = 0
let clock = 0
let ball = -1.7
let since = 0

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
  if (['kind', 'width', 'depth', 'bend', 'way', 'rate', 'batch', 'count', 'messy', 'again'].includes(key)) lab = null
  if (key === 'stride' || key === 'scene') [ball, since] = [-1.7, 0]
}
export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  d = createDraw(canvas, device, gpu)
  last = 0
}

const ORANGE: Color = [1, 0.66, 0.3]
const SIDES: [Color, Color] = [[0.42, 0.62, 0.95], ORANGE]
const BENDS: Bend[] = ['tanh', 'relu', 'sigmoid']
const WAYS: Way[] = ['sgd', 'momentum', 'adam']
type Lines = [string, string]
const area = (d: Draw): Box => {
  const top = under(d, 2)
  return { x: 12 * d.dpr, y: top, w: d.w - 24 * d.dpr, h: d.h - top - 12 * d.dpr }
}

// ---- 점 가르기 ----
const M = 56
interface Lab { net: Net; train: Dot[]; test: Dot[]; walker: Walker; dice: () => number; step: number; log: [number, number, number][]; map: Uint8ClampedArray<ArrayBuffer>; drawn: number; right: number }
let lab: Lab | null = null
const mean = (net: Net, dots: readonly Dot[]) => dots.reduce((a, p) => a + loss(forward(net, p.x), p.y), 0) / dots.length
function paint(net: Net): Uint8ClampedArray<ArrayBuffer> {
  const v = Float32Array.from({ length: M * M }, (_, i) => forward(net, [((i % M) + 0.5) / M * 2.4 - 1.2, (Math.floor(i / M) + 0.5) / M * 2.4 - 1.2]))
  return pixels(v, (z) => {
    const p = chance(z)
    const k = Math.abs(p - 0.5) * 2
    return mix([0.13, 0.14, 0.18], SIDES[p > 0.5 ? 1 : 0], 0.12 + 0.42 * k)
  })
}
function open(): Lab {
  const net = network([2, ...new Array<number>(values.depth).fill(values.width), 1], BENDS[values.bend]!, dicer(5 + values.again))
  return { net, train: scatter(values.kind, values.count, values.messy, 11), test: scatter(values.kind, 300, values.messy, 99), walker: new Walker(WAYS[values.way]!, values.rate), dice: dicer(7), step: 0, log: [], map: paint(net), drawn: 0, right: 0 }
}
function drawLab(d: Draw): Lines {
  const s = (lab ??= open())
  const few = values.batch >= s.train.length
  // 처음에는 천천히, 갈수록 빨리
  const go = s.step < 4000 ? (s.step < 60 ? 1 : s.step < 400 ? 4 : 10) : 0
  for (let k = 0; k < go; k++) {
    if (s.step % (s.step < 200 ? 10 : 40) === 0) s.log.push([s.step, mean(s.net, s.train), mean(s.net, s.test)])
    learn(s.net, few ? s.train : Array.from({ length: values.batch }, () => s.train[Math.floor(s.dice() * s.train.length)]!), s.walker)
    s.step++
  }
  if (go && s.drawn++ % 3 === 0) {
    s.map = paint(s.net)
    s.right = s.test.filter((p) => forward(s.net, p.x) > 0 === (p.y === 1)).length / s.test.length
  }
  const [l, r] = split(area(d), 0.62, 14 * d.dpr)
  const a = fit(l, 1)
  d.image('map', s.map, M, M, a)
  const P = (x: readonly [number, number]): [number, number] => [a.x + ((x[0] + 1.2) / 2.4) * a.w, a.y + ((x[1] + 1.2) / 2.4) * a.h]
  for (const p of s.train) {
    const q = P(p.x)
    if (q[0] < a.x || q[0] > a.x + a.w || q[1] < a.y || q[1] > a.y + a.h) continue
    d.circle(...q, s.train.length < 60 ? 4.6 : 3.2, [0.06, 0.07, 0.1])
    d.circle(...q, s.train.length < 60 ? 3.6 : 2.4, SIDES[p.y])
  }
  frameBox(d, a, COLORS.grid)
  const g = { x: r.x, y: r.y + (r.w < r.h ? r.h * 0.12 : 0), w: r.w, h: Math.min(r.h - 18 * d.dpr, r.w * 0.9) }
  const c = chart(d, g, [0, Math.max(200, s.step)], [0, 0.9], [0.3, 0.6])
  c.curve(s.log.map((e) => [e[0], Math.min(0.9, e[1])]), COLORS.yellow, 2.4)
  c.curve(s.log.map((e) => [e[0], Math.min(0.9, e[2])]), COLORS.purple, 2.4)
  d.label(g.x + g.w - 6 * d.dpr, g.y + 12 * d.dpr, '배우는 점의 손실', COLORS.yellow, 'r')
  d.label(g.x + g.w - 6 * d.dpr, g.y + 28 * d.dpr, '처음 보는 점의 손실', COLORS.purple, 'r')
  d.label(g.x + g.w / 2, g.y + g.h + 10 * d.dpr, '걸음', COLORS.dim)
  const many = s.net.layers.reduce((n, y) => n + y.w.length + y.b.length, 0)
  const end = s.log[s.log.length - 1]
  return [`${s.step.toLocaleString()}걸음 · 처음 보는 점을 ${(s.right * 100).toFixed(0)}% 맞힌다`, `숫자 ${many}개를 고치는 중 · 손실 ${end ? end[1].toFixed(3) : '-'} / ${end ? end[2].toFixed(3) : '-'}`]
}

// ---- 골짜기 ----
const hill = (w: number) => w * w
function drawValley(d: Draw): Lines {
  const c = chart(d, area(d), [-2.4, 2.4], [-0.15, 5.4], [])
  c.curve(Array.from({ length: 97 }, (_, i): [number, number] => [-2.4 + i * 0.05, hill(-2.4 + i * 0.05)]), COLORS.dim, 2.5)
  const p = d.pointer
  if (p.down) [ball, since] = [Math.max(-2.2, Math.min(2.2, -2.4 + ((p.x - c.X(-2.4)) / (c.X(2.4) - c.X(-2.4))) * 4.8)), clock]
  // 0.6초에 한 걸음씩, 스무 걸음 뒤 처음부터
  const n = Math.floor((clock - since) / 0.6) % 22
  const track = [ball]
  for (let i = 0; i < n; i++) track.push(track[i]! - values.stride * 2 * track[i]!)
  const inside = (w: number) => Math.abs(w) < 2.35
  track.forEach((w, i) => {
    if (!inside(w)) return
    const v = track[i + 1]
    if (v !== undefined && inside(v)) d.line(c.X(w), c.Y(hill(w)), c.X(v), c.Y(hill(v)), fade(COLORS.yellow, 0.4), 1.4)
    d.circle(c.X(w), c.Y(hill(w)), i === n ? 9 : 4, i === n ? COLORS.yellow : fade(COLORS.yellow, 0.6))
  })
  const w = track[n]!
  const g = 2 * w
  if (inside(w)) {
    const [t0, t1] = [Math.max(-2.4, w - 0.5), Math.min(2.4, w + 0.5)]
    c.curve([[t0, hill(w) + g * (t0 - w)], [t1, hill(w) + g * (t1 - w)]], COLORS.red, 2.2)
    d.arrow(c.X(w), c.Y(-0.02), c.X(Math.max(-2.35, Math.min(2.35, w - values.stride * g))), c.Y(-0.02), COLORS.green, 3)
  }
  d.label(c.X(0), c.Y(5.1), '손실', COLORS.dim)
  const how = values.stride > 1 ? '점점 튀어 나간다' : values.stride > 0.5 ? '건너편으로 넘어가며 줄어든다' : '한쪽에서 천천히 내려간다'
  return [`${n}걸음 · 기울기 ${g.toFixed(2)} · 걸음 ${(-values.stride * g).toFixed(2)}`, `보폭 ${values.stride.toFixed(2)}: ${how} · 눌러서 다시 놓는다`]
}

// ---- 되짚어 가기 ----
function drawGraph(d: Draw): Lines {
  const [x, w, b, y] = [1.5, values.gw, 0.3, 1]
  const a = w * x
  const s = a + b
  const t = Math.tanh(s)
  const e = t - y
  const L = e * e
  // 뒤로: 마지막에서 1 로 시작해 곱해 간다
  const dt = 2 * e
  const ds = dt * (1 - t * t)
  const dw = ds * x
  const nodes = [
    { name: 'w × x', v: a, g: ds, own: `기울기 × x (${x})` },
    { name: '+ b', v: s, g: ds, own: '그대로 흘린다' },
    { name: 'tanh', v: t, g: dt, own: `× ${(1 - t * t).toFixed(2)}` },
    { name: '(− y)²', v: L, g: 1, own: `× ${(2 * e).toFixed(2)}` },
  ]
  const box = area(d)
  const wide = box.w > box.h * 0.9
  const n = nodes.length
  const phase = (clock * 0.9) % (n * 2 + 2.5)
  const at = (i: number): Box => {
    if (wide) {
      const u = box.w / (n + 0.25)
      return { x: box.x + (i + 0.2) * u, y: box.y + box.h * 0.36, w: u * 0.72, h: Math.min(u * 0.62, box.h * 0.26) }
    }
    const u = box.h / (n + 0.2)
    return { x: box.x + box.w * 0.3, y: box.y + (i + 0.12) * u, w: box.w * 0.4, h: u * 0.58 }
  }
  const m = 15 * d.dpr
  nodes.forEach((q, i) => {
    const r = at(i)
    const lit = phase >= i
    const back = phase >= n + (n - 1 - i) + 0.6
    rect(d, r, lit ? [0.15, 0.19, 0.27] : [0.09, 0.1, 0.14])
    frameBox(d, r, back ? COLORS.red : lit ? COLORS.green : COLORS.grid, 2)
    d.label(r.x + r.w / 2, r.y + r.h / 2, q.name, COLORS.text)
    const next = i + 1 < n ? at(i + 1) : null
    if (wide) {
      if (lit) d.label(r.x + r.w / 2, r.y - m, `값 ${q.v.toFixed(3)}`, COLORS.green)
      if (back) {
        d.label(r.x + r.w / 2, r.y + r.h + m, q.own, COLORS.dim)
        d.label(r.x + r.w / 2, r.y + r.h + m * 2.2, `여기까지 ${i === 0 ? dw.toFixed(3) : (i === 1 ? ds : i === 2 ? ds : dt).toFixed(3)}`, COLORS.red)
      }
      if (next) {
        d.arrow(r.x + r.w + 3 * d.dpr, r.y + r.h * 0.35, next.x - 3 * d.dpr, r.y + r.h * 0.35, phase >= i + 1 ? COLORS.green : COLORS.grid, 2)
        d.arrow(next.x - 3 * d.dpr, r.y + r.h * 0.7, r.x + r.w + 3 * d.dpr, r.y + r.h * 0.7, back ? COLORS.red : COLORS.grid, 2)
      }
    } else {
      if (lit) d.label(r.x - 8 * d.dpr, r.y + r.h / 2, q.v.toFixed(3), COLORS.green, 'r')
      if (back) d.label(r.x + r.w + 8 * d.dpr, r.y + r.h / 2, i === 0 ? dw.toFixed(3) : (i === 3 ? dt : ds).toFixed(3), COLORS.red, 'l')
      if (next) {
        d.arrow(r.x + r.w * 0.35, r.y + r.h + 3 * d.dpr, r.x + r.w * 0.35, next.y - 3 * d.dpr, phase >= i + 1 ? COLORS.green : COLORS.grid, 2)
        d.arrow(r.x + r.w * 0.65, next.y - 3 * d.dpr, r.x + r.w * 0.65, r.y + r.h + 3 * d.dpr, back ? COLORS.red : COLORS.grid, 2)
      }
    }
  })
  return [`손실 = (tanh(w x + b) − y)² = ${L.toFixed(3)}`, `x = ${x}, w = ${w.toFixed(1)}, b = ${b}, y = ${y} · w 를 조금 키우면 손실이 ${dw < 0 ? '준다' : '는다'}: 기울기 ${dw.toFixed(3)}`]
}

// ---- 층마다의 기울기 ----
let sizes: { key: string; rows: number[][] } | null = null
function drawVanish(d: Draw): Lines {
  const key = `${values.layers}`
  if (sizes?.key !== key) {
    const dots = scatter(2, 100, 0, 1)
    sizes = { key, rows: BENDS.map((b) => {
      const net = network([2, ...new Array<number>(values.layers).fill(12), 1], b, dicer(4))
      gradient(net, dots)
      return net.layers.map((l) => Math.sqrt(l.dw.reduce((a, v) => a + v * v, 0) / l.dw.length))
    }) }
  }
  const b = area(d)
  const names = ['tanh', 'ReLU', '시그모이드']
  const colors: Color[] = [COLORS.green, COLORS.yellow, COLORS.red]
  const row = (b.h - 20 * d.dpr) / 3
  ;[2, 0, 1].forEach((k, i) => {
    const g: Box = { x: b.x, y: b.y + i * (row + 4 * d.dpr), w: b.w, h: row - 6 * d.dpr }
    rect(d, g, [0.07, 0.08, 0.115])
    const v = sizes!.rows[k]!
    const u = g.w / v.length
    v.forEach((s, j) => {
      // 눈금 하나가 10배: 1 부터 1억분의 1 까지
      const h = Math.max(0.01, Math.min(1, (Math.log10(s) + 8) / 8)) * (g.h - 22 * d.dpr)
      rect(d, { x: g.x + (j + 0.14) * u, y: g.y + g.h - h, w: u * 0.72, h }, fade(colors[k]!, 0.8))
      if (u > 58 * d.dpr) d.label(g.x + (j + 0.5) * u, g.y + g.h - h - 8 * d.dpr, s < 1e-3 ? s.toExponential(0).replace('e-', '×10^−') : s.toFixed(3), COLORS.dim)
    })
    d.label(g.x + 8 * d.dpr, g.y + 11 * d.dpr, names[k]!, colors[k]!, 'l')
  })
  d.label(b.x, b.y + b.h - 4 * d.dpr, '← 들어오는 쪽', COLORS.dim, 'l')
  d.label(b.x + b.w, b.y + b.h - 4 * d.dpr, '나가는 쪽 →', COLORS.dim, 'r')
  const s = sizes.rows[2]!
  return [`숨은 층 ${values.layers}개 · 막대는 층마다의 기울기 크기 (한 눈금에 10배)`, `시그모이드에서 첫 층의 기울기는 끝 층의 ${Math.round(s[s.length - 1]! / s[0]!).toLocaleString()}분의 1`]
}

// ---- 걷는 방법 ----
const bowl = (x: number, y: number) => (x * x + 100 * y * y) / 2
const ground = (() => {
  const [w, h] = [160, 100]
  return pixels(Float32Array.from({ length: w * h }, (_, i) => {
    const v = Math.sqrt(bowl(((i % w) / w) * 7 - 5.2, (Math.floor(i / w) / h) * 4 - 2))
    return 0.09 + 0.028 * Math.min(12, v * 0.8) + (Math.floor(v * 1.1) % 2 ? 0.035 : 0)
  }), (v) => [v * 0.85, v * 0.95, v * 1.35])
})()
function drawPaths(d: Draw): Lines {
  const b = fit(area(d), 7 / 4)
  d.image('ground', ground, 160, 100, b)
  const P = (x: number, y: number): [number, number] => [b.x + ((x + 5.2) / 7) * b.w, b.y + ((y + 2) / 4) * b.h]
  const inside = ([x, y]: [number, number]) => x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h
  const show = Math.min(values.moves, Math.floor((clock * 12) % (values.moves + 25)))
  const ends: string[] = []
  ;([['그대로', 'sgd', 0.0188, COLORS.red], ['관성', 'momentum', 0.012, COLORS.green], ['Adam', 'adam', 0.25, COLORS.yellow]] as const).forEach(([name, way, rate, color], k) => {
    const p = new Float64Array([-4.6, 1.5])
    const walker = new Walker(way, rate)
    const path: [number, number][] = [P(p[0]!, p[1]!)]
    for (let i = 0; i < show; i++) {
      walker.tick()
      walker.step(p, new Float64Array([p[0]!, 100 * p[1]!]))
      path.push(P(p[0]!, p[1]!))
    }
    path.forEach((q, i) => {
      const o = path[i - 1]
      if (o && inside(o) && inside(q)) d.line(...o, ...q, fade(color, 0.85), 2)
      if (inside(q)) d.circle(...q, i === path.length - 1 ? 6 : 2.2, color)
    })
    d.label(b.x + 10 * d.dpr, b.y + b.h - (14 + (2 - k) * 17) * d.dpr, name, color, 'l')
    ends.push(`${name} ${bowl(p[0]!, p[1]!).toFixed(2)}`)
  })
  d.ring(...P(0, 0), 9, COLORS.text, 2)
  frameBox(d, b, COLORS.grid)
  return [`길쭉한 골짜기를 ${show}걸음 내려왔다 · 동그라미가 바닥`, `남은 높이: ${ends.join(' · ')}`]
}

export function frame(time: number): void {
  if (!d) return
  const dt = Math.max(0, Math.min(time - last, 0.05))
  last = time
  clock += dt
  d.begin()
  const [title, second] = [drawLab, drawValley, drawGraph, drawVanish, drawPaths][values.scene]!(d)
  info(d, 0, title)
  info(d, 1, second)
  d.end()
}

export function dispose(): void {
  d?.dispose()
  d = null
}
