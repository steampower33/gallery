// 연립방정식 반복 풀이: 이웃과 얽힌 큰 방정식을 조금씩 고쳐 가며 푸는 다섯 방법.
//   solve.ts  야코비, 가우스-자이델, 켤레기울기, 다중격자 (글 끝에 실린다)
//   index.ts  장면과 그림
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import { chart, diverge, escapeHtml, fade, fit, frameBox, info, mix, rect, split, under, type Box } from '../_shared/figure'
import { bestOver, conjugate, jacobi, pair, residual, seidel, size, startWalk, vcycle, type Field, type Grid, type Walk } from './solve'
import code from './solve.ts?raw'
import notesHtml from './notes.md'

export const notes = notesHtml.replace('{{code}}', () => escapeHtml(code.trim()))

const values = { scene: 0, way: 0, over: 1.8, long: 5, turn: 6 }

export const params: readonly ParamDef[] = [
  { key: 'scene', label: '장면 (0 경주 · 1 두 직선 · 2 행렬 · 3 오차의 모양 · 4 더 가기 · 5 골짜기 · 6 다중격자 · 7 칸의 수)', min: 0, max: 7, step: 1, value: values.scene },
  { key: 'way', label: '방법 (0 야코비 · 1 가우스-자이델 · 2 더 가기)', min: 0, max: 2, step: 1, value: values.way },
  { key: 'over', label: '더 가기: 몇 배로 갈까', min: 0.6, max: 2.05, step: 0.01, value: values.over },
  { key: 'long', label: '골짜기: 얼마나 길쭉한가', min: 1, max: 20, step: 0.5, value: values.long },
  { key: 'turn', label: '골짜기: 몇 걸음까지', min: 0, max: 30, step: 1, value: values.turn },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 네 방법의 경주
  pair: { scene: 1 }, // 하나씩 맞춘다
  matrix: { scene: 2 }, // 거의 빈 행렬
  seidel: { scene: 1, way: 1 }, // 방금 고친 값을 쓴다
  shape: { scene: 3 }, // 느긋한 오차가 남는다
  over: { scene: 4 }, // 더 간다
  valley: { scene: 5 }, // 골짜기를 내려간다
  multi: { scene: 6 }, // 성긴 칸에서 고친다
  many: { scene: 7 }, // 칸이 늘면
  free: { scene: 3, way: 2 },
}

let d: Draw | null = null
let last = 0
let clock = 0
let owed = 0
let count = 0
let race: { u: Field[]; walk: Walk; done: number[]; first: number } | null = null
let field: { u: Field; first: number; log: [number, number][] } | null = null

const restart = () => {
  race = field = null
  owed = count = 0
}
export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
  restart()
}
export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  d = createDraw(canvas, device, gpu)
  last = 0
  restart()
}

const ORANGE: Color = [1, 0.66, 0.3]
type Lines = [string, string]
const area = (d: Draw): Box => {
  const top = under(d, 2)
  return { x: 12 * d.dpr, y: top, w: d.w - 24 * d.dpr, h: d.h - top - 12 * d.dpr }
}

const G: Grid = { nx: 31, ny: 31 }
/** 뜨거운 곳 하나와 차가운 곳 하나 */
const source = (g: Grid): Field =>
  Float64Array.from({ length: g.nx * g.ny }, (_, k) => {
    const [x, y] = [(k % g.nx) / g.nx, Math.floor(k / g.nx) / g.ny]
    return (Math.hypot(x - 0.3, y - 0.35) < 0.12 ? 1 : 0) - (Math.hypot(x - 0.7, y - 0.62) < 0.1 ? 1 : 0)
  })
const B = source(G)
function paint(d: Draw, box: Box, u: Field, g: Grid, scale: number): Box {
  const b = fit(box, g.nx / g.ny)
  const s = b.w / g.nx
  for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) rect(d, { x: b.x + i * s, y: b.y + j * s, w: s + 0.6, h: s + 0.6 }, diverge(u[j * g.nx + i]! * scale))
  return b
}

const RACERS = ['야코비', '가우스-자이델', '켤레기울기', '다중격자']
const TONES: Color[] = [COLORS.red, ORANGE, COLORS.blue, COLORS.green]
const CYCLE = 7 // 다중격자 한 바퀴의 일은 다른 방법의 일곱 걸음쯤이다
function drawRace(d: Draw, dt: number): Lines {
  if (!race) {
    const empty = () => new Float64Array(B.length)
    race = { u: [empty(), empty(), empty(), empty()], walk: startWalk(empty(), B, G), done: [0, 0, 0, 0], first: size(B) }
  }
  const r = race
  const speed = count < 100 ? 14 : 300
  owed += dt * speed
  while (owed >= 1 && race) {
    owed--
    count++
    if (!r.done[0]) r.u[0] = jacobi(r.u[0]!, B, G)
    if (!r.done[1]) seidel(r.u[1]!, B, G)
    if (!r.done[2]) {
      r.walk = conjugate(r.walk, G)
      r.u[2] = r.walk.u
    }
    if (!r.done[3] && count % CYCLE === 0) vcycle(r.u[3]!, B, G)
    r.u.forEach((u, i) => {
      if (!r.done[i] && size(residual(u, B, G)) < 1e-4 * r.first) r.done[i] = count
    })
    if (count > 2300) restart()
  }
  const b = area(d)
  const [top, low] = split(b, 0.5, 8 * d.dpr, false)
  const boxes = [...split(top, 0.5, 8 * d.dpr, true), ...split(low, 0.5, 8 * d.dpr, true)]
  r.u.forEach((u, i) => {
    const q = boxes[i]!
    const p = paint(d, { x: q.x, y: q.y + 20 * d.dpr, w: q.w, h: q.h - 22 * d.dpr }, u, G, 0.11)
    frameBox(d, p, r.done[i] ? TONES[i]! : COLORS.grid, r.done[i] ? 2.5 : 1)
    d.label(q.x + q.w / 2, q.y + 9 * d.dpr, r.done[i] ? `${RACERS[i]} · ${r.done[i]!.toLocaleString()}걸음에 끝` : `${RACERS[i]} · 푸는 중`, TONES[i]!)
  })
  return ['같은 방정식 961개를 푸는 네 방법', `${count.toLocaleString()}걸음${count >= 100 ? ' · 빨리 감는 중' : ''}`]
}

const M = [4, 1.6, 9, 1.4, 3, 8]
function drawPair(d: Draw): Lines {
  const b = fit(area(d), 1.15)
  rect(d, b, [0.075, 0.085, 0.12])
  const X = (v: number) => b.x + ((v + 0.5) / 4) * b.w
  const Y = (v: number) => b.y + b.h - ((v + 0.4) / (4 / 1.15)) * b.h
  // a x + b y = p
  const line = (a: number, k: number, p: number, color: Color, name: string) => {
    const pts: number[] = []
    for (let x = -0.5; x <= 3.5; x += 0.02) {
      const y = (p - a * x) / k
      if (y > -0.4 && y < 4 / 1.15 - 0.4) pts.push(X(x), Y(y))
    }
    d.polyline(pts, color, 2.6)
    d.label(pts.at(-2)! - 8 * d.dpr, pts.at(-1)! - 14 * d.dpr, name, color, 'r')
  }
  line(M[0]!, M[1]!, M[2]!, COLORS.blue, '첫째 식')
  line(M[3]!, M[4]!, M[5]!, COLORS.yellow, '둘째 식')
  const now = values.way > 0
  const tone = TONES[now ? 1 : 0]!
  const shown = (clock * 1.3) % 13
  let [x, y] = [0, 0]
  const steps = Math.floor(shown)
  let right = 0
  const det = M[0]! * M[4]! - M[1]! * M[3]!
  const [ax, ay] = [(M[2]! * M[4]! - M[1]! * M[5]!) / det, (M[0]! * M[5]! - M[2]! * M[3]!) / det]
  for (let i = 0; i <= Math.min(8, steps); i++) {
    const [p, q] = pair(M, x, y, now)
    const t = i === steps ? shown - steps : 1
    if (now) {
      const [t1, t2] = [Math.min(1, t * 2), Math.max(0, t * 2 - 1)]
      d.line(X(x), Y(y), X(x + (p - x) * t1), Y(y), tone, 2.4)
      if (t2) d.line(X(p), Y(y), X(p), Y(y + (q - y) * t2), tone, 2.4)
    } else d.line(X(x), Y(y), X(x + (p - x) * t), Y(y + (q - y) * t), tone, 2.4)
    d.circle(X(x), Y(y), 5, tone)
    if (t < 1) break
    ;[x, y] = [p, q]
    right = i + 1
  }
  d.ring(X(ax), Y(ay), 9, COLORS.text, 2)
  frameBox(d, b, COLORS.grid)
  return [now ? '가우스-자이델: 고친 값을 바로 쓴다' : '야코비: 둘 다 옛 값을 보고 고친다', `${right}번 고친 뒤 정답과의 거리 ${Math.hypot(x - ax, y - ay).toFixed(4)}`]
}

function drawMatrix(d: Draw): Lines {
  const [l, r] = split(area(d), 0.62, 14 * d.dpr)
  const n = d.compact ? 6 : 7
  const N = n * n
  const m = fit(l, 1)
  const g = fit(r, 1)
  const p = d.pointer
  const s = m.w / N
  const t = g.w / n
  let pick = Math.floor(clock * 1.5) % N
  if (p.down && p.y > m.y && p.y < m.y + m.h && p.x > m.x && p.x < m.x + m.w) pick = Math.floor((p.y - m.y) / s)
  if (p.down && p.x > g.x && p.x < g.x + g.w && p.y > g.y && p.y < g.y + g.h) pick = Math.floor((p.y - g.y) / t) * n + Math.floor((p.x - g.x) / t)
  const [pi, pj] = [pick % n, Math.floor(pick / n)]
  rect(d, m, [0.07, 0.08, 0.115])
  rect(d, { x: m.x, y: m.y + pick * s, w: m.w, h: s }, [0.17, 0.2, 0.3])
  const near = (a: number, b: number) => Math.abs((a % n) - (b % n)) + Math.abs(Math.floor(a / n) - Math.floor(b / n))
  let filled = 0
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const k = near(i, j)
      if (k > 1) continue
      filled++
      const c = k ? COLORS.blue : COLORS.yellow
      rect(d, { x: m.x + i * s, y: m.y + j * s, w: s * 0.92, h: s * 0.92 }, j === pick ? c : fade(c, 0.55))
    }
  frameBox(d, m, COLORS.grid)
  for (let k = 0; k < N; k++) {
    const dist = near(k, pick)
    rect(d, { x: g.x + (k % n) * t, y: g.y + Math.floor(k / n) * t, w: t * 0.94, h: t * 0.94 }, dist === 0 ? COLORS.yellow : dist === 1 ? COLORS.blue : [0.12, 0.135, 0.185])
    if (dist < 2) d.label(g.x + ((k % n) + 0.47) * t, g.y + (Math.floor(k / n) + 0.47) * t, dist ? '−1' : '4', [0.05, 0.06, 0.1])
  }
  return [`칸 ${n}×${n}이면 행렬은 ${N}×${N}`, `${pj + 1}째 줄 ${pi + 1}째 칸의 식 · 행렬에서 0이 아닌 것은 ${((filled / N / N) * 100).toFixed(0)}%`]
}

function drawShape(d: Draw, dt: number): Lines {
  if (!field) {
    // 정답이 0인 식에서 시작값이 곧 오차다: 느긋한 것과 자잘한 것을 섞는다
    let seed = 7
    const dice = () => (seed = (seed * 48271) % 2147483647) / 2147483647 - 0.5
    const u = Float64Array.from({ length: B.length }, (_, k) => {
      const [x, y] = [((k % G.nx) + 1) / (G.nx + 1), (Math.floor(k / G.nx) + 1) / (G.ny + 1)]
      return 0.8 * Math.sin(Math.PI * 2 * x) * Math.sin(Math.PI * y) + dice() * 1.5
    })
    field = { u, first: size(u), log: [[0, 1]] }
  }
  const f = field
  const zero = new Float64Array(B.length)
  owed += dt * (count < 12 ? 3 : 24)
  while (owed >= 1) {
    owed--
    count++
    if (values.way === 0) f.u = jacobi(f.u, zero, G, 0.8)
    else seidel(f.u, zero, G, values.way === 2 ? bestOver(G) : 1)
    f.log.push([count, size(f.u) / f.first])
  }
  if (count > 170) {
    restart()
    return ['', '']
  }
  const [l, r] = split(area(d), 0.56, 12 * d.dpr)
  const box = paint(d, l, f.u, G, 1.1)
  frameBox(d, box, COLORS.grid)
  // 가운데 줄을 자른 단면
  const [a, b] = split(r, 0.5, 12 * d.dpr, false)
  const row = 15
  d.line(box.x, box.y + ((row + 0.5) / G.ny) * box.h, box.x + box.w, box.y + ((row + 0.5) / G.ny) * box.h, fade(COLORS.yellow, 0.7), 1.5)
  const c = chart(d, a, [0, G.nx - 1], [-1.6, 1.6], [0])
  c.curve(Array.from({ length: G.nx }, (_, i) => [i, f.u[row * G.nx + i]!] as [number, number]), COLORS.yellow, 2.4)
  d.label(a.x + 6 * d.dpr, a.y + 12 * d.dpr, '노란 줄을 자른 단면', COLORS.dim, 'l')
  const e = chart(d, b, [0, 170], [-4, 0.1], [-3, -2, -1, 0])
  e.curve(f.log.map(([k, v]) => [k, Math.log10(Math.max(1e-4, v))]), COLORS.green, 2.6)
  d.label(b.x + 6 * d.dpr, b.y + 12 * d.dpr, '남은 오차 (칸마다 10분의 1)', COLORS.dim, 'l')
  return [`${['야코비 (0.8만큼만 고치기)', '가우스-자이델', '더 가기'][values.way]} · 남은 오차의 모양`, `${count}걸음 · 처음의 ${(f.log.at(-1)![1] * 100).toFixed(1)}%`]
}

let overs: [number, number][] | null = null
const LIMIT = 900
function drawOver(d: Draw): Lines {
  if (!overs) {
    overs = []
    const g: Grid = { nx: 31, ny: 31 }
    const goal = size(B) * 1e-3
    for (let w = 0.6; w <= 2.045; w += w > 1.6 ? 0.0125 : 0.05) {
      const u = new Float64Array(B.length)
      let k = 0
      while (k < LIMIT && size(residual(u, B, g)) > goal) {
        seidel(u, B, g, w)
        k++
      }
      overs.push([w, k])
    }
  }
  const b = area(d)
  const inner = { x: b.x + 4 * d.dpr, y: b.y + 6 * d.dpr, w: b.w - 8 * d.dpr, h: b.h - 26 * d.dpr }
  const c = chart(d, inner, [0.6, 2.05], [0, LIMIT], [200, 400, 600, 800])
  for (const v of [200, 400, 600, 800]) d.label(inner.x + 5 * d.dpr, c.Y(v) - 8 * d.dpr, `${v}걸음`, COLORS.dim, 'l')
  for (const v of [0.8, 1, 1.5, 2]) d.label(c.X(v), inner.y + inner.h + 11 * d.dpr, `${v}배`, COLORS.dim)
  d.line(c.X(1), inner.y, c.X(1), inner.y + inner.h, fade(ORANGE, 0.6), 1.5)
  d.label(c.X(1) + 6 * d.dpr, inner.y + 14 * d.dpr, '가우스-자이델', ORANGE, 'l')
  d.line(c.X(2), inner.y, c.X(2), inner.y + inner.h, fade(COLORS.red, 0.7), 1.5)
  const best = bestOver(G)
  d.line(c.X(best), inner.y + inner.h * 0.35, c.X(best), inner.y + inner.h, fade(COLORS.green, 0.7), 1.5)
  d.label(c.X(best) - 6 * d.dpr, inner.y + inner.h * 0.38, `가장 좋은 ${best.toFixed(2)}`, COLORS.green, 'r')
  c.curve(overs, COLORS.text, 3)
  const p = d.pointer
  const w = p.down && p.y > inner.y ? Math.max(0.6, Math.min(2.04, 0.6 + ((p.x - inner.x) / inner.w) * 1.45)) : values.over
  const got = overs.reduce((a, v) => (Math.abs(v[0] - w) < Math.abs(a[0] - w) ? v : a))
  d.circle(c.X(got[0]), c.Y(got[1]), 6.5, COLORS.yellow)
  return ['고칠 만큼의 몇 배로 갈까 · 오차를 1/1000로 줄이는 걸음 수', got[1] >= LIMIT ? `${got[0].toFixed(2)}배면 끝나지 않는다` : `${got[0].toFixed(2)}배면 ${got[1]}걸음`]
}

function drawValley(d: Draw): Lines {
  const b = area(d)
  const k = values.long
  // 가장 낮은 곳이 (0, 0)인 비스듬한 골짜기: ½(q² + k·p²)
  const turn = 0.5
  const [co, si] = [Math.cos(turn), Math.sin(turn)]
  const A = [co * co + k * si * si, (1 - k) * co * si, si * si + k * co * co] as const
  const mul = (x: number, y: number): [number, number] => [A[0] * x + A[1] * y, A[1] * x + A[2] * y]
  const s = Math.min(b.w / 4.6, b.h / 3.4)
  const [cx, cy] = [b.x + b.w / 2, b.y + b.h / 2]
  const P = (x: number, y: number): [number, number] => [cx + x * s, cy - y * s]
  rect(d, b, [0.075, 0.085, 0.12])
  for (let ring = 12; ring >= 1; ring--) {
    const e = 0.24 * ring
    const pts = Array.from({ length: 72 }, (_, i) => {
      const a = (i / 72) * 2 * Math.PI
      const [q, r] = [e * Math.cos(a), (e * Math.sin(a)) / Math.sqrt(k)]
      const [x, y] = P(co * q - si * r, si * q + co * r)
      return [Math.max(b.x, Math.min(b.x + b.w, x)), Math.max(b.y, Math.min(b.y + b.h, y))]
    }).flat()
    d.polyline(pts, fade(mix([0.3, 0.5, 0.9], [0.5, 0.55, 0.7], ring / 12), 0.55), 1.2, true)
  }
  const start: [number, number] = [-1.9, -0.55]
  // 가장 가파른 쪽으로
  let [x, y] = start
  const steep = [...P(x, y)]
  for (let i = 0; i < values.turn; i++) {
    const [gx, gy] = mul(x, y)
    const [ax, ay] = mul(gx, gy)
    const far = (gx * gx + gy * gy) / Math.max(1e-30, gx * ax + gy * ay)
    ;[x, y] = [x - far * gx, y - far * gy]
    steep.push(...P(x, y))
  }
  d.polyline(steep, ORANGE, 2.4)
  for (let i = 0; i < steep.length; i += 2) d.circle(steep[i]!, steep[i + 1]!, 4, ORANGE)
  const left = Math.hypot(x, y)
  // 켤레기울기
  ;[x, y] = start
  let [rx, ry] = mul(x, y).map((v) => -v) as [number, number]
  let [px, py] = [rx, ry]
  const smart = [...P(x, y)]
  for (let i = 0; i < Math.min(2, values.turn); i++) {
    const [ax, ay] = mul(px, py)
    const rr = rx * rx + ry * ry
    if (rr < 1e-20) break
    const far = rr / (px * ax + py * ay)
    ;[x, y, rx, ry] = [x + far * px, y + far * py, rx - far * ax, ry - far * ay]
    const beta = (rx * rx + ry * ry) / rr
    ;[px, py] = [rx + beta * px, ry + beta * py]
    smart.push(...P(x, y))
  }
  d.polyline(smart, COLORS.blue, 3)
  for (let i = 0; i < smart.length; i += 2) d.circle(smart[i]!, smart[i + 1]!, 5, COLORS.blue)
  d.ring(cx, cy, 9, COLORS.text, 2)
  frameBox(d, b, COLORS.grid)
  return ['주황: 가장 가파른 쪽으로 · 파랑: 켤레기울기', `길쭉한 정도 ${k} · ${values.turn}걸음 뒤 남은 거리 ${left.toFixed(4)} · 켤레기울기 ${Math.hypot(x, y).toFixed(4)}`]
}

let views: { u: Field; g: Grid; scale: number }[] | null = null
let shrunk = 0
/** 한 바퀴를 정말로 돌면서 엿본 그림들: 내려갈 때는 남은 것, 올라올 때는 고칠 값 */
function drawMulti(d: Draw): Lines {
  const b = area(d)
  if (!views) {
    let seed = 7
    const dice = () => (seed = (seed * 48271) % 2147483647) / 2147483647 - 0.5
    const u = Float64Array.from({ length: B.length }, (_, k) => 0.9 * Math.sin((((k % G.nx) + 1) / 32) * 2 * Math.PI) * Math.sin(((Math.floor(k / G.nx) + 1) / 32) * Math.PI) + dice() * 1.4)
    const zero = new Float64Array(B.length)
    const first = u.slice()
    const smooth = u.slice()
    for (let i = 0; i < 2; i++) seidel(smooth, zero, G)
    const seen: { u: Field; g: Grid }[] = []
    vcycle(u, zero, G, (f, g) => seen.push({ u: f.slice(), g }))
    shrunk = size(u) / size(first)
    // 단마다 크기가 많이 달라서 저마다의 가장 큰 값에 맞춰 칠한다
    const own = seen.slice(1).map((s) => ({ ...s, scale: 1 / Math.max(...s.u.map(Math.abs)) }))
    views = [{ u: first, g: G, scale: 1.1 }, { u: smooth, g: G, scale: 1.1 }, ...own, { u, g: G, scale: 1.1 }]
  }
  const names = ['처음의 오차', '두 걸음 펴서 자잘한 것을 지운다', '남은 것을 15×15칸으로', '다시 7×7칸으로', '3×3칸은 바로 풀린다', '7×7칸에서 구한 고칠 값', '15×15칸에서 구한 고칠 값', '더하고 두 걸음 편다']
  const k = Math.min(Math.floor(clock * 0.9) % (names.length + 3), names.length - 1)
  // 놓을 자리. 처음 둘은 같은 자리에 겹친다
  const deep = [0, 0, 1, 2, 3, 2, 1, 0]
  const column = [0, 0, 1, 2, 3, 4, 5, 6]
  const w = b.w / 7
  const s = Math.min(w * 1.02, b.h * 0.215)
  const box = (i: number): Box => ({ x: b.x + w * (column[i]! + 0.5) - s / 2, y: b.y + b.h * (0.13 + 0.22 * deep[i]!) - s / 2, w: s, h: s })
  // 엿본 차례: 남은 것 셋(15, 7, 3칸), 고칠 값 셋(3, 7, 15칸). 3칸의 남은 것은 건너뛴다
  const pick = [0, 1, 2, 3, 5, 6, 7, 8]
  for (let i = 1; i < 8; i++) {
    const q = box(i)
    if (i > k && !(i === 1 && k === 0)) rect(d, q, [0.09, 0.1, 0.14])
    else {
      const v = views[pick[i === 1 && k === 0 ? 0 : i]!]!
      paint(d, q, v.u, v.g, v.scale)
    }
    const here = i === k || (i === 1 && k === 0)
    frameBox(d, q, here ? COLORS.yellow : COLORS.grid, here ? 3 : 1)
  }
  d.label(b.x + b.w * 0.17, b.y + b.h * 0.93, '↘ 줄여서 내려보낸다', COLORS.blue)
  d.label(b.x + b.w * 0.82, b.y + b.h * 0.93, '올려서 더한다 ↗', COLORS.green)
  return [`${k + 1}. ${names[k]}`, `한 바퀴 돌면 오차가 처음의 ${(shrunk * 100).toFixed(1)}%가 된다`]
}

// 글의 표와 같은 값. 오차를 1만분의 1로 줄이는 데 든 걸음 (solve.ts 로 잰 것)
const SIDES = [15, 31, 63, 127]
const NEED: Record<string, (number | null)[]> = {
  야코비: [366, 1384, 5393, null],
  '가우스-자이델': [192, 726, 2838, null],
  '더 가기': [31, 63, 130, 276],
  켤레기울기: [34, 68, 137, 280],
  다중격자: [3, 4, 4, 4],
}
function drawMany(d: Draw): Lines {
  const b = area(d)
  const inner = { x: b.x + 4 * d.dpr, y: b.y + 6 * d.dpr, w: b.w - 8 * d.dpr, h: b.h - 26 * d.dpr }
  const c = chart(d, inner, [3.6, 7.5], [-0.1, 4.4], [0, 1, 2, 3, 4])
  for (const v of [0, 1, 2, 3, 4]) d.label(inner.x + 5 * d.dpr, c.Y(v) - 8 * d.dpr, `${(10 ** v).toLocaleString()}걸음`, COLORS.dim, 'l')
  for (const n of SIDES) d.label(c.X(Math.log2(n + 1)), inner.y + inner.h + 11 * d.dpr, `${n}×${n}`, COLORS.dim)
  const tones = [COLORS.red, ORANGE, COLORS.yellow, COLORS.blue, COLORS.green]
  Object.entries(NEED).forEach(([name, row], i) => {
    const pts = row.flatMap((v, k): [number, number][] => (v ? [[Math.log2(SIDES[k]! + 1), Math.log10(v)]] : []))
    c.curve(pts, tones[i]!, 3)
    for (const [x, y] of pts) d.circle(c.X(x), c.Y(y), 4.5, tones[i]!)
    const e = pts.at(-1)!
    d.label(c.X(e[0]) - 6 * d.dpr, c.Y(e[1]) + (i === 2 ? 16 : -14) * d.dpr, name, tones[i]!, 'r')
  })
  return ['칸이 늘면 걸음은 얼마나 느는가', '다중격자는 칸이 아무리 늘어도 네 바퀴쯤이다']
}

export function frame(time: number): void {
  if (!d) return
  const dt = Math.max(0, Math.min(time - last, 0.05))
  last = time
  clock += dt
  d.begin()
  const [title, second] = [drawRace, drawPair, drawMatrix, drawShape, drawOver, drawValley, drawMulti, drawMany][values.scene]!(d, dt)
  info(d, 0, title)
  info(d, 1, second)
  d.end()
}

export function dispose(): void {
  d?.dispose()
  d = null
}
