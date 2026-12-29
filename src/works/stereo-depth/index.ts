// 스테레오와 깊이: 나란히 찍은 두 사진에서 픽셀마다 얼마나 옆으로 갔는지 찾아 거리를 잰다.
//   stereo.ts             견주기, 이웃과 말 맞추기, 거꾸로 확인하기 (글 끝에 실린다)
//   ../_shared/picture.ts 연습용 사진
//   index.ts              장면과 그림
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import { chart, escapeHtml, fade, fit, frameBox, info, mix, pixels, rect, split, under, type Box } from '../_shared/figure'
import { eye, grain, photograph, shoot, type Eye, type V3 } from '../_shared/picture'
import type { Picture } from '../edge-detection/filter'
import { agree, compare, crossCheck, depthOf, pick } from './stereo'
import code from './stereo.ts?raw'
import notesHtml from './notes.md'

export const notes = notesHtml.replace('{{code}}', () => escapeHtml(code.trim()))

const values = { scene: 0, stage: 2, win: 1, base: 0.2, fine: 0.15, noise: 0.01, toe: 0, orbit: 0, row: 100 }

export const params: readonly ParamDef[] = [
  { key: 'scene', label: '장면 (0 깊이 지도 · 1 에피폴라 선 · 2 한 픽셀 찾기 · 3 시차와 거리 · 4 틀린 곳 · 5 점구름)', min: 0, max: 5, step: 1, value: values.scene },
  { key: 'stage', label: '방법 (0 창 견주기 · 1 이웃과 말 맞추기 · 2 거꾸로 확인까지)', min: 0, max: 2, step: 1, value: values.stage },
  { key: 'win', label: '창의 반쪽 크기 (픽셀)', min: 0, max: 8, step: 1, value: values.win },
  { key: 'base', label: '두 카메라의 사이 (m)', min: 0.05, max: 0.35, step: 0.05, value: values.base },
  { key: 'fine', label: '표면의 자잘한 무늬', min: 0, max: 0.4, step: 0.05, value: values.fine },
  { key: 'noise', label: '사진의 지지직거림', min: 0, max: 0.05, step: 0.01, value: values.noise },
  { key: 'toe', label: '에피폴라 선: 오른쪽 카메라를 돌리고 들어 올린 정도', min: -16, max: 16, step: 1, value: values.toe },
  { key: 'orbit', label: '점구름: 옆으로 도는 각', min: -50, max: 50, step: 2, value: values.orbit },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 두 눈으로 재기
  line: { scene: 1, toe: -12, base: 0.35 }, // 줄 위에서만 찾는다
  slide: { scene: 2, win: 3 }, // 옆으로 밀어 본다
  distance: { scene: 3 }, // 시차와 거리
  window: { scene: 4, stage: 0, win: 1 }, // 창의 크기
  smooth: { scene: 4, stage: 1 }, // 이웃과 말을 맞춘다
  hidden: { scene: 4, stage: 2 }, // 한쪽 눈에만 보이는 곳
  blank: { scene: 4, stage: 1, fine: 0 }, // 민무늬 벽
  cloud: { scene: 5, orbit: 24 }, // 점구름
  free: { scene: 4 },
}

let d: Draw | null = null
let last = 0
let clock = 0
let spot = { x: 124, y: 92 }

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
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

const [W, H, F, D] = [200, 150, 176, 32]
const TILT = 0.16
const LEFT = eye([0, 1.3, -0.25], 0, TILT)
/** 오른쪽 카메라: 옆으로만 옮긴 것. 에피폴라 장면에서는 안쪽으로 돌리면서 들어 올리기도 한다 */
const other = (toe: number): Eye => eye([values.base, 1.3 - toe * 0.02, -0.25], (toe * Math.PI) / 180, TILT)
const rawLeft = keep(() => photograph(W, H, F, LEFT, values.fine ? 0.3 : 0, 2, values.fine), () => `${values.fine}`)
const rawRight = keep(() => photograph(W, H, F, other(0), values.fine ? 0.3 : 0, 2, values.fine), () => `${values.fine},${values.base}`)
const rawToe = keep(() => photograph(W, H, F, other(values.toe), values.fine ? 0.3 : 0, 2, values.fine), () => `${values.fine},${values.base},${values.toe}`)
interface Shot { p: Picture; rgba: Uint8ClampedArray<ArrayBuffer> }
const shot = (g: Float32Array, seed: number): Shot => {
  const v = values.noise ? grain(g, values.noise, seed) : g
  return { p: { w: W, h: H, v }, rgba: pixels(v) }
}
const left = keep(() => shot(rawLeft().gray, 3), () => `${values.fine},${values.noise}`)
const right = keep(() => shot(rawRight().gray, 5), () => `${values.fine},${values.noise},${values.base}`)
const turned = keep(() => shot(rawToe().gray, 5), () => `${values.fine},${values.noise},${values.base},${values.toe}`)
const pairKey = () => `${values.fine},${values.noise},${values.base},${values.win}`
const volume = keep(() => compare(left().p, right().p, D, values.win), pairKey)
/** 답: 진짜 시차와, 오른쪽 눈에도 보이는지 */
const truth = keep(() => {
  const [a, b] = [rawLeft().depth, rawRight().depth]
  const shift = a.map((z) => (F * values.base) / z)
  return { shift, seen: shift.map((s, i) => {
    const x = Math.round((i % W) - s)
    return x >= 0 && Math.abs(b[Math.floor(i / W) * W + x]! - a[i]!) < 0.12 ? 1 : 0
  }) }
}, () => `${values.fine},${values.base}`)
const found = keep(() => {
  let vol = volume()
  if (values.stage > 0) vol = agree(vol, W, H, D, 0.02, 0.15)
  const m = pick(vol, W, H, D)
  const map = values.stage > 1 ? crossCheck(vol, m, W, H, D) : m
  const t = truth()
  let [bad, seen, blank] = [0, 0, 0]
  map.forEach((v, i) => {
    if (!t.seen[i]) return
    seen++
    if (Number.isNaN(v)) blank++
    else if (Math.abs(v - t.shift[i]!) > 1) bad++
  })
  return { map, bad: bad / seen, blank: blank / seen, hidden: 1 - seen / (W * H) }
}, () => `${pairKey()},${values.stage}`)

/** 가까우면 따뜻하게, 멀면 차갑게 */
const WARM: Color[] = [[0.12, 0.13, 0.32], [0.24, 0.32, 0.72], [0.3, 0.68, 0.72], [0.78, 0.82, 0.4], [1, 0.66, 0.26], [0.98, 0.36, 0.24]]
const heat = (t: number): Color => {
  const u = Math.max(0, Math.min(1, t)) * (WARM.length - 1)
  const i = Math.min(WARM.length - 2, Math.floor(u))
  return mix(WARM[i]!, WARM[i + 1]!, u - i)
}
const near = (shift: number): Color => (Number.isNaN(shift) ? [0.04, 0.045, 0.07] : heat((shift / (F * values.base) - 0.18) / 0.32)) // 시차를 나누면 1/거리다
const painted = keep(() => pixels(found().map, near), () => `${pairKey()},${values.stage}`)
const answer = keep(() => pixels(truth().shift, near), () => `${values.fine},${values.base}`)
const wrongs = keep(() => {
  const t = truth()
  return pixels(found().map.map((v, i) => (Number.isNaN(v) ? (t.seen[i] ? 3 : 4) : !t.seen[i] ? 2 : Math.abs(v - t.shift[i]!) > 1 ? 1 : 0)), (k) => ([[0.13, 0.2, 0.19], COLORS.red, COLORS.purple, [0.45, 0.4, 0.2], [0.05, 0.055, 0.08]] as Color[])[k]!)
}, () => `${pairKey()},${values.stage}`)

function drawMap(d: Draw): Lines {
  const [l, r] = split(area(d), 0.5, 10 * d.dpr)
  const [a, b] = [fit(l, W / H), fit(r, W / H)]
  // 두 눈을 번갈아 뜨듯 왼쪽과 오른쪽 사진을 바꿔 보여 준다
  const second = Math.floor(clock * 1.5) % 2 === 1
  d.image(second ? 'right' : 'left', (second ? right() : left()).rgba, W, H, a)
  d.image('map', painted(), W, H, b)
  d.label(a.x + 8 * d.dpr, a.y + 12 * d.dpr, second ? '오른쪽 사진' : '왼쪽 사진', COLORS.text, 'l')
  frameBox(d, a, COLORS.grid)
  frameBox(d, b, COLORS.grid)
  const f = found()
  return ['두 사진만으로 잰 거리 · 붉을수록 가깝다', `두 카메라 사이 ${(values.base * 100).toFixed(0)}cm · 시차가 1픽셀 넘게 틀린 곳 ${(f.bad * 100).toFixed(1)}%`]
}

const place = (d: Draw, b: Box) => {
  const p = d.pointer
  if (p.down && p.x > b.x && p.x < b.x + b.w && p.y > b.y && p.y < b.y + b.h) spot = { x: Math.min(W - 1, Math.floor(((p.x - b.x) / b.w) * W)), y: Math.min(H - 1, Math.floor(((p.y - b.y) / b.h) * H)) }
}
const along = (e: Eye, x: number, y: number, z: number): V3 => {
  const [u, v] = [(x + 0.5 - W / 2) / F, (y + 0.5 - H / 2) / F]
  return [0, 1, 2].map((i) => e.at[i]! + (e.rows[0][i]! * u + e.rows[1][i]! * v + e.rows[2][i]!) * z) as unknown as V3
}
function drawEpipolar(d: Draw): Lines {
  const [l, r] = split(area(d), 0.5, 10 * d.dpr)
  const [a, b] = [fit(l, W / H), fit(r, W / H)]
  place(d, a)
  d.image('left', left().rgba, W, H, a)
  d.image('turned', turned().rgba, W, H, b)
  const k = a.w / W
  const e = other(values.toe)
  const { x, y } = spot
  const z = rawLeft().depth[y * W + x]!
  // 반직선 위의 여러 깊이를 오른쪽 사진에 찍어 본다
  const run: number[] = []
  const inside = (u: number, v: number) => u >= 0 && v >= 0 && u <= W && v <= H
  for (let i = 0; i <= 120; i++) {
    const [u, v, w] = shoot(along(LEFT, x, y, 0.6 * Math.pow(30, i / 120)), e, F, W, H)
    if (w > 0.05 && inside(u, v)) run.push(b.x + u * k, b.y + v * k)
  }
  if (run.length > 3) d.polyline(run, COLORS.yellow, 2.2)
  for (const s of [1.2, 1.8, 3, 8]) {
    const [u, v, w] = shoot(along(LEFT, x, y, s), e, F, W, H)
    if (w <= 0 || !inside(u, v)) continue
    d.circle(b.x + u * k, b.y + v * k, 3, COLORS.yellow)
    d.label(b.x + u * k, b.y + v * k - 11 * d.dpr, `${s}m`, COLORS.yellow)
  }
  const [u, v] = shoot(along(LEFT, x, y, z), e, F, W, H)
  if (inside(u, v)) d.ring(b.x + u * k, b.y + v * k, 9, COLORS.green, 2.5)
  d.ring(a.x + (x + 0.5) * k, a.y + (y + 0.5) * k, 9, COLORS.yellow, 2.5)
  frameBox(d, a, COLORS.grid)
  frameBox(d, b, COLORS.grid)
  return ['왼쪽의 한 점은 오른쪽의 이 줄 위 어딘가에 있다', `왼쪽을 눌러 보자 · 초록이 진짜 자리 (${z.toFixed(2)}m)${values.toe === 0 ? ' · 나란하면 줄이 가로로 눕는다' : ''}`]
}

function drawSlide(d: Draw): Lines {
  const b = area(d)
  const top: Box = { x: b.x, y: b.y, w: b.w, h: b.h * 0.56 }
  const [l, r] = split(top, 0.5, 10 * d.dpr, true)
  const [a, o] = [fit(l, W / H), fit(r, W / H)]
  place(d, a)
  d.image('left', left().rgba, W, H, a)
  d.image('right', right().rgba, W, H, o)
  const k = a.w / W
  const { x, y } = spot
  const vol = volume()
  const row = Array.from({ length: D }, (_, i) => vol[(y * W + x) * D + i]!)
  const best = row.indexOf(Math.min(...row))
  const now = Math.floor(clock * 6) % D
  const side = values.win * 2 + 1
  const box = (q: Box, cx: number, c: Color, w: number) => frameBox(d, { x: q.x + (cx - values.win) * k, y: q.y + (y - values.win) * k, w: side * k, h: side * k }, c, w)
  box(a, x, COLORS.yellow, 2.5)
  d.line(o.x, o.y + (y + 0.5) * k, o.x + (x + 0.5) * k, o.y + (y + 0.5) * k, fade(COLORS.yellow, 0.5), 1.4)
  if (x - now >= 0) box(o, x - now, COLORS.blue, 1.8)
  box(o, x - best, COLORS.green, 2.5)
  frameBox(d, a, COLORS.grid)
  frameBox(d, o, COLORS.grid)
  const g: Box = { x: b.x, y: b.y + b.h * 0.6, w: b.w, h: b.h * 0.4 - 16 * d.dpr }
  const high = Math.max(...row)
  const s = g.w / D
  row.forEach((v, i) => {
    const h = (v / high) * g.h
    rect(d, { x: g.x + i * s, y: g.y + g.h - h, w: s * 0.82, h }, i === best ? COLORS.green : i === now ? COLORS.blue : [0.3, 0.33, 0.42])
    if (i % 5 === 0) d.label(g.x + (i + 0.41) * s, g.y + g.h + 9 * d.dpr, `${i}`, COLORS.dim)
  })
  const real = truth().shift[y * W + x]!
  return [`창 ${side}×${side}를 옆으로 밀며 견준다 · 가장 비슷한 곳은 ${best}픽셀 옆`, `왼쪽을 눌러 보자 · 막대는 다른 정도, 진짜 시차는 ${real.toFixed(1)}픽셀`]
}

function drawDistance(d: Draw): Lines {
  const b = area(d)
  const fb = F * values.base
  const c = chart(d, { x: b.x + 26 * d.dpr, y: b.y, w: b.w - 26 * d.dpr, h: b.h - 18 * d.dpr }, [0, 30], [0, 10], [2, 4, 6, 8])
  const at = (s: number) => depthOf(s, F, values.base)
  // 시차를 반 픽셀 잘못 읽었을 때의 폭
  const p = d.pointer
  const t = p.down ? Math.max(1.5, Math.min(29.5, ((p.x - c.X(0)) / (c.X(30) - c.X(0))) * 30)) : 4.6 + 13 * (0.5 - 0.5 * Math.cos(clock * 0.6))
  const [z, zn, zf] = [at(t), at(t + 0.5), at(t - 0.5)]
  const top = (v: number) => c.Y(Math.min(10, v))
  rect(d, { x: c.X(0), y: top(zf), w: c.X(t) - c.X(0), h: c.Y(zn) - top(zf) }, fade(COLORS.red, 0.35))
  rect(d, { x: c.X(t - 0.5), y: c.Y(10), w: c.X(t + 0.5) - c.X(t - 0.5), h: c.Y(0) - c.Y(10) }, fade(COLORS.blue, 0.22))
  c.curve(Array.from({ length: 200 }, (_, i): [number, number] => [fb / 10 + (i / 199) * (30 - fb / 10), at(fb / 10 + (i / 199) * (30 - fb / 10))]), COLORS.yellow, 3)
  if (z < 10) d.circle(c.X(t), c.Y(z), 6, COLORS.yellow)
  for (const v of [2, 4, 6, 8]) d.label(b.x + 20 * d.dpr, c.Y(v), `${v}m`, COLORS.dim, 'r')
  for (const v of [5, 10, 15, 20, 25]) d.label(c.X(v), b.y + b.h - 7 * d.dpr, `${v}픽셀`, COLORS.dim)
  return [`시차 ${t.toFixed(1)}픽셀 → 거리 ${z.toFixed(2)}m`, `반 픽셀 틀리면 ${zn.toFixed(2)}m에서 ${zf > 99 ? '아주 먼 곳' : `${zf.toFixed(2)}m`}까지 · 두 카메라 사이 ${(values.base * 100).toFixed(0)}cm`]
}

function drawWrong(d: Draw): Lines {
  const [l, r] = split(area(d), 0.5, 10 * d.dpr)
  const [a, b] = [fit(l, W / H), fit(r, W / H)]
  const p = d.pointer
  const show = p.down && p.x > a.x && p.x < a.x + a.w && p.y > a.y && p.y < a.y + a.h
  d.image(show ? 'answer' : 'map', show ? answer() : painted(), W, H, a)
  d.image('wrongs', wrongs(), W, H, b)
  if (show) d.label(a.x + 8 * d.dpr, a.y + 12 * d.dpr, '진짜 답', COLORS.text, 'l')
  frameBox(d, a, COLORS.grid)
  frameBox(d, b, COLORS.grid)
  const f = found()
  const how = [`창 ${values.win * 2 + 1}×${values.win * 2 + 1}로 견주기만`, '이웃과 말을 맞춘 뒤', '거꾸로 확인한 뒤'][values.stage]
  return [`${how} · 1픽셀 넘게 틀린 곳 ${(f.bad * 100).toFixed(1)}%${values.stage === 2 ? ` · 비운 곳 ${(f.blank * 100).toFixed(1)}%` : ''}`, '빨강: 틀림 · 보라: 한쪽 눈에만 보이는데 답을 지어냄 · 왼쪽을 누르고 있으면 진짜 답']
}

const [PW, PH] = [240, 180]
const cloud = keep(() => {
  const m = found().map
  const g = left().p.v
  const buf = new Float32Array(PW * PH).fill(1e9)
  const out = new Uint8ClampedArray(PW * PH * 4)
  for (let i = 0; i < PW * PH; i++) out.set([12, 14, 21, 255], i * 4)
  // 방 가운데를 두고 도는 새 카메라에서 다시 찍는다
  const a = (values.orbit * Math.PI) / 180
  const pivot: V3 = [0, 0.8, 2.9]
  const far = 3.5
  const e = eye([pivot[0] - Math.sin(a) * far, 1.45, pivot[2] - Math.cos(a) * far], a, 0.18)
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const s = m[y * W + x]!
      if (Number.isNaN(s) || s < 1.5) continue
      const q = along(LEFT, x, y, depthOf(s, F, values.base))
      const [u, v, z] = shoot(q, e, 210, PW, PH)
      if (z < 0.2) continue
      const size = Math.ceil((210 / z) * (depthOf(s, F, values.base) / F) + 0.35)
      const c = mix(near(s), [g[y * W + x]!, g[y * W + x]!, g[y * W + x]!], 0.72)
      for (let j = 0; j < size; j++)
        for (let k = 0; k < size; k++) {
          const [px, py] = [Math.floor(u) + k, Math.floor(v) + j]
          if (px < 0 || py < 0 || px >= PW || py >= PH || z >= buf[py * PW + px]!) continue
          buf[py * PW + px] = z
          out.set([c[0] * 255, c[1] * 255, c[2] * 255], (py * PW + px) * 4)
        }
    }
  return out
}, () => `${pairKey()},${values.stage},${values.orbit}`)
function drawCloud(d: Draw): Lines {
  const b = fit(area(d), PW / PH)
  const p = d.pointer
  if (p.down) values.orbit = Math.max(-50, Math.min(50, Math.round((((p.x - b.x) / b.w) * 2 - 1) * 50)))
  d.image('cloud', cloud(), PW, PH, b)
  frameBox(d, b, COLORS.grid)
  return ['픽셀마다 거리만큼 밀어내면 점구름이 된다', `좌우로 끌어서 돌려 보자 · ${values.orbit}도 · 검은 틈은 왼쪽 사진에 안 찍힌 곳`]
}

export function frame(time: number): void {
  if (!d) return
  const dt = Math.max(0, Math.min(time - last, 0.05))
  last = time
  clock += dt
  d.begin()
  const [title, second] = [drawMap, drawEpipolar, drawSlide, drawDistance, drawWrong, drawCloud][values.scene]!(d)
  info(d, 0, title)
  info(d, 1, second)
  d.end()
}

export function dispose(): void {
  d?.dispose()
  d = null
}
