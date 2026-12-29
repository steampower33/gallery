// 특징점 매칭: 두 사진에서 같은 점을 찾아 잇고, 틀린 짝을 걸러 내고, 사진을 이어 붙인다.
//   match.ts              모서리, 비트로 적기, 짝짓기, RANSAC (글 끝에 실린다)
//   ../_shared/picture.ts 연습용 사진
//   index.ts              장면과 그림
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import { chart, escapeHtml, fade, fit, frameBox, gray, info, mix, pixels, rect, split, under, type Box } from '../_shared/figure'
import { eye, grain, photograph, read, tilt, type Eye } from '../_shared/picture'
import { warp, type M3, type V2 } from '../camera-model/camera'
import { bell, twice, type Picture } from '../edge-detection/filter'
import { align, apart, cornerness, detect, match, vote, type Corner, type Link, type Pair } from './match'
import code from './match.ts?raw'
import notesHtml from './notes.md'

export const notes = notesHtml.replace('{{code}}', () => escapeHtml(code.trim()))

const values = { scene: 0, stage: 2, roll: 10, turning: 1, noise: 0.01, ratio: 0.8, count: 150, wrong: 0.5, tries: 40, feather: 1, where: 2 }

export const params: readonly ParamDef[] = [
  { key: 'scene', label: '장면 (0 짝짓기 · 1 창 밀기 · 2 모서리 · 3 비트로 적기 · 4 줄 맞추기 · 5 이어 붙이기)', min: 0, max: 5, step: 1, value: values.scene },
  { key: 'stage', label: '짝짓기 (0 가장 닮은 것 · 1 헷갈리는 것 버리기 · 2 RANSAC)', min: 0, max: 2, step: 1, value: values.stage },
  { key: 'roll', label: '둘째 사진을 기울인 각', min: 0, max: 60, step: 5, value: values.roll },
  { key: 'turning', label: '무늬의 방향 맞추기', min: 0, max: 1, step: 1, value: values.turning },
  { key: 'noise', label: '사진의 지지직거림', min: 0, max: 0.06, step: 0.01, value: values.noise },
  { key: 'ratio', label: '첫째와 둘째의 비 (이보다 크면 버린다)', min: 0.5, max: 1, step: 0.05, value: values.ratio },
  { key: 'count', label: '모서리 수', min: 10, max: 150, step: 10, value: values.count },
  { key: 'where', label: '창의 자리 (0 벽 · 1 액자의 변 · 2 액자의 모서리)', min: 0, max: 2, step: 1, value: values.where },
  { key: 'wrong', label: '줄 맞추기: 엉뚱한 점의 비율', min: 0, max: 0.9, step: 0.05, value: values.wrong },
  { key: 'tries', label: '줄 맞추기: 뽑아 본 횟수', min: 1, max: 200, step: 1, value: values.tries },
  { key: 'feather', label: '이어 붙이기: 겹친 곳을 서서히 섞기', min: 0, max: 1, step: 1, value: values.feather },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 같은 점 찾기
  window: { scene: 1 }, // 창을 밀어 본다
  corner: { scene: 2, count: 60 }, // 모서리를 고른다
  bits: { scene: 3 }, // 무늬를 비트로 적는다
  turn: { stage: 1, roll: 30, turning: 0 }, // 사진이 돌아가면
  near: { stage: 0 }, // 가장 닮은 것끼리
  ratio: { stage: 1 }, // 헷갈리면 버린다
  line: { scene: 4 }, // 조금만 뽑아 본다
  sure: { stage: 2, roll: 30, noise: 0.03 }, // 투표로 가른다
  pano: { scene: 5 }, // 이어 붙인다
  free: { roll: 20, noise: 0.02 },
}

let d: Draw | null = null
let last = 0
let clock = 0
const SPOTS = [{ x: 60, y: 28 }, { x: 125, y: 26 }, { x: 102, y: 26 }]
let spot = SPOTS[2]!
let chosen = 0

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
  if (key === 'where') spot = SPOTS[value]!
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

/** 값이 바뀌었을 때만 다시 셈한다 */
function keep<T>(make: () => T, key: () => string): () => T {
  let old = ''
  let got: T | null = null
  return () => {
    const k = key()
    if (got === null || k !== old) [old, got] = [k, make()]
    return got
  }
}

const [W, H, F] = [200, 150, 150]
const LEFT = eye([0, 1.3, -0.25], -0.16, 0.16)
const right = (): Eye => tilt(eye([0, 1.3, -0.25], 0.16, 0.12), (values.roll * Math.PI) / 180)
const rawLeft = keep(() => photograph(W, H, F, LEFT, 0.5).gray, () => 'left')
const rawRight = keep(() => photograph(W, H, F, right(), 0.5).gray, () => `${values.roll}`)
interface Shot { p: Picture; soft: Picture; rgba: Uint8ClampedArray<ArrayBuffer> }
const shot = (g: Float32Array, seed: number): Shot => {
  const p = { w: W, h: H, v: values.noise ? grain(g, values.noise, seed) : g }
  return { p, soft: twice(p, bell(2)), rgba: pixels(p.v) }
}
const one = keep(() => shot(rawLeft(), 3), () => `${values.noise}`)
// 둘째 사진은 조금 어둡게 찍혔다
const two = keep(() => shot(rawRight().map((v) => v * 0.85), 5), () => `${values.noise},${values.roll}`)
const cornersA = keep(() => detect(one().p, values.count, values.turning > 0), () => [values.noise, values.count, values.turning].join())
const cornersB = keep(() => detect(two().p, values.count, values.turning > 0), () => [values.noise, values.count, values.turning, values.roll].join())
/** 답을 아는 까닭: 두 카메라가 한자리에서 돌기만 했으니, 왼쪽 픽셀이 오른쪽 어디로 가는지 바로 나온다 */
function truth(x: number, y: number): V2 {
  const e = right()
  const [u, v] = [(x - W / 2) / F, (y - H / 2) / F]
  const g = [0, 1, 2].map((i) => LEFT.rows[0][i]! * u + LEFT.rows[1][i]! * v + LEFT.rows[2][i]!)
  const q = e.rows.map((r) => r[0] * g[0]! + r[1] * g[1]! + r[2] * g[2]!)
  return [(F * q[0]!) / q[2]! + W / 2, (F * q[1]!) / q[2]! + H / 2]
}
const right2 = (m: Pair): boolean => {
  const [p, q] = [cornersA()[m.a]!, cornersB()[m.b]!]
  const t = truth(p.x, p.y)
  return Math.hypot(t[0] - q.x, t[1] - q.y) < 2.5
}
const paired = keep(() => {
  const [A, B] = [cornersA(), cornersB()]
  const all = match(A, B, values.stage === 0 && values.scene !== 5 ? 1 : values.ratio)
  const links = all.map((m): Link => [[A[m.a]!.x, A[m.a]!.y], [B[m.b]!.x, B[m.b]!.y]])
  const got = align(links, 300, 2.5, dicer(9))
  const inside = new Set(got?.inside)
  return { all, H: got?.H ?? null, inside: all.filter((_, i) => inside.has(links[i]!)) }
}, () => [values.noise, values.count, values.turning, values.roll, values.ratio, values.stage, values.scene].join())

function drawPair(d: Draw): Lines {
  const [l, r] = split(area(d), 0.5, 8 * d.dpr)
  const [a, b] = [fit(l, W / H), fit(r, W / H)]
  d.image('one', one().rgba, W, H, a)
  d.image('two', two().rgba, W, H, b)
  const { all, inside } = paired()
  const shown = values.stage === 2 ? inside : all
  const [A, B] = [cornersA(), cornersB()]
  const k = a.w / W
  let good = 0
  // 틀린 짝을 먼저, 맞은 짝을 위에
  for (const pass of [false, true])
    for (const m of shown) {
      const ok = right2(m)
      if (ok !== pass) continue
      if (ok) good++
      const [p, q] = [A[m.a]!, B[m.b]!]
      const c = ok ? COLORS.green : COLORS.red
      d.line(a.x + (p.x + 0.5) * k, a.y + (p.y + 0.5) * k, b.x + (q.x + 0.5) * k, b.y + (q.y + 0.5) * k, fade(c, ok ? 0.55 : 0.4), 1.2)
      d.circle(a.x + (p.x + 0.5) * k, a.y + (p.y + 0.5) * k, 2.6, c)
      d.circle(b.x + (q.x + 0.5) * k, b.y + (q.y + 0.5) * k, 2.6, c)
    }
  frameBox(d, a, COLORS.grid)
  frameBox(d, b, COLORS.grid)
  const how = ['가장 닮은 것끼리 모두', '헷갈리는 짝을 버린 뒤', 'RANSAC 이 고른 짝'][values.stage]
  return [`${how} · ${shown.length}쌍 가운데 ${good}쌍이 맞다`, `둘째 사진을 ${values.roll}도 기울였다 · 초록은 맞은 짝, 빨강은 틀린 짝`]
}

const PATCH = 4 // 창의 반쪽
const REACH = 7 // 밀어 보는 거리
function drawWindow(d: Draw): Lines {
  const b = area(d)
  const [l, r] = split(b, 0.52, 14 * d.dpr)
  const a = fit(l, W / H)
  const p = d.pointer
  if (p.down && p.x > a.x && p.x < a.x + a.w && p.y > a.y && p.y < a.y + a.h) spot = { x: Math.floor(((p.x - a.x) / a.w) * W), y: Math.floor(((p.y - a.y) / a.h) * H) }
  const m = PATCH + REACH + 1
  const [x, y] = [Math.max(m, Math.min(W - m - 1, spot.x)), Math.max(m, Math.min(H - m - 1, spot.y))]
  d.image('one', one().rgba, W, H, a)
  const k = a.w / W
  frameBox(d, { x: a.x + (x - PATCH) * k, y: a.y + (y - PATCH) * k, w: (PATCH * 2 + 1) * k, h: (PATCH * 2 + 1) * k }, COLORS.yellow, 2.5)
  frameBox(d, a, COLORS.grid)
  const g = one().p.v
  const n = REACH * 2 + 1
  const cost: number[] = []
  for (let j = -REACH; j <= REACH; j++)
    for (let i = -REACH; i <= REACH; i++) {
      let sum = 0
      for (let v = -PATCH; v <= PATCH; v++) for (let u = -PATCH; u <= PATCH; u++) sum += (g[(y + v + j) * W + x + u + i]! - g[(y + v) * W + x + u]!) ** 2
      cost.push(sum)
    }
  const q = fit(r, 1)
  const s = q.w / n
  cost.forEach((c, i) => {
    const t = Math.min(1, Math.sqrt(c / 3))
    rect(d, { x: q.x + (i % n) * s, y: q.y + Math.floor(i / n) * s, w: s * 0.94, h: s * 0.94 }, mix([0.09, 0.11, 0.2], ORANGE, t))
  })
  d.ring(q.x + q.w / 2, q.y + q.h / 2, (s * 0.7) / d.dpr, COLORS.text, 2)
  // 둘레로 세 칸 밀었을 때 가장 덜 달라지는 쪽과 가장 많이 달라지는 쪽
  const ring = Array.from({ length: 24 }, (_, i) => {
    const t = (i / 24) * 2 * Math.PI
    return cost[(REACH + Math.round(4 * Math.sin(t))) * n + REACH + Math.round(4 * Math.cos(t))]!
  })
  const [low, high] = [Math.min(...ring), Math.max(...ring)]
  const kind = high < 0.25 ? '평평한 곳: 어디로 밀어도 비슷하다' : low < 0.22 * high ? '에지: 한쪽으로는 밀어도 모른다' : '모서리: 어디로 밀어도 티가 난다'
  return [kind, '왼쪽을 눌러 창을 옮긴다 · 오른쪽은 창을 밀었을 때 달라지는 정도 (밝을수록 많이)']
}

const mapped = keep(() => {
  const c = cornerness(one().p)
  const top = Math.max(...c.v)
  return pixels(c.v, (v) => mix([0.05, 0.06, 0.1], COLORS.yellow, Math.min(1, Math.sqrt(Math.max(0, v) / top) * 1.3)))
}, () => `${values.noise}`)
function drawCorners(d: Draw): Lines {
  const [l, r] = split(area(d), 0.5, 10 * d.dpr)
  const [a, b] = [fit(l, W / H), fit(r, W / H)]
  d.image('map', mapped(), W, H, a)
  d.image('one', one().rgba, W, H, b)
  const k = b.w / W
  for (const c of cornersA()) d.ring(b.x + (c.x + 0.5) * k, b.y + (c.y + 0.5) * k, 5, COLORS.yellow, 1.8)
  frameBox(d, a, COLORS.grid)
  frameBox(d, b, COLORS.grid)
  return [`점수가 높은 모서리 ${cornersA().length}개`, '왼쪽: 가장 덜 달라지는 쪽으로 밀었을 때의 값 · 가장자리는 둘레를 읽을 수 없어 뺐다']
}

const N = 25
/** 모서리 둘레를 그 모서리의 방향에 맞춰 세워서 읽는다 */
function patch(p: Picture, c: Corner): Uint8ClampedArray<ArrayBuffer> {
  const [cs, sn] = [Math.cos(c.angle), Math.sin(c.angle)]
  return pixels(Float32Array.from({ length: N * N }, (_, i) => {
    const [u, v] = [(i % N) - 12, Math.floor(i / N) - 12]
    return read(p.v, W, H, c.x + 0.5 + cs * u - sn * v, c.y + 0.5 + sn * u + cs * v)
  }))
}
const looked = keep(() => {
  const [A, B] = [cornersA(), cornersB()]
  const good = match(A, B, 1).filter(right2).sort((m, n) => m.far - n.far)
  return { A, B, good }
}, () => [values.noise, values.count, values.turning, values.roll].join())
let lastDown = false
const patches = new Map<string, Uint8ClampedArray<ArrayBuffer>>()
function drawBits(d: Draw): Lines {
  const { A, B, good } = looked()
  if (d.pointer.down && !lastDown) chosen++
  lastDown = d.pointer.down
  if (!good.length) return ['맞는 짝을 하나도 못 찾았다', '방향 맞추기를 켜거나 각을 줄여 보자']
  const m = good[(chosen * 3) % good.length]!
  const [p, q] = [A[m.a]!, B[m.b]!]
  // 견줄 엉뚱한 모서리: 왼쪽에서 하나 더
  const o = A[(m.a + 7) % A.length]!
  const b = area(d)
  const row = (b.h - 16 * d.dpr) / 3
  const key = [values.noise, values.count, values.turning, values.roll].join()
  const items: [string, Corner, Picture, Color][] = [['왼쪽 사진', p, one().soft, COLORS.yellow], ['오른쪽의 같은 점', q, two().soft, COLORS.green], ['다른 점', o, one().soft, COLORS.red]]
  items.forEach(([name, c, pic, color], i) => {
    const y = b.y + i * (row + 8 * d.dpr)
    const side = Math.min(row, b.w * 0.3)
    const at: Box = { x: b.x, y: y + (row - side) / 2, w: side, h: side }
    const id = `${key},${i},${c.x},${c.y}`
    let img = patches.get(id)
    if (!img) {
      if (patches.size > 60) patches.clear()
      patches.set(id, (img = patch(pic, c)))
    }
    d.image(`patch${i}`, img, N, N, at)
    frameBox(d, at, color, 2)
    // 비트 256개를 32 × 8 로 늘어놓는다
    const g = { x: b.x + side + 14 * d.dpr, w: b.w - side - 14 * d.dpr }
    const s = Math.min(g.w / 32, (row - 26 * d.dpr) / 8)
    const top = y + (row - s * 8) / 2 + 9 * d.dpr
    d.label(g.x, top - 11 * d.dpr, i === 0 ? name : `${name} · 다른 비트 ${apart(p.bits, c.bits)}개`, color, 'l')
    for (let k = 0; k < 256; k++) {
      const [on, ref] = [(c.bits[k >> 5]! >>> (k & 31)) & 1, (p.bits[k >> 5]! >>> (k & 31)) & 1]
      const base = on ? 0.82 : 0.16
      rect(d, { x: g.x + (k % 32) * s, y: top + Math.floor(k / 32) * s, w: s * 0.88, h: s * 0.88 }, i && on !== ref ? (on ? COLORS.red : [0.5, 0.16, 0.16]) : gray(base))
    }
  })
  return ['둘레에서 256쌍을 견준 답: 흰색은 예, 검은색은 아니오', '빨간 칸은 첫 줄과 다른 비트 · 누르면 다른 모서리']
}

const cloud = keep(() => {
  const dice = dicer(21)
  const bell1 = () => Math.sqrt(-2 * Math.log(dice() + 1e-9)) * Math.cos(2 * Math.PI * dice())
  const n = 80
  return Array.from({ length: n }, (_, i): V2 => {
    const x = dice() * 10
    return i < Math.round(n * values.wrong) ? [x, dice() * 7] : [x, 1.2 + 0.42 * x + bell1() * 0.13]
  })
}, () => `${values.wrong}`)
type Straight = [number, number, number]
const through = ([p, q]: V2[]): Straight => {
  const [dx, dy] = [q![0] - p![0], q![1] - p![1]]
  const l = Math.hypot(dx, dy) || 1
  return [-dy / l, dx / l, (dy * p![0] - dx * p![1]) / l]
}
const off = (m: Straight, p: V2) => Math.abs(m[0] * p[0] + m[1] * p[1] + m[2])
const NEAR = 0.35
function drawLine(d: Draw): Lines {
  const pts = cloud()
  const c = chart(d, area(d), [0, 10], [0, 7], [])
  // 첫 번째부터 tries 번째까지 뽑아 본 것 가운데 가장 많은 편을 든 줄
  const dice = dicer(77)
  let tried: { m: Straight; some: V2[] } | null = null
  const now = 1 + (Math.floor(clock * 2) % Math.max(1, values.tries))
  let count = 0
  const best = vote(pts, 2, values.tries, (some) => {
    const m = through(some)
    if (++count === now) tried = { m, some }
    return m
  }, (m, p) => off(m, p) < NEAR, dice)!
  const draw = (m: Straight, color: Color, w: number) => {
    if (Math.abs(m[1]) > 1e-3) c.curve([[0, -m[2] / m[1]], [10, -(m[2] + 10 * m[0]) / m[1]]].map(([x, y]) => [x!, y!] as [number, number]), color, w)
  }
  // 견주기: 모든 점에 맞춘 최소제곱
  const n = pts.length
  const [sx, sy] = [pts.reduce((a, p) => a + p[0], 0) / n, pts.reduce((a, p) => a + p[1], 0) / n]
  const slope = pts.reduce((a, p) => a + (p[0] - sx) * (p[1] - sy), 0) / pts.reduce((a, p) => a + (p[0] - sx) ** 2, 0)
  c.curve([[0, sy - slope * sx], [10, sy + slope * (10 - sx)]], COLORS.red, 2)
  const t = tried as { m: Straight; some: V2[] } | null
  if (t) {
    draw(t.m, fade(COLORS.blue, 0.8), 1.6)
    for (const p of t.some) d.ring(c.X(p[0]), c.Y(p[1]), 9, COLORS.blue, 2)
  }
  draw(best.model, COLORS.green, 3)
  const inside = new Set(best.inside)
  for (const p of pts) d.circle(c.X(p[0]), c.Y(p[1]), 3.5, inside.has(p) ? COLORS.green : COLORS.dim)
  const w = 1 - values.wrong
  const need = Math.ceil(Math.log(0.01) / Math.log(1 - w * w))
  return [`${values.tries}번 뽑아 본 가운데 가장 많은 편: ${best.inside.length}개`, `초록: 투표로 고른 줄 · 빨강: 최소제곱 · 파랑: ${now}번째로 뽑은 두 점 · 99% 성공하려면 ${Number.isFinite(need) ? Math.max(1, need) : 1}번`]
}

const [PW, PH] = [330, 210]
const joined = keep(() => {
  const h: M3 | null = paired().H
  const [a, b] = [one().p.v, two().p.v]
  const g = new Float32Array(PW * PH).fill(0.06)
  const inner = (u: number, v: number) => Math.max(0, Math.min(u, v, W - u, H - v))
  for (let y = 0; y < PH; y++)
    for (let x = 0; x < PW; x++) {
      const [u, v] = [x + 0.5 - 14, y + 0.5 - 30]
      const p = inner(u, v)
      const q = h ? warp(h, [u, v]) : ([-1, -1] as V2)
      const r = inner(q[0], q[1])
      if (p <= 1 && r <= 1) continue
      const [i, j] = [p > 1 ? read(a, W, H, u, v) : 0, r > 1 ? read(b, W, H, q[0], q[1]) : 0]
      const k = values.feather ? p / (p + r) : p > 1 ? 1 : 0
      g[y * PW + x] = i * k + j * (1 - k)
    }
  return pixels(g)
}, () => [values.noise, values.count, values.turning, values.roll, values.ratio, values.feather].join())
function drawPano(d: Draw): Lines {
  const b = fit(area(d), PW / PH)
  d.image('pano', joined(), PW, PH, b)
  const h = paired().H
  const k = b.w / PW
  const corners: V2[] = [[0, 0], [W, 0], [W, H], [0, H]]
  d.polyline(corners.flatMap(([x, y]) => [b.x + (x + 14) * k, b.y + (y + 30) * k]), fade(COLORS.blue, 0.8), 1.6, true)
  let worst = 0
  for (const [x, y] of [[120, 20], [190, 75], [120, 130]] as const) {
    const [p, q] = [h ? warp(h, [x, y]) : ([999, 999] as V2), truth(x, y)]
    worst = Math.max(worst, Math.hypot(p[0] - q[0], p[1] - q[1]))
  }
  return ['오른쪽 사진을 왼쪽 사진에 맞춰 붙였다', worst < 20 ? `겹치는 곳에서 진짜 자리와 ${worst.toFixed(1)}픽셀 어긋났다 · 파란 테두리는 왼쪽 사진` : '짝을 제대로 못 찾아서 엉뚱하게 붙었다']
}

export function frame(time: number): void {
  if (!d) return
  const dt = Math.max(0, Math.min(time - last, 0.05))
  last = time
  clock += dt
  d.begin()
  const [title, second] = [drawPair, drawWindow, drawCorners, drawBits, drawLine, drawPano][values.scene]!(d)
  info(d, 0, title)
  info(d, 1, second)
  d.end()
}

export function dispose(): void {
  d?.dispose()
  d = null
}
