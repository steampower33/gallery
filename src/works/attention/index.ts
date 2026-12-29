// 어텐션과 트랜스포머: 낱말마다 어디를 볼지 스스로 정하는 신경망.
//   transformer.ts  어텐션, 층, 되짚어 오기 (글 끝에 실린다)
//   story.ts        가르칠 이야기 · trained.ts 미리 배워 둔 숫자
//   index.ts        장면과 그림
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { unpackKnobs } from '../_shared/pack'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import { chart, diverge, escapeHtml, fade, fit, frameBox, info, mix, pixels, rect, split, under, type Box } from '../_shared/figure'
import { LONGEST, tell, WORDS, type Story } from './story'
import { CURVE, ONE, TWO } from './trained'
import { softmax, transformer, type Model } from './transformer'
import code from './transformer.ts?raw'
import notesHtml from './notes.md'

export const notes = notesHtml.replace('{{code}}', () => escapeHtml(code.trim()))

const values = { scene: 0, story: 1, layer: 2, head: 0, single: 0, heat: 1, spot: 20, tokens: 3 }

export const params: readonly ParamDef[] = [
  { key: 'scene', label: '장면 (0 이야기 · 1 묻고 맞춰 보기 · 2 어텐션 표 · 3 자리 알려 주기 · 4 층을 지나며 · 5 드는 셈 · 6 배우는 곡선)', min: 0, max: 6, step: 1, value: values.scene },
  { key: 'story', label: '이야기 고르기', min: 1, max: 40, step: 1, value: values.story },
  { key: 'layer', label: '들여다볼 층', min: 1, max: 2, step: 1, value: values.layer },
  { key: 'head', label: '들여다볼 머리 (0 둘 다)', min: 0, max: 2, step: 1, value: values.head },
  { key: 'single', label: '한 층짜리 신경망으로', min: 0, max: 1, step: 1, value: values.single },
  { key: 'heat', label: '묻고 맞춰 보기: 점수에 곱하는 수', min: 0, max: 8, step: 0.25, value: values.heat },
  { key: 'spot', label: '자리 알려 주기: 고른 자리', min: 0, max: 63, step: 1, value: values.spot },
  { key: 'tokens', label: '드는 셈: 낱말 수 (10의 거듭제곱)', min: 1, max: 6, step: 0.5, value: values.tokens },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 이야기를 읽고 답하기
  query: { scene: 1 }, // 묻고 맞춰 보기
  sharp: { scene: 1, heat: 6 }, // 점수의 크기
  table: { scene: 2 }, // 어텐션 표
  two: { scene: 0, layer: 1 }, // 두 층이 힘을 합치다
  one: { scene: 6 }, // 한 층으로는
  place: { scene: 3 }, // 자리 알려 주기
  stack: { scene: 4 }, // 층을 지나며
  cost: { scene: 5 }, // 드는 셈
  free: { story: 5 },
}

let d: Draw | null = null
let last = 0
let clock = 0
let chosen = -1

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
  if (key === 'story' || key === 'single' || key === 'scene') chosen = -1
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
const nets: Model[] = []
const net = (one: number): Model => (nets[one] ??= unpackKnobs(transformer({ vocab: WORDS.length, length: LONGEST, d: 24, heads: 2, layers: one ? 1 : 2, hidden: 48, order: true }, dicer(1)), one ? ONE : TWO))

interface Read { key: string; story: Story; looks: Float64Array[]; p: number[]; stages: number[][]; trail: Float64Array[] }
let kept: Read | null = null
function read(): Read {
  const key = `${values.story},${values.single}`
  if (kept?.key === key) return kept
  const m = net(values.single)
  const story = tell(dicer(100 + values.story * 131), 1)
  const V = WORDS.length
  const z = m.forward(story.tokens)
  const looks = m.looks()
  const trail = m.trail
  return (kept = { key, story, looks, trail, p: softmax(z.subarray(-V)), stages: trail.map((x) => softmax(m.read(x).subarray(-V))) })
}
const T = (r: Read) => r.story.tokens.length
/** 고른 층과 머리에서 낱말 t 가 u 를 보는 정도 */
function look(r: Read, t: number, u: number): number {
  const a = r.looks[Math.min(values.layer, r.looks.length) - 1]!
  const n = T(r)
  return values.head ? a[((values.head - 1) * n + t) * n + u]! : (a[t * n + u]! + a[(n + t) * n + u]!) / 2
}
const wide = (s: string) => [...s].reduce((a, c) => a + (c === ' ' ? 5 : c.charCodeAt(0) > 255 ? 13 : 7), 0)

function drawStory(d: Draw): Lines {
  const r = read()
  const n = T(r)
  const b = area(d)
  const t = chosen < 0 ? n - 1 : chosen
  // 한 줄에 한 사람씩 놓는다
  const rows: number[][] = [[]]
  r.story.tokens.forEach((w, i) => {
    rows[rows.length - 1]!.push(i)
    if (WORDS[w]!.endsWith('.')) rows.push([])
  })
  const text = b.h * 0.64
  const step = text / rows.length
  const h = Math.min(step * 0.46, 34 * d.dpr)
  const at: Box[] = []
  rows.forEach((row, k) => {
    const size = row.map((i) => (wide(WORDS[r.story.tokens[i]!]!) + 22) * d.dpr)
    const gap = Math.min(b.w * 0.07, (b.w - size.reduce((a, v) => a + v, 0)) / Math.max(1, row.length))
    let x = b.x + Math.max(0, (b.w - size.reduce((a, v) => a + v + gap, -gap)) / 2)
    row.forEach((i, j) => {
      at[i] = { x, y: b.y + k * step + (step - h) / 2, w: size[j]!, h }
      x += size[j]! + gap
    })
  })
  const p = d.pointer
  if (p.down) at.forEach((q, i) => {
    if (p.x > q.x && p.x < q.x + q.w && p.y > q.y - 6 * d.dpr && p.y < q.y + q.h + 6 * d.dpr) chosen = i
  })
  const from = at[t]!
  // 보는 정도만큼 굵은 선
  for (let u = 0; u < t; u++) {
    const v = look(r, t, u)
    if (v < 0.03) continue
    const q = at[u]!
    const [x0, y0, x1, y1] = [from.x + from.w / 2, from.y, q.x + q.w / 2, q.y + q.h]
    const same = Math.abs(from.y - q.y) < 1
    const line: number[] = []
    for (let i = 0; i <= 20; i++) {
      const s = i / 20
      if (same) line.push(x0 + (x1 - x0) * s, from.y + from.h + Math.sin(s * Math.PI) * step * 0.24)
      else {
        const k = s * s * (3 - 2 * s)
        line.push(x0 + (x1 - x0) * k, y0 + (y1 - y0) * s)
      }
    }
    d.polyline(line, fade(COLORS.yellow, 0.25 + 0.7 * v), 1 + v * 7)
  }
  at.forEach((q, i) => {
    const v = i <= t ? look(r, t, i) : 0
    rect(d, q, i === t ? [0.2, 0.32, 0.24] : mix([0.11, 0.12, 0.17], ORANGE, v * 0.6))
    frameBox(d, q, i === t ? COLORS.green : i > t ? [0.14, 0.15, 0.2] : COLORS.grid, i === t ? 2.5 : 1)
    d.label(q.x + q.w / 2, q.y + q.h / 2, WORDS[r.story.tokens[i]!]!, i > t ? COLORS.dim : COLORS.text)
  })
  // 답
  const top = r.p.map((v, i) => [v, i] as const).sort((a, c) => c[0] - a[0]).slice(0, d.compact ? 2 : 4)
  const box: Box = { x: b.x, y: b.y + b.h * 0.7, w: b.w, h: b.h * 0.3 }
  const s = Math.min(box.h / top.length, 30 * d.dpr)
  top.forEach(([v, i], k) => {
    const y = box.y + k * s
    d.label(box.x + 52 * d.dpr, y + s / 2, WORDS[i]!, k ? COLORS.dim : COLORS.text, 'r')
    rect(d, { x: box.x + 62 * d.dpr, y: y + s * 0.18, w: (box.w - 110 * d.dpr) * v + 1, h: s * 0.64 }, i === r.story.goal[n - 1] ? COLORS.green : k ? [0.35, 0.39, 0.5] : COLORS.red)
    d.label(box.x + 68 * d.dpr + (box.w - 110 * d.dpr) * v, y + s / 2, `${(v * 100).toFixed(0)}%`, COLORS.dim, 'l')
  })
  const best = Array.from({ length: t + 1 }, (_, u) => u).reduce((a, u) => (look(r, t, u) > look(r, t, a) ? u : a), 0)
  const w = (i: number) => WORDS[r.story.tokens[i]!]!
  return [`"${w(t)}" 가 가장 많이 보는 낱말은 "${w(best)}" ${(look(r, t, best) * 100).toFixed(0)}%`, `${values.single ? '한 층짜리 신경망' : `${values.layer}층`}${values.head ? ` · ${values.head}번 머리` : ''} · 낱말을 눌러 보자 · 아래 막대는 다음에 올 답`]
}

const KEYS: { name: string; k: [number, number]; v: Color }[] = [
  { name: '민수는', k: [0.95, 0.25], v: [0.95, 0.4, 0.38] },
  { name: '우산을', k: [0.3, 0.95], v: [0.35, 0.6, 1] },
  { name: '샀다.', k: [-0.85, 0.45], v: [0.45, 0.85, 0.5] },
  { name: '어제', k: [-0.2, -0.9], v: [0.75, 0.5, 0.95] },
]
let ask: [number, number] = [0.55, 1.15]
function drawQuery(d: Draw): Lines {
  const [l, r] = split(area(d), 0.5, 18 * d.dpr)
  const a = fit(l, 1)
  const R = a.w / 3.1
  const [cx, cy] = [a.x + a.w / 2, a.y + a.h / 2]
  const p = d.pointer
  if (p.down && p.x > a.x && p.x < a.x + a.w && p.y > a.y && p.y < a.y + a.h) ask = [(p.x - cx) / R, (cy - p.y) / R]
  rect(d, a, [0.07, 0.08, 0.115])
  d.line(a.x, cy, a.x + a.w, cy, COLORS.grid, 1)
  d.line(cx, a.y, cx, a.y + a.h, COLORS.grid, 1)
  for (const q of KEYS) {
    d.arrow(cx, cy, cx + q.k[0] * R, cy - q.k[1] * R, q.v, 2.5)
    d.label(cx + q.k[0] * R * 1.17, cy - q.k[1] * R * 1.14, q.name, q.v)
  }
  d.arrow(cx, cy, cx + ask[0] * R, cy - ask[1] * R, COLORS.yellow, 4)
  d.label(cx + ask[0] * R, cy - ask[1] * R - 13 * d.dpr, '묻는 말', COLORS.yellow)
  const dot = KEYS.map((q) => q.k[0] * ask[0] + q.k[1] * ask[1])
  const w = softmax(dot.map((v) => v * values.heat))
  const s = r.h / 6
  KEYS.forEach((q, i) => {
    const y = r.y + (i + 0.5) * s
    d.label(r.x + 50 * d.dpr, y, q.name, q.v, 'r')
    d.label(r.x + 98 * d.dpr, y, dot[i]!.toFixed(2), COLORS.dim, 'r')
    const x = r.x + 110 * d.dpr
    const span = r.w - 110 * d.dpr - s * 0.8
    rect(d, { x, y: y - s * 0.22, w: span, h: s * 0.44 }, [0.09, 0.1, 0.14])
    rect(d, { x, y: y - s * 0.22, w: span * w[i]! + 1, h: s * 0.44 }, COLORS.yellow)
    d.label(x + span * w[i]! + (w[i]! > 0.7 ? -6 : 6) * d.dpr, y, `${(w[i]! * 100).toFixed(0)}%`, w[i]! > 0.7 ? [0.1, 0.1, 0.12] : COLORS.text, w[i]! > 0.7 ? 'r' : 'l')
    rect(d, { x: r.x + r.w - s * 0.6, y: y - s * 0.28, w: s * 0.56, h: s * 0.56 }, q.v)
  })
  const got = ([0, 1, 2] as const).map((c) => KEYS.reduce((sum, q, i) => sum + q.v[c] * w[i]!, 0)) as [number, number, number]
  const y = r.y + 4.9 * s
  d.label(r.x + r.w - s * 1.1, y, '섞어서 가져온 것 →', COLORS.text, 'r')
  rect(d, { x: r.x + r.w - s * 0.9, y: y - s * 0.44, w: s * 0.88, h: s * 0.88 }, got)
  return ['묻는 말과 이름표가 비슷한 쪽을 많이 본다', '노란 화살표를 끌어 보자 · 숫자는 내적, 막대는 소프트맥스, 네모의 빛깔이 내용물']
}

function drawTable(d: Draw): Lines {
  const r = read()
  const n = T(r)
  const b = area(d)
  const names = r.story.tokens.map((w) => WORDS[w]!)
  const left = d.compact ? 0 : Math.min(94 * d.dpr, b.w * 0.26)
  const four: Box = { x: b.x + left, y: b.y + 14 * d.dpr, w: b.w - left, h: b.h - 14 * d.dpr }
  // 낮은 화면에서는 네 장을 한 줄로 놓는다
  const u = d.compact ? Math.min(four.w / 4 - 8 * d.dpr, four.h - 4 * d.dpr) : Math.min(four.w / 2, four.h / 2) - 18 * d.dpr
  let note = '밝을수록 많이 본다 · 줄이 보는 낱말, 칸이 보이는 낱말 · 오른쪽 위는 뒤에 올 말이라 막혀 있다'
  for (let k = 0; k < 4; k++) {
    const [layer, head] = [k >> 1, k & 1]
    const x = four.x + (d.compact ? k * (four.w / 4) : head * (u + 16 * d.dpr))
    const y = four.y + (d.compact ? 0 : layer * (u + 24 * d.dpr))
    const m = r.looks[layer]
    if (!m) continue
    const s = u / n
    d.label(x + u / 2, y - 9 * d.dpr, `${layer + 1}층 ${head + 1}번 머리`, COLORS.text)
    for (let t = 0; t < n; t++) for (let c = 0; c < n; c++) {
      const v = m[(head * n + t) * n + c]!
      const q = { x: x + c * s, y: y + t * s, w: s * 0.93, h: s * 0.93 }
      rect(d, q, c > t ? [0.045, 0.05, 0.07] : mix([0.1, 0.11, 0.16], ORANGE, v))
      const p = d.pointer
      if (p.down && c <= t && p.x >= q.x && p.x < q.x + s && p.y >= q.y && p.y < q.y + s) note = `${layer + 1}층 ${head + 1}번 머리: "${names[t]}" 가 "${names[c]}" 를 ${(v * 100).toFixed(0)}% 본다`
    }
    if (!head && !d.compact && s > 9 * d.dpr) names.forEach((w, t) => d.label(x - 7 * d.dpr, y + (t + 0.5) * s, w.replace(' 산 것은?', '…?'), COLORS.dim, 'r'))
  }
  return [`이야기 한 편을 읽는 동안의 어텐션 (${n}×${n} 표 네 장)`, note]
}

const [PN, PD] = [64, 32]
const wave = (t: number, i: number) => (i % 2 ? Math.cos : Math.sin)(t / 200 ** ((i - (i % 2)) / PD))
const waves = pixels(Float32Array.from({ length: PN * PD }, (_, k) => wave(k % PN, Math.floor(k / PN))), (v) => diverge(v * 0.8))
function drawPlace(d: Draw): Lines {
  const b = area(d)
  const p = d.pointer
  const top: Box = { x: b.x, y: b.y, w: b.w, h: b.h * 0.46 }
  if (p.down && p.x > b.x && p.x < b.x + b.w && p.y > b.y) values.spot = Math.min(PN - 1, Math.floor(((p.x - b.x) / b.w) * PN))
  d.image('waves', waves, PN, PD, top)
  const s = b.w / PN
  frameBox(d, { x: b.x + values.spot * s, y: top.y, w: s, h: top.h }, COLORS.yellow, 2.5)
  const g: Box = { x: b.x, y: b.y + b.h * 0.52, w: b.w, h: b.h * 0.42 }
  const c = chart(d, g, [-0.5, PN - 0.5], [-0.2, 1.1], [0, 0.5, 1])
  const same = Array.from({ length: PN }, (_, t) => {
    let sum = 0
    for (let i = 0; i < PD; i++) sum += wave(t, i) * wave(values.spot, i)
    return sum / (PD / 2)
  })
  c.curve(same.map((v, t) => [t, v]), COLORS.yellow, 2.5)
  d.circle(c.X(values.spot), c.Y(1), 5, COLORS.yellow)
  d.label(g.x + g.w / 2, b.y + b.h - 4 * d.dpr, '자리 →', COLORS.dim)
  return [`${values.spot}번 자리의 무늬와 다른 자리의 무늬가 닮은 정도`, '위: 자리마다 다른 물결무늬 (세로 한 줄이 한 자리) · 아래: 가까운 자리일수록 닮았다']
}

function drawStack(d: Draw): Lines {
  const r = read()
  const b = area(d)
  const n = T(r)
  const goal = r.story.goal[n - 1]!
  const said = r.story.tokens.map((w) => WORDS[w]!).filter((w) => /[을를]$/.test(w)).map((w) => WORDS.indexOf(w.slice(0, -1), WORDS.length - 8))
  const names = values.single ? ['낱말 표', '어텐션', 'MLP'] : ['낱말 표', '1층 어텐션', '1층 MLP', '2층 어텐션', '2층 MLP']
  const show = Math.min(names.length - 1, Math.floor((clock * 0.8) % (names.length + 2)))
  const s = b.h / names.length
  const size = 24
  const left = 78 * d.dpr
  const strip = (b.w - left) * 0.42
  const small = Math.min(1, s / d.dpr / 36)
  names.forEach((name, k) => {
    const y = b.y + k * s + s * 0.5
    const on = k <= show
    d.label(b.x + left - 10 * d.dpr, y, name, on ? COLORS.text : COLORS.dim, 'r')
    if (!on) return
    const x = r.trail[k]!.subarray((n - 1) * size)
    const top = 2.2
    for (let i = 0; i < size; i++) rect(d, { x: b.x + left + (i * strip) / size, y: y - s * 0.24, w: (strip / size) * 0.9, h: s * 0.48 }, diverge(Math.max(-1, Math.min(1, x[i]! / top))))
    if (k) d.arrow(b.x + left + strip / 2, y - s * 0.72, b.x + left + strip / 2, y - s * 0.28, COLORS.axis, 1.6)
    // 여기서 바로 답하라고 하면
    const g: Box = { x: b.x + left + strip + 54 * d.dpr, y: y - s * 0.36, w: b.w - left - strip - 92 * d.dpr, h: s * 0.72 }
    said.forEach((w, i) => {
      const v = r.stages[k]![w]!
      if (d.compact && w !== goal) return
      const q = d.compact ? { x: g.x, y: g.y, w: Math.max(1, g.w * v), h: g.h } : { x: g.x, y: g.y + (i * g.h) / 3, w: Math.max(1, g.w * v), h: (g.h / 3) * 0.78 }
      rect(d, q, w === goal ? COLORS.green : [0.35, 0.39, 0.5])
      d.label(g.x - 6 * d.dpr, q.y + q.h / 2, WORDS[w]!, w === goal ? COLORS.text : COLORS.dim, 'r', d.compact ? 1 : Math.max(0.7, small))
      d.label(q.x + q.w + 5 * d.dpr, q.y + q.h / 2, `${(v * 100).toFixed(0)}%`, COLORS.dim, 'l', d.compact ? 1 : Math.max(0.7, small))
    })
  })
  return ['마지막 낱말의 줄이 층을 지나며 고쳐진다', '왼쪽은 숫자 24개 · 오른쪽은 그 자리에서 바로 답하라고 했을 때의 확률']
}

function drawCost(d: Draw): Lines {
  const b = area(d)
  const g: Box = { x: b.x + 46 * d.dpr, y: b.y, w: b.w - 46 * d.dpr, h: b.h - 22 * d.dpr }
  const c = chart(d, g, [1, 6], [0, 12.5], [3, 6, 9, 12])
  const name = (v: number) => (v >= 12 ? `${10 ** (v - 12)}조` : v >= 8 ? `${(10 ** (v - 8)).toLocaleString()}억` : v >= 4 ? `${(10 ** (v - 4)).toLocaleString()}만` : `${(10 ** v).toLocaleString()}`)
  for (const v of [3, 6, 9, 12]) d.label(g.x - 5 * d.dpr, c.Y(v), name(v), COLORS.dim, 'r')
  for (const v of [2, 3, 4, 5]) d.label(c.X(v), g.y + g.h + 11 * d.dpr, name(v), COLORS.dim)
  c.curve([[1, 1], [6, 6]], COLORS.blue, 2.5)
  c.curve([[1, 2], [6, 12]], COLORS.red, 2.5)
  d.label(c.X(4.6), c.Y(4.6) + 34 * d.dpr, '낱말 수에 견주는 셈 (MLP)', COLORS.blue)
  d.label(c.X(3.9), c.Y(7.8) - 26 * d.dpr, '낱말끼리 짝짓는 셈 (어텐션)', COLORS.red, 'r')
  d.circle(c.X(values.tokens), c.Y(values.tokens), 6, COLORS.blue)
  d.circle(c.X(values.tokens), c.Y(values.tokens * 2), 6, COLORS.red)
  const n = Math.round(10 ** values.tokens)
  const all = n * n
  const say = (v: number) => (v >= 1e12 ? `${(v / 1e12).toFixed(1)}조` : v >= 1e8 ? `${(v / 1e8).toFixed(1)}억` : v >= 1e4 ? `${Math.round(v / 1e4).toLocaleString()}만` : v.toLocaleString())
  return [`낱말 ${say(n)}개면 서로 볼 짝이 ${say(all)}개`, '낱말이 10배면 짝은 100배 · 눈금 하나가 1,000배']
}

function drawCurve(d: Draw): Lines {
  const b = area(d)
  const g: Box = { x: b.x + 40 * d.dpr, y: b.y, w: b.w - 40 * d.dpr, h: b.h - 24 * d.dpr }
  const c = chart(d, g, [0, 3200], [0, 105], [33, 66, 100])
  for (const v of [33, 100]) d.label(g.x - 6 * d.dpr, c.Y(v), `${v}%`, COLORS.dim, 'r')
  for (const v of [1000, 2000, 3000]) d.label(c.X(v), g.y + g.h + 12 * d.dpr, `${v.toLocaleString()}걸음`, COLORS.dim)
  const n = Math.min(40, Math.floor((clock * 9) % 60) + 2)
  const line = (v: readonly number[]) => v.slice(0, n).map((y, i): [number, number] => [(i + 1) * 80, y])
  c.curve(line(CURVE.one), ORANGE, 2.5)
  c.curve(line(CURVE.two), COLORS.green, 3)
  d.label(g.x + 14 * d.dpr, g.y + 14 * d.dpr, '두 층', COLORS.green, 'l')
  d.label(g.x + 14 * d.dpr, g.y + 32 * d.dpr, '한 층', ORANGE, 'l')
  d.label(c.X(1000), c.Y(20), '셋 가운데 하나를 찍는 수준', COLORS.dim)
  return ['두 층짜리는 한참 제자리에 있다가 갑자기 깨친다', '처음 보는 이야기 300편을 맞힌 비율 · 한 층짜리는 끝까지 찍기만 한다']
}

export function frame(time: number): void {
  if (!d) return
  const dt = Math.max(0, Math.min(time - last, 0.05))
  last = time
  clock += dt
  d.begin()
  const [title, second] = [drawStory, drawQuery, drawTable, drawPlace, drawStack, drawCost, drawCurve][values.scene]!(d)
  info(d, 0, title)
  info(d, 1, second)
  d.end()
}

export function dispose(): void {
  d?.dispose()
  d = null
}
