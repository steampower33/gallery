// 합성곱과 에지 검출: 커널을 밀어 사진을 고치고, 밝기가 확 변하는 곳을 한 줄로 찾아낸다.
//   filter.ts             합성곱, 소벨, 능선만 남기기, 두 문턱 (글 끝에 실린다)
//   ../_shared/picture.ts 연습용 사진
//   index.ts              장면과 그림
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import { chart, diverge, escapeHtml, fade, fit, frameBox, gray, info, pixels, rect, split, under, type Box } from '../_shared/figure'
import { eye, grain, photograph } from '../_shared/picture'
import { bell, convolve, link, ridge, slopes, twice, type Kernel, type Picture, type Slopes } from './filter'
import code from './filter.ts?raw'
import notesHtml from './notes.md'

export const notes = notesHtml.replace('{{code}}', () => escapeHtml(code.trim()))

const values = { scene: 0, kernel: 1, sigma: 1.4, noise: 0.02, low: 0.015, high: 0.045, stage: 4 }

export const params: readonly ParamDef[] = [
  { key: 'scene', label: '장면 (0 사진과 에지 · 1 커널 밀기 · 2 커널 고르기 · 3 둘로 나누기 · 4 한 줄의 밝기 · 5 화살표)', min: 0, max: 5, step: 1, value: values.scene },
  { key: 'stage', label: '에지: 어디까지 (0 뭉개기 · 1 기울기 · 2 능선 · 3 문턱 · 4 결과)', min: 0, max: 4, step: 1, value: values.stage },
  { key: 'kernel', label: '커널 (0 그대로 · 1 평균 · 2 종 · 3 또렷하게 · 4 소벨 가로 · 5 소벨 세로 · 6 라플라스)', min: 0, max: 6, step: 1, value: values.kernel },
  { key: 'sigma', label: '뭉개는 정도 σ', min: 0.4, max: 4, step: 0.1, value: values.sigma },
  { key: 'noise', label: '사진의 지지직거림', min: 0, max: 0.12, step: 0.01, value: values.noise },
  { key: 'low', label: '낮은 문턱', min: 0.005, max: 0.12, step: 0.005, value: values.low },
  { key: 'high', label: '높은 문턱', min: 0.01, max: 0.2, step: 0.005, value: values.high },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 사진과 에지
  slide: { scene: 1 }, // 커널을 민다
  kernels: { scene: 2 }, // 숫자만 바꾸면
  twice: { scene: 3, sigma: 2 }, // 둘로 나눈다
  slope: { scene: 4, noise: 0, sigma: 0.4 }, // 밝기의 비탈
  noise: { scene: 4, noise: 0.05, sigma: 0.4 }, // 지지직거리면
  arrows: { scene: 5 }, // 어느 쪽으로 변하나
  thin: { stage: 2 }, // 능선만 남긴다
  link: { stage: 3 }, // 두 문턱
  free: { stage: 4, noise: 0.05 },
}

let d: Draw | null = null
let last = 0
let clock = 0

const W = 200
const H = 150
interface Work { photo: Picture; soft: Picture; slope: Slopes; thin: Picture; kinds: Uint8Array; shown: Map<string, Uint8ClampedArray<ArrayBuffer>> }
let clean: Float32Array | null = null
let work: Work | null = null

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
  if (key === 'noise' || key === 'sigma' || key === 'low' || key === 'high') work = null
}
export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  d = createDraw(canvas, device, gpu)
  last = 0
}
function made(): Work {
  if (work) return work
  clean ??= photograph(W, H, 176, eye([0, 1.3, -0.25], 0, 0.16), 0.2).gray
  const photo = { w: W, h: H, v: values.noise ? grain(clean, values.noise) : clean }
  const soft = twice(photo, bell(values.sigma))
  const slope = slopes(soft)
  const thin = ridge(slope)
  return (work = { photo, soft, slope, thin, kinds: link(thin, values.low, Math.max(values.low, values.high)), shown: new Map() })
}
/** 한 번 칠한 그림은 값이 바뀔 때까지 다시 쓴다 */
function view(key: string, make: (w: Work) => Uint8ClampedArray<ArrayBuffer>): Uint8ClampedArray<ArrayBuffer> {
  const w = made()
  let p = w.shown.get(key)
  if (!p) w.shown.set(key, (p = make(w)))
  return p
}

const ORANGE: Color = [1, 0.66, 0.3]
type Lines = [string, string]
const area = (d: Draw): Box => {
  const top = under(d, 2)
  return { x: 12 * d.dpr, y: top, w: d.w - 24 * d.dpr, h: d.h - top - 12 * d.dpr }
}
const tint = (c: Color, v: number): Color => [c[0] * v, c[1] * v, c[2] * v]

const KIND: Color[] = [[0.05, 0.06, 0.09], [0.45, 0.2, 0.2], COLORS.yellow, COLORS.text]
function drawEdges(d: Draw): Lines {
  const [l, r] = split(area(d), 0.5, 10 * d.dpr)
  const [a, b] = [fit(l, W / H), fit(r, W / H)]
  const s = values.stage
  d.image('photo', view('photo', (w) => pixels(w.photo.v)), W, H, a)
  const names = ['뭉갠 사진', '밝기가 변하는 빠르기', '능선만 남긴 것', '두 문턱으로 가른 것', '찾아낸 에지']
  d.image('out', view(`stage${s}`, (w) =>
    s === 0 ? pixels(w.soft.v)
    : s === 1 ? pixels(w.slope.size.v, (v) => gray(v * 6))
    : s === 2 ? pixels(w.thin.v, (v) => gray(v * 6))
    : s === 3 ? pixels(w.kinds, (v) => KIND[v]!)
    : pixels(w.kinds, (v) => (v > 1 ? COLORS.text : KIND[0]!))), W, H, b)
  frameBox(d, a, COLORS.grid)
  frameBox(d, b, COLORS.grid)
  const count = made().kinds.reduce((n, v) => n + (v > 1 ? 1 : 0), 0)
  return [`${names[s]} · σ = ${values.sigma.toFixed(1)}`, s === 3 ? '흰색: 높은 문턱을 넘음 · 노랑: 이어져서 살아남음 · 어두운 빨강: 버려짐' : `${(W * H).toLocaleString()}픽셀 가운데 에지는 ${count.toLocaleString()}픽셀`]
}

const box3 = (k: number[], s = 1): Kernel => ({ size: 3, k: k.map((v) => v / s) })
const KERNELS: { name: string; k: Kernel; text: string }[] = [
  { name: '그대로', k: box3([0, 0, 0, 0, 1, 0, 0, 0, 0]), text: '가운데만 1이면 아무 일도 없다' },
  { name: '평균', k: box3([1, 1, 1, 1, 1, 1, 1, 1, 1], 9), text: '아홉 픽셀을 똑같이 섞으면 흐려진다' },
  { name: '종', k: box3([1, 2, 1, 2, 4, 2, 1, 2, 1], 16), text: '가까운 픽셀을 더 많이 섞는다' },
  { name: '또렷하게', k: box3([0, -1, 0, -1, 5, -1, 0, -1, 0]), text: '이웃과의 차이를 더해 부풀린다' },
  { name: '소벨 가로', k: box3([-1, 0, 1, -2, 0, 2, -1, 0, 1]), text: '오른쪽에서 왼쪽을 뺀다: 서 있는 에지가 나온다' },
  { name: '소벨 세로', k: box3([-1, -2, -1, 0, 0, 0, 1, 2, 1]), text: '아래에서 위를 뺀다: 누운 에지가 나온다' },
  { name: '라플라스', k: box3([0, 1, 0, 1, -4, 1, 0, 1, 0]), text: '이웃 평균과의 차이: 굽은 곳이 나온다' },
]
const number = (v: number) => (Math.abs(v - Math.round(v)) < 1e-6 ? `${Math.round(v)}` : v.toFixed(2).replace(/^(-?)0/, '$1'))
function grid(d: Draw, b: Box, n: number, m: number, at: (i: number, j: number) => { c: Color; text?: string; ink?: Color }): void {
  const [w, h] = [b.w / n, b.h / m]
  for (let j = 0; j < m; j++)
    for (let i = 0; i < n; i++) {
      const v = at(i, j)
      rect(d, { x: b.x + i * w, y: b.y + j * h, w: w * 0.95, h: h * 0.95 }, v.c)
      if (v.text) d.label(b.x + (i + 0.475) * w, b.y + (j + 0.475) * h, v.text, v.ink ?? COLORS.text)
    }
}

// 숫자로 보는 작은 사진: 왼쪽은 어둡고 오른쪽은 밝다. 아래쪽에 비스듬한 모서리가 있다
const S = 8
const SMALL: Picture = { w: S, h: S, v: Float32Array.from({ length: S * S }, (_, k) => ((k % S) + Math.max(0, Math.floor(k / S) - 3) > 3 ? 9 : 1)) }
function drawSlide(d: Draw): Lines {
  const b = area(d)
  const [l, r] = split(b, 0.5, 26 * d.dpr)
  const [a, o] = [fit(l, 1), fit(r, 1)]
  const kn = KERNELS[values.kernel]!
  const out = convolve(SMALL, kn.k)
  const p = d.pointer
  let at = Math.floor(clock * 2.5) % (S * S)
  for (const q of [a, o]) if (p.down && p.x > q.x && p.x < q.x + q.w && p.y > q.y && p.y < q.y + q.h) at = Math.floor(((p.y - q.y) / q.h) * S) * S + Math.floor(((p.x - q.x) / q.w) * S)
  const [cx, cy] = [at % S, Math.floor(at / S)]
  const signed = kn.k.k.reduce((x, v) => x + v, 0) < 0.5
  const roomy = a.w > 330 * d.dpr
  grid(d, a, S, S, (i, j) => {
    const v = SMALL.v[j * S + i]!
    const [u, w] = [i - cx + 1, j - cy + 1]
    const on = u >= 0 && u < 3 && w >= 0 && w < 3
    const c = gray(0.12 + v / 14)
    const ink: Color = v > 5 ? [0.05, 0.06, 0.1] : COLORS.text
    return { c: on ? [c[0] * 0.7 + 0.3, c[1] * 0.7 + 0.22, c[2] * 0.7] : c, text: on && roomy ? `${v}×${number(kn.k.k[w * 3 + u]!)}` : `${v}`, ink }
  })
  grid(d, o, S, S, (i, j) => {
    const v = out.v[j * S + i]!
    const done = p.down || j * S + i <= at
    if (!done) return { c: [0.1, 0.11, 0.15] }
    const here = i === cx && j === cy
    return { c: here ? COLORS.yellow : signed ? diverge(v / 34) : gray(0.12 + v / 14), text: number(v), ink: here || (!signed && v > 5) ? [0.05, 0.06, 0.1] : COLORS.text }
  })
  return [`커널: ${kn.name} · 겹친 아홉 쌍을 곱해서 더한다`, `노란 칸의 값 ${number(out.v[at]!)} · 눌러서 자리를 옮긴다`]
}

function drawKernels(d: Draw): Lines {
  const b = area(d)
  const kn = KERNELS[values.kernel]!
  const [l, r] = split(b, b.w > b.h * 1.15 ? 0.3 : 0.32, 14 * d.dpr)
  const k = fit(l, 1)
  const most = Math.max(...kn.k.k.map(Math.abs))
  grid(d, k, 3, 3, (i, j) => {
    const v = kn.k.k[j * 3 + i]!
    return { c: diverge((v / most) * 0.8), text: number(v) }
  })
  const o = fit(r, W / H)
  const signed = kn.k.k.reduce((x, v) => x + v, 0) < 0.5
  d.image('kernel', view(`kernel${values.kernel}`, (w) => pixels(convolve(w.photo, kn.k).v, signed ? (v) => diverge(v * 2.2) : gray)), W, H, o)
  frameBox(d, o, COLORS.grid)
  return [`${kn.name}`, kn.text + (signed ? ' · 빨강은 +, 파랑은 −' : '')]
}

function drawTwice(d: Draw): Lines {
  const line = bell(values.sigma)
  const n = line.length
  const b = area(d)
  const [l, r] = split(b, 0.46, 14 * d.dpr)
  const q = fit(l, 1)
  const u = q.w / (n + 1.6)
  const top = Math.max(...line)
  const warm = (v: number): Color => tint(ORANGE, 0.12 + 0.88 * v)
  // 왼쪽과 위의 한 줄짜리 둘을 곱하면 네모가 된다
  for (let i = 0; i < n; i++) {
    rect(d, { x: q.x + (i + 1.5) * u, y: q.y, w: u * 0.93, h: u * 0.93 }, warm(line[i]! / top))
    rect(d, { x: q.x, y: q.y + (i + 1.5) * u, w: u * 0.93, h: u * 0.93 }, warm(line[i]! / top))
    for (let j = 0; j < n; j++) rect(d, { x: q.x + (i + 1.5) * u, y: q.y + (j + 1.5) * u, w: u * 0.93, h: u * 0.93 }, warm((line[i]! * line[j]!) / top / top))
  }
  const c = chart(d, { x: r.x, y: r.y + 4 * d.dpr, w: r.w, h: r.h - 20 * d.dpr }, [1, 25], [0, 640], [200, 400, 600])
  const odd = Array.from({ length: 13 }, (_, i) => i * 2 + 1)
  c.curve(odd.map((k) => [k, k * k]), COLORS.red, 3)
  c.curve(odd.map((k) => [k, k * 2]), COLORS.green, 3)
  d.circle(c.X(Math.min(25, n)), c.Y(Math.min(625, n * n)), 6, COLORS.red)
  d.circle(c.X(Math.min(25, n)), c.Y(n * 2), 6, COLORS.green)
  d.label(c.X(17), c.Y(17 * 17) - 16 * d.dpr, '네모로 한 번', COLORS.red, 'r')
  d.label(c.X(15), c.Y(30) - 15 * d.dpr, '한 줄로 두 번', COLORS.green)
  for (const v of [200, 400, 600]) d.label(r.x + 4 * d.dpr, c.Y(v) - 7 * d.dpr, `${v}번`, COLORS.dim, 'l')
  d.label(r.x + r.w / 2, r.y + r.h - 5 * d.dpr, '커널 한 변의 픽셀 수', COLORS.dim)
  return [`σ = ${values.sigma.toFixed(1)} · 커널 ${n}×${n}`, `픽셀마다 곱셈 ${n * n}번 → ${n * 2}번 · 결과는 똑같다`]
}

function drawSlope(d: Draw): Lines {
  const w = made()
  const [l, r] = split(area(d), 0.42, 12 * d.dpr)
  const a = fit(l, W / H)
  d.image('photo', view('soft', (q) => pixels(q.soft.v)), W, H, a)
  const p = d.pointer
  const inside = p.down && p.x > a.x && p.x < a.x + a.w && p.y > a.y && p.y < a.y + a.h
  const y = inside ? Math.floor(((p.y - a.y) / a.h) * H) : 98
  const Y = a.y + ((y + 0.5) / H) * a.h
  d.line(a.x, Y, a.x + a.w, Y, COLORS.yellow, 2)
  frameBox(d, a, COLORS.grid)
  const row = (v: ArrayLike<number>) => Array.from({ length: W }, (_, x): [number, number] => [x, v[y * W + x]!])
  const third = { h: (r.h - 16 * d.dpr) / 3 }
  const box = (i: number): Box => ({ x: r.x, y: r.y + i * (third.h + 8 * d.dpr), w: r.w, h: third.h })
  const flat = Array.from({ length: W }, (_, x) => w.soft.v[y * W + x]!)
  const at = (x: number) => flat[Math.max(0, Math.min(W - 1, x))]!
  const one = flat.map((_, x): [number, number] => [x, (at(x + 1) - at(x - 1)) / 2])
  const two = flat.map((_, x): [number, number] => [x, at(x + 1) + at(x - 1) - 2 * at(x)])
  const c0 = chart(d, box(0), [0, W - 1], [0, 1.05], [])
  c0.curve(row(w.soft.v), COLORS.yellow, 2.2)
  const c1 = chart(d, box(1), [0, W - 1], [-0.32, 0.32], [0])
  c1.curve(one, COLORS.green, 2.2)
  const c2 = chart(d, box(2), [0, W - 1], [-0.42, 0.42], [0])
  c2.curve(two, COLORS.blue, 2.2)
  ;['노란 줄의 밝기', '얼마나 빨리 변하나 (한 번 뺀 것)', '얼마나 굽었나 (두 번 뺀 것)'].forEach((t, i) => d.label(r.x + 6 * d.dpr, box(i).y + 11 * d.dpr, t, COLORS.text, 'l'))
  return ['왼쪽 사진을 눌러 줄을 옮겨 보자', `지지직거림 ${values.noise.toFixed(2)} · σ = ${values.sigma.toFixed(1)}`]
}

let look = { x: 84, y: 82 }
function drawArrows(d: Draw): Lines {
  const w = made()
  const [l, r] = split(area(d), 0.42, 12 * d.dpr)
  const a = fit(l, W / H)
  const n = 22
  const p = d.pointer
  if (p.down && p.x > a.x && p.x < a.x + a.w && p.y > a.y && p.y < a.y + a.h) look = { x: Math.floor(((p.x - a.x) / a.w) * W), y: Math.floor(((p.y - a.y) / a.h) * H) }
  const [x0, y0] = [Math.max(0, Math.min(W - n, look.x - n / 2)), Math.max(0, Math.min(H - n, look.y - n / 2))]
  d.image('photo', view('soft', (q) => pixels(q.soft.v)), W, H, a)
  const u = a.w / W
  frameBox(d, { x: a.x + x0 * u, y: a.y + y0 * u, w: n * u, h: n * u }, COLORS.yellow, 2)
  frameBox(d, a, COLORS.grid)
  const b = fit(r, 1)
  const s = b.w / n
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = (y0 + j) * W + x0 + i
      rect(d, { x: b.x + i * s, y: b.y + j * s, w: s + 0.6, h: s + 0.6 }, gray(w.soft.v[k]! * 0.75))
    }
  let most = 0
  for (let k = 0; k < n * n; k++) most = Math.max(most, w.slope.size.v[(y0 + Math.floor(k / n)) * W + x0 + (k % n)]!)
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = (y0 + j) * W + x0 + i
      const m = w.slope.size.v[k]!
      if (m < most * 0.12) continue
      const q = (m / most) * s * 1.7
      const [ux, uy] = [w.slope.gx.v[k]! / m, w.slope.gy.v[k]! / m]
      const [cx, cy] = [b.x + (i + 0.5) * s, b.y + (j + 0.5) * s]
      const on = w.thin.v[k]! > 0
      d.arrow(cx - (ux * q) / 2, cy - (uy * q) / 2, cx + (ux * q) / 2, cy + (uy * q) / 2, on ? COLORS.yellow : fade(ORANGE, 0.55), on ? 2 : 1.3)
    }
  frameBox(d, b, COLORS.grid)
  return ['화살표는 가장 빨리 밝아지는 쪽 · 노란 것이 능선', `왼쪽을 눌러 옮긴다 · 이 안에서 가장 가파른 곳은 한 픽셀에 ${(most * 100).toFixed(0)}%씩 변한다`]
}

export function frame(time: number): void {
  if (!d) return
  const dt = Math.max(0, Math.min(time - last, 0.05))
  last = time
  clock += dt
  d.begin()
  const [title, second] = [drawEdges, drawSlide, drawKernels, drawTwice, drawSlope, drawArrows][values.scene]!(d)
  info(d, 0, title)
  info(d, 1, second)
  d.end()
}

export function dispose(): void {
  d?.dispose()
  d = null
}
