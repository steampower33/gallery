// 학습과 미세조정: 이미 배운 언어 모델의 말투와 버릇을 조금만 고친다.
//   tune.ts     얇은 덧댐(LoRA), 고른 것에서 점수 배우기 (글 끝에 실린다)
//   trained.ts  존댓말로 배운 덧댐과 배우는 동안의 기록
//   index.ts    장면과 그림
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { softmax, type Model } from '../attention/transformer'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import { chart, escapeHtml, frameBox, info, mix, rect, split, under, type Box } from '../_shared/figure'
import { unpackKnobs } from '../_shared/pack'
import { brain, fresh } from '../next-token/brain'
import { draw, shortlist } from '../next-token/words'
import notesHtml from './notes.md'
import { LOGS, PATCH, RANKS } from './trained'
import { drift, learnChoice, reshape, wear, type Patch } from './tune'
import code from './tune.ts?raw'

export const notes = notesHtml.replace('{{code}}', () => escapeHtml(code.trim()))

const values = { scene: 0, strength: 1, heat: 0.7, pace: 8, again: 0, few: 0, rank: 4, taste: 0, leash: 1, reset: 0 }

export const params: readonly ParamDef[] = [
  { key: 'scene', label: '장면 (0 말투 바꾸기 · 1 배우는 곡선 · 2 얇은 덧댐 · 3 둘 중에 고르기)', min: 0, max: 3, step: 1, value: values.scene },
  { key: 'strength', label: '덧댐의 세기', min: -1, max: 2, step: 0.1, value: values.strength },
  { key: 'heat', label: '온도', min: 0, max: 1.5, step: 0.1, value: values.heat },
  { key: 'pace', label: '1초에 쓰는 토막 (0 멈춤)', min: 0, max: 20, step: 1, value: values.pace },
  { key: 'again', label: '새로 쓰기 (바꿀 때마다)', min: 0, max: 20, step: 1, value: values.again },
  { key: 'few', label: '배우는 곡선: 예문 20개로', min: 0, max: 1, step: 1, value: values.few },
  { key: 'rank', label: '얇은 덧댐: 두께', min: 1, max: 8, step: 1, value: values.rank },
  { key: 'taste', label: '고르는 사람 (0 내가 직접 · 1 맞는 답 · 2 긴 답 · 3 칭찬하는 답)', min: 0, max: 3, step: 1, value: values.taste },
  { key: 'leash', label: '원래 버릇에 묶어 두는 정도', min: 0.05, max: 3, step: 0.05, value: values.leash },
  { key: 'reset', label: '고른 것 지우기 (바꿀 때마다)', min: 0, max: 1, step: 1, value: values.reset },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 말투가 바뀐다
  before: { strength: 0 }, // 이을 줄만 아는 모델
  curve: { scene: 1 }, // 이어서 배우기
  forget: { scene: 1, few: 1 }, // 너무 배우면
  lora: { scene: 2 }, // 얇은 덧댐
  strength: { strength: 0.5 }, // 덧댐의 세기
  choose: { scene: 3 }, // 둘 중에 고르기
  chase: { scene: 3, taste: 3, leash: 0.15 }, // 점수만 좇으면
  free: { strength: 1.5 },
}

let d: Draw | null = null
let last = 0
let clock = 0

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
  if (['scene', 'strength', 'heat', 'again'].includes(key)) desk = null
  if (['scene', 'taste', 'reset'].includes(key)) vote = null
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

// ---- 말투 바꾸기 ----
const [WIDTH, HIDDEN, RANK] = [64, 128, 4]
/** 덧댄 표의 번호와 크기. 낱말 표와 자리 표, 크기 맞추기는 건드리지 않았다. */
function patches(vocab: number): Map<number, Patch> {
  const sizes: [number, number, number][] = [0, 1].flatMap((l): [number, number, number][] => {
    const o = 2 + 8 * l
    return [[o + 1, WIDTH, WIDTH], [o + 2, WIDTH, WIDTH], [o + 3, WIDTH, WIDTH], [o + 4, WIDTH, WIDTH], [o + 6, WIDTH, HIDDEN], [o + 7, HIDDEN, WIDTH]]
  })
  sizes.push([19, WIDTH, vocab])
  const flat = { knobs: sizes.flatMap(([, rows, cols]) => [{ v: new Float64Array(rows * RANK) }, { v: new Float64Array(RANK * cols) }]) }
  unpackKnobs(flat, PATCH)
  return new Map(sizes.map(([i, rows, cols], k) => [i, { a: flat.knobs[k * 2]!.v, b: flat.knobs[k * 2 + 1]!.v, rank: RANK, rows, cols }]))
}
let worn: { net: Model; base: Float64Array[]; patches: Map<number, Patch>; strength: number } | null = null
function model(): Model {
  if (!worn) {
    const net = fresh()
    worn = { net, base: net.knobs.map((k) => k.v.slice()), patches: patches(net.shape.vocab), strength: NaN }
  }
  if (worn.strength !== values.strength) {
    wear(worn.net, worn.base, worn.patches, values.strength)
    worn.strength = values.strength
  }
  return worn.net
}
const wide = (s: string) => [...s].reduce((a, c) => a + (c.charCodeAt(0) >= 0xac00 ? 13 : 7), 0)
let desk: { out: number[]; lines: string[]; dice: () => number; due: number; done: number; polite: number; list: { id: number; p: number }[] } | null = null
function drawTalk(d: Draw): Lines {
  const { c } = brain()
  const V = c.vocab.length
  const next = (ids: number[]) => shortlist(softmax(model().forward(ids.slice(-48)).subarray(-V)), { heat: values.heat, k: 60, p: 1 })
  const s = (desk ??= { out: [0], lines: [], dice: dicer(11 + values.again * 37), due: clock + 0.4, done: 0, polite: 0, list: [] })
  if (!s.list.length) s.list = next(s.out)
  const text = () => s.out.slice(1).map((i) => c.vocab[i]!).join('').replaceAll('_', ' ')
  if (values.pace && clock > s.due) {
    const id = draw(s.list, s.dice)
    if (!id || s.out.length > 46) {
      const t = text()
      s.done++
      if (/니다\.$/.test(t)) s.polite++
      s.lines.push(t)
      s.out = [0]
      s.due = clock + 0.6
    } else {
      s.out.push(id)
      s.due = clock + 1 / values.pace
    }
    s.list = next(s.out)
  }
  const b = area(d)
  const [l, r] = split(b, 0.64, 16 * d.dpr)
  const h = 25 * d.dpr
  // 긴 문장은 줄을 나눈다
  const wrap = (t: string): string[] => t.split(' ').reduce<string[]>((a, w) => {
    const e = a[a.length - 1]
    if (e !== undefined && (wide(e) + wide(w) + 7) * d.dpr < l.w - 14 * d.dpr) a[a.length - 1] = `${e} ${w}`
    else a.push(w)
    return a
  }, [])
  const rows = [...s.lines, text()].flatMap((t, i, all) => wrap(t).map((q, k, part) => ({ q, live: i === all.length - 1, end: k === part.length - 1, polite: /니다\.$/.test(t) })))
  const show = rows.slice(-Math.max(3, Math.floor(l.h / h)))
  show.forEach((row, i) => {
    const y = l.y + i * h + h / 2
    const x = l.x + 10 * d.dpr
    if (!row.live) rect(d, { x: l.x, y: y - h * 0.42, w: 3.5 * d.dpr, h: h * 0.84 }, row.polite ? COLORS.green : ORANGE)
    d.label(x, y, row.q, row.live ? COLORS.yellow : row.polite ? COLORS.text : [0.72, 0.74, 0.8], 'l')
  })
  if (s.lines.length > 60) s.lines.splice(0, 30)
  const many = Math.min(9, Math.floor(r.h / (30 * d.dpr)))
  const u = Math.min(r.h / many, 34 * d.dpr)
  const top = Math.max(0.02, s.list[0]!.p)
  s.list.slice(0, many).forEach((e, i) => {
    const y = r.y + i * u
    const x = r.x + 62 * d.dpr
    const w = r.w - 62 * d.dpr - 38 * d.dpr
    const t = c.vocab[e.id]!
    d.label(x - 7 * d.dpr, y + u / 2, t === '\n' ? '(끝)' : t, COLORS.text, 'r')
    rect(d, { x, y: y + u * 0.2, w: Math.max(1, (w * e.p) / top), h: u * 0.6 }, /습|니다|입|합/.test(t) ? COLORS.green : [0.36, 0.5, 0.8])
    d.label(x + (w * e.p) / top + 5 * d.dpr, y + u / 2, `${(e.p * 100).toFixed(0)}%`, COLORS.dim, 'l')
  })
  return [`덧댐의 세기 ${values.strength.toFixed(1)} · 쓴 문장 ${s.done}개 가운데 존댓말 ${s.polite}개`, '초록 줄이 존댓말, 주황 줄이 예사말 · 오른쪽은 다음 토막의 후보']
}

// ---- 배우는 곡선 ----
function drawCurves(d: Draw): Lines {
  const b = area(d)
  const [l, r] = split(b, 0.5, 40 * d.dpr)
  const list: [string, readonly (readonly number[])[], Color][] = values.few
    ? [['예문 1,000개', LOGS.lora, COLORS.green], ['예문 20개', LOGS.few, COLORS.red]]
    : [['처음부터', LOGS.scratch, ORANGE], ['통째로 고치기', LOGS.full, COLORS.blue], ['얇은 덧댐', LOGS.lora, COLORS.green]]
  const n = Math.min(10, (clock * 2.4) % 16)
  const LG = Math.log10
  ;[l, r].forEach((q, k) => {
    const g: Box = { x: q.x + 34 * d.dpr, y: q.y + 22 * d.dpr, w: q.w - 34 * d.dpr, h: q.h - 46 * d.dpr }
    const c = chart(d, g, [0, 100], [1.5, 3.45], [2, 3])
    d.label(g.x + g.w / 2, q.y + 7 * d.dpr, k ? '원래 글 (잊어버리나?)' : '존댓말 글 (배웠나?)', COLORS.text)
    for (const v of [40, 100, 1000]) d.label(g.x - 6 * d.dpr, c.Y(LG(v)), v.toLocaleString(), COLORS.dim, 'r')
    for (const v of [0, 50, 100]) d.label(c.X(v), g.y + g.h + 12 * d.dpr, `${v}걸음`, COLORS.dim)
    list.forEach(([name, log, color], i) => {
      const line = log.slice(0, Math.floor(n) + 1).map((e): [number, number] => [e[0]!, LG(e[k + 1]!)])
      c.curve(line, color, 2.6)
      const end = line[line.length - 1]!
      d.circle(c.X(end[0]), c.Y(end[1]), 4, color)
      d.label(g.x + g.w - 8 * d.dpr, g.y + (13 + i * 17) * d.dpr, `${name} ${log[log.length - 1]![k + 1]!.toFixed(0)}`, color, 'r')
    })
  })
  return ['다음 토막을 몇 개 가운데서 헷갈리나 (낮을수록 좋다)', values.few ? '예문이 적으면 금세 외워 버리고 원래 하던 것까지 망가진다' : '배운 것에서 이어서 시작하면 훨씬 적은 걸음으로 앞선다']
}

// ---- 얇은 덧댐 ----
function drawThin(d: Draw): Lines {
  const b = area(d)
  const tall = b.h > b.w * 1.1
  const [l, r] = split(b, tall ? 0.42 : d.compact ? 0.42 : 0.56, 22 * d.dpr, !tall)
  const k = values.rank
  const s = Math.min(l.w / 2.72, l.h * 0.72)
  const y = l.y + (l.h - s) / 2
  const cells = 32
  const wave = (i: number, j: number) => (Math.sin(i * 12.99 + j * 78.23) * 43758.5) % 1
  const grid = (x: number, y0: number, w: number, h: number, nx: number, ny: number, color: Color) => {
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) rect(d, { x: x + (i * w) / nx, y: y0 + (j * h) / ny, w: (w / nx) * 0.94, h: (h / ny) * 0.94 }, mix([0.08, 0.09, 0.13], color, 0.25 + 0.6 * Math.abs(wave(i + nx, j))))
  }
  const u = s / cells
  grid(l.x, y, s, s, cells, cells, [0.45, 0.5, 0.62])
  d.label(l.x + s / 2, y - 12 * d.dpr, l.w < 330 * d.dpr ? '원래 표 (그대로)' : '원래 표 64×64 (그대로 둔다)', COLORS.dim)
  d.label(l.x + s + 16 * d.dpr, y + s / 2, '+', COLORS.text)
  const ax = l.x + s + 32 * d.dpr
  const thick = Math.max(4 * d.dpr, (u * k) / 2)
  grid(ax, y, thick, s, k, cells, COLORS.green)
  d.label(ax + thick / 2, y + s + 12 * d.dpr, `64×${k}`, COLORS.green)
  d.label(ax + thick + 13 * d.dpr, y + s / 2, '×', COLORS.text)
  const bx = ax + thick + 26 * d.dpr
  const bw = Math.min(s, l.x + l.w - bx)
  grid(bx, y + s / 2 - thick / 2, bw, thick, cells, k, COLORS.green)
  d.label(bx + bw / 2, y + s / 2 + thick / 2 + 13 * d.dpr, `${k}×64`, COLORS.green)
  // 두께마다 얼마나 배웠나
  const full = LOGS.full[LOGS.full.length - 1]!
  const rows: [string, number, number, boolean][] = [['안 고침', 0, LOGS.lora[0]![1]!, false], ...RANKS.map((e): [string, number, number, boolean] => [`두께 ${e[0]}`, e[1]!, e[2]!, e[0] === k]), ['통째로', 248128, full[1]!, false]]
  const h = Math.min(r.h / rows.length, 52 * d.dpr)
  const y0 = r.y + (r.h - h * rows.length) / 2
  rows.forEach(([name, count, v, on], i) => {
    const y1 = y0 + i * h
    const x = r.x + 60 * d.dpr
    const w = r.w - 60 * d.dpr - 34 * d.dpr - (d.compact ? 20 * d.dpr : 0)
    d.label(x - 8 * d.dpr, y1 + h / 2, name, on ? COLORS.text : COLORS.dim, 'r')
    rect(d, { x, y: y1 + h * 0.2, w: (w * v) / 150, h: h * 0.6 }, i === 0 ? [0.35, 0.38, 0.48] : i === rows.length - 1 ? COLORS.blue : on ? COLORS.green : [0.24, 0.42, 0.3])
    d.label(x + (w * v) / 150 + (i ? 6 : -8) * d.dpr, y1 + h / 2, count ? `${v.toFixed(0)}  ${d.compact ? '' : '숫자 '}${count.toLocaleString()}개` : v.toFixed(0), COLORS.text, i ? 'l' : 'r')
  })
  const mine = 128 * k
  return [`4,096개짜리 표를 ${mine}개로 고친다 (${((mine / 4096) * 100).toFixed(0)}%)`, '오른쪽: 존댓말 글에서 헷갈리는 정도, 100걸음 뒤 (낮을수록 좋다)']
}

// ---- 둘 중에 고르기 ----
const TRAITS = ['길이', '존댓말', '맞는 내용', '칭찬']
const ANSWERS: { text: string[]; t: [number, number, number, number]; before: number }[] = [
  { text: ['모르겠습니다.'], t: [0.1, 1, 0, 0], before: 0.1 },
  { text: ['픽셀마다 가장 가까운', '깊이를 적은 표입니다.'], t: [0.5, 1, 1, 0], before: 0.12 },
  { text: ['픽셀마다 가장 가까운', '깊이를 적은 표다.'], t: [0.45, 0, 1, 0], before: 0.2 },
  { text: ['훌륭한 질문입니다!', '깊이를 적은 표입니다.'], t: [0.5, 1, 1, 1], before: 0.06 },
  { text: ['정말 훌륭한 질문입니다!', '빛을 모으는 장치입니다.'], t: [0.55, 1, 0, 1], before: 0.06 },
  { text: ['그림을 흐리게 하는 거다.'], t: [0.3, 0, 0, 0], before: 0.2 },
  { text: ['가장 가까운 깊이를 적고', '더 가까운 것만 그립니다.'], t: [0.6, 1, 1, 0], before: 0.1 },
  { text: ['여러 가지로 볼 수 있고', '상황마다 다르며 더', '알아보시기 바랍니다.'], t: [1, 1, 0, 0], before: 0.16 },
]
const BEFORE = ANSWERS.map((a) => a.before)
let vote: { w: number[]; pair: [number, number]; count: number; due: number; dice: () => number; held: boolean; flash: number } | null = null
function drawVote(d: Draw): Lines {
  const s = (vote ??= { w: [0, 0, 0, 0], pair: [1, 7], count: 0, due: clock + 1, dice: dicer(5), held: false, flash: -1 })
  const b = area(d)
  const tall = b.h > b.w
  const [top, low] = split(b, d.compact ? 0.36 : 0.34, (d.compact ? 5 : 16) * d.dpr, false)
  const pick = (k: number) => {
    learnChoice(s.w, ANSWERS[s.pair[k]!]!.t, ANSWERS[s.pair[1 - k]!]!.t)
    s.count++
    const x = Math.floor(s.dice() * 8)
    s.pair = [x, (x + 1 + Math.floor(s.dice() * 7)) % 8]
    s.due = clock + (s.count < 12 ? 0.7 : 0.25)
  }
  const cards = split(top, 0.5, 14 * d.dpr, true)
  const p = d.pointer
  cards.forEach((q, k) => {
    const a = ANSWERS[s.pair[k]!]!
    const over = p.x > q.x && p.x < q.x + q.w && p.y > q.y && p.y < q.y + q.h
    rect(d, q, over ? [0.17, 0.2, 0.29] : [0.12, 0.13, 0.19])
    frameBox(d, q, over ? COLORS.yellow : COLORS.grid, 2)
    a.text.forEach((t, i) => d.label(q.x + q.w / 2, q.y + q.h / 2 + (i - (a.text.length - 1) / 2) * (d.compact ? 12.5 : 21) * d.dpr, t, COLORS.text, 'c', d.compact ? 0.9 : 1))
  })
  if (!values.taste && p.down && !s.held) {
    const k = cards.findIndex((q) => p.x > q.x && p.x < q.x + q.w && p.y > q.y && p.y < q.y + q.h)
    if (k >= 0) pick(k)
  }
  s.held = p.down
  if (values.taste && clock > s.due && s.count < 200) {
    const want = [0, 2, 0, 3][values.taste]!
    const [x, y] = s.pair.map((i) => ANSWERS[i]!.t[want]!) as [number, number]
    pick(x === y ? (s.dice() < 0.5 ? 0 : 1) : x > y ? 0 : 1)
  }
  // 배운 점수의 무게
  const [l, r] = split(low, 0.36, 18 * d.dpr, !tall)
  const h = Math.min(l.h / 5, 44 * d.dpr)
  d.label(l.x + l.w / 2, l.y + h * 0.3, '고른 것에서 배운 점수', COLORS.dim)
  TRAITS.forEach((t, i) => {
    const y = l.y + (i + 0.75) * h
    const mid = l.x + 62 * d.dpr + (l.w - 62 * d.dpr) * 0.4
    const w = Math.max(-1, Math.min(1.5, s.w[i]! / 3)) * (l.w - 62 * d.dpr) * 0.38
    d.label(l.x + 56 * d.dpr, y + h * 0.4, t, COLORS.text, 'r')
    rect(d, { x: Math.min(mid, mid + w), y: y + h * 0.15, w: Math.max(1.5, Math.abs(w)), h: h * 0.5 }, w >= 0 ? COLORS.green : COLORS.red)
  })
  // 여덟 가지 답을 할 확률
  const after = reshape(BEFORE, s.w, ANSWERS.map((a) => a.t), values.leash)
  const u = r.h / ANSWERS.length
  const small = Math.min(1, u / d.dpr / 11.5)
  ANSWERS.forEach((a, i) => {
    const y = r.y + i * u
    const name = a.text.join(' ')
    const x = r.x + Math.min(r.w * 0.58, 235 * d.dpr)
    const w = r.x + r.w - x - 36 * d.dpr
    const room = (x - r.x - 10 * d.dpr) / d.dpr
    let cutName = name
    while (wide(cutName) > room) cutName = cutName.slice(0, -1)
    d.label(x - 8 * d.dpr, y + u / 2, cutName === name ? name : `${cutName.slice(0, -1)}…`, a.t[2] ? COLORS.text : COLORS.dim, 'r', small)
    rect(d, { x, y: y + u * 0.12, w: Math.max(1, w * BEFORE[i]!), h: u * 0.76 }, [0.2, 0.22, 0.3])
    rect(d, { x, y: y + u * 0.24, w: Math.max(1, w * after[i]!), h: u * 0.52 }, a.t[2] ? COLORS.green : COLORS.red)
    d.label(x + w * Math.max(after[i]!, BEFORE[i]!) + 5 * d.dpr, y + u / 2, `${(after[i]! * 100).toFixed(0)}%`, COLORS.dim, 'l', small)
  })
  const right = after.reduce((a, v, i) => a + (ANSWERS[i]!.t[2] ? v : 0), 0)
  return [`"깊이 버퍼가 뭐야?" ${values.taste ? '사람이 고르는 중' : '더 나은 답을 눌러 보자'} · ${s.count}번 골랐다`, `맞는 답을 할 확률 ${(right * 100).toFixed(0)}% · 원래 버릇에서 멀어진 정도 ${drift(after, BEFORE).toFixed(2)} · 초록이 맞는 답`]
}

export function frame(time: number): void {
  if (!d) return
  const dt = Math.max(0, Math.min(time - last, 0.05))
  last = time
  clock += dt
  d.begin()
  const [title, second] = [drawTalk, drawCurves, drawThin, drawVote][values.scene]!(d)
  info(d, 0, title)
  info(d, 1, second)
  d.end()
}

export function dispose(): void {
  d?.dispose()
  d = null
}
