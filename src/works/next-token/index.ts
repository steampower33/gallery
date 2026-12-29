// LLM 이 다음 단어를 고르는 법: 이 갤러리의 글을 읽힌 작은 언어 모델이 한 토막씩 써 나간다.
//   words.ts     토막 내기, 세기, 고르기 (글 끝에 실린다)
//   corpus.json  이 갤러리의 글에서 뽑은 문장 · trained.ts 미리 배워 둔 트랜스포머
//   brain.ts     글과 트랜스포머를 차려 놓기
//   index.ts     장면과 그림
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import { escapeHtml, fade, frameBox, info, mix, rect, split, under, type Box } from '../_shared/figure'
import { softmax } from '../attention/transformer'
import { brain } from './brain'
import corpus from './corpus.json'
import notesHtml from './notes.md'
import { LOST } from './trained'
import { cut, draw, guess, shortlist } from './words'
import code from './words.ts?raw'

export const notes = notesHtml.replace('{{code}}', () => escapeHtml(code.trim()))

const values = { scene: 0, model: 5, heat: 0.8, k: 40, p: 1, pace: 3, again: 0, merges: 740, line: 0, step: 6, keep: 1 }

export const params: readonly ParamDef[] = [
  { key: 'scene', label: '장면 (0 써 나가기 · 1 토막 내기 · 2 얼마나 헷갈리나 · 3 고르는 법 · 4 적어 두기)', min: 0, max: 4, step: 1, value: values.scene },
  { key: 'model', label: '모델 (0~4 앞의 몇 토막을 보고 세기 · 5 트랜스포머)', min: 0, max: 5, step: 1, value: values.model },
  { key: 'heat', label: '온도', min: 0, max: 2, step: 0.1, value: values.heat },
  { key: 'k', label: '위에서 몇 개만 (top-k)', min: 1, max: 200, step: 1, value: values.k },
  { key: 'p', label: '더해서 얼마까지만 (top-p)', min: 0.1, max: 1, step: 0.05, value: values.p },
  { key: 'pace', label: '1초에 쓰는 토막 (0 멈춤)', min: 0, max: 12, step: 1, value: values.pace },
  { key: 'again', label: '새로 쓰기 (바꿀 때마다)', min: 0, max: 20, step: 1, value: values.again },
  { key: 'merges', label: '토막 내기: 합친 횟수', min: 0, max: 740, step: 10, value: values.merges },
  { key: 'line', label: '문장 고르기', min: 0, max: 9, step: 1, value: values.line },
  { key: 'step', label: '적어 두기: 지금까지 쓴 토막', min: 1, max: 24, step: 1, value: values.step },
  { key: 'keep', label: '적어 두기 켬', min: 0, max: 1, step: 1, value: values.keep },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 한 토막씩
  cut: { scene: 1 }, // 토막 내기
  count: { model: 1, heat: 1, k: 200 }, // 세어서 맞히기
  long: { scene: 2 }, // 얼마나 헷갈리나
  heat: { scene: 3 }, // 온도
  top: { scene: 3, heat: 1.2, k: 8 }, // 꼬리 자르기
  cache: { scene: 4 }, // 적어 두기
  true: { model: 5, heat: 1, pace: 6 }, // 그럴듯함과 맞음
  free: { model: 3 },
}

let d: Draw | null = null
let last = 0
let clock = 0
let kept: { key: string; list: { id: number; p: number }[]; raw: Float64Array } | null = null

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
  if (['scene', 'model', 'again', 'heat', 'k', 'p'].includes(key)) desk = null
  kept = null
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
function chance(before: readonly number[]): Float64Array {
  const b = brain()
  const V = b.c.vocab.length
  if (values.model < 5) return guess(b.text, before, values.model, V)
  return Float64Array.from(softmax(b.net.forward(before.slice(-48)).subarray(-V)))
}
function next(before: readonly number[]): NonNullable<typeof kept> {
  const key = `${before.length}:${before.slice(-6).join()}:${values.model}:${values.heat}:${values.k}:${values.p}`
  if (kept?.key === key) return kept
  const raw = chance(before)
  return (kept = { key, raw, list: shortlist(raw, { heat: values.heat, k: values.k, p: values.p }) })
}
const say = (t: string) => (t === '\n' ? '(문장 끝)' : t.replaceAll('_', '_'))
const wide = (s: string) => [...s].reduce((a, c) => a + (c.charCodeAt(0) >= 0xac00 ? 13 : 7), 0)

/** 후보 막대. 눌린 줄의 번호를 돌려준다. */
function bars(d: Draw, b: Box, list: readonly { id: number; p: number }[], many: number, pale?: Float64Array): number {
  const { c } = brain()
  const s = Math.min(b.h / many, 34 * d.dpr)
  const top = Math.max(list[0]!.p, 0.02)
  let hit = -1
  list.slice(0, many).forEach((e, i) => {
    const y = b.y + i * s
    const x = b.x + 74 * d.dpr
    const w = b.w - 74 * d.dpr - 44 * d.dpr
    d.label(x - 8 * d.dpr, y + s / 2, say(c.vocab[e.id]!), COLORS.text, 'r')
    if (pale) rect(d, { x, y: y + s * 0.12, w: Math.max(1, (w * Math.min(top, pale[e.id]!)) / top), h: s * 0.76 }, [0.2, 0.22, 0.3])
    rect(d, { x, y: y + s * 0.2, w: Math.max(1, (w * e.p) / top), h: s * 0.6 }, i ? [0.36, 0.5, 0.8] : COLORS.green)
    d.label(x + (w * e.p) / top + 6 * d.dpr, y + s / 2, `${(e.p * 100).toFixed(e.p < 0.1 ? 1 : 0)}%`, COLORS.dim, 'l')
    const p = d.pointer
    if (p.down && p.x > b.x && p.x < b.x + b.w && p.y > y && p.y < y + s) hit = i
  })
  return hit
}

let desk: { out: { id: number; p: number }[]; dice: () => number; due: number; held: boolean; done: number; fresh: number } | null = null
function drawWrite(d: Draw): Lines {
  const { c, all } = brain()
  const s = (desk ??= { out: [], dice: dicer(11 + values.again * 37), due: clock + 1, held: false, done: 0, fresh: 0 })
  const before = [0, ...s.out.map((e) => e.id)]
  const now = next(before)
  const b = area(d)
  const [l, r] = split(b, 0.58, 18 * d.dpr)
  // 쓴 글: 토막마다 칸 하나. 빛깔은 그 토막이 뽑힐 확률이다.
  const h = 28 * d.dpr
  let [x, y] = [l.x, l.y]
  const places: { x: number; y: number; w: number; e: { id: number; p: number } }[] = []
  let line: string[] = []
  for (const e of s.out) {
    const t = c.vocab[e.id]!
    if (!e.id) {
      const whole = line.join('').replaceAll('_', ' ')
      places.push({ x: x + 6 * d.dpr, y, w: -1, e: { id: all.has(whole) ? 1 : 0, p: 0 } })
      line = []
      x = l.x
      y += h * 1.45
      continue
    }
    line.push(t)
    const w = (wide(t.replaceAll('_', '')) + 9) * d.dpr
    const gap = t.startsWith('_') ? 8 * d.dpr : 0
    if (x + w + gap > l.x + l.w) {
      x = l.x
      y += h
    } else x += gap
    places.push({ x, y, w, e })
    x += w + 1.5 * d.dpr
  }
  const lift = Math.max(0, y + h * 1.5 - (l.y + l.h))
  for (const q of places) {
    const yy = q.y - lift
    if (yy < l.y - 1) continue
    if (q.w < 0) {
      d.label(Math.min(q.x, l.x + l.w - 60 * d.dpr), yy + h * 0.42, q.e.id ? '← 글에 있던 문장' : '← 새 문장', q.e.id ? COLORS.dim : COLORS.purple, 'l')
      continue
    }
    rect(d, { x: q.x, y: yy, w: q.w, h: h * 0.84 }, mix([0.36, 0.13, 0.13], [0.12, 0.3, 0.2], Math.min(1, Math.sqrt(q.e.p) * 1.15)))
    d.label(q.x + q.w / 2, yy + h * 0.42, c.vocab[q.e.id]!.replaceAll('_', ''), COLORS.text)
  }
  if (Math.sin(clock * 6) > 0) rect(d, { x: x + 3 * d.dpr, y: y - lift, w: 2.5 * d.dpr, h: h * 0.84 }, COLORS.yellow)
  const many = r.h > 330 * d.dpr ? 12 : 7
  const hit = bars(d, r, now.list, many)
  const put = (e: { id: number; p: number }) => {
    s.out.push(e)
    if (!e.id) {
      s.done++
      const from = s.out.slice(0, -1).map((q) => q.id).lastIndexOf(0) + 1
      if (!all.has(s.out.slice(from, -1).map((q) => c.vocab[q.id]!).join('').replaceAll('_', ' '))) s.fresh++
    }
    if (s.out.length > 160) s.out.splice(0, s.out.findIndex((q) => !q.id) + 1 || 40)
    s.due = clock + 1 / Math.max(0.1, values.pace)
  }
  if (hit >= 0 && !s.held) {
    put(now.list[hit]!)
    s.due = clock + 2.5
  } else if (values.pace && clock > s.due) {
    const id = draw(now.list, s.dice)
    put({ id, p: now.list.find((e) => e.id === id)!.p })
  }
  s.held = d.pointer.down
  const who = values.model === 5 ? '트랜스포머' : values.model ? `앞의 ${values.model}토막을 보고 세기` : '아무것도 안 보고 세기'
  return [`${who} · 후보 ${now.list.length}개 가운데 하나를 뽑는다`, `막대를 눌러 다음 토막을 직접 골라 보자 · 끝낸 문장 ${s.done}개 가운데 새 문장 ${s.fresh}개`]
}

const LINES = ['빛이 표면에 닿으면 여러 방향으로 흩어진다.', '삼각형마다 픽셀의 깊이를 견준다.', '그림자는 빛에서 본 깊이로 만든다.', '물결은 여러 파도를 더해서 만든다.', '뷁쀍은 처음 보는 글자다.']
function drawCut(d: Draw): Lines {
  const { c } = brain()
  const b = area(d)
  const text = LINES[values.line % LINES.length]!
  const parts = cut(c, text, values.merges)
  const h = 36 * d.dpr
  let [x, y] = [b.x, b.y + 10 * d.dpr]
  const tones: Color[] = [[0.2, 0.3, 0.5], [0.42, 0.3, 0.16], [0.2, 0.38, 0.27], [0.38, 0.22, 0.38]]
  parts.forEach((t, i) => {
    const w = (wide(say(t)) + 18) * d.dpr
    if (x + w > b.x + b.w) {
      x = b.x
      y += h * 1.9
    }
    const known = c.index.has(t)
    rect(d, { x, y, w, h }, known ? tones[i % 4]! : [0.45, 0.12, 0.12])
    d.label(x + w / 2, y + h / 2, say(t), COLORS.text)
    d.label(x + w / 2, y + h * 1.3, known ? `${c.index.get(t)}` : '없음', COLORS.dim)
    x += w + 4 * d.dpr
  })
  y += h * 2.4
  // 방금 합친 짝들
  d.label(b.x, y, '합치는 차례', COLORS.dim, 'l')
  y += 24 * d.dpr
  const u = 118 * d.dpr
  const cols = Math.max(2, Math.floor(b.w / u))
  const rows = Math.floor((b.y + b.h - y) / (24 * d.dpr))
  const from = Math.max(0, values.merges - cols * rows)
  corpus.merges.slice(from, Math.max(from + cols * rows, values.merges)).slice(0, cols * rows).forEach((m, i) => {
    const [p, q] = m.split('|') as [string, string]
    const n = from + i
    d.label(b.x + (i % cols) * u, y + Math.floor(i / cols) * 24 * d.dpr, `${n + 1}. ${say(p)} + ${say(q)}`, n < values.merges ? COLORS.text : [0.3, 0.32, 0.4], 'l')
  })
  return [`${text.length}글자가 ${parts.length}토막이 되었다`, `자주 붙어 나오는 짝을 ${values.merges}번 합친 상태 · _ 는 앞의 빈칸 · 아래 숫자가 모델이 보는 것`]
}

function drawLost(d: Draw): Lines {
  const b = area(d)
  const names = ['안 봄', '1토막', '2토막', '3토막', '4토막', '트랜스포머']
  const u = b.w / names.length
  const h = b.h - 46 * d.dpr
  const top = 520
  names.forEach((n, i) => {
    const y0 = b.y + h
    ;[LOST.read[i]!, LOST.fresh[i]!].forEach((v, k) => {
      const w = u * 0.34
      const x = b.x + i * u + u * (k ? 0.5 : 0.14)
      const t = (Math.log(v) / Math.log(top)) * (h - 26 * d.dpr)
      rect(d, { x, y: y0 - t, w, h: t }, k ? (i === 5 ? COLORS.green : COLORS.purple) : [0.33, 0.36, 0.46])
      d.label(x + w / 2, y0 - t - 9 * d.dpr, v < 10 ? v.toFixed(1) : v.toFixed(0), k ? COLORS.text : COLORS.dim)
    })
    d.label(b.x + (i + 0.5) * u, y0 + 14 * d.dpr, d.compact ? n.replace('트랜스포머', '트랜스') : n, COLORS.dim)
  })
  d.label(b.x + b.w / 2, b.y + b.h - 6 * d.dpr, '회색: 읽은 글 · 빛깔: 처음 보는 글 (낮을수록 좋다)', COLORS.dim)
  return ['다음 토막을 몇 개 가운데서 헷갈리나', '세로는 비율 눈금 · 1,400개 가운데 아무거나 찍으면 1,400']
}

const HEADS = ['그림자는', '빛이 표면에', '이 장의', '가까운 물체', '픽셀마다', '물결', '삼각형', '그래서', '두 점', '카메라']
function drawTaste(d: Draw): Lines {
  const { c } = brain()
  const text = HEADS[values.line]!
  const ids = [0, ...cut(c, text).map((t) => c.index.get(t)!)]
  const n = next(ids)
  const b = area(d)
  // 온도 1 일 때를 옅게 깔아 견준다
  const plain = shortlist(n.raw, { heat: 1, k: 1400, p: 1 })
  const kept = new Map(n.list.map((e) => [e.id, e.p]))
  const many = Math.min(24, Math.floor(b.h / (22 * d.dpr)))
  bars(d, b, plain.slice(0, many).map((e) => ({ id: e.id, p: kept.get(e.id) ?? 0 })), many, n.raw)
  return [`"${text}" 다음에 올 것 · 남은 후보 ${n.list.length.toLocaleString()}개`, `온도 ${values.heat.toFixed(1)} · 옅은 막대가 모델이 낸 확률, 진한 막대가 뽑을 확률`]
}

function drawKeep(d: Draw): Lines {
  const b = area(d)
  const N = 24
  const n = values.step
  const s = Math.min(b.w / N, (b.h - (d.compact ? 0 : 40) * d.dpr) / N)
  const ox = d.compact ? b.x : b.x + (b.w - s * N) / 2
  const sweep = (clock * 1.2) % 1.4
  let work = 0
  for (let t = 0; t < N; t++) for (let u = 0; u <= t; u++) {
    const on = t < n
    const fresh = on && (!values.keep || t === n - 1)
    if (fresh) work++
    const lit = fresh && sweep < 1 && Math.abs(u / Math.max(1, n) - sweep) < 0.16
    rect(d, { x: ox + u * s, y: b.y + t * s, w: s * 0.92, h: s * 0.92 }, !on ? [0.085, 0.09, 0.13] : fresh ? mix(ORANGE, [1, 1, 1], lit ? 0.4 : 0) : [0.17, 0.25, 0.4])
  }
  if (values.keep) frameBox(d, { x: ox, y: b.y + (n - 1) * s, w: n * s, h: s * 0.92 }, COLORS.yellow, 2)
  let sum = 0
  for (let k = 1; k <= n; k++) sum += values.keep ? k : (k * (k + 1)) / 2
  const tx = ox + s * N * (d.compact ? 1 : 0.72)
  const side = d.compact ? 'l' : 'c'
  d.label(tx, b.y + s * N * 0.2, '주황: 지금 셈하는 짝', ORANGE, side)
  d.label(tx, b.y + s * N * 0.2 + 20 * d.dpr, '파랑: 적어 둔 것을 쓴다', fade(COLORS.blue, 1), side)
  return [`${n}번째 토막을 쓰려고 짝 ${work}개를 셈한다 · 지금까지 모두 ${sum.toLocaleString()}개`, values.keep ? '앞 토막들의 이름표와 내용을 적어 두면 새 줄 하나만 셈하면 된다' : '적어 두지 않으면 한 토막마다 처음부터 다시 셈한다']
}

export function frame(time: number): void {
  if (!d) return
  const dt = Math.max(0, Math.min(time - last, 0.05))
  last = time
  clock += dt
  d.begin()
  const [title, second] = [drawWrite, drawCut, drawLost, drawTaste, drawKeep][values.scene]!(d)
  info(d, 0, title)
  info(d, 1, second)
  d.end()
}

export function dispose(): void {
  d?.dispose()
  d = null
}
