// 부동소수점 오차: 컴퓨터의 실수는 눈금이 있는 자다.
//   float.ts  비트 가르기, 눈금의 간격, 오차를 줄이는 셈법 (글 끝에 실린다)
//   index.ts  장면과 그림
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import { chart, escapeHtml, fade, frameBox, info, rect, split, under, type Box } from '../_shared/figure'
import { cameraFirst, f, gap, halves, join32, kahan, near, plain, rewritten, snap, split32, subtracting, worldFirst } from './float'
import code from './float.ts?raw'
import notesHtml from './notes.md'

export const notes = notesHtml.replace('{{code}}', () => escapeHtml(code.trim()))

const values = { scene: 0, far: 6.5, digits: 3, value: 1, fix: 0, way: 0, compare: 0 }

export const params: readonly ParamDef[] = [
  { key: 'scene', label: '장면 (0 톱니 · 1 눈금 · 2 비트 · 3 간격 · 4 시계 · 5 빼기 · 6 더하기 · 7 같은가)', min: 0, max: 7, step: 1, value: values.scene },
  { key: 'far', label: '원점에서 떨어진 거리 (10의 몇 제곱 m)', min: 0, max: 8, step: 0.1, value: values.far },
  { key: 'digits', label: '눈금: 가수의 비트 수', min: 1, max: 6, step: 1, value: values.digits },
  { key: 'value', label: '비트: 보여 줄 수 (0 직접 · 1 0.1 · 2 1 · 3 16777216 · 4 π)', min: 0, max: 4, step: 1, value: values.value },
  { key: 'fix', label: '빼기: 식을 고치기', min: 0, max: 1, step: 1, value: values.fix },
  { key: 'way', label: '더하기 (0 차례로 · 1 반씩 · 2 잃은 것 챙기기)', min: 0, max: 2, step: 1, value: values.way },
  { key: 'compare', label: '견주기 (0 똑같은가 · 1 고정된 여유 · 2 크기에 맞춘 여유)', min: 0, max: 2, step: 1, value: values.compare },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 멀리 가면 떨린다
  ruler: { scene: 1 }, // 눈금이 있는 자
  bits: { scene: 2 }, // 비트로 보면
  gaps: { scene: 3 }, // 크기마다 다른 간격
  clock: { scene: 4 }, // 0.1은 없다
  cancel: { scene: 5 }, // 빼면 드러난다
  rewrite: { scene: 5, fix: 1 }, // 식을 고친다
  sum: { scene: 6 }, // 더하는 순서
  kahan: { scene: 6, way: 2 }, // 잃은 것 챙기기
  relative: { far: 7 }, // 카메라를 원점으로
  same: { scene: 7 }, // 같은가
  free: {},
}

let d: Draw | null = null
let clock = 0
let last = 0
let bits = split32(0.1).bits
let was = false

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
  if ((key === 'value' || key === 'scene') && values.value) bits = split32([0, 0.1, 1, 16777216, Math.PI][values.value]!).bits
}
export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  d = createDraw(canvas, device, gpu)
  last = 0
}

type Lines = [string, string]
const area = (d: Draw): Box => {
  const top = under(d, 2)
  return { x: 12 * d.dpr, y: top, w: d.w - 24 * d.dpr, h: d.h - top - 12 * d.dpr }
}
/** 사람이 읽기 좋은 길이 */
function length(m: number): string {
  if (m >= 1e4) return `${Math.round(m / 1000).toLocaleString()}km`
  if (m >= 1) return `${m < 10 ? m.toFixed(1) : Math.round(m)}m`
  if (m >= 0.01) return `${(m * 100).toFixed(m < 0.1 ? 1 : 0)}cm`
  if (m >= 1e-4) return `${(m * 1000).toFixed(m < 1e-3 ? 2 : 1)}mm`
  return `${(m * 1e6).toFixed(m < 1e-6 ? 2 : 1)}µm`
}

function gear(d: Draw, b: Box, how: typeof worldFirst, name: string, color: Color): void {
  const place = 10 ** values.far
  const camera = place + 0.35 * Math.sin(clock * 0.7)
  const height = place * 0.7
  const scale = b.h / 3.1
  const [cx, cy] = [b.x + b.w / 2, b.y + b.h / 2]
  const at = (r: number, a: number): [number, number] => {
    const [x, y] = [how(r * Math.cos(a), place, camera), how(r * Math.sin(a), height, height)]
    // 화면 밖으로 튀어 나간 점은 가장자리에 붙인다
    return [Math.max(b.x, Math.min(b.x + b.w, cx + x * scale)), Math.max(b.y, Math.min(b.y + b.h, cy - y * scale))]
  }
  rect(d, b, [0.075, 0.085, 0.12])
  const turn = clock * 0.5
  const teeth = 12
  const outer: [number, number][] = []
  for (let i = 0; i < teeth; i++)
    for (const [k, r] of [[0, 0.86], [0.18, 1.12], [0.5, 1.12], [0.68, 0.86]] as const) outer.push(at(r, turn + ((i + k) / teeth) * 2 * Math.PI))
  const hub = Array.from({ length: 24 }, (_, i) => at(0.34, turn + (i / 24) * 2 * Math.PI))
  const mid = at(0, 0)
  outer.forEach((p, i) => {
    const q = outer[(i + 1) % outer.length]!
    d.tri(...mid, ...p, ...q, fade(color, 0.9))
  })
  d.polyline(outer.flat(), COLORS.text, 1.6, true)
  d.fill(hub.flat(), [0.075, 0.085, 0.12])
  d.polyline(hub.flat(), COLORS.text, 1.6, true)
  frameBox(d, b, COLORS.grid)
  d.label(b.x + b.w / 2, b.y + 14 * d.dpr, name, COLORS.text)
}
function drawGear(d: Draw): Lines {
  const [l, r] = split(area(d), 0.5, 10 * d.dpr)
  gear(d, l, worldFirst, '세상의 자리로 셈하기', [0.86, 0.5, 0.34])
  gear(d, r, cameraFirst, '카메라를 원점으로', [0.36, 0.62, 0.92])
  const place = 10 ** values.far
  return [`원점에서 ${length(place)}`, `이 거리에서 이웃한 두 실수의 간격 ${length(gap(place))} · 톱니의 지름은 2.2m`]
}

function drawRuler(d: Draw): Lines {
  const b = area(d)
  const n = values.digits
  const least = -3
  const rows = [[0, 16], [0, 4], [0, 1]] as const
  const p = d.pointer
  let word = `가수 ${n}비트`
  rows.forEach(([lo, hi], k) => {
    const y = b.y + b.h * (0.2 + 0.3 * k)
    const X = (v: number) => b.x + 14 * d.dpr + ((v - lo) / (hi - lo)) * (b.w - 28 * d.dpr)
    d.line(X(lo), y, X(hi), y, COLORS.axis, 2)
    if (k < 2) {
      // 아래 줄이 어디를 키운 것인지
      const y2 = b.y + b.h * (0.2 + 0.3 * (k + 1))
      const e = rows[k + 1]![1]
      d.fill([X(0), y, X(e), y, X(hi), y2, X(0), y2], [0.3, 0.45, 0.8, 0.09])
    }
    for (let v = lo; v <= hi; ) {
      const strong = v > 0 && Math.log2(v) % 1 === 0
      d.line(X(v), y - (strong ? 17 : 9) * d.dpr, X(v), y + (strong ? 17 : 9) * d.dpr, strong ? COLORS.yellow : COLORS.blue, strong ? 2.5 : 1.6)
      if (strong && (X(v) - X(0) > b.w * 0.045)) d.label(X(v), y + 28 * d.dpr, v >= 1 ? `${v}` : `1/${1 / v}`, COLORS.dim)
      v += v === 0 ? gap(2 ** least, n, least) : gap(v, n, least)
    }
    if (p.down && Math.abs(p.y - y) < b.h * 0.14) {
      const v = Math.max(lo, Math.min(hi, ((p.x - X(lo)) / (X(hi) - X(lo))) * (hi - lo) + lo))
      const s = snap(v, n, least)
      d.arrow(X(v), y - 40 * d.dpr, X(s), y - 14 * d.dpr, COLORS.red, 2.5)
      d.circle(X(s), y, 5.5, COLORS.red)
      word = `${v.toFixed(3)} 은 없다 → 가장 가까운 ${s}`
    }
  })
  return ['눈금이 있는 자 · 눌러서 수를 찍는다', word === `가수 ${n}비트` ? `노란 줄 사이마다 눈금 ${2 ** n}개. 어디서나 똑같은 개수다` : word]
}

function drawBits(d: Draw): Lines {
  const b = area(d)
  const p = d.pointer
  const small = b.w < 700 * d.dpr
  const rows = small ? [[0, 1, 2, 3, 4, 5, 6, 7, 8], Array.from({ length: 12 }, (_, i) => 9 + i), Array.from({ length: 11 }, (_, i) => 21 + i)] : [Array.from({ length: 32 }, (_, i) => i)]
  const w = b.w / Math.max(...rows.map((r) => r.length))
  const h = Math.min(w * 1.25, (b.h * 0.5) / rows.length - 8 * d.dpr)
  const top = b.y + b.h * (small ? 0.04 : 0.2)
  rows.forEach((row, j) =>
    row.forEach((i, k) => {
      const box = { x: b.x + k * w, y: top + j * (h + 10 * d.dpr), w: w * 0.92, h }
      const on = (bits >>> (31 - i)) & 1
      const tone: Color = i === 0 ? [0.86, 0.36, 0.34] : i < 9 ? [0.36, 0.72, 0.46] : [0.36, 0.56, 0.95]
      rect(d, box, on ? tone : fade(tone, 0.22))
      d.label(box.x + box.w / 2, box.y + box.h / 2, `${on}`, on ? [0.04, 0.05, 0.08] : COLORS.dim)
      if (p.down && !was && p.x >= box.x && p.x < box.x + w && p.y >= box.y && p.y < box.y + h) bits = (bits ^ (1 << (31 - i))) >>> 0
    }),
  )
  was = p.down
  const v = join32(bits)
  const s = split32(v)
  const y = top + rows.length * (h + 10 * d.dpr)
  const line = (k: number, text: string, c: Color) => d.label(b.x + 2 * d.dpr, y + (18 + k * (d.compact ? 20 : 30)) * d.dpr, text, c, 'l')
  line(0, `부호 ${s.sign ? '−' : '+'}`, [0.95, 0.5, 0.47])
  line(1, s.exponent ? `지수 ${s.exponent} − 127 = ${s.exponent - 127} → 2의 ${s.exponent - 127}제곱` : '지수 0 → 아주 작은 수를 위한 자리', [0.5, 0.82, 0.58])
  line(2, `가수 → ${(1 + s.fraction / 2 ** 23).toFixed(7)}`, [0.55, 0.7, 1])
  const text = !Number.isFinite(v) ? `${v}` : Math.abs(v) >= 1e-4 && Math.abs(v) < 1e9 ? `${Number(v.toPrecision(17))}` : v.toExponential(9)
  return [text, Number.isFinite(v) && v ? `다음 수는 ${gap(v).toExponential(2)} 만큼 뒤에 있다 · 비트를 누르면 바뀐다` : '비트를 누르면 바뀐다']
}

function drawGaps(d: Draw): Lines {
  const b = area(d)
  const inner = { x: b.x + 4 * d.dpr, y: b.y + 6 * d.dpr, w: b.w - 8 * d.dpr, h: b.h - 24 * d.dpr }
  const marks: [number, string][] = d.compact ? [[-9, 'nm'], [-3, 'mm'], [0, 'm'], [3, 'km']] : [[-9, '1nm'], [-6, '1µm'], [-3, '1mm'], [0, '1m'], [3, '1km']]
  const c = chart(d, inner, [-3, 9], [-13, 4], marks.map((m) => m[0]))
  for (const [v, name] of marks) d.label(inner.x + 4 * d.dpr, c.Y(v) - 8 * d.dpr, name, COLORS.dim, 'l')
  for (const [v, name] of [[0, '1m'], [3, '1km'], [6, '1,000km'], [7.6, '지구 둘레']] as const) d.label(c.X(v), inner.y + inner.h + 10 * d.dpr, name, COLORS.dim)
  const kinds = [[10, 16, '16비트', COLORS.red], [23, 1e9, '32비트', COLORS.yellow], [52, 1e9, '64비트', COLORS.green]] as const
  for (const [digits, most, name, color] of kinds) {
    const list: [number, number][] = []
    for (let x = -3; x <= 9; x += 0.01) if (10 ** x < (most === 16 ? 65504 : Infinity)) list.push([x, Math.log10(gap(10 ** x, digits, digits === 10 ? -14 : -126))])
    c.curve(list, color, 2.5)
    const at = digits === 10 ? 2 : digits === 23 ? 5 : 7
    d.label(c.X(at), c.Y(Math.log10(gap(10 ** at, digits))) - 16 * d.dpr, name, color)
  }
  const p = d.pointer
  const x = p.down ? Math.max(-3, Math.min(9, ((p.x - inner.x) / inner.w) * 12 - 3)) : 4 + 3.5 * Math.sin(clock * 0.4)
  d.line(c.X(x), inner.y, c.X(x), inner.y + inner.h, fade(COLORS.text, 0.4), 1.2)
  for (const [digits, most, , color] of kinds) if (10 ** x < (most === 16 ? 65504 : Infinity)) d.circle(c.X(x), c.Y(Math.log10(gap(10 ** x, digits))), 5, color)
  const v = 10 ** x
  return [`${length(v)} 떨어진 곳의 눈금`, `16비트 ${v < 65504 ? length(gap(v, 10)) : '담을 수 없다'} · 32비트 ${length(gap(v))} · 64비트 ${gap(v, 52) < 1e-8 ? '10nm 보다 촘촘' : length(gap(v, 52))}`]
}

// 0.1초씩 더해 가는 시계. 한 번만 구해 둔다
const drift: [number, number][] = []
function drawClock(d: Draw): Lines {
  if (!drift.length) {
    let t = 0
    const step = f(0.1)
    for (let i = 1; i <= 3_600_000; i++) {
      t = f(t + step)
      if (i % 7200 === 0) drift.push([i / 36000, t - i * 0.1])
    }
  }
  const b = area(d)
  const inner = { x: b.x + 4 * d.dpr, y: b.y + 6 * d.dpr, w: b.w - 8 * d.dpr, h: b.h - 24 * d.dpr }
  const hours = Math.min(100, ((clock * 9) % 118))
  const shown = drift.filter((p) => p[0] <= hours)
  const most = Math.max(20, ...shown.map((p) => Math.abs(p[1]))) * 1.1
  const c = chart(d, inner, [0, 100], [-most, most], [0])
  c.curve(shown, COLORS.red, 3)
  const now = shown.at(-1) ?? [0, 0]
  d.circle(c.X(now[0]), c.Y(now[1]), 6, COLORS.red)
  d.label(inner.x + 5 * d.dpr, c.Y(0) - 10 * d.dpr, '진짜 시계', COLORS.dim, 'l')
  for (const h of [25, 50, 75]) d.label(c.X(h), inner.y + inner.h + 10 * d.dpr, `${h}시간`, COLORS.dim)
  return ['0.1초마다 0.1을 더하는 32비트 시계', `${now[0].toFixed(0)}시간 뒤 ${Math.abs(now[1]).toFixed(1)}초 ${now[1] < 0 ? '늦다' : '빠르다'}`]
}

function drawCancel(d: Draw): Lines {
  const b = area(d)
  const inner = { x: b.x + 4 * d.dpr, y: b.y + 6 * d.dpr, w: b.w - 8 * d.dpr, h: b.h - 24 * d.dpr }
  const c = chart(d, inner, [-4.6, 0.3], [-0.05, 1.05], [0, 0.5, 1])
  const line = (fn: (x: number) => number, color: Color, w: number) => {
    const list: [number, number][] = []
    for (let x = -4.6; x <= 0.3; x += 0.0025) list.push([x, fn(10 ** x)])
    c.curve(list, color, w)
  }
  line(subtracting, values.fix ? fade(COLORS.red, 0.3) : COLORS.red, 1.8)
  if (values.fix) line(rewritten, COLORS.green, 3)
  for (const [v, name] of [[0, '0'], [0.5, '1/2'], [1, '1']] as const) d.label(inner.x + 4 * d.dpr, c.Y(v) - 8 * d.dpr, name, COLORS.dim, 'l')
  for (const v of [-4, -3, -2, -1, 0]) d.label(c.X(v), inner.y + inner.h + 10 * d.dpr, v ? `${10 ** v}` : '1', COLORS.dim)
  const p = d.pointer
  const x = p.down ? Math.max(-4.6, Math.min(0.3, ((p.x - inner.x) / inner.w) * 4.9 - 4.6)) : -2.6 + 1.2 * Math.sin(clock * 0.35)
  const v = 10 ** x
  d.line(c.X(x), inner.y, c.X(x), inner.y + inner.h, fade(COLORS.text, 0.4), 1.2)
  return [values.fix ? '2 sin²(x/2) / x²' : '(1 − cos x) / x²', values.fix ? `x = ${v.toPrecision(3)} → ${rewritten(v).toFixed(6)}` : `x = ${v.toPrecision(3)} · cos x = ${f(Math.cos(f(v))).toFixed(8)} → ${subtracting(v).toFixed(4)}`]
}

let sums: { n: number; errors: number[] }[] | null = null
function drawSum(d: Draw): Lines {
  if (!sums) {
    // 1 근처의 수를 자꾸 더한다. 정답은 64비트로 더한 값
    let seed = 5
    const dice = () => (seed = (seed * 48271) % 2147483647) / 2147483647
    const all = Float32Array.from({ length: 2 ** 20 }, () => dice())
    sums = []
    for (let k = 6; k <= 20; k++) {
      const list = all.subarray(0, 2 ** k)
      const truth = list.reduce((a, v) => a + v, 0)
      sums.push({ n: k, errors: [plain, halves, kahan].map((way) => Math.abs(way(list) - truth) / truth) })
    }
  }
  const b = area(d)
  const inner = { x: b.x + 4 * d.dpr, y: b.y + 6 * d.dpr, w: b.w - 8 * d.dpr, h: b.h - 24 * d.dpr }
  const c = chart(d, inner, [6, 20], [-9, -3.5], [-8, -6, -4])
  for (const [v, name] of [[-8, '1억분의 1'], [-6, '100만분의 1'], [-4, '1만분의 1']] as const) d.label(inner.x + 4 * d.dpr, c.Y(v) - 8 * d.dpr, name, COLORS.dim, 'l')
  for (const v of [8, 12, 16, 19.5]) d.label(c.X(v), inner.y + inner.h + 10 * d.dpr, `${(2 ** Math.round(v)).toLocaleString()}개`, COLORS.dim)
  // 32비트 실수가 정할 수 있는 한계
  d.line(inner.x, c.Y(Math.log10(2 ** -24)), inner.x + inner.w, c.Y(Math.log10(2 ** -24)), fade(COLORS.text, 0.35), 1.2)
  d.label(inner.x + inner.w - 4 * d.dpr, c.Y(Math.log10(2 ** -24)) + 11 * d.dpr, '눈금의 절반', COLORS.dim, 'r')
  const colors = [COLORS.red, COLORS.yellow, COLORS.green]
  const names = ['차례로 더하기', '반씩 나눠 더하기', '잃은 것 챙기기']
  const order = [0, 1, 2].filter((i) => i !== values.way).concat(values.way)
  for (const i of order) {
    const on = i === values.way
    c.curve(sums.map((s) => [s.n, Math.max(-8.95, Math.log10(s.errors[i]! || 1e-12))]), on ? colors[i]! : fade(colors[i]!, 0.35), on ? 3.2 : 1.8)
  }
  const e = sums.at(-1)!.errors[values.way]!
  return [names[values.way]!, `백만 개를 더했을 때 틀린 정도 ${e < 1e-9 ? '10억분의 1보다 작다' : `${(e * 1e6).toFixed(3)} (100만분율)`}`]
}

function drawSame(d: Draw): Lines {
  // 크기가 제각각인 쌍. 왼쪽은 이론으로는 같아야 하고, 오른쪽은 달라야 한다
  const alike = [0.1, 7, 333, 43210.9, 1234567.8].map((v) => {
    let sum = 0
    for (let i = 0; i < 10; i++) sum = f(sum + f(v / 10))
    return [v, f(v), sum] as const
  })
  const unlike = [0.00001, 0.0005, 3, 500, 1e6].map((v) => [v, f(v), f(v * 1.02)] as const)
  const test = [(a: number, b: number) => a === b, (a: number, b: number) => Math.abs(a - b) < 0.001, (a: number, b: number) => near(a, b)][values.compare]!
  const [l, r] = split(area(d), 0.5, 14 * d.dpr)
  let wrong = 0
  const table = (b: Box, title: string, list: readonly (readonly [number, number, number])[], want: boolean) => {
    d.label(b.x + b.w / 2, b.y + 10 * d.dpr, title, COLORS.text)
    const h = Math.min((b.h - 24 * d.dpr) / list.length, 74 * d.dpr)
    list.forEach(([, x, y], i) => {
      const box = { x: b.x, y: b.y + 24 * d.dpr + i * h, w: b.w, h: h - 6 * d.dpr }
      const said = test(x, y)
      const ok = said === want
      if (!ok) wrong++
      rect(d, box, ok ? [0.1, 0.2, 0.16] : [0.3, 0.11, 0.12])
      const show = (v: number) => `${Number(v.toPrecision(9))}`
      const size = d.compact ? 0.8 : 1
      const m = box.y + box.h / 2
      d.label(box.x + box.w * 0.48, m, show(x), COLORS.text, 'r', size)
      d.label(box.x + box.w * 0.54, m, said ? '=' : '≠', ok ? COLORS.green : COLORS.red)
      d.label(box.x + box.w * 0.6, m, show(y), COLORS.text, 'l', size)
    })
  }
  table(l, '열 번에 나눠 더한 것과 견주기', alike, true)
  table(r, '2% 다른 두 수', unlike, false)
  return [['a = b', '|a − b| < 0.001', '|a − b| ≤ 크기 × 0.00001'][values.compare]!, `빨간 줄은 틀린 답 · 10개 가운데 ${wrong}개`]
}

export function frame(time: number): void {
  if (!d) return
  const dt = Math.max(0, Math.min(time - last, 0.05))
  last = time
  clock += dt
  d.begin()
  const [title, second] = [drawGear, drawRuler, drawBits, drawGaps, drawClock, drawCancel, drawSum, drawSame][values.scene]!(d)
  info(d, 0, title)
  info(d, 1, second)
  d.end()
}

export function dispose(): void {
  d?.dispose()
  d = null
}
