// SfM과 번들 조정: 아무렇게나 찍은 사진들에서 카메라의 자리와 물체의 점을 함께 되찾는다.
//   sfm.ts    두 장의 관계, 반직선 만나기, 번들 조정 (글 끝에 실린다)
//   world.ts  연습용 물체와 카메라, 한 장씩 보태는 차례
//   index.ts  장면과 그림
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import { chart, escapeHtml, fade, fit, frameBox, info, rect, split, under, type Box } from '../_shared/figure'
import { eye, shoot, type Eye } from '../_shared/picture'
import type { V2, V3 } from '../camera-model/camera'
import { bundle, centre, essential, flip, apply, fourAnswers, meet, miss, seenFrom, type Cam } from './sfm'
import { F, grow, H, rescale, W, world, type Built, type World } from './world'
import code from './sfm.ts?raw'
import notesHtml from './notes.md'

export const notes = notesHtml.replace('{{code}}', () => escapeHtml(code.trim()))

const values = { scene: 0, count: 16, noise: 1, tidy: 1, size: 1, angle: 20, round: 0 }

export const params: readonly ParamDef[] = [
  { key: 'scene', label: '장면 (0 되찾은 모습 · 1 크기 · 2 네 가지 답 · 3 반직선 만나기 · 4 번들 조정 · 5 식의 모양)', min: 0, max: 5, step: 1, value: values.scene },
  { key: 'count', label: '보탠 사진 수', min: 2, max: 16, step: 1, value: values.count },
  { key: 'noise', label: '점을 잘못 읽은 정도 (픽셀)', min: 0, max: 2, step: 0.25, value: values.noise },
  { key: 'tidy', label: '한 장 보탤 때마다 모두 다듬기', min: 0, max: 1, step: 1, value: values.tidy },
  { key: 'size', label: '크기: 물체와 거리를 함께 몇 배로', min: 0.5, max: 2, step: 0.1, value: values.size },
  { key: 'angle', label: '반직선 만나기: 두 카메라의 각 (도)', min: 1, max: 90, step: 1, value: values.angle },
  { key: 'round', label: '번들 조정: 다듬은 걸음 수', min: 0, max: 4, step: 1, value: values.round },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 사진만으로 되찾기
  scale: { scene: 1 }, // 크기는 모른다
  pair: { scene: 2 }, // 두 장의 관계
  rays: { scene: 3 }, // 반직선 만나기
  grow: { tidy: 0 }, // 한 장씩 보탠다
  bundle: { scene: 4 }, // 모두 함께 다듬는다
  tidy: { noise: 2, tidy: 1 }, // 보탤 때마다 다듬는다
  sparse: { scene: 5 }, // 식의 모양
  free: {},
}

let d: Draw | null = null
let last = 0
let spin = 0.5
let grabbed: { x: number; spin: number } | null = null

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}
export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  d = createDraw(canvas, device, gpu)
  last = 0
}

const ORANGE: Color = [1, 0.66, 0.3]
const PAINT: Color[] = [[0.95, 0.72, 0.4], [0.8, 0.5, 0.32], [0.95, 0.95, 0.9], [0.42, 0.66, 0.95]]
type Lines = [string, string]
const area = (d: Draw): Box => {
  const top = under(d, 2)
  return { x: 12 * d.dpr, y: top, w: d.w - 24 * d.dpr, h: d.h - top - 12 * d.dpr }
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
const real = keep(() => world(16, values.noise), () => `${values.noise}`)
const built = keep(() => grow(real(), values.count, values.tidy > 0), () => `${values.noise},${values.count},${values.tidy}`)
const rough = keep(() => {
  const g = grow(real(), 16, false)
  return { g, log: bundle(g.cams, g.points, g.seen, 4, 1).map((r) => rescale(r, real())) }
}, () => `${values.noise}`)

const apart = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
const worst = (cams: readonly Cam[], w: World) => Math.max(...cams.map((c, i) => apart(centre(c), centre(w.cams[i]!))))

/** 물체 둘레를 도는 눈 */
function orbit(d: Draw, b: Box): (p: V3) => [number, number, number] {
  const p = d.pointer
  if (p.down && !grabbed) grabbed = { x: p.x, spin }
  if (!p.down) grabbed = null
  if (grabbed) spin = grabbed.spin + ((p.x - grabbed.x) / b.w) * 4
  const far = 11.5
  const e: Eye = eye([-Math.sin(spin) * far, 6.6, -Math.cos(spin) * far], spin, 0.5)
  const f = Math.min(b.w * 1.12, b.h * 1.6)
  return (q) => {
    const [u, v, z] = shoot(q, e, f, b.w, b.h)
    return [b.x + u, b.y + v, z]
  }
}
function drawCam(d: Draw, see: (p: V3) => [number, number, number], c: Cam, color: Color, w: number, size = 0.42): void {
  const o = centre(c)
  const back = flip(c.R)
  const corner = ([x, y]: readonly [number, number]): V3 => {
    const g = apply(back, [x * 0.52 * size, y * 0.39 * size, size])
    return [o[0] + g[0], o[1] + g[1], o[2] + g[2]]
  }
  const q = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map((k) => see(corner(k)))
  const s = see(o)
  if (s[2] < 0.3 || q.some((k) => k[2] < 0.3)) return
  d.polyline(q.flatMap((k) => [k[0], k[1]]), color, w, true)
  for (const k of q) d.line(s[0], s[1], k[0], k[1], color, w)
}
function drawFound(d: Draw, b: Box, cams: readonly Cam[], points: readonly V3[], ids: readonly number[], w: World): void {
  const see = orbit(d, b)
  const inside = (p: readonly number[]) => p[2]! > 0.3 && p[0]! > b.x && p[0]! < b.x + b.w && p[1]! > b.y && p[1]! < b.y + b.h
  // 진짜 카메라는 흐리게
  w.cams.slice(0, cams.length).forEach((c) => drawCam(d, see, c, [0.27, 0.3, 0.38], 1.2))
  const order = points.map((p, i) => ({ s: see(p), i })).sort((m, n) => n.s[2] - m.s[2])
  for (const { s, i } of order) {
    if (!inside(s)) continue
    const t = see(w.points[ids[i]!]!)
    if (Math.hypot(t[0] - s[0], t[1] - s[1]) > 3 * d.dpr) d.line(s[0], s[1], t[0], t[1], fade(COLORS.red, 0.55), 1)
    d.circle(s[0], s[1], d.compact ? 2 : 2.8, PAINT[w.paint[ids[i]!]!]!)
  }
  cams.forEach((c, i) => {
    const s = see(centre(c))
    if (!inside(s)) return
    drawCam(d, see, c, i < 2 ? COLORS.yellow : COLORS.blue, 1.8)
  })
}

function drawScene(d: Draw): Lines {
  if (!d.pointer.down) spin += dt * 0.12
  const w = real()
  const g: Built = built()
  drawFound(d, area(d), g.cams, g.points, g.ids, w)
  const off = worst(g.cams, w)
  return [`사진 ${g.cams.length}장에서 되찾은 점 ${g.points.length}개 · ${values.tidy ? '보탤 때마다 다듬었다' : '보태기만 했다'}`, `카메라는 가장 많이 틀린 것이 ${off > 9 ? '9m 넘게' : `${(off * 100).toFixed(0)}cm`} · 회색은 진짜 자리 · 다시 찍으면 ${(g.error * F).toFixed(2)}픽셀 어긋난다`]
}

function drawScale(d: Draw): Lines {
  const [l, r] = split(area(d), 0.62, 12 * d.dpr)
  // 위에서 본 모습: 두 카메라와 공
  const s = Math.min(l.w / 8.6, l.h / 5)
  const [ox, oy] = [l.x + 0.5 * s, l.y + l.h * 0.55]
  const k = values.size
  const cams: [number, number][] = [[0, 0.5 * k], [0, -0.5 * k]]
  const ball = { x: 3.4 * k, r: 0.55 * k }
  rect(d, l, [0.07, 0.08, 0.115])
  d.circle(ox + ball.x * s, oy, (ball.r * s) / d.dpr, [0.34, 0.5, 0.72])
  d.circle(ox + (ball.x - 0.38 * k) * s, oy - 0.1 * k * s, 4, COLORS.yellow)
  cams.forEach(([x, y], i) => {
    const o: [number, number] = [ox + x * s, oy + y * s]
    const c = i ? COLORS.blue : COLORS.green
    d.line(...o, ox + (ball.x - 0.38 * k) * s, oy - 0.1 * k * s, fade(c, 0.7), 1.6)
    d.circle(...o, 7, c)
  })
  d.line(ox - 0.28 * s, oy + cams[0]![1] * s, ox - 0.28 * s, oy + cams[1]![1] * s, COLORS.dim, 1.4)
  frameBox(d, l, COLORS.grid)
  // 오른쪽: 두 카메라가 찍은 사진. 크기를 바꿔도 그대로다
  const [a, b] = split(r, 0.5, 10 * d.dpr, r.w > r.h * 1.6)
  ;[a, b].forEach((q0, i) => {
    const q = fit(q0, 4 / 3)
    rect(d, q, [0.075, 0.085, 0.12])
    const f = q.w * 1.05
    const y = cams[i]![1]
    const at = (px: number, py: number): [number, number] => [q.x + q.w / 2 + (f * (py - y * 0.35)) / px, q.y + q.h / 2]
    const c = at(ball.x, 0)
    const rr = (f * ball.r) / Math.sqrt(ball.x ** 2 - ball.r ** 2)
    d.circle(c[0], c[1], rr / d.dpr, [0.34, 0.5, 0.72])
    d.circle(...at(ball.x - 0.38 * k, -0.1 * k), 4, COLORS.yellow)
    frameBox(d, q, i ? COLORS.blue : COLORS.green, 1.8)
  })
  return [`물체도 거리도 ${k.toFixed(1)}배 · 사진은 똑같다`, `공의 지름 ${(ball.r * 2).toFixed(2)}m · 카메라 사이 ${(1 * k).toFixed(2)}m · 거리 ${ball.x.toFixed(1)}m`]
}

const answers = keep(() => {
  const w = real()
  const [a, b] = [0, 1].map((k) => new Map(w.seen.filter((s) => s.cam === k).map((s) => [s.point, s.at]))) as [Map<number, V2>, Map<number, V2>]
  const both = [...a].filter(([p]) => b.has(p))
  const home: Cam = { R: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] }
  return fourAnswers(essential(both.map(([p, at]) => [at, b.get(p)!] as const))).map((c) => {
    const points = both.map(([p, at]) => meet([{ cam: home, at }, { cam: c, at: b.get(p)! }]))
    return { c, points, front: points.filter((X) => X[2] > 0 && seenFrom(c, X)[2] > 0).length }
  }).sort((m, n) => n.front - m.front)
}, () => `${values.noise}`)
function drawAnswers(d: Draw): Lines {
  const b = area(d)
  const four = answers()
  const [w, h] = [(b.w - 10 * d.dpr) / 2, (b.h - 10 * d.dpr) / 2]
  four.forEach(({ c, points, front }, i) => {
    const q: Box = { x: b.x + (i % 2) * (w + 10 * d.dpr), y: b.y + Math.floor(i / 2) * (h + 10 * d.dpr), w, h }
    const good = front === points.length
    rect(d, q, [0.07, 0.08, 0.115])
    // 위에서 본다: 가로가 x, 위쪽이 첫 카메라의 앞
    const s = Math.min(q.w / 7.4, q.h / 8.4)
    const at = (p: V3): [number, number] => [q.x + q.w / 2 + p[0] * s, q.y + q.h / 2 - (p[2] - 0.35) * s]
    const inside = ([x, y]: [number, number]) => x > q.x && x < q.x + q.w && y > q.y && y < q.y + q.h
    for (const p of points) if (inside(at(p))) d.circle(...at(p), 2.4, good ? COLORS.green : fade(COLORS.red, 0.8))
    const cone = (o: V3, R: Cam['R'], color: Color) => {
      const back = flip(R)
      const tips = [-0.52, 0.52].map((x) => apply(back, [x, 0, 1])).map((g): V3 => [o[0] + g[0] * 1.1, 0, o[2] + g[2] * 1.1])
      d.fill([...at(o), ...at(tips[0]!), ...at(tips[1]!)], fade(color, 0.4))
      d.circle(...at(o), 5, color)
    }
    cone([0, 0, 0], [1, 0, 0, 0, 1, 0, 0, 0, 1], COLORS.yellow)
    cone(centre(c), c.R, COLORS.blue)
    d.label(q.x + 8 * d.dpr, q.y + 13 * d.dpr, `두 카메라 앞에 놓인 점 ${front}/${points.length}`, good ? COLORS.green : COLORS.dim, 'l')
    frameBox(d, q, good ? COLORS.green : COLORS.grid, good ? 2.5 : 1.2)
  })
  return ['식을 풀면 답이 넷 나온다 (위에서 본 모습)', '노랑과 파랑은 두 카메라, 부채꼴이 보는 쪽 · 점이 모두 앞에 있는 것만 말이 된다']
}

function drawRays(d: Draw): Lines {
  const b = area(d)
  rect(d, b, [0.07, 0.08, 0.115])
  const a = ((values.angle / 2) * Math.PI) / 180
  const far = 4
  const s = Math.min(b.h / 6.4, b.w / (2 * Math.sin(Math.max(a, 0.5)) * far + 1.4))
  const [ox, oy] = [b.x + b.w / 2, b.y + b.h * 0.3]
  const P = (x: number, y: number): [number, number] => [ox + x * s, oy + y * s]
  const cams = [-a, a].map((t) => [far * Math.sin(t), far * Math.cos(t)] as const)
  // 점 하나를 흔들어 가며 300번 되풀이해서 구한다
  let seed = 3
  const dice = () => (seed = (seed * 48271) % 2147483647) / 2147483647
  const bell = () => Math.sqrt(-2 * Math.log(dice() + 1e-9)) * Math.cos(2 * Math.PI * dice())
  const err = (values.noise * 6) / F // 보기 좋게 여섯 배로
  let spread = 0
  for (let i = 0; i < 300; i++) {
    const [p, q] = cams.map(([x, y]) => {
      const t = Math.atan2(-x, -y) + bell() * err
      return { x, y, u: Math.sin(t), v: Math.cos(t) }
    }) as [{ x: number; y: number; u: number; v: number }, { x: number; y: number; u: number; v: number }]
    const det = p.u * q.v - p.v * q.u
    const k = ((q.x - p.x) * q.v - (q.y - p.y) * q.u) / det
    const [X, Y] = [p.x + p.u * k, p.y + p.v * k]
    spread += X * X + Y * Y
    const at = P(X, Y)
    if (at[0] > b.x && at[0] < b.x + b.w && at[1] > b.y && at[1] < b.y + b.h) d.circle(...at, 2, fade(ORANGE, 0.55))
  }
  cams.forEach(([x, y], i) => {
    d.line(...P(x, y), ...P(-x * 0.35, -y * 0.35), fade(i ? COLORS.blue : COLORS.green, 0.75), 1.8)
    d.circle(...P(x, y), 8, i ? COLORS.blue : COLORS.green)
  })
  d.circle(...P(0, 0), 5, COLORS.text)
  frameBox(d, b, COLORS.grid)
  return [`두 카메라가 벌어진 각 ${values.angle}도 · 300번 되풀이한 답`, `4m 앞의 점이 ${((Math.sqrt(spread / 300) * 100) / 6).toFixed(1)}cm쯤 흩어진다 · 그림에서는 6배로 키웠다`]
}

function drawBundle(d: Draw): Lines {
  const w = real()
  const { g, log } = rough()
  const now = log[values.round]!
  const [l, r] = split(area(d), 0.55, 12 * d.dpr)
  drawFound(d, l, now.cams, now.points, g.ids, w)
  frameBox(d, l, COLORS.grid)
  if (!d.pointer.down) spin += dt * 0.12
  // 오른쪽 위: 어긋남이 가장 큰 사진
  const [top, low] = split(r, 0.6, 12 * d.dpr, false)
  const heavy = g.cams.map((c, i) => g.seen.filter((s) => s.cam === i).reduce((a, s) => a + Math.hypot(...miss(c, g.points[s.point]!, s.at)), 0))
  const k = heavy.indexOf(Math.max(...heavy))
  const q = fit(top, W / H)
  rect(d, q, [0.075, 0.085, 0.12])
  const P = (u: number, v: number): [number, number] => [q.x + q.w / 2 + (u * F * q.w) / W, q.y + q.h / 2 + (v * F * q.w) / W]
  for (const s of g.seen) {
    if (s.cam !== k) continue
    const e = miss(now.cams[k]!, now.points[s.point]!, s.at)
    const m = P(...s.at)
    d.line(...m, m[0] + (e[0] * F * q.w * 4) / W, m[1] + (e[1] * F * q.w * 4) / W, COLORS.red, 1.5)
    d.circle(...m, 2.4, PAINT[w.paint[g.ids[s.point]!]!]!)
  }
  d.label(q.x + 8 * d.dpr, q.y + 12 * d.dpr, `${k + 1}번째 사진 · 어긋남 4배`, COLORS.dim, 'l')
  frameBox(d, q, COLORS.grid)
  const high = Math.max(2, log[0]!.error * F * 1.1)
  const c = chart(d, { x: low.x, y: low.y, w: low.w, h: low.h - 16 * d.dpr }, [-0.3, 4.3], [0, high], [])
  c.curve(log.map((e, i) => [i, e.error * F]), COLORS.yellow, 2.5)
  log.forEach((e, i) => {
    d.circle(c.X(i), c.Y(e.error * F), i === values.round ? 7 : 4, i === values.round ? COLORS.green : COLORS.yellow)
    d.label(c.X(i), low.y + low.h - 5 * d.dpr, `${i}걸음`, COLORS.dim)
  })
  d.label(low.x + low.w - 6 * d.dpr, low.y + 12 * d.dpr, '다시 찍은 자리의 어긋남', COLORS.dim, 'r')
  return [`${values.round}걸음 다듬은 뒤 · 어긋남 ${(now.error * F).toFixed(2)}픽셀`, `카메라는 가장 많이 틀린 것이 ${(worst(now.cams, w) * 100).toFixed(0)}cm · 끌어서 돌려 보자`]
}

function drawSparse(d: Draw): Lines {
  const g = built()
  const n = g.cams.length
  const m = Math.min(48, g.points.length)
  const b = fit(area(d), 1)
  // 카메라 한 칸은 6, 점 한 칸은 3 으로 그린다
  const u = b.w / (n * 2 + m)
  const pos = (i: number) => (i < n ? i * 2 * u : (n * 2 + i - n) * u)
  const len = (i: number) => (i < n ? 2 * u : u)
  rect(d, b, [0.07, 0.08, 0.115])
  const block = (i: number, j: number, c: Color) => rect(d, { x: b.x + pos(j), y: b.y + pos(i), w: len(j) * 0.9, h: len(i) * 0.9 }, c)
  for (let i = 0; i < n; i++) block(i, i, COLORS.yellow)
  for (let i = 0; i < m; i++) block(n + i, n + i, COLORS.green)
  const pick = (k: number) => Math.floor((k * g.points.length) / m)
  const at = new Map(Array.from({ length: m }, (_, k) => [pick(k), k]))
  for (const s of g.seen) {
    const k = at.get(s.point)
    if (k === undefined) continue
    block(s.cam, n + k, COLORS.blue)
    block(n + k, s.cam, COLORS.blue)
  }
  d.line(b.x + pos(n), b.y, b.x + pos(n), b.y + b.h, COLORS.axis, 1.4)
  d.line(b.x, b.y + pos(n), b.x + b.w, b.y + pos(n), COLORS.axis, 1.4)
  frameBox(d, b, COLORS.grid)
  const all = n * 6 + g.points.length * 3
  return [`모르는 숫자 ${all}개 = 카메라 ${n} × 6 + 점 ${g.points.length} × 3`, `노랑 카메라끼리 · 초록 점끼리 · 파랑은 그 카메라가 그 점을 봤다 · 점은 ${m}개만 그렸다`]
}

let dt = 0
export function frame(time: number): void {
  if (!d) return
  dt = Math.max(0, Math.min(time - last, 0.05))
  last = time
  d.begin()
  const [title, second] = [drawScene, drawScale, drawAnswers, drawRays, drawBundle, drawSparse][values.scene]!(d)
  info(d, 0, title)
  info(d, 1, second)
  d.end()
}

export function dispose(): void {
  d?.dispose()
  d = null
}
