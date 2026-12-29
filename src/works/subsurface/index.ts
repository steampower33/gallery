// 표면 아래 산란: 빛이 안으로 들어가 헤매다 다른 자리로 나온다.
//   jelly.wgsl  젤리 곰, 번지기, 두께, 정답 (글 끝에 실린다)
//   index.ts    패스의 순서와, 단면에서 빛 알갱이를 좇는 그림
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import { createPasses, type Passes } from '../_shared/passes'
import shader from './jelly.wgsl?raw'
import notesHtml from './notes.md'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{shader}}', () => escapeHtml(shader.trim()))

const values = { picture: 0, method: 3, kind: 0, sun: 150, radius: 1, wrap: 0.5, edge: 1, view: 0, turn: 0, wide: 0 }

export const params: readonly ParamDef[] = [
  { key: 'picture', label: '그림 (0 젤리 곰 · 1 단면에서 헤매는 빛)', min: 0, max: 1, step: 1, value: values.picture },
  { key: 'method', label: '방법 (0 겉에서만 · 1 둘러 감기 · 2 번지기 · 3 번지기와 두께 · 4 정답)', min: 0, max: 4, step: 1, value: values.method },
  { key: 'kind', label: '재질 (0 젤리 · 1 양초 · 2 살갗 · 3 옥)', min: 0, max: 3, step: 1, value: values.kind },
  { key: 'sun', label: '해의 방향 (0 앞 · 180 뒤)', min: 0, max: 360, step: 5, value: values.sun },
  { key: 'radius', label: '빛이 퍼지는 거리 (배)', min: 0, max: 4, step: 0.1, value: values.radius },
  { key: 'wrap', label: '둘러 감는 정도', min: 0, max: 1, step: 0.05, value: values.wrap },
  { key: 'edge', label: '앞뒤로 먼 것은 덜 섞기', min: 0, max: 1, step: 1, value: values.edge },
  { key: 'view', label: '보기 (0 그림 · 1 겉의 빛만 · 2 두께)', min: 0, max: 2, step: 1, value: values.view },
  { key: 'turn', label: '빙글 돌리기', min: 0, max: 1, step: 1, value: values.turn },
  { key: 'wide', label: '단면 (0 헤매는 길 · 1 나온 자리의 분포)', min: 0, max: 1, step: 1, value: values.wide },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 젤리 곰
  plaster: { method: 0, sun: 60 }, // 겉에서만 튀면
  walk: { picture: 1 }, // 안에서 헤매기
  profile: { picture: 1, wide: 1 }, // 나온 자리의 분포
  answer: { method: 4 }, // 그대로 흉내 내기
  wrap: { method: 1, sun: 70 }, // 둘러 감기
  blur: { method: 2, sun: 70, view: 1 }, // 겉의 빛을 번지게
  edge: { method: 2, sun: 60, view: 1, edge: 0, radius: 2 }, // 화면에서는 옆이지만
  thick: { view: 2 }, // 두께
  back: { turn: 1 }, // 뒤에서 비추기
  kinds: { kind: 2, sun: 110 }, // 살갗, 양초, 옥
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

// 반사율, 부딪히기까지의 평균 거리 (곰의 키가 2쯤이다)
const KINDS = [
  { name: '젤리', color: [0.86, 0.16, 0.1], path: [0.2, 0.05, 0.035] },
  { name: '양초', color: [0.94, 0.89, 0.76], path: [0.11, 0.08, 0.05] },
  { name: '살갗', color: [0.82, 0.56, 0.44], path: [0.1, 0.04, 0.025] },
  { name: '옥', color: [0.36, 0.76, 0.5], path: [0.06, 0.13, 0.08] },
]
const METHODS = ['겉에서만 튀는 빛', '둘러 감기', '화면에서 번지기', '번지기와 두께', '안을 헤매는 정답']
const DIM: [number, number, number] = [0.6, 0.63, 0.72]
const TAU = Math.PI * 2
const MAX_PIXELS = 900_000

let g: Passes | null = null
let d: Draw | null = null
let canvasRef: HTMLCanvasElement | null = null
let listener: ((e: PointerEvent) => void) | null = null
let yaw = 0
let pitch = 0.12
let held = { x: 0, y: 0 }
let count = 0
let ticks = 0
let seen = ''
let last = 0
let spin = 0

// 단면의 빛 알갱이
interface Walker { c: number; trail: number[]; done: number; life: number }
let walkers: Walker[] = []
const BINS = 48
let bins = [new Float32Array(BINS), new Float32Array(BINS), new Float32Array(BINS)]
let sent = [0, 0, 0]
let wait = 0
let kindSeen = -1

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  g = createPasses(canvas, device, gpu, shader)
  d = createDraw(canvas, device, gpu)
  canvasRef = canvas
  listener = (e) => {
    if (e.type === 'pointermove' && e.buttons !== 0) {
      const r = canvas.getBoundingClientRect()
      const m = Math.min(r.width, r.height)
      yaw -= ((e.clientX - held.x) / m) * 3
      pitch = Math.max(-0.05, Math.min(1.2, pitch + ((e.clientY - held.y) / m) * 2))
    }
    held = { x: e.clientX, y: e.clientY }
  }
  canvas.style.touchAction = 'none'
  canvas.addEventListener('pointerdown', listener)
  canvas.addEventListener('pointermove', listener)
  yaw = 0
  pitch = 0.12
  count = ticks = last = spin = wait = 0
  seen = ''
  kindSeen = -1
}

function halton(i: number, base: number): number {
  let f = 1
  let r = 0
  while (i > 0) {
    f /= base
    r += f * (i % base)
    i = Math.floor(i / base)
  }
  return r
}

/** 한 번 부딪힐 때 살아남을 확률. 넉넉히 튕기고 나온 비율이 a 가 되게 거꾸로 구한다. */
function survive(a: number): number {
  const k = 1.139 + 1.17 * a
  const s = (k - Math.sqrt(k * k - 0.556 * (1 - a))) / 0.278
  return 1 - s * s
}

/** 겉의 한 점으로 들어가 나오거나 먹힐 때까지. trail 은 (가로, 깊이) 의 목록. */
function send(c: number): { trail: number[]; out: number } {
  const kind = KINDS[values.kind]!
  const live = survive(kind.color[c]!)
  const step = kind.path[c]!
  let [x, y, z] = [0, 0, 0]
  let up = -Math.sqrt(Math.random())
  let a = Math.random() * TAU
  const trail = [0, 0]
  for (let i = 0; i < 400; i++) {
    const s = Math.sqrt(1 - up * up)
    const t = -Math.log(1 - Math.random()) * step
    const next = y + up * t
    if (next > 0) {
      const f = -y / up
      x += s * Math.cos(a) * f
      z += s * Math.sin(a) * f
      trail.push(x, 0)
      return { trail, out: Math.hypot(x, z) }
    }
    x += s * Math.cos(a) * t
    z += s * Math.sin(a) * t
    y = next
    trail.push(x, y)
    if (Math.random() > live) return { trail, out: -1 }
    up = Math.random() * 2 - 1
    a = Math.random() * TAU
  }
  return { trail, out: -1 }
}

const RGB: Color[] = [[1, 0.42, 0.38, 1], [0.42, 0.9, 0.5, 1], [0.45, 0.65, 1, 1]]
const NAMES = ['빨강', '초록', '파랑']

function drawSlab(dt: number): void {
  const q = d!
  if (kindSeen !== values.kind) {
    walkers = []
    bins = [new Float32Array(BINS), new Float32Array(BINS), new Float32Array(BINS)]
    sent = [0, 0, 0]
    kindSeen = values.kind
  }
  const kind = KINDS[values.kind]!
  q.begin()
  const top = q.h * (values.wide ? 0.56 : 0.34)
  const mid = q.w / 2
  const reach = 1.1 // 그림의 가로 절반이 나타내는 길이
  const s = (q.w * 0.46) / reach
  const body: Color = [kind.color[0]! * 0.32, kind.color[1]! * 0.32, kind.color[2]! * 0.32, 1]
  q.fill([0, top, q.w, top, q.w, q.h, 0, q.h], body)
  q.line(0, top, q.w, top, [0.8, 0.8, 0.85, 0.7], 1.5 * q.dpr)

  wait -= dt
  if (values.wide === 0) {
    if (wait <= 0 && walkers.length < 14) {
      wait = 0.28
      const c = Math.floor(Math.random() * 3)
      let w = send(c)
      for (let i = 0; i < 6 && w.trail.length < 10; i++) w = send(c) // 너무 짧은 길은 보여 줄 것이 없다
      walkers.push({ c, trail: w.trail, done: 0, life: w.out < 0 ? -1 : 1 })
    }
  } else {
    walkers = []
    for (let c = 0; c < 3; c++) {
      if (sent[c]! >= 60000) continue
      for (let i = 0; i < 260; i++) {
        const { out } = send(c)
        sent[c]!++
        if (out >= 0 && out < reach) bins[c]![Math.floor((out / reach) * BINS)]!++
      }
    }
  }
  walkers = walkers.filter((w) => w.done < w.trail.length / 2 + 26)
  for (const w of walkers) {
    w.done += dt * 16
    const n = w.trail.length / 2
    const upto = Math.min(w.done, n - 1)
    const fade = Math.max(0, Math.min(1, 1 - (w.done - n) / 24))
    const color: Color = [RGB[w.c]![0], RGB[w.c]![1], RGB[w.c]![2], 0.85 * fade]
    const pts: number[] = []
    for (let i = 0; i <= Math.floor(upto); i++) pts.push(mid + w.trail[i * 2]! * s, top - w.trail[i * 2 + 1]! * s)
    const i = Math.floor(upto)
    if (i < n - 1) {
      const f = upto - i
      pts.push(mid + (w.trail[i * 2]! * (1 - f) + w.trail[i * 2 + 2]! * f) * s, top - (w.trail[i * 2 + 1]! * (1 - f) + w.trail[i * 2 + 3]! * f) * s)
    }
    if (pts.length >= 4) q.polyline(pts, color, 1.6 * q.dpr)
    const [ex, ey] = [pts[pts.length - 2]!, pts[pts.length - 1]!]
    if (i >= n - 1) {
      if (w.life > 0) q.arrow(ex, ey, ex + (ex > mid ? 14 : -14) * q.dpr, ey - 40 * q.dpr, color, 2 * q.dpr)
      else q.ring(ex, ey, 5 * q.dpr, color, 1.5 * q.dpr)
    } else q.circle(ex, ey, 3 * q.dpr, color)
  }
  q.arrow(mid, top - Math.min(top * 0.55, 90 * q.dpr), mid, top - 3 * q.dpr, [1, 0.93, 0.7, 1], 3 * q.dpr)

  if (values.wide === 1) {
    // 나온 자리의 분포: 막대는 센 것, 선은 식
    const base = top - 8 * q.dpr
    const tall = top - (q.compact ? 70 : 90) * q.dpr
    // 가장 높은 빛깔이 칸에 꽉 차지 않게, 제곱근으로 눌러 먼 꼬리까지 보인다
    const lift = (v: number) => Math.min(tall, tall * 0.5 * Math.sqrt(v / 2.2))
    for (let c = 0; c < 3; c++) {
      const a = kind.color[c]!
      const l = kind.path[c]!
      const k = 1.85 - a + 7 * Math.abs(a - 0.8) ** 3
      const col = RGB[c]!
      const line: number[] = []
      for (let i = 0; i < BINS; i++) {
        const r = ((i + 0.5) / BINS) * reach
        const seenHere = ((bins[c]![i]! / Math.max(1, sent[c]!)) * BINS) / reach
        const h = lift(seenHere)
        for (const side of [-1, 1]) {
          const x = mid + side * r * s
          const half = ((reach / BINS) * s) / 2
          q.fill([x - half, base, x + half, base, x + half, base - h, x - half, base - h], [col[0], col[1], col[2], 0.28])
        }
        line.push(r, ((a * k) / (4 * l)) * (Math.exp((-k * r) / l) + Math.exp((-k * r) / (3 * l))))
      }
      for (const side of [-1, 1]) {
        const pts: number[] = []
        for (let i = 0; i < line.length; i += 2) pts.push(mid + side * line[i]! * s, base - lift(line[i + 1]!))
        q.polyline(pts, col, 2 * q.dpr)
      }
    }
    // 위에서 내려다본 얼룩
    const R = Math.min(q.w * 0.3, (q.h - top) * 0.36)
    const cy = top + (q.h - top) * 0.47
    for (let i = 26; i > 0; i--) {
      const r = (i / 26) ** 1.6 * 0.75
      const rgb = [0, 1, 2].map((c) => {
        const a = kind.color[c]!
        const l = kind.path[c]!
        const k = 1.85 - a + 7 * Math.abs(a - 0.8) ** 3
        const v = (a * k * (Math.exp((-k * r) / l) + Math.exp((-k * r) / (3 * l)))) / (8 * Math.PI * l * Math.max(r, 0.01))
        return Math.min(1, (v * 0.22) ** (1 / 2.2))
      })
      q.circle(mid, cy, (r / 0.75) * R, [rgb[0]!, rgb[1]!, rgb[2]!, 1])
    }
    q.label(mid, cy + R + 14 * q.dpr, '위에서 내려다본 얼룩', COLORS.dim)
  }
  const at = (n: number) => (q.compact ? 26 + n * 19 : 58 + n * 23) * q.dpr
  q.label(18 * q.dpr, at(0), `${kind.name}의 단면. 빛이 한 점으로 들어간다`, COLORS.text, 'l')
  if (values.wide === 1) q.label(18 * q.dpr, at(1), `막대는 빛깔마다 ${sent[0]!.toLocaleString()}개를 센 것, 선은 식`, COLORS.dim, 'l')
  else q.label(18 * q.dpr, at(1), '화살표는 나온 빛, 동그라미는 먹힌 빛', COLORS.dim, 'l')
  if (values.wide === 0) NAMES.forEach((n, c) => q.label(q.w - 18 * q.dpr, q.h - (74 - c * 22) * q.dpr, `${n} 한 걸음 ${kind.path[c]!.toFixed(3)}`, RGB[c]!, 'r'))
  q.end()
}

export function frame(time: number): void {
  if (!g || !d) return
  const dt = Math.max(0, Math.min(time - last, 0.05))
  last = time
  if (values.picture === 1) {
    g.submit() // 글자를 비운다
    drawSlab(dt)
    seen = ''
    return
  }
  d.begin()
  d.end()
  const p = g
  if (values.turn === 1) spin += dt
  const k = Math.min(1, Math.sqrt(MAX_PIXELS / (p.w * p.h)))
  const [w, h] = [Math.round(p.w * k), Math.round(p.h * k)]
  const wide = w / h
  const kind = KINDS[values.kind]!
  const f = [-Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)]
  const eye = [0, 1.02, 0].map((v, i) => v - f[i]! * 6)
  const right = [Math.cos(yaw), 0, -Math.sin(yaw)]
  const up = [right[1]! * f[2]! - right[2]! * f[1]!, right[2]! * f[0]! - right[0]! * f[2]!, right[0]! * f[1]! - right[1]! * f[0]!]
  const a = ((values.sun + spin * 40) / 360) * TAU
  const s = [Math.sin(a) * 0.86, 0.5, Math.cos(a) * 0.86]
  const len = Math.hypot(...s)
  const key = JSON.stringify([values, w, h, yaw, pitch, a])
  if (key !== seen) count = 0
  seen = key
  const most = values.method === 4 ? 4000 : 24
  const [now, before] = [p.image(`sum${ticks % 2}`, w, h), p.image(`sum${(ticks + 1) % 2}`, w, h)]
  const u = (axis: number[], size = [w, h]) => [
    ...size, count === 0 ? 0 : halton(count, 2) - 0.5, count === 0 ? 0 : halton(count, 3) - 0.5,
    ...eye, wide, ...right, 0.24 * Math.max(1, 0.85 / wide), ...up, values.method, ...f, values.view,
    ...s.map((v) => v / len), values.radius, ...kind.color, values.wrap, ...kind.path, values.edge,
    ...axis, count + 1, (ticks * 7919) % 1000003,
  ]
  let result = before
  if (count < most) {
    const light = p.image('light', w, h)
    p.run('light', [], light, u([0, 0]))
    let source = light
    if (values.method === 2 || values.method === 3) {
      const across = p.image('across', w, h)
      const both = p.image('both', w, h)
      p.run('blur', [light], across, u([1, 0]))
      p.run('blur', [across], both, u([0, 1]))
      source = both
    } else if (values.method === 4) {
      const wander = p.image('wander', w, h)
      p.run('walk', [light], wander, u([0, 0]))
      source = wander
    }
    const done = p.image('done', w, h)
    p.run('finish', [source], done, u([0, 0]))
    p.run('average', [done, before], now, u([0, 0]))
    result = now
    ticks++
    count++
  }
  p.run('show', [result], null, u([0, 0], [p.w, p.h]))
  p.info(0, `${kind.name} · ${METHODS[values.method]}`)
  p.info(1, values.view === 1 ? '색을 입히기 전, 겉에 드는 빛' : values.view === 2 ? '해를 향해 뚫고 나가는 거리. 밝을수록 얇다' : values.method === 4 ? `픽셀마다 빛 ${count.toLocaleString()}개` : `해는 ${Math.round((((a / TAU) * 360) % 360) / 5) * 5}도`, DIM)
  p.submit()
}

export function dispose(): void {
  if (canvasRef && listener) {
    canvasRef.removeEventListener('pointerdown', listener)
    canvasRef.removeEventListener('pointermove', listener)
  }
  g?.dispose()
  d?.dispose()
  g = null
  d = null
  canvasRef = null
  walkers = []
}
