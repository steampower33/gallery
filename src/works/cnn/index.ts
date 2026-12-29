// CNN: 작은 커널을 사진 어디서나 똑같이 써서, 적은 숫자로 그림을 알아보는 신경망.
//   cnn.ts      합성곱, 줄이기, 되짚어 오기 (글 끝에 실린다)
//   digits.ts   배울 손글씨 숫자를 만들어 내는 붓질
//   model.ts    두 신경망의 모양 · trained.ts 미리 배워 둔 숫자
//   index.ts    장면과 그림
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import { chart, diverge, escapeHtml, fade, fit, frameBox, gray, info, mix, pixels, rect, split, under, type Box } from '../_shared/figure'
import { Walker } from '../gradient-descent/net'
import { run, study, type Stage } from './cnn'
import code from './cnn.ts?raw'
import { N, tidy, write, type Stroke } from './digits'
import { convNet, countKnobs, fullNet, unpack } from './model'
import notesHtml from './notes.md'
import { CONV, FULL, SHIFT } from './trained'

export const notes = notesHtml.replace('{{code}}', () => escapeHtml(code.trim()))

const values = { scene: 0, digit: 5, again: 0, kernel: 2, side: 20, move: 0, stack: 2, odd: 0 }

export const params: readonly ParamDef[] = [
  { key: 'scene', label: '장면 (0 알아보기 · 1 숫자의 수 · 2 배운 커널 · 3 반으로 줄이기 · 4 보이는 넓이 · 5 옮기기 · 6 배우기)', min: 0, max: 6, step: 1, value: values.scene },
  { key: 'digit', label: '보여 줄 숫자 (글씨)', min: 0, max: 9, step: 1, value: values.digit },
  { key: 'again', label: '다르게 쓰기 (바꿀 때마다)', min: 0, max: 20, step: 1, value: values.again },
  { key: 'odd', label: '숫자가 아닌 그림 (0 아님 · 1 지지직 · 2 세모)', min: 0, max: 2, step: 1, value: values.odd },
  { key: 'kernel', label: '들여다볼 커널', min: 0, max: 7, step: 1, value: values.kernel },
  { key: 'side', label: '숫자의 수: 사진 한 변 (픽셀)', min: 10, max: 224, step: 2, value: values.side },
  { key: 'stack', label: '보이는 넓이: 쌓은 층', min: 1, max: 4, step: 1, value: values.stack },
  { key: 'move', label: '옮기기: 옆으로 옮긴 픽셀', min: 0, max: 5, step: 1, value: values.move },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 손으로 써 보기
  share: { scene: 1 }, // 같은 커널을 어디서나
  kernels: { scene: 2 }, // 배운 커널
  pool: { scene: 3 }, // 반으로 줄이기
  field: { scene: 4 }, // 보이는 넓이
  learn: { scene: 6 }, // 눈앞에서 배우기
  move: { scene: 5, move: 2, digit: 9, again: 5 }, // 옮기면
  odd: { odd: 1, again: 11 }, // 숫자가 아닌 것
  free: { digit: 8 },
}

let d: Draw | null = null
let last = 0
let clock = 0
let strokes: Stroke[] = []
let held = false

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
  if (key === 'digit' || key === 'again' || key === 'odd') strokes = []
  if (key === 'scene') lesson = null
}
export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  d = createDraw(canvas, device, gpu)
  last = 0
}

const ORANGE: Color = [1, 0.66, 0.3]
type Lines = [string, string]
const area = (d: Draw): Box => {
  const top = under(d, 2)
  return { x: 12 * d.dpr, y: top, w: d.w - 24 * d.dpr, h: d.h - top - 12 * d.dpr }
}
const dicer = (seed: number) => {
  let s = seed
  return () => (s = (s * 48271) % 2147483647) / 2147483647
}
let nets: { conv: Stage[]; full: Stage[] } | null = null
const ready = () => (nets ??= { conv: unpack(convNet(dicer(1)), CONV), full: unpack(fullNet(dicer(1)), FULL) })
const warm = (t: number): Color => mix([0.06, 0.07, 0.11], ORANGE, Math.max(0, Math.min(1, t)))
const best = (p: readonly number[]) => p.indexOf(Math.max(...p))

/** 지금 보여 주는 그림 */
function picture(): Float64Array {
  if (strokes.length) return tidy(strokes)
  const dice = dicer(31 + values.again * 97 + values.digit * 7)
  if (values.odd === 1) return Float64Array.from({ length: N * N }, () => (dice() > 0.7 ? dice() : 0))
  if (values.odd === 2) return tidy([[[0.5, 0.05], [0.95, 0.9], [0.05, 0.9], [0.5, 0.05]]])
  return write(values.digit, dice)
}
let seen: { key: string; x: Float64Array; p: number[]; maps: Float64Array[] } | null = null
function look(): NonNullable<typeof seen> {
  const key = [values.digit, values.again, values.odd, strokes.length, strokes.reduce((a, s) => a + s.length, 0)].join()
  if (seen?.key === key) return seen
  const x = picture()
  const { conv } = ready()
  const p = run(conv, x)
  album.clear()
  return (seen = { key, x, p, maps: conv.map((s) => s.out.slice()) })
}
/** 한 번 칠한 그림은 다시 쓴다 */
const album = new Map<string, Uint8ClampedArray<ArrayBuffer>>()
function show(d: Draw, id: string, make: () => Uint8ClampedArray<ArrayBuffer>, w: number, h: number, b: Box): void {
  let p = album.get(id)
  if (!p) album.set(id, (p = make()))
  d.image(id, p, w, h, b)
}
const bars = (d: Draw, b: Box, p: readonly number[], answer = -1): void => {
  const s = b.h / 10
  const top = best(p)
  p.forEach((v, i) => {
    const y = b.y + i * s
    d.label(b.x + 7 * d.dpr, y + s / 2, `${i}`, i === top ? COLORS.text : COLORS.dim)
    const x = b.x + 18 * d.dpr
    rect(d, { x, y: y + s * 0.16, w: b.w - 18 * d.dpr, h: s * 0.68 }, [0.09, 0.1, 0.14])
    rect(d, { x, y: y + s * 0.16, w: Math.max(1, (b.w - 18 * d.dpr) * v), h: s * 0.68 }, i === top ? (answer < 0 || answer === top ? COLORS.green : COLORS.red) : [0.35, 0.39, 0.5])
    if (v > 0.02) d.label(b.x + b.w - 4 * d.dpr, y + s / 2, `${(v * 100).toFixed(0)}%`, i === top ? COLORS.text : COLORS.dim, 'r')
  })
}

function drawRead(d: Draw): Lines {
  const b = area(d)
  const wide = b.w > b.h * 1.05
  const pad = fit(wide ? { ...b, w: b.w * 0.42 } : { x: b.x, y: b.y, w: b.w * 0.6, h: b.h * 0.52 }, 1)
  // 직접 쓰기
  const p = d.pointer
  const on = p.down && p.x > pad.x && p.x < pad.x + pad.w && p.y > pad.y && p.y < pad.y + pad.h
  if (on) {
    const q: [number, number] = [(p.x - pad.x) / pad.w, (p.y - pad.y) / pad.h]
    if (!held) {
      // 한참 쉬었다 쓰면 새 숫자로 친다
      if (clock - rested > 1.6) strokes = []
      strokes.push([q])
    } else {
      const s = strokes[strokes.length - 1]
      const e = s?.[s.length - 1]
      if (s && e && Math.hypot(e[0] - q[0], e[1] - q[1]) > 0.012) s.push(q)
    }
    rested = clock
  }
  held = on
  const k = look()
  show(d, 'pad', () => pixels(k.x, gray), N, N, pad)
  for (const s of strokes) if (s.length > 1) d.polyline(s.flatMap(([x, y]) => [pad.x + x * pad.w, pad.y + y * pad.h]), fade(COLORS.yellow, 0.75), 2)
  frameBox(d, pad, COLORS.yellow, 2)
  // 가운데: 커널 여덟 장이 본 것과 그다음 열여섯 장
  const mid: Box = wide ? { x: b.x + b.w * 0.45, y: pad.y, w: b.w * 0.28, h: pad.h } : { x: b.x, y: b.y + b.h * 0.56, w: b.w, h: b.h * 0.44 }
  const grids: [number, number, number][] = [[1, 8, N], [4, 16, N / 2]]
  const u = wide ? Math.min(mid.w / 4, mid.h / 6.6) : Math.min(mid.w / 8, mid.h / 4.5)
  const per = wide ? 4 : 8
  let y = mid.y
  grids.forEach(([stage, many, n]) => {
    const v = k.maps[stage]!
    const top = Math.max(...v, 1e-6)
    for (let i = 0; i < many; i++) show(d, `map${stage}-${i}`, () => pixels(v.subarray(i * n * n, (i + 1) * n * n), (q) => warm(q / top)), n, n, { x: mid.x + (i % per) * u, y: y + Math.floor(i / per) * u, w: u * 0.93, h: u * 0.93 })
    y += (Math.ceil(many / per) + 0.35) * u
  })
  const right: Box = wide ? { x: b.x + b.w * 0.76, y: pad.y, w: b.w * 0.24, h: pad.h } : { x: pad.x + pad.w + 14 * d.dpr, y: pad.y, w: b.x + b.w - pad.x - pad.w - 14 * d.dpr, h: pad.h }
  bars(d, right, k.p)
  const a = best(k.p)
  return [`이 그림은 ${(k.p[a]! * 100).toFixed(0)}% 확률로 ${a}`, strokes.length ? '잠깐 쉬었다 쓰면 새로 시작한다' : '노란 네모 안에 손가락이나 마우스로 숫자를 써 보자']
}
let rested = -9

function drawShare(d: Draw): Lines {
  const [l, r] = split(area(d), 0.5, 18 * d.dpr)
  const n = 10
  const at = Math.floor(clock * 3) % (n * n)
  const [cx, cy] = [at % n, Math.floor(at / n)]
  ;[l, r].forEach((q0, side) => {
    const q = { ...q0, h: q0.h }
    const s = Math.min(q.w / (n * 1.5 + 5), (q.h - 22 * d.dpr) / (n + 0.5))
    const top = q.y + (q.h - s * n) / 2 + 8 * d.dpr
    const ox = q.x + (q.w - s * (n * 1.5 + 4)) / 2
    d.label(q.x + q.w / 2, top - 16 * d.dpr, side ? '합성곱: 작은 커널 하나를 어디서나' : '모두 잇기: 칸마다 자기 숫자를 따로', side ? COLORS.green : COLORS.red)
    const out = { x: ox + s * (n + 4), y: top + s * n * 0.25, u: s * 0.5 }
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const on = side ? Math.abs(i - cx) <= 1 && Math.abs(j - cy) <= 1 : true
      const v = side ? (on ? [0.95, 0.55, 0.3, 0.4, 0.8, 0.5, 0.65, 0.35, 0.9][(j - cy + 1) * 3 + i - cx + 1]! : 0) : (Math.sin((i * 12.9 + j * 78.2 + at * 37.7) * 3.1) + 1) / 2
      rect(d, { x: ox + i * s, y: top + j * s, w: s * 0.92, h: s * 0.92 }, on ? mix([0.12, 0.13, 0.18], side ? COLORS.green : COLORS.red, 0.15 + 0.6 * v) : [0.12, 0.13, 0.18])
      const now = i === cx && j === cy
      rect(d, { x: out.x + i * out.u, y: out.y + j * out.u, w: out.u * 0.9, h: out.u * 0.9 }, now ? COLORS.yellow : j * n + i < at ? [0.4, 0.43, 0.5] : [0.13, 0.14, 0.19])
      if (on && (side || (i + j) % 3 === 0)) d.line(ox + (i + 0.46) * s, top + (j + 0.46) * s, out.x + (cx + 0.45) * out.u, out.y + (cy + 0.45) * out.u, fade(side ? COLORS.green : COLORS.red, side ? 0.6 : 0.22), 1)
    }
  })
  const m = values.side
  const all = m ** 4
  const big = (v: number) => (v >= 1e8 ? `${(v / 1e8).toFixed(1)}억` : v >= 1e4 ? `${Math.round(v / 1e4).toLocaleString()}만` : v.toLocaleString())
  return [`사진이 ${m}×${m}이면: 모두 잇기 ${big(all)}개 · 3×3 합성곱 9개`, '사진 한 장을 같은 크기의 그림 한 장으로 바꾸는 데 드는 숫자의 수']
}

function drawKernels(d: Draw): Lines {
  const b = area(d)
  const { conv } = ready()
  const w = conv[0]!.knobs[0]!.v
  const k = look()
  const tall = b.h > b.w
  const row: Box = tall ? { ...b, h: b.h * 0.34 } : { ...b, w: b.w * 0.36 }
  const [cols, rows] = tall ? [4, 2] : [2, 4]
  const s = Math.min(row.w / cols, row.h / rows)
  const ox = row.x + (row.w - s * cols) / 2
  const oy = row.y + (row.h - s * rows) / 2
  for (let i = 0; i < 8; i++) {
    const q: Box = { x: ox + (i % cols) * s + s * 0.05, y: oy + Math.floor(i / cols) * s + s * 0.05, w: s * 0.9, h: s * 0.9 }
    const part = w.subarray(i * 25, i * 25 + 25)
    const top = Math.max(...part.map(Math.abs))
    show(d, `k${i}`, () => pixels(part, (v) => diverge((v / top) * 0.9)), 5, 5, q)
    const p = d.pointer
    if (p.down && p.x > q.x && p.x < q.x + q.w && p.y > q.y && p.y < q.y + q.h) values.kernel = i
    frameBox(d, q, i === values.kernel ? COLORS.yellow : COLORS.grid, i === values.kernel ? 3 : 1)
  }
  const rest: Box = tall ? { x: b.x, y: b.y + b.h * 0.37, w: b.w, h: b.h * 0.63 } : { x: b.x + b.w * 0.39, y: b.y, w: b.w * 0.61, h: b.h }
  const [p, q] = split(rest, 0.5, 12 * d.dpr, rest.w > rest.h * 0.9)
  const [a, c] = [fit(p, 1), fit(q, 1)]
  show(d, 'pad', () => pixels(k.x, gray), N, N, a)
  const m = k.maps[0]!.subarray(values.kernel * N * N, (values.kernel + 1) * N * N)
  const top = Math.max(...m.map(Math.abs), 1e-6)
  show(d, `resp${values.kernel}`, () => pixels(m, (v) => diverge((v / top) * 0.95)), N, N, c)
  frameBox(d, a, COLORS.grid)
  frameBox(d, c, COLORS.yellow, 2)
  return [`배워서 얻은 5×5 커널 여덟 장 · ${values.kernel + 1}번을 고른 모습`, '빨강은 +, 파랑은 − · 커널을 눌러 보자 · 오른쪽은 그 커널로 숫자를 훑은 것']
}

const SMALL = [1, 3, 2, 0, 0, 1, 5, 2, 9, 7, 1, 0, 0, 2, 8, 3, 2, 1, 4, 6, 0, 0, 1, 2, 6, 1, 0, 0, 3, 2, 7, 1, 2, 4, 0, 1]
function drawPool(d: Draw): Lines {
  const [l, r] = split(area(d), 0.6, 24 * d.dpr)
  const a = fit(l, 1)
  const o = fit(r, 1)
  const now = Math.floor(clock * 1.4) % 9
  const tone = (v: number) => mix([0.1, 0.11, 0.16], ORANGE, v / 11)
  const s = a.w / 6
  for (let i = 0; i < 36; i++) {
    const [x, y] = [i % 6, Math.floor(i / 6)]
    const cell = Math.floor(y / 2) * 3 + Math.floor(x / 2)
    const four = [0, 1, 6, 7].map((q) => SMALL[Math.floor(y / 2) * 12 + Math.floor(x / 2) * 2 + q]!)
    const top = SMALL[i] === Math.max(...four)
    const c = tone(SMALL[i]!)
    rect(d, { x: a.x + x * s, y: a.y + y * s, w: s * 0.94, h: s * 0.94 }, cell === now ? c : [c[0] * 0.75, c[1] * 0.75, c[2] * 0.75])
    d.label(a.x + (x + 0.47) * s, a.y + (y + 0.47) * s, `${SMALL[i]}`, top ? COLORS.text : COLORS.dim)
    if (i < 9) {
      const v = Math.max(...[0, 1, 6, 7].map((q) => SMALL[Math.floor(i / 3) * 12 + (i % 3) * 2 + q]!))
      const u = o.w / 3
      const b = { x: o.x + (i % 3) * u, y: o.y + Math.floor(i / 3) * u, w: u * 0.94, h: u * 0.94 }
      rect(d, b, i <= now ? tone(v) : [0.09, 0.1, 0.14])
      if (i <= now) d.label(b.x + b.w / 2, b.y + b.h / 2, `${v}`, COLORS.text)
      if (i === now) {
        frameBox(d, b, COLORS.yellow, 3)
        frameBox(d, { x: a.x + (i % 3) * 2 * s, y: a.y + Math.floor(i / 3) * 2 * s, w: s * 1.94, h: s * 1.94 }, COLORS.yellow, 3)
      }
    }
  }
  return ['네 칸에서 가장 큰 것 하나만 남긴다', '한 변이 반, 넓이는 4분의 1이 된다 · 한 칸쯤 옆에 있어도 값이 같다']
}

function drawField(d: Draw): Lines {
  const b = area(d)
  // 3 × 3 합성곱을 쌓은 것과, 사이사이 반으로 줄인 것
  const [l, r] = split(b, 0.5, 16 * d.dpr)
  const sizes = [0, 0]
  ;[l, r].forEach((q0, half) => {
    const top = q0.y + 20 * d.dpr
    const h = q0.h - 20 * d.dpr
    d.label(q0.x + q0.w / 2, q0.y + 6 * d.dpr, half ? '사이마다 반으로 줄이기' : '합성곱만 쌓기', half ? COLORS.yellow : COLORS.blue)
    const m = 48
    const layers = values.stack
    const row = h / (layers + 1)
    // 맨 위층의 한 칸에서 아래로 내려가며 보이는 넓이를 셈한다 (한 줄만 그린다)
    let span = 1
    let step = half ? 2 ** (layers - 1) : 1
    const mids: [number, number][] = []
    for (let k = layers; k >= 0; k--) {
      const y = top + (layers - k) * row + row * 0.5
      const n = Math.floor(m / step)
      const u = q0.w / n
      const c = Math.floor(n / 2)
      const from = c - Math.floor((span - 1) / 2)
      const thick = Math.min(row * 0.42, 26 * d.dpr)
      for (let i = 0; i < n; i++) {
        const on = i >= from && i < from + span
        rect(d, { x: q0.x + i * u, y: y - thick / 2, w: u * 0.86, h: thick }, on ? (k === layers ? COLORS.green : half ? COLORS.yellow : COLORS.blue) : [0.13, 0.14, 0.19])
      }
      mids.push([q0.x + from * u, q0.x + (from + span) * u])
      const before = mids[mids.length - 2]
      if (before) {
        const y0 = y - row + thick / 2
        d.line(before[0], y0, mids[mids.length - 1]![0], y - thick / 2, COLORS.axis, 1.2)
        d.line(before[1], y0, mids[mids.length - 1]![1], y - thick / 2, COLORS.axis, 1.2)
      }
      if (k === 0) sizes[half] = Math.min(span, m)
      // 한 층 내려가면 양옆으로 한 칸씩, 그 아래가 줄인 층이면 두 배
      span += 2
      if (half && k > 1) {
        span *= 2
        step /= 2
      }
    }
  })
  return [`3×3을 ${values.stack}층 쌓으면 · 왼쪽 ${sizes[0]}픽셀, 오른쪽 ${sizes[1]}픽셀을 본다`, '맨 위 초록 한 칸이 맨 아래 사진에서 보는 넓이 (한 줄만 그렸다)']
}

function drawMove(d: Draw): Lines {
  const b = area(d)
  const { conv, full } = ready()
  const x = write(values.digit, dicer(31 + values.again * 97 + values.digit * 7), 1, values.move, 0)
  const [l, r] = split(b, 0.56, 16 * d.dpr)
  const pad = fit({ ...l, h: l.h * 0.5 }, 1)
  d.image('moved', pixels(x, gray), N, N, pad)
  frameBox(d, pad, COLORS.yellow, 2)
  const low: Box = { x: l.x, y: l.y + l.h * 0.56, w: l.w, h: l.h * 0.44 }
  const [p, q] = split(low, 0.5, 14 * d.dpr, true)
  ;([[p, conv, '합성곱 신경망'], [q, full, '모두 이은 신경망']] as const).forEach(([box, net, name]) => {
    const out = run(net, x)
    d.label(box.x + box.w / 2, box.y + 4 * d.dpr, name, net === conv ? COLORS.green : ORANGE)
    bars(d, { x: box.x, y: box.y + 14 * d.dpr, w: box.w, h: box.h - 14 * d.dpr }, out, values.digit)
  })
  const g: Box = { x: r.x + 26 * d.dpr, y: r.y, w: r.w - 26 * d.dpr, h: r.h - 20 * d.dpr }
  const c = chart(d, g, [-0.2, 5.2], [0, 1.04], [0.25, 0.5, 0.75, 1])
  for (const v of [0.5, 1]) d.label(g.x - 5 * d.dpr, c.Y(v), `${v * 100}%`, COLORS.dim, 'r')
  c.curve(SHIFT.full.map((v, i) => [i, v]), ORANGE, 2.5)
  c.curve(SHIFT.conv.map((v, i) => [i, v]), COLORS.green, 2.5)
  for (const [list, color] of [[SHIFT.full, ORANGE], [SHIFT.conv, COLORS.green]] as const) d.circle(c.X(values.move), c.Y(list[values.move]!), 6, color)
  for (let i = 0; i <= 5; i++) d.label(c.X(i), g.y + g.h + 10 * d.dpr, `${i}`, COLORS.dim)
  d.label(g.x + g.w - 4 * d.dpr, g.y + 12 * d.dpr, '옮긴 픽셀마다 맞힌 비율', COLORS.dim, 'r')
  return [`오른쪽으로 ${values.move}픽셀 옮겼다 · 배울 때는 한가운데 숫자만 봤다`, `맞힌 비율: 합성곱 ${(SHIFT.conv[values.move]! * 100).toFixed(0)}% · 모두 잇기 ${(SHIFT.full[values.move]! * 100).toFixed(0)}% · 숫자 ${countKnobs(conv).toLocaleString()}개와 ${countKnobs(full).toLocaleString()}개`]
}

let lesson: { net: Stage[]; walker: Walker; dice: () => number; seen: number; log: [number, number][]; run: number; right: number[] } | null = null
function drawLearn(d: Draw): Lines {
  const s = (lesson ??= { net: convNet(dicer(3)), walker: new Walker('adam', 0.002), dice: dicer(17), seen: 0, log: [], run: 2.4, right: [] })
  if (s.seen < 3000) {
    // 한 화면에 네 장씩 본다
    const all = s.net.flatMap((l) => l.knobs)
    for (const k of all) k.g.fill(0)
    for (let i = 0; i < 4; i++) {
      const g = Math.floor(s.dice() * 10)
      const x = write(g, s.dice)
      s.run = s.run * 0.985 + study(s.net, x, g, 0.25) * 0.015
      s.right.push(best(run([], s.net[s.net.length - 1]!.out)) === g ? 1 : 0)
    }
    if (s.right.length > 200) s.right.splice(0, s.right.length - 200)
    s.walker.tick()
    for (const k of all) s.walker.step(k.v, k.g)
    s.seen += 4
    if (s.seen % 20 === 0) s.log.push([s.seen, s.run])
  }
  const b = area(d)
  const [l, r] = split(b, 0.5, 16 * d.dpr)
  const w = s.net[0]!.knobs[0]!.v
  const u = Math.min(l.w / 4, l.h / 2)
  for (let i = 0; i < 8; i++) {
    const part = w.subarray(i * 25, i * 25 + 25)
    const top = Math.max(...part.map(Math.abs))
    d.image(`live${i}`, pixels(part, (v) => diverge((v / top) * 0.9)), 5, 5, { x: l.x + (l.w - u * 4) / 2 + (i % 4) * u, y: l.y + (l.h - u * 2) / 2 + Math.floor(i / 4) * u, w: u * 0.92, h: u * 0.92 })
  }
  const g: Box = { ...r, h: Math.min(r.h - 18 * d.dpr, r.w), y: r.y + Math.max(0, (r.h - r.w) / 2) }
  const c = chart(d, g, [0, Math.max(400, s.seen)], [0, 2.6], [1, 2])
  c.curve(s.log, COLORS.yellow, 2.5)
  d.label(g.x + g.w - 6 * d.dpr, g.y + 12 * d.dpr, '손실', COLORS.yellow, 'r')
  const ok = s.right.reduce((a, v) => a + v, 0) / Math.max(1, s.right.length)
  return [`숫자 ${s.seen.toLocaleString()}장을 봤다 · 요즘 200장 가운데 ${(ok * 100).toFixed(0)}% 맞힘`, '왼쪽은 배우는 중인 커널 여덟 장 · 아무렇게나 정한 무늬에서 출발한다']
}

export function frame(time: number): void {
  if (!d) return
  const dt = Math.max(0, Math.min(time - last, 0.05))
  last = time
  clock += dt
  d.begin()
  const [title, second] = [drawRead, drawShare, drawKernels, drawPool, drawField, drawMove, drawLearn][values.scene]!(d)
  info(d, 0, title)
  info(d, 1, second)
  d.end()
}

export function dispose(): void {
  d?.dispose()
  d = null
}
