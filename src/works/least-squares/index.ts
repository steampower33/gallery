// 최소제곱과 최적화: 어긋남의 제곱을 가장 작게 만드는 답을 한 번에, 또는 조금씩 찾는다.
//   fit.ts    정규방정식, QR, 후버, 가우스-뉴턴, 레벤버그-마쿼트, 겹치기 (글 끝에 실린다)
//   index.ts  장면과 그림
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import { chart, escapeHtml, fade, fit, frameBox, info, mix, rect, split, under, type Box } from '../_shared/figure'
import { align, careful, cost, descend, gauss, nearest, normal, place, robust, type Point } from './fit'
import code from './fit.ts?raw'
import notesHtml from './notes.md'

export const notes = notesHtml.replace('{{code}}', () => escapeHtml(code.trim()))

const values = { scene: 0, angle: 30, known: 0, slope: 0.1, lift: 0.9, stray: 0, robust: 0, degree: 3, ridge: 0, way: 1, posts: 0 }

export const params: readonly ParamDef[] = [
  { key: 'scene', label: '장면 (0 겹치기 · 1 직선 · 2 그릇 · 3 곡선 · 4 포물선 · 5 자리 찾기)', min: 0, max: 5, step: 1, value: values.scene },
  { key: 'angle', label: '겹치기: 처음에 돌아간 각', min: -180, max: 180, step: 5, value: values.angle },
  { key: 'known', label: '겹치기: 짝을 안다', min: 0, max: 1, step: 1, value: values.known },
  { key: 'slope', label: '그릇: 직선의 기울기', min: -1, max: 2, step: 0.02, value: values.slope },
  { key: 'lift', label: '그릇: 직선의 높이', min: -1, max: 2, step: 0.02, value: values.lift },
  { key: 'stray', label: '직선: 튀는 점', min: 0, max: 1, step: 1, value: values.stray },
  { key: 'robust', label: '직선: 튀는 점의 무게 줄이기', min: 0, max: 1, step: 1, value: values.robust },
  { key: 'degree', label: '곡선: 몇 차까지', min: 1, max: 11, step: 1, value: values.degree },
  { key: 'ridge', label: '곡선: 계수가 커지는 데 매기는 벌', min: 0, max: 1, step: 0.001, value: values.ridge },
  { key: 'way', label: '자리 찾기 (0 경사하강 · 1 가우스-뉴턴 · 2 레벤버그-마쿼트)', min: 0, max: 2, step: 1, value: values.way },
  { key: 'posts', label: '자리 찾기: 기둥 (0 넓게 · 1 거의 한 줄로)', min: 0, max: 1, step: 1, value: values.posts },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 두 조각 겹치기
  squares: { scene: 1 }, // 제곱을 더한다
  bowl: { scene: 2 }, // 그릇의 바닥
  curve: { scene: 3 }, // 곡선도 곧은 식이다
  ridge: { scene: 3, degree: 11, ridge: 0.01 }, // 벌을 매긴다
  stray: { scene: 1, stray: 1 }, // 튀는 점 하나
  newton: { scene: 4 }, // 포물선으로 어림한다
  gauss: { scene: 5 }, // 어디에 있을까
  careful: { scene: 5, posts: 1, way: 2 }, // 조심스럽게
  match: { scene: 0, known: 1, angle: 140 }, // 짝을 알면 한 번에
  free: { scene: 5, posts: 1, way: 0 },
}

let d: Draw | null = null
let last = 0
let since = 0
let start: Point | null = null
let held = -1
let dots: [number, number][] = []

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
  since = 0
  if (key === 'stray' || key === 'scene') dots = []
  if (key === 'posts' || key === 'scene') start = null
}
export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  d = createDraw(canvas, device, gpu)
  last = since = 0
  dots = []
  start = null
}

const ORANGE: Color = [1, 0.66, 0.3]
type Lines = [string, string]
const area = (d: Draw): Box => {
  const top = under(d, 2)
  return { x: 12 * d.dpr, y: top, w: d.w - 24 * d.dpr, h: d.h - top - 12 * d.dpr }
}
/** 가운데가 0에 가까운 주사위 (씨앗으로 정해진다) */
const noise = (i: number) => {
  const s = Math.sin(i * 127.1 + 11.7) * 43758.5453
  return s - Math.floor(s) - 0.5
}

// ---- 겹치기 ----

const N = 64
const outline = (i: number, n: number, off = 0): Point => {
  const a = ((i + off) / n) * 2 * Math.PI
  const r = 0.62 + 0.2 * Math.cos(a - 0.6) + 0.13 * Math.cos(2 * a + 1.1) + 0.09 * Math.sin(3 * a)
  return [r * Math.cos(a) * 1.15, r * Math.sin(a)]
}
const goal: Point[] = Array.from({ length: N }, (_, i) => outline(i, N))
function drawAlign(d: Draw): Lines {
  const b = area(d)
  rect(d, b, [0.07, 0.08, 0.115])
  const s = Math.min(b.w / 3.1, b.h / 2.5)
  const P = (p: Point): [number, number] => [b.x + b.w / 2 + p[0] * s, b.y + b.h / 2 - p[1] * s]
  const first = { angle: (values.angle * Math.PI) / 180, from: [0, 0] as Point, to: [0.42, 0.2] as Point }
  let moving = Array.from({ length: N }, (_, i) => {
    const p = outline(i, N, values.known ? 0 : 0.5)
    return place([p[0] + noise(i) * 0.03, p[1] + noise(i + 99) * 0.03], first)
  })
  const beat = values.known ? 1.6 : 0.6
  const stage = (since / beat) % (values.known ? 4 : 30)
  const round = Math.floor(stage)
  const turns = values.known ? Math.min(1, Math.max(0, round - 1)) : Math.max(0, round - 1)
  const partner = () => moving.map((p, i) => goal[values.known ? i : nearest(p, goal)]!)
  let before = moving
  let pairs = partner()
  for (let k = 0; k < turns; k++) {
    before = moving
    const m = align(moving, pairs)
    moving = moving.map((p) => place(p, m))
    pairs = partner()
  }
  // 움직이는 모습을 이어 준다
  const t = Math.min(1, (stage - round) * 1.8)
  const shown = turns && (!values.known || round === 2) ? moving.map((p, i): Point => [before[i]![0] + (p[0] - before[i]![0]) * t, before[i]![1] + (p[1] - before[i]![1]) * t]) : moving
  const near = values.known ? goal : shown.map((p) => goal[nearest(p, goal)]!)
  if (round > 0) shown.forEach((p, i) => d.line(...P(p), ...P(near[i]!), fade(COLORS.yellow, 0.5), 1.2))
  d.polyline(goal.flatMap(P), fade(COLORS.blue, 0.4), 1.5, true)
  for (const p of goal) d.circle(...P(p), 3.4, COLORS.blue)
  for (const p of shown) d.circle(...P(p), 3.4, ORANGE)
  const wrong = Math.sqrt(shown.reduce((v, p, i) => v + (p[0] - near[i]![0]) ** 2 + (p[1] - near[i]![1]) ** 2, 0) / N)
  frameBox(d, b, COLORS.grid)
  return [values.known ? '짝을 알 때: 한 번에 겹친다' : '짝을 모를 때: 가까운 점을 짝으로 친다', round === 0 ? '주황을 돌리고 옮겨서 파랑에 겹친다' : `${turns}번 겹친 뒤 짝과의 거리 ${wrong.toFixed(3)} · 노란 줄이 짝`]
}

// ---- 직선 ----

function freshDots(): void {
  dots = Array.from({ length: 9 }, (_, i): [number, number] => {
    const x = 0.15 + i * 0.21
    return [x, 0.35 + 0.42 * x + noise(i + 3) * 0.42]
  })
  if (values.stray) dots[7] = [1.62, -0.75]
}
const drag = (d: Draw, box: Box, from: (x: number, y: number) => [number, number], to: (p: readonly [number, number]) => [number, number]): void => {
  const p = d.pointer
  if (!p.down) held = -1
  else if (held < 0 && p.x > box.x && p.x < box.x + box.w && p.y > box.y && p.y < box.y + box.h) {
    let far = 34 * d.dpr
    dots.forEach((q, i) => {
      const [x, y] = to(q)
      const v = Math.hypot(x - p.x, y - p.y)
      if (v < far) [far, held] = [v, i]
    })
  }
  if (held >= 0) {
    const [x, y] = from(p.x, p.y)
    dots[held] = [Math.max(0, Math.min(2, x)), Math.max(-1, Math.min(1.9, y))]
  }
}
function drawLine(d: Draw): Lines {
  if (!dots.length) freshDots()
  const b = fit(area(d), 1.02)
  rect(d, b, [0.07, 0.08, 0.115])
  const s = b.w / 3
  const X = (v: number) => b.x + (v + 0.5) * s
  const Y = (v: number) => b.y + b.h - (v + 1) * s
  drag(d, b, (x, y) => [(x - b.x) / s - 0.5, (b.y + b.h - y) / s - 1], (p) => [X(p[0]), Y(p[1])])
  const A = dots.map((p) => [1, p[0]])
  const y = dots.map((p) => p[1])
  const plain = normal(A, y)
  const { x, weight } = values.robust ? robust(A, y, 0.12) : { x: plain, weight: dots.map(() => 1) }
  let sum = 0
  dots.forEach((p, i) => {
    const on = x[0]! + x[1]! * p[0]
    const e = p[1] - on
    sum += e * e
    // 어긋난 길이를 한 변으로 하는 정사각형
    const left = p[0] + (e > 0 ? -Math.abs(e) : 0)
    const q = { x: X(left), y: Y(Math.max(p[1], on)), w: Math.abs(e) * s, h: Math.abs(e) * s }
    rect(d, q, fade(COLORS.red, 0.24 * weight[i]!))
    frameBox(d, q, fade(COLORS.red, 0.35 + 0.4 * weight[i]!), 1.2)
  })
  if (values.robust) d.line(X(-0.4), Y(plain[0]! - 0.4 * plain[1]!), X(2.4), Y(plain[0]! + 2.4 * plain[1]!), fade(COLORS.dim, 0.8), 1.6)
  d.line(X(-0.4), Y(x[0]! - 0.4 * x[1]!), X(2.4), Y(x[0]! + 2.4 * x[1]!), COLORS.green, 3)
  dots.forEach((p, i) => d.circle(X(p[0]), Y(p[1]), i === held ? 8 : 6, mix(COLORS.dim, COLORS.yellow, weight[i]!)))
  frameBox(d, b, COLORS.grid)
  return ['점을 끌어 보자 · 빨간 넓이를 다 더한 것이 가장 작은 직선', `넓이의 합 ${sum.toFixed(3)} · 기울기 ${x[1]!.toFixed(2)}${values.robust ? ' · 흐린 점은 무게가 줄어든 점' : ''}`]
}

function drawBowl(d: Draw): Lines {
  if (!dots.length) freshDots()
  const [l, r] = split(area(d), 0.5, 12 * d.dpr)
  const a = fit(l, 1)
  const b = fit(r, 1)
  const error = (k: number, h: number) => dots.reduce((v, p) => v + (p[1] - h - k * p[0]) ** 2, 0)
  const p = d.pointer
  const [K, H] = [(v: number) => b.x + ((v + 1) / 3) * b.w, (v: number) => b.y + b.h - ((v + 1) / 3) * b.h]
  if (p.down && p.x > b.x && p.x < b.x + b.w && p.y > b.y && p.y < b.y + b.h) {
    values.slope = ((p.x - b.x) / b.w) * 3 - 1
    values.lift = ((b.y + b.h - p.y) / b.h) * 3 - 1
  }
  // 왼쪽: 고른 직선
  rect(d, a, [0.07, 0.08, 0.115])
  const s = a.w / 3
  const [X, Y] = [(v: number) => a.x + (v + 0.5) * s, (v: number) => a.y + a.h - (v + 1) * s]
  const at = (v: number) => values.lift + values.slope * v
  const pts: number[] = []
  for (let v = -0.5; v <= 2.5; v += 0.02) if (at(v) > -1 && at(v) < 2) pts.push(X(v), Y(at(v)))
  if (pts.length > 3) d.polyline(pts, COLORS.yellow, 3)
  for (const q of dots) {
    d.line(X(q[0]), Y(q[1]), X(q[0]), Math.max(a.y, Math.min(a.y + a.h, Y(at(q[0])))), COLORS.red, 2)
    d.circle(X(q[0]), Y(q[1]), 5, COLORS.text)
  }
  frameBox(d, a, COLORS.grid)
  // 오른쪽: 기울기와 높이마다의 어긋남
  const n = 48
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const v = error(((i + 0.5) / n) * 3 - 1, ((j + 0.5) / n) * 3 - 1)
      const band = Math.floor(Math.sqrt(v) * 4) % 2 ? 0.86 : 1
      const c = mix([0.2, 0.62, 0.5], [0.13, 0.1, 0.24], Math.min(1, Math.sqrt(v) / 3.6))
      rect(d, { x: b.x + (i * b.w) / n, y: b.y + b.h - ((j + 1) * b.h) / n, w: b.w / n + 0.6, h: b.h / n + 0.6 }, [c[0] * band, c[1] * band, c[2] * band])
    }
  const best = normal(dots.map((q) => [1, q[0]]), dots.map((q) => q[1]))
  d.ring(K(best[1]!), H(best[0]!), 8, COLORS.text, 2)
  d.circle(K(values.slope), H(values.lift), 6.5, COLORS.yellow)
  d.label(b.x + b.w - 6 * d.dpr, b.y + b.h - 11 * d.dpr, '기울기 →', COLORS.text, 'r')
  d.label(b.x + 6 * d.dpr, b.y + 12 * d.dpr, '높이 ↑', COLORS.text, 'l')
  frameBox(d, b, COLORS.grid)
  return ['오른쪽 한 점이 직선 하나다 · 눌러서 골라 보자', `넓이의 합 ${error(values.slope, values.lift).toFixed(3)} · 바닥은 ${error(best[1]!, best[0]!).toFixed(3)}`]
}

// ---- 곡선 ----

const truth = (x: number) => 0.7 * Math.sin(2.6 * x + 0.4) + 0.2 * x
const curveDots = Array.from({ length: 12 }, (_, i): Point => {
  const x = -1 + (2 * i) / 11
  return [x, truth(x) + noise(i + 20) * 0.5]
})
const powers = (x: number, n: number) => Array.from({ length: n + 1 }, (_, k) => x ** k)
function drawCurve(d: Draw): Lines {
  const b = area(d)
  const c = chart(d, b, [-1.12, 1.12], [-1.6, 1.6], [0])
  const x = normal(curveDots.map((p) => powers(p[0], values.degree)), curveDots.map((p) => p[1]), values.ridge || 1e-12)
  const at = (v: number) => powers(v, values.degree).reduce((s, w, k) => s + w * x[k]!, 0)
  const line = (f: (v: number) => number) => Array.from({ length: 300 }, (_, i): [number, number] => [-1.1 + (2.2 * i) / 299, Math.max(-9, Math.min(9, f(-1.1 + (2.2 * i) / 299)))])
  c.curve(line(truth), fade(COLORS.text, 0.45), 1.8)
  c.curve(line(at), COLORS.green, 3)
  for (const p of curveDots) {
    d.line(c.X(p[0]), c.Y(p[1]), c.X(p[0]), c.Y(Math.max(-1.6, Math.min(1.6, at(p[0])))), COLORS.red, 1.8)
    d.circle(c.X(p[0]), c.Y(p[1]), 5.5, COLORS.yellow)
  }
  const inside = Math.sqrt(curveDots.reduce((s, p) => s + (at(p[0]) - p[1]) ** 2, 0) / 12)
  let real = 0
  for (let i = 0; i < 200; i++) real += (at(-1 + i / 99.5) - truth(-1 + i / 99.5)) ** 2 / 200
  return [`${values.degree}차 곡선 · 벌 ${values.ridge.toFixed(3)} · 흐린 줄이 진짜`, `점과의 거리 ${inside.toFixed(3)} · 진짜와의 거리 ${Math.sqrt(real).toFixed(3)} · 가장 큰 계수 ${Math.max(...x.map(Math.abs)).toFixed(1)}`]
}

function drawNewton(d: Draw): Lines {
  const b = area(d)
  const f = (x: number) => 0.12 * x ** 4 - 0.55 * x * x + 0.22 * x + 1.1
  const [f1, f2] = [(x: number) => 0.48 * x ** 3 - 1.1 * x + 0.22, (x: number) => 1.44 * x * x - 1.1]
  const c = chart(d, b, [-2.6, 2.6], [-0.4, 3], [])
  c.curve(Array.from({ length: 200 }, (_, i): [number, number] => [-2.6 + (5.2 * i) / 199, f(-2.6 + (5.2 * i) / 199)]), COLORS.text, 2.6)
  const p = d.pointer
  if (p.down && p.y > b.y) {
    start = [((p.x - b.x) / b.w) * 5.2 - 2.6, 0]
    since = 0
  }
  let x = start ? start[0] : 2.35
  const from = x
  const stage = Math.min(6.99, (since * 0.6) % 9)
  const round = Math.floor(stage)
  for (let i = 0; i < round; i++) {
    d.circle(c.X(x), c.Y(f(x)), 4, fade(COLORS.yellow, 0.45))
    x = Math.max(-9, Math.min(9, x - f1(x) / f2(x)))
  }
  const next = x - f1(x) / f2(x)
  // 그림 밖으로 나간 데는 긋지 않는다. 포물선은 안에 있는 점들이 언제나 한 줄로 이어진다
  const bowl = Array.from({ length: 400 }, (_, i): [number, number] => {
    const t = -2.6 + (5.2 * i) / 399
    return [t, f(x) + f1(x) * (t - x) + (f2(x) / 2) * (t - x) ** 2]
  })
  for (const side of [bowl.filter((q) => q[0] <= next), bowl.filter((q) => q[0] > next)]) c.curve(side.filter((q) => q[1] > -0.4 && q[1] < 3), COLORS.blue, 2.2)
  const low = f(x) + f1(x) * (next - x) + (f2(x) / 2) * (next - x) ** 2
  const t = Math.min(1, (stage - round) * 1.6)
  if (Math.abs(next) < 2.6) {
    d.line(c.X(next), c.Y(low), c.X(next), c.Y(f(next)), fade(COLORS.blue, 0.7), 1.6)
    d.circle(c.X(next), c.Y(low), 5, COLORS.blue)
  }
  d.circle(c.X(x + (next - x) * t), c.Y(f(x + (next - x) * t)), 7, COLORS.yellow)
  return ['뉴턴 방법: 파란 포물선의 꼭짓점으로 간다', `${round}걸음 · x = ${x.toFixed(5)} · 기울기 ${f1(x).toFixed(5)}${f2(from) < 0 ? ' · 볼록한 곳에서 시작했다' : ''}`]
}

// ---- 자리 찾기 ----

const POSTS: Point[][] = [
  [[-1.2, -0.7], [1.3, -0.4], [0.1, 1.1]],
  [[-1.3, -0.6], [0, -0.5], [1.3, -0.62]],
]
const TRUE: Point[] = [[0.35, 0.1], [0.3, 0.55]]
const FIRST: Point[] = [[-1.6, 1.2], [0.4, -0.52]]
function drawRanges(d: Draw): Lines {
  const b = area(d)
  const posts = POSTS[values.posts]!
  const real = TRUE[values.posts]!
  const heard = posts.map((p) => Math.hypot(p[0] - real[0], p[1] - real[1]))
  const s = Math.min(b.w / 4.6, b.h / 4)
  const [cx, cy] = [b.x + b.w / 2, b.y + b.h / 2]
  const X = (v: number) => cx + v * s
  const Y = (v: number) => cy - v * s
  const n = d.compact ? 44 : 64
  const m = Math.max(12, Math.round((n * b.h) / b.w))
  for (let j = 0; j < m; j++)
    for (let i = 0; i < n; i++) {
      const [px, py] = [b.x + ((i + 0.5) * b.w) / n, b.y + ((j + 0.5) * b.h) / m]
      const v = Math.sqrt(cost([(px - cx) / s, (cy - py) / s], posts, heard))
      const c = mix([0.17, 0.5, 0.42], [0.1, 0.09, 0.19], Math.min(1, v / 1.7))
      const band = Math.floor(v * 9) % 2 ? 0.86 : 1
      rect(d, { x: b.x + (i * b.w) / n, y: b.y + (j * b.h) / m, w: b.w / n + 0.6, h: b.h / m + 0.6 }, [c[0] * band, c[1] * band, c[2] * band])
    }
  const p = d.pointer
  if (p.down && p.x > b.x && p.x < b.x + b.w && p.y > b.y && p.y < b.y + b.h) {
    start = [(p.x - cx) / s, (cy - p.y) / s]
    since = 0
  }
  const inside = (q: Point): [number, number] => [Math.max(b.x, Math.min(b.x + b.w, X(q[0]))), Math.max(b.y, Math.min(b.y + b.h, Y(q[1])))]
  // 들은 거리를 반지름으로 하는 원
  posts.forEach((q, i) => {
    const ring = Array.from({ length: 80 }, (_, k): Point => [q[0] + heard[i]! * Math.cos((k / 80) * 2 * Math.PI), q[1] + heard[i]! * Math.sin((k / 80) * 2 * Math.PI)])
    let run: number[] = []
    for (const v of [...ring, ring[0]!]) {
      const [x, y] = [X(v[0]), Y(v[1])]
      if (x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h) run.push(x, y)
      else {
        if (run.length > 3) d.polyline(run, fade(COLORS.text, 0.4), 1.4)
        run = []
      }
    }
    if (run.length > 3) d.polyline(run, fade(COLORS.text, 0.4), 1.4)
    d.circle(X(q[0]), Y(q[1]), 6, COLORS.blue)
  })
  const most = values.way === 0 ? 60 : 12
  const count = Math.min(most, Math.floor(((since * (values.way ? 1.6 : 9)) % (most * 1.5)) + 0.4))
  let at = start ?? FIRST[values.posts]!
  let damp = 1
  let back = 0
  const path = [...inside(at)]
  for (let i = 0; i < count; i++) {
    if (values.way === 0) at = descend(at, posts, heard, 0.3)
    else if (values.way === 1) at = gauss(at, posts, heard)
    else {
      const q = careful(at, posts, heard, damp)
      if (q.at === at) back++
      ;[at, damp] = [q.at, q.damp]
    }
    path.push(...inside(at))
  }
  const tone = [ORANGE, COLORS.yellow, COLORS.green][values.way]!
  d.polyline(path, tone, 2.6)
  for (let i = 0; i < path.length; i += 2) d.circle(path[i]!, path[i + 1]!, 4, tone)
  d.ring(X(real[0]), Y(real[1]), 9, COLORS.text, 2.2)
  frameBox(d, b, COLORS.grid)
  const v = cost(at, posts, heard)
  return [`${['경사하강', '가우스-뉴턴', '레벤버그-마쿼트'][values.way]} · 눌러서 시작점을 바꿔 보자`, `${count}걸음 · 어긋남 ${v < 1e-4 ? v.toExponential(0) : v.toFixed(4)}${values.way === 2 && back ? ` · ${back}번 되돌아왔다` : ''}`]
}

export function frame(time: number): void {
  if (!d) return
  const dt = Math.max(0, Math.min(time - last, 0.05))
  last = time
  since += dt
  d.begin()
  const [title, second] = [drawAlign, drawLine, drawBowl, drawCurve, drawNewton, drawRanges][values.scene]!(d)
  info(d, 0, title)
  info(d, 1, second)
  d.end()
}

export function dispose(): void {
  d?.dispose()
  d = null
}
