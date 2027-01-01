// 유한요소법: 물체를 세모로 나누어 얼마나 휘고 어디가 당기는지를 푼다.
//   fem.ts    셈의 전부 (글 끝에 실린다)
//   index.ts  장면과 그림
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import { chart, diverge, escapeHtml, fade, fit, info, mix, rect, split, under, type Box } from '../_shared/figure'
import { gridIn } from '../_shared/grid'
import { barTheory, moveOn, settle, sheet, stiffness, stress, type Mesh, type Stuff } from './fem'
import code from './fem.ts?raw'
import notesHtml from './notes.md'

export const notes = notesHtml.replace('{{code}}', () => escapeHtml(code.trim()))

const values = { scene: 0, soft: 1, mid: 1, wide: 1.3, tall: 1, slant: 0, fine: 2, nu: 0.49, cross: 0, weight: 6, follow: 0, hole: 0.12 }

export const params: readonly ParamDef[] = [
  { key: 'scene', label: '장면 (0 막대 · 1 용수철 · 2 세모 하나 · 3 늘어남 · 4 표 · 5 잘게 · 6 잠김 · 7 돌기 · 8 구멍)', min: 0, max: 8, step: 1, value: values.scene },
  { key: 'soft', label: '막대의 뻣뻣함', min: 0.4, max: 3, step: 0.1, value: values.soft },
  { key: 'mid', label: '용수철: 가운데의 뻣뻣함', min: 0.2, max: 4, step: 0.1, value: values.mid },
  { key: 'wide', label: '늘어남: 가로', min: 0.6, max: 1.6, step: 0.05, value: values.wide },
  { key: 'tall', label: '늘어남: 세로', min: 0.6, max: 1.6, step: 0.05, value: values.tall },
  { key: 'slant', label: '늘어남: 비스듬히', min: -0.6, max: 0.6, step: 0.05, value: values.slant },
  { key: 'fine', label: '두께를 나눈 칸 수', min: 1, max: 16, step: 1, value: values.fine },
  { key: 'nu', label: '잠김: 옆으로 불룩해지는 정도', min: 0.3, max: 0.499, step: 0.001, value: values.nu },
  { key: 'cross', label: '잠김: 빗금 (0 한 방향 · 1 번갈아)', min: 0, max: 1, step: 1, value: values.cross },
  { key: 'weight', label: '돌기: 무게', min: 0, max: 8, step: 1, value: values.weight },
  { key: 'follow', label: '돌기 (0 처음 방향 그대로 · 1 세모와 함께 돌며)', min: 0, max: 1, step: 1, value: values.follow },
  { key: 'hole', label: '구멍의 크기', min: 0.05, max: 0.5, step: 0.01, value: values.hole },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 막대 당기기
  spring: { scene: 1 }, // 용수철 셋
  tri: { scene: 2 }, // 세모 하나
  strain: { scene: 3 }, // 늘어남과 당김
  matrix: { scene: 4 }, // 큰 표 하나
  refine: { scene: 5 }, // 잘게 나누기
  lock: { scene: 6 }, // 잠김
  turn: { scene: 7 }, // 크게 돌 때
  hole: { scene: 8 }, // 구멍
  free: {},
}

let restart = true
export function setParam(key: string, value: number): void {
  if (!(key in values)) return
  const k = key as keyof typeof values
  if (values[k] !== value && k !== 'soft') restart = true
  values[k] = value
}

let d: Draw | null = null
let last = 0
let clock = 0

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

// ── 막대: 길이 4, 두께 1, 왼쪽 끝을 벽에 붙인다. 세로는 아래가 양수 ──
const LONG = 4
interface Bar {
  m: Mesh
  held: number[]
  nx: number
  ny: number
}
function bar(ny: number, same = false): Bar {
  const nx = ny * 4
  const held: number[] = []
  for (let j = 0; j <= ny; j++) held.push(j * 2, j * 2 + 1)
  return { m: sheet(nx, ny, (i, j) => [(i / nx) * LONG, j / ny - 0.5], same), held, nx, ny }
}
/** 끝 면을 모두 p 만큼의 힘으로 나란히 누른다. */
function pushEnd({ m, nx, ny }: Bar, p: number): Float64Array {
  const f = new Float64Array(m.rest.length)
  for (let j = 0; j <= ny; j++) f[(nx * (ny + 1) + j) * 2 + 1] = (p / ny) * (j === 0 || j === ny ? 0.5 : 1)
  return f
}
const tipOf = ({ nx, ny }: Bar, x: ArrayLike<number>) => (x[(nx * (ny + 1) + Math.floor(ny / 2)) * 2 + 1]! + x[(nx * (ny + 1) + Math.ceil(ny / 2)) * 2 + 1]!) / 2

type Place = (x: number, y: number) => [number, number]
const placeIn = (b: Box, x0: number, x1: number, y0: number, y1: number): [Place, number] => {
  const k = Math.min(b.w / (x1 - x0), b.h / (y1 - y0))
  const [ox, oy] = [b.x + (b.w - k * (x1 - x0)) / 2, b.y + (b.h - k * (y1 - y0)) / 2]
  return [(x, y) => [ox + (x - x0) * k, oy + (y - y0) * k], k]
}
function drawMesh(d: Draw, m: Mesh, x: ArrayLike<number>, P: Place, color: (t: number) => Color, edge = 0.3): void {
  m.tris.forEach((t, n) => {
    const p = t.flatMap((k) => P(x[k * 2]!, x[k * 2 + 1]!))
    d.fill(p, color(n))
    if (edge) d.polyline(p, [0.03, 0.04, 0.07, edge], 1, true)
  })
}
function wall(d: Draw, P: Place, half = 1): void {
  const [a, b] = [P(-0.22, -half), P(0, half)]
  rect(d, { x: a[0], y: a[1], w: b[0] - a[0], h: b[1] - a[1] }, [0.32, 0.35, 0.44])
}

// ── 0: 막대 당기기 ───────────────────────────────────────
let live: { b: Bar; x: Float64Array; v: Float64Array; hand: number } | null = null
function drawBeam(d: Draw, dt: number): Lines {
  if (!live) {
    const b = bar(4)
    live = { b, x: Float64Array.from(b.m.rest), v: new Float64Array(b.m.rest.length), hand: -1 }
  }
  const s = live
  const box = area(d)
  const [P, k] = placeIn(box, -0.25, 5, -1.9, 1.9)
  const stuff: Stuff = { E: values.soft, nu: 0.3 }
  const p = d.pointer
  const [origin] = [P(0, 0)]
  const [mx, my] = [(p.x - origin[0]) / k, (p.y - origin[1]) / k]
  if (!p.down) s.hand = -1
  else if (s.hand < 0) {
    let best = 1.2
    for (let q = 0; q < s.x.length / 2; q++) {
      const r = Math.hypot(s.x[q * 2]! - mx, s.x[q * 2 + 1]! - my)
      if (r < best) [best, s.hand] = [r, q]
    }
  }
  const f = new Float64Array(s.x.length)
  const end = s.b.nx * (s.b.ny + 1) + 2
  if (s.hand >= 0) {
    const [fx, fy] = [(mx - s.x[s.hand * 2]!) * 0.03, (my - s.x[s.hand * 2 + 1]!) * 0.03]
    // 세모가 뒤집힐 만큼은 당기지 못하게 묶는다. 단단한 막대일수록 더 세게 당길 수 있다
    const cap = Math.min(1, (0.006 * Math.max(0.7, Math.min(2, values.soft))) / Math.max(1e-9, Math.hypot(fx, fy)))
    f[s.hand * 2] = fx * cap
    f[s.hand * 2 + 1] = fy * cap
  } else if (clock % 6 < 3) f[end * 2 + 1] = 0.0045 * Math.min(1, 0.35 + 0.65 * values.soft) // 아무도 안 만지면 끝을 눌렀다 놓았다 한다
  const mass = (7e-5 * LONG) / (s.x.length / 2)
  const h = Math.max(1e-3, dt) / 2
  for (let n = 0; n < 2; n++) {
    moveOn(s.b.m, stuff, s.b.held, s.x, s.v, f, mass, h)
    // 공기가 붙잡는 만큼 느려진다. 이것이 없으면 놓은 뒤에 몇 초씩 휘청인다
    const slow = Math.exp(-1.8 * h)
    for (let k = 0; k < s.v.length; k++) s.v[k]! *= slow
  }
  const pull = stress(s.b.m, stuff, s.x, true)
  drawMesh(d, s.b.m, s.x, P, (t) => diverge(pull[t]![0]! / 0.09))
  wall(d, P, 1.1)
  const at = s.hand >= 0 ? s.hand : end
  const [hx, hy] = P(s.x[at * 2]!, s.x[at * 2 + 1]!)
  if (s.hand >= 0) d.line(hx, hy, p.x, p.y, COLORS.yellow, 2)
  else if (f[end * 2 + 1]) d.arrow(hx, hy - 34 * d.dpr, hx, hy - 5 * d.dpr, COLORS.yellow, 3)
  d.circle(hx, hy, 4, COLORS.yellow)
  const worst = Math.max(...pull.map((v) => Math.abs(v[0]!)))
  return ['벽에 붙은 고무 막대. 잡고 끌어 보자', `주황은 늘어난 곳, 파랑은 눌린 곳 · 세모 ${s.b.m.tris.length}개 · 가장 센 곳 ${(worst * 100).toFixed(1)}`]
}

// ── 1: 용수철 셋 ─────────────────────────────────────────
function drawSpring(d: Draw): Lines {
  const [a, b] = split(area(d, 14), 0.52, 18 * d.dpr)
  const k = [1, values.mid, 1]
  const force = 0.4 + 0.25 * Math.sin(clock * 1.2)
  // 끝을 당기면 용수철마다 같은 힘이 걸린다. 표를 풀어도 이 답이 나온다
  const u = [0, 0, 0]
  let sum = 0
  k.forEach((v, n) => (u[n] = sum += force / v))
  const X = (v: number) => a.x + 14 * d.dpr + (v / (3.6 + 0.65 * (2 + 1 / values.mid))) * (a.w - 56 * d.dpr)
  const y = a.y + a.h * 0.42
  rect(d, { x: a.x, y: y - 26 * d.dpr, w: 14 * d.dpr, h: 52 * d.dpr }, [0.32, 0.35, 0.44])
  const spots = [0, 1.2 + u[0]!, 2.4 + u[1]!, 3.6 + u[2]!]
  for (let n = 0; n < 3; n++) {
    const [x0, x1] = [X(spots[n]!), X(spots[n + 1]!)]
    const pts: number[] = []
    for (let q = 0; q <= 14; q++) pts.push(x0 + ((x1 - x0) * q) / 14, y + (q > 0 && q < 14 ? (q % 2 ? -9 : 9) * d.dpr : 0))
    d.polyline(pts, n === 1 ? COLORS.purple : COLORS.blue, 1.4 + k[n]! * 0.9)
    d.label((x0 + x1) / 2, y - 22 * d.dpr, k[n]!.toFixed(1), n === 1 ? COLORS.purple : COLORS.blue)
  }
  for (let n = 1; n < 4; n++) {
    d.circle(X(spots[n]!), y, 7, COLORS.text)
    d.label(X(spots[n]!), y + (n === 2 ? 38 : 22) * d.dpr, u[n - 1]!.toFixed(2), COLORS.green)
  }
  d.arrow(X(spots[3]!) + 9 * d.dpr, y, X(spots[3]!) + (12 + force * 26) * d.dpr, y, COLORS.yellow, 3)
  d.label(a.x + a.w / 2, y + 58 * d.dpr, '초록은 옮겨 간 거리', COLORS.dim)
  // 표
  const K = [
    [k[0]! + k[1]!, -k[1]!, 0],
    [-k[1]!, k[1]! + k[2]!, -k[2]!],
    [0, -k[2]!, k[2]!],
  ]
  const cell = Math.min(b.w / 5.9, b.h / 3.6)
  const g = { x: b.x + (b.w - cell * 5.9) / 2, y: b.y + (b.h - cell * 3) / 2 + 6 * d.dpr }
  K.forEach((row, j) => {
    row.forEach((v, i) => {
      rect(d, { x: g.x + i * cell + 1, y: g.y + j * cell + 1, w: cell - 2, h: cell - 2 }, v === 0 ? [0.1, 0.11, 0.16] : fade(v > 0 ? COLORS.red : COLORS.blue, 0.28))
      d.label(g.x + (i + 0.5) * cell, g.y + (j + 0.5) * cell, v.toFixed(1), v ? COLORS.text : COLORS.dim)
    })
    d.label(g.x + 3.6 * cell, g.y + (j + 0.5) * cell, u[j]!.toFixed(2), COLORS.green)
    d.label(g.x + 5.3 * cell, g.y + (j + 0.5) * cell, (j === 2 ? force : 0).toFixed(2), COLORS.yellow)
  })
  d.label(g.x + 4.45 * cell, g.y + 1.5 * cell, '=', COLORS.text)
  d.label(g.x + 1.5 * cell, g.y - 9 * d.dpr, '뻣뻣함', COLORS.dim)
  d.label(g.x + 3.6 * cell, g.y - 9 * d.dpr, '옮김', COLORS.green)
  d.label(g.x + 5.3 * cell, g.y - 9 * d.dpr, '힘', COLORS.yellow)
  return ['점마다 "나를 당기는 힘을 더하면 바깥의 힘"', `점이 셋이면 식도 셋 · 가운데 용수철의 뻣뻣함 ${values.mid.toFixed(1)}`]
}

// ── 2: 세모 하나 ─────────────────────────────────────────
function drawTri(d: Draw): Lines {
  const [a, b] = split(area(d, 12), 0.62, 14 * d.dpr)
  const s = fit(a, 1.25)
  const c: [number, number][] = [[s.x + s.w * 0.06, s.y + s.h * 0.9], [s.x + s.w * 0.94, s.y + s.h * 0.74], [s.x + s.w * 0.4, s.y + s.h * 0.08]]
  const v = [0.1, 0.55, 1]
  const tone = (t: number): Color => mix([0.16, 0.25, 0.5], [1, 0.78, 0.36], t)
  d.tri(...c[0]!, ...c[1]!, ...c[2]!, tone(v[0]!), tone(v[1]!), tone(v[2]!))
  // 손가락이 가리키는 곳, 없으면 천천히 도는 점
  const weights = (x: number, y: number) => {
    const [[ax, ay], [bx, by], [cx, cy]] = c as [[number, number], [number, number], [number, number]]
    const two = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay)
    const wb = ((x - ax) * (cy - ay) - (cx - ax) * (y - ay)) / two
    const wc = ((bx - ax) * (y - ay) - (x - ax) * (by - ay)) / two
    return [1 - wb - wc, wb, wc]
  }
  let w = weights(d.pointer.x, d.pointer.y)
  if (Math.min(...w) < 0) {
    const t = clock * 0.7
    const raw = [1 + 0.85 * Math.sin(t), 1 + 0.85 * Math.sin(t + 2.1), 1 + 0.85 * Math.sin(t + 4.2)]
    const sum = raw.reduce((p, q) => p + q)
    w = raw.map((q) => q / sum)
  }
  const [px, py] = [w.reduce((p, q, n) => p + q * c[n]![0], 0), w.reduce((p, q, n) => p + q * c[n]![1], 0)]
  c.forEach(([x, y], n) => {
    d.line(px, py, x, y, fade(COLORS.bg, 0.45), 1 + w[n]! * 5)
    d.circle(x, y, 6, COLORS.text)
    d.label(x + (n === 1 ? -4 : 10) * d.dpr, y + (n === 2 ? 0 : 15) * d.dpr, v[n]!.toFixed(2), COLORS.text, n === 1 ? 'r' : 'l')
  })
  d.circle(px, py, 6, COLORS.green)
  const mine = w.reduce((p, q, n) => p + q * v[n]!, 0)
  const rows: [string, number, Color][] = [['왼쪽 아래의 몫', w[0]!, COLORS.blue], ['오른쪽 아래의 몫', w[1]!, COLORS.blue], ['위의 몫', w[2]!, COLORS.blue], ['이 자리의 값', mine, COLORS.green]]
  const h = b.h / 4
  rows.forEach(([name, value, color], n) => {
    const y = b.y + n * h
    d.label(b.x, y + h * 0.28, `${name} ${value.toFixed(2)}`, color, 'l')
    rect(d, { x: b.x, y: y + h * 0.58, w: b.w, h: h * 0.2 }, [0.12, 0.13, 0.19])
    rect(d, { x: b.x, y: y + h * 0.58, w: b.w * value, h: h * 0.2 }, color)
  })
  return ['꼭짓점 셋의 값만 알고, 속은 섞어서 채운다', '꼭짓점에 가까울수록 그 몫이 크다 · 세모 안을 짚어 보자']
}

// ── 3: 늘어남과 당김 ─────────────────────────────────────
function drawStrain(d: Draw): Lines {
  const [a, b] = split(area(d, 10), 0.52, 16 * d.dpr)
  const [P] = placeIn(a, -0.95, 0.95, -0.85, 0.85)
  const rest: [number, number][] = [[-0.5, 0.45], [0.5, 0.45], [0, -0.45]]
  const move = ([x, y]: [number, number]): [number, number] => [x * values.wide + -y * values.slant, y * values.tall]
  d.polyline(rest.flatMap(([x, y]) => P(x, y)), COLORS.dim, 1.5, true)
  const now = rest.map(move)
  d.fill(now.flatMap(([x, y]) => P(x, y)), fade(COLORS.blue, 0.4))
  d.polyline(now.flatMap(([x, y]) => P(x, y)), COLORS.blue, 2.5, true)
  const strain = [values.wide - 1, values.tall - 1, values.slant]
  const D = stiffness({ E: 1, nu: 0.3 })
  const pull = [0, 1, 2].map((r) => strain.reduce((s, e, q) => s + D[r * 3 + q]! * e, 0))
  const names = ['가로', '세로', '비스듬히']
  const h = b.h / 7
  const mid = b.x + b.w * 0.68
  const bars = (y: number, title: string, v: number[], color: Color) => {
    d.label(b.x, y + h * 0.5, title, COLORS.dim, 'l')
    v.forEach((q, n) => {
      const top = y + (n + 1) * h * 0.86
      d.label(b.x, top + h * 0.5, `${names[n]} ${q.toFixed(2)}`, color, 'l')
      const len = Math.max(-1, Math.min(1, q / 0.8)) * b.w * 0.3
      rect(d, { x: Math.min(mid, mid + len), y: top + h * 0.22, w: Math.abs(len), h: h * 0.52 }, fade(color, 0.75))
    })
    d.line(mid, y + h * 0.95, mid, y + h * 3.45, COLORS.axis, 1)
  }
  bars(b.y, '늘어난 정도', strain, COLORS.blue)
  bars(b.y + h * 3.55, '당기는 힘', pull, COLORS.yellow)
  return ['세모 하나가 달라진 모양을 숫자 셋으로 적는다', '흐린 줄이 처음 모양 · 가로만 늘려도 세로로 당긴다']
}

// ── 4: 큰 표 하나 ────────────────────────────────────────
function drawMatrix(d: Draw): Lines {
  const [a, b] = split(area(d, 10), 0.46, 16 * d.dpr)
  const m = sheet(4, 3, (i, j) => [i, j])
  const n = m.rest.length / 2
  const total = m.tris.length
  const t = Math.floor(clock * 1.6) % (total + 5)
  const done = Math.min(total, t + 1)
  const now = t < total ? m.tris[t]! : []
  const [P] = placeIn(a, -0.35, 4.35, -0.35, 3.35)
  m.tris.forEach((tri, k) => {
    const p = tri.flatMap((q) => P(m.rest[q * 2]!, m.rest[q * 2 + 1]!))
    if (k < done) d.fill(p, k === t ? fade(COLORS.yellow, 0.75) : fade(COLORS.blue, 0.28))
    d.polyline(p, COLORS.axis, 1.2, true)
  })
  const far = a.w > 190 * d.dpr
  for (let q = 0; q < n; q++) {
    const [x, y] = P(m.rest[q * 2]!, m.rest[q * 2 + 1]!)
    d.circle(x, y, far ? 9 : 5, now.includes(q) ? COLORS.yellow : [0.27, 0.31, 0.42])
    if (far) d.label(x, y, String(q), now.includes(q) ? COLORS.bg : COLORS.text, 'c', 0.8)
  }
  const sum = new Uint8Array(n * n)
  m.tris.slice(0, done).forEach((tri) => tri.forEach((p) => tri.forEach((q) => sum[p * n + q]!++)))
  const g = gridIn(n, n, b.x, b.y, b.w, b.h)
  let filled = 0
  for (let q = 0; q < n * n; q++) {
    const [x, y] = g.toPx(q % n, Math.floor(q / n))
    const hot = now.includes(q % n) && now.includes(Math.floor(q / n))
    if (sum[q]) filled++
    rect(d, { x: x + 0.5, y: y + 0.5, w: g.cell - 1, h: g.cell - 1 }, hot ? COLORS.yellow : sum[q] ? mix([0.16, 0.24, 0.42], COLORS.blue, sum[q]! / 7) : [0.085, 0.095, 0.135])
  }
  return ['세모 하나가 꼭짓점 셋의 짝, 아홉 칸에 제 몫을 더한다', `점 ${n}개 · 표 ${n * n}칸 가운데 ${filled}칸이 찼다 (세모 ${done} / ${total})`]
}

// ── 5, 6: 휜 막대와 이론 ─────────────────────────────────
interface Bent {
  b: Bar
  x: Float64Array
  pull: number[][]
  theory: number
}
let bent: Bent | null = null
const PUSH = 0.0045
function bend(ny: number, stuff: Stuff, same: boolean): Bent {
  const b = bar(ny, same)
  const x = settle(b.m, stuff, b.held, pushEnd(b, PUSH))
  return { b, x, pull: stress(b.m, stuff, x), theory: barTheory(LONG, 1, PUSH, stuff) }
}
/** 이론이 말하는 가운데 줄 */
function theoryLine(d: Draw, P: Place, stuff: Stuff): void {
  const pts: number[] = []
  const e = stuff.thick ? stuff.E / (1 - stuff.nu ** 2) : stuff.E
  const G = stuff.E / (2 * (1 + stuff.nu))
  for (let q = 0; q <= 40; q++) {
    const x = (q / 40) * LONG
    pts.push(...P(x, (PUSH * x * x * (3 * LONG - x)) / (6 * e * (1 / 12)) + (PUSH * x) / ((5 / 6) * G)))
  }
  d.polyline(pts, COLORS.green, 2.5)
}
let curve: [number, number][] = []
const SIZES = [1, 2, 3, 4, 6, 8, 12, 16]
function drawRefine(d: Draw): Lines {
  const stuff: Stuff = { E: 1, nu: 0.3 }
  if (!bent) {
    bent = bend(values.fine, stuff, false)
    if (curve.length !== SIZES.length) curve = SIZES.map((n) => {
      const q = bend(n, stuff, false)
      return [n, tipOf(q.b, q.x) / q.theory]
    })
  }
  const [a, b] = split(area(d, 22), 0.6, 26 * d.dpr)
  const [P] = placeIn(a, -0.25, 4.2, -0.75, 1.9)
  drawMesh(d, bent.b.m, bent.x, P, (t) => diverge(bent!.pull[t]![0]! / 0.12), values.fine > 8 ? 0.15 : 0.35)
  wall(d, P, 0.7)
  theoryLine(d, P, stuff)
  const c = chart(d, b, [0, 17], [0, 1.1], [0.5, 1])
  d.line(c.X(0), c.Y(1), c.X(17), c.Y(1), COLORS.green, 1.5)
  c.curve(curve, COLORS.yellow)
  const ratio = tipOf(bent.b, bent.x) / bent.theory
  for (const [n, r] of curve) d.circle(c.X(n), c.Y(r), 3, COLORS.yellow)
  d.circle(c.X(values.fine), c.Y(ratio), 6, COLORS.text)
  d.label(b.x + b.w / 2, b.y + b.h + 11 * d.dpr, '두께를 나눈 칸 수', COLORS.dim)
  return [`두께를 ${values.fine}칸으로 나누면 이론의 ${(ratio * 100).toFixed(0)}%만큼 처진다`, `초록이 막대 이론 · 세모 ${bent.b.m.tris.length.toLocaleString()}개`]
}

let locks: [number, number][][] = []
const NUS = [0.3, 0.35, 0.4, 0.43, 0.45, 0.465, 0.475, 0.485, 0.49, 0.495, 0.499]
function drawLock(d: Draw): Lines {
  const stuff: Stuff = { E: 1, nu: values.nu, thick: true }
  if (!bent) {
    bent = bend(4, stuff, !values.cross)
    if (!locks.length)
      locks = [true, false].map((same) =>
        NUS.map((nu) => {
          const q = bend(4, { ...stuff, nu }, same)
          return [nu, tipOf(q.b, q.x) / q.theory]
        }),
      )
  }
  const [a, b] = split(area(d, 22), 0.6, 26 * d.dpr)
  const [P] = placeIn(a, -0.25, 4.2, -0.75, 1.9)
  drawMesh(d, bent.b.m, bent.x, P, (t) => diverge(bent!.pull[t]![0]! / 0.12), 0.45)
  wall(d, P, 0.7)
  theoryLine(d, P, stuff)
  const c = chart(d, b, [0.3, 0.5], [0, 1.1], [0.5, 1])
  d.line(b.x, c.Y(1), b.x + b.w, c.Y(1), COLORS.green, 1.5)
  c.curve(locks[0]!, values.cross ? fade(COLORS.red, 0.35) : COLORS.red)
  c.curve(locks[1]!, values.cross ? COLORS.yellow : fade(COLORS.yellow, 0.35))
  const ratio = tipOf(bent.b, bent.x) / bent.theory
  d.circle(c.X(values.nu), c.Y(ratio), 6, COLORS.text)
  d.label(b.x, b.y + b.h + 11 * d.dpr, '0.3', COLORS.dim, 'l')
  d.label(b.x + b.w, b.y + b.h + 11 * d.dpr, '0.5', COLORS.dim, 'r')
  return [`넓이가 거의 안 변하는 재료: 이론의 ${(ratio * 100).toFixed(0)}%만큼 처진다`, `불룩해지는 정도 ${values.nu.toFixed(3)} (0.5면 안 줄어든다) · 빗금 ${values.cross ? '번갈아' : '한 방향'}`]
}

// ── 7: 크게 돌 때 ────────────────────────────────────────
const wide = ({ m }: Bar, x: ArrayLike<number>) => m.tris.reduce((s, [p, q, r]) => s + ((x[q! * 2]! - x[p! * 2]!) * (x[r! * 2 + 1]! - x[p! * 2 + 1]!) - (x[r! * 2]! - x[p! * 2]!) * (x[q! * 2 + 1]! - x[p! * 2 + 1]!)) / 2, 0)
function drawTurn(d: Draw): Lines {
  const stuff: Stuff = { E: 1, nu: 0.3 }
  if (!bent) {
    const b = bar(4)
    const f = new Float64Array(b.m.rest.length)
    const w = (values.weight * 0.001 * LONG) / b.m.tris.length / 3
    for (const t of b.m.tris) for (const k of t) f[k * 2 + 1]! += w
    const x = settle(b.m, stuff, b.held, f, values.follow === 1)
    bent = { b, x, pull: stress(b.m, stuff, x, values.follow === 1), theory: 0 }
  }
  const [P] = placeIn(area(d), -0.25, 5, -0.75, values.weight > 6 ? 4.4 : 3.5)
  drawMesh(d, bent.b.m, bent.b.m.rest, P, () => fade(COLORS.dim, 0.14), 0)
  drawMesh(d, bent.b.m, bent.x, P, (t) => diverge(bent!.pull[t]![0]! / 0.12), 0.35)
  wall(d, P, 0.75)
  const share = wide(bent.b, bent.x) / LONG
  return [values.follow ? '세모와 함께 돌며 늘어난 정도를 잰다' : '처음 방향 그대로 늘어난 정도를 잰다', `무게 ${values.weight} · 넓이가 처음의 ${share.toFixed(2)}배`]
}

// ── 8: 구멍 ──────────────────────────────────────────────
let plate: { m: Mesh; x: Float64Array; pull: number[][]; line: [number, number][] } | null = null
function drawHole(d: Draw): Lines {
  const r = values.hole
  if (!plate) {
    const n = 18
    // 네 쪽이 똑같으므로 오른쪽 위 하나만 푼다. 구멍 가까이를 잘게
    const m = sheet(n, n, (i, j) => {
      const angle = (j / n) * (Math.PI / 2)
      const [c, s] = [Math.cos(angle), Math.sin(angle)]
      const far = 1 / Math.max(c, s)
      const q = r + (far - r) * (i / n) ** 2
      return [q * c, q * s]
    })
    const f = new Float64Array(m.rest.length)
    const held: number[] = []
    const edge: number[] = []
    for (let k = 0; k < m.rest.length / 2; k++) {
      if (m.rest[k * 2]! < 1e-9) held.push(k * 2)
      if (m.rest[k * 2 + 1]! < 1e-9) held.push(k * 2 + 1)
      if (m.rest[k * 2]! > 1 - 1e-9) edge.push(k)
    }
    for (let q = 0; q + 1 < edge.length; q++) {
      const half = ((m.rest[edge[q + 1]! * 2 + 1]! - m.rest[edge[q]! * 2 + 1]!) / 2) * 0.03
      f[edge[q]! * 2]! += half
      f[edge[q + 1]! * 2]! += half
    }
    const stuff = { E: 1, nu: 0.3 }
    const x = settle(m, stuff, held, f)
    const pull = stress(m, stuff, x).map((v) => v.map((q) => q / 0.03))
    // 구멍의 위쪽으로 곧게 올라가며 만나는 세모들
    const line: [number, number][] = []
    m.tris.forEach((t, k) => {
      const [cx, cy] = [0, 1].map((o) => t.reduce((s, q) => s + m.rest[q * 2 + o]!, 0) / 3) as [number, number]
      if (Math.atan2(cy, cx) > Math.PI / 2 - Math.PI / 2 / n) line.push([cy, pull[k]![0]!])
    })
    line.sort((p, q) => p[0] - q[0])
    plate = { m, x, pull, line }
  }
  const s = plate
  const [a, b] = split(area(d, 22), 0.56, 24 * d.dpr)
  const [P] = placeIn(a, -1.35, 1.35, -1.05, 1.05)
  for (const [fx, fy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const)
    drawMesh(d, s.m, s.x, (x, y) => P(x * fx, y * fy), (t) => diverge((s.pull[t]![0]! - 1) / 1.2), 0.1)
  for (const y of [-0.6, 0, 0.6])
    for (const side of [-1, 1]) {
      const [p, q] = [P(side * 1.09, y), P(side * 1.33, y)]
      d.arrow(p[0], p[1], q[0], q[1], COLORS.yellow, 2.5)
    }
  const peak = Math.max(...s.pull.map((v) => v[0]!))
  const top = Math.max(4, Math.ceil(peak))
  const c = chart(d, b, [0, 1], [0, top], [1, 3])
  d.label(b.x + 4 * d.dpr, c.Y(3) - 8 * d.dpr, '3배', COLORS.dim, 'l', 0.85)
  d.label(b.x + 4 * d.dpr, c.Y(1) - 8 * d.dpr, '1배', COLORS.dim, 'l', 0.85)
  rect(d, { x: b.x, y: b.y, w: c.X(r) - b.x, h: b.h }, [0.16, 0.18, 0.25, 0.75])
  c.curve(Array.from({ length: 60 }, (_, q) => {
    const y = r + ((1 - r) * q) / 59
    return [y, 1 + r ** 2 / (2 * y * y) + (3 * r ** 4) / (2 * y ** 4)] as const
  }), COLORS.green, 2)
  for (const [y, v] of s.line) d.circle(c.X(y), c.Y(v), 2.6, COLORS.yellow)
  d.label(b.x + b.w / 2, b.y + b.h + 11 * d.dpr, '가운데에서 위로 가며', COLORS.dim)
  return [`구멍 난 판을 양쪽에서 당긴다: 구멍 옆은 ${peak.toFixed(1)}배`, '주황은 평균보다 세게, 파랑은 약하게 · 초록은 끝없이 넓은 판의 정답']
}

export function frame(time: number): void {
  if (!d) return
  const dt = Math.max(0, Math.min(time - last, 0.05))
  clock += dt
  last = time
  if (restart) {
    bent = null
    plate = null
    live = null
    restart = false
  }
  d.begin()
  const [a, b] = [drawBeam, drawSpring, drawTri, drawStrain, drawMatrix, drawRefine, drawLock, drawTurn, drawHole][values.scene]!(d, dt)
  info(d, 0, a)
  info(d, 1, b)
  d.end()
}

export function dispose(): void {
  d?.dispose()
  d = null
  bent = null
  plate = null
  live = null
}
