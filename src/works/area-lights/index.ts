// 면광원: 넓이가 있는 빛을 그림자 광선이나 난수 없이 정확히 더한다.
//   lights.wgsl  다각형의 빛과 견주어 볼 방법들 (글 끝에 실린다)
//   table.ts     반사 모양을 코사인으로 비트는 행렬의 표
//   index.ts     패스의 순서, 원리를 보이는 그림 둘
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import { createPasses, type Passes } from '../_shared/passes'
import shader from './lights.wgsl?raw'
import notesHtml from './notes.md'
import { SIZE, TABLE } from './table'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{shader}}', () => escapeHtml(shader.trim()))

const values = { picture: 0, method: 2, shape: 0, rough: 0.25, count: 3, size: 1, view: 0, shadow: 1, fix: 1, move: 0, angle: 55, low: 0 }

export const params: readonly ParamDef[] = [
  { key: 'picture', label: '그림 (0 빛나는 판 · 1 공에 비춘 다각형 · 2 반사 모양 비틀기)', min: 0, max: 2, step: 1, value: values.picture },
  { key: 'method', label: '방법 (0 점 하나 · 1 대표하는 점 · 2 다각형 그대로 · 3 정답)', min: 0, max: 3, step: 1, value: values.method },
  { key: 'shape', label: '모양 (0 네모 · 1 세모 · 2 별 · 3 가는 띠)', min: 0, max: 3, step: 1, value: values.shape },
  { key: 'rough', label: '거칠기', min: 0.05, max: 1, step: 0.05, value: values.rough },
  { key: 'count', label: '빛나는 판의 수', min: 1, max: 3, step: 1, value: values.count },
  { key: 'size', label: '판의 크기 (배)', min: 0.2, max: 1.5, step: 0.1, value: values.size },
  { key: 'view', label: '보기 (0 모두 · 1 퍼진 빛만 · 2 반짝임만)', min: 0, max: 2, step: 1, value: values.view },
  { key: 'shadow', label: '그림자', min: 0, max: 1, step: 1, value: values.shadow },
  { key: 'fix', label: '대표하는 점: 봉우리 낮추기', min: 0, max: 1, step: 1, value: values.fix },
  { key: 'move', label: '판 돌리기', min: 0, max: 1, step: 1, value: values.move },
  { key: 'angle', label: '보는 각도 (도)', min: 0, max: 85, step: 5, value: values.angle },
  { key: 'low', label: '판을 지평선 아래로 내리기', min: 0, max: 1, step: 0.05, value: values.low },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 빛나는 판 셋
  point: { method: 0, shadow: 0 }, // 점으로 치면
  answer: { method: 3 }, // 정직하게 더하면
  sphere: { picture: 1 }, // 하늘에서 차지하는 넓이
  horizon: { picture: 1, low: 0.5 }, // 지평선
  diffuse: { view: 1, shadow: 0 }, // 퍼진 빛
  near: { method: 1, shadow: 0 }, // 대표하는 점
  twist: { picture: 2, rough: 0.5, angle: 45 }, // 비틀기
  exact: { view: 2, shadow: 0 }, // 반짝임까지
  shapes: { shape: 2, count: 1, rough: 0.15, move: 1, shadow: 0 }, // 어떤 다각형이든
  shadow: { rough: 0.5 }, // 그림자
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

const DIM: [number, number, number] = [0.6, 0.63, 0.72]
const MAX_PIXELS = 900_000

/** 표를 담는 셰이더. 첫 프레임에 작은 그림 두 장으로 구워 둔다. */
const bake = /* wgsl */ `
var<private> table = array<f32, ${SIZE * SIZE * 6}>(${TABLE.map((v) => (Number.isInteger(v) ? `${v}.0` : `${v}`)).join(',')});
@fragment fn bake(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let i = (u32(pos.y) * ${SIZE}u + u32(pos.x)) * 6u;
  if (u.view > 0.5) { return vec4f(table[i + 4u], table[i + 5u], 0.0, 1.0); }
  return vec4f(table[i], table[i + 1u], table[i + 2u], table[i + 3u]);
}
`

let g: Passes | null = null
let d: Draw | null = null
let canvasRef: HTMLCanvasElement | null = null
let listener: ((e: PointerEvent) => void) | null = null
let yaw = 0
let pitch = 0.2
let held = { x: 0, y: 0 }
let baked = false
let count = 0
let ticks = 0
let seen = ''
let last = 0
let clock = 0

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  g = createPasses(canvas, device, gpu, shader + bake)
  d = createDraw(canvas, device, gpu)
  canvasRef = canvas
  listener = (e) => {
    if (e.type === 'pointermove' && e.buttons !== 0) {
      const r = canvas.getBoundingClientRect()
      const m = Math.min(r.width, r.height)
      yaw = Math.max(-1.2, Math.min(1.2, yaw - ((e.clientX - held.x) / m) * 2))
      pitch = Math.max(0.03, Math.min(1.2, pitch + ((e.clientY - held.y) / m) * 1.5))
    }
    held = { x: e.clientX, y: e.clientY }
  }
  canvas.style.touchAction = 'none'
  canvas.addEventListener('pointerdown', listener)
  canvas.addEventListener('pointermove', listener)
  yaw = 0
  pitch = 0.2
  baked = false
  count = ticks = last = clock = 0
  seen = ''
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

type V3 = [number, number, number]
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const unit = (a: V3): V3 => {
  const l = Math.hypot(...a)
  return [a[0] / l, a[1] / l, a[2] / l]
}
const mix = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]

/** 한 점을 감싼 반구에 네모를 비추고, 그것을 다시 바닥에 내린다. */
function drawSphere(): void {
  const q = d!
  q.begin()
  const k = q.dpr
  const R = Math.min(q.w * 0.27, q.h * 0.26)
  const cx = q.w * 0.44
  const cy = q.h * 0.72
  const a = 0.5 + yaw + Math.sin(clock * 0.3) * 0.25
  const tilt = 0.38
  // z 가 위다
  const put = (p: V3): [number, number] => {
    const x = p[0] * Math.cos(a) - p[1] * Math.sin(a)
    const y = p[0] * Math.sin(a) + p[1] * Math.cos(a)
    return [cx + x * R, cy - (p[2] * Math.cos(tilt) + y * Math.sin(tilt)) * R]
  }
  const ring = (f: (t: number) => V3, color: Color, from = 0, to = 1) => {
    const pts: number[] = []
    for (let i = 0; i <= 48; i++) pts.push(...put(f(from + ((to - from) * i) / 48)))
    q.polyline(pts, color, 1.2 * k)
  }
  const T = Math.PI * 2
  const floor: number[] = []
  for (let i = 0; i < 48; i++) floor.push(...put([Math.cos((i / 48) * T), Math.sin((i / 48) * T), 0]))
  q.fill(floor, [0.14, 0.16, 0.22, 1])
  ring((t) => [Math.cos(t * T), Math.sin(t * T), 0], [0.5, 0.55, 0.68, 0.9])
  for (const h of [0.35, 0.7]) ring((t) => [Math.cos(t * T) * Math.sqrt(1 - h * h), Math.sin(t * T) * Math.sqrt(1 - h * h), h], [0.4, 0.45, 0.58, 0.35])
  for (let i = 0; i < 4; i++) ring((t) => [Math.cos((i / 4) * Math.PI) * Math.cos(t * Math.PI), Math.sin((i / 4) * Math.PI) * Math.cos(t * Math.PI), Math.sin(t * Math.PI)], [0.4, 0.45, 0.58, 0.35])

  const drop = values.low * 1.9
  const s = 0.62 * values.size
  const corners: V3[] = [[1.55, -0.75 * s, 1.35 - s], [1.55, 0.95 * s, 1.35 - s], [1.25, 0.95 * s, 1.35 + s], [1.25, -0.75 * s, 1.35 + s]].map(([x, y, z]) => [x! * 0.9, y! * 1.3, z! - drop])
  const panel = corners.flatMap((c) => put(c))
  q.fill(panel, [1, 0.75, 0.4, 0.5])
  q.polyline(panel, COLORS.yellow, 2 * k, true)
  // 지평선 아래를 자른다
  const cut: V3[] = []
  corners.forEach((p, i) => {
    const n = corners[(i + 1) % 4]!
    if (p[2] > 0) cut.push(p)
    if (p[2] > 0 !== n[2] > 0) cut.push(mix(p, n, p[2] / (p[2] - n[2])))
  })
  let sum = 0
  if (cut.length > 2) {
    const onBall: number[] = []
    const below: number[] = []
    cut.forEach((p, i) => {
      const n = cut[(i + 1) % cut.length]!
      const [u, v] = [unit(p), unit(n)]
      const c = cross(u, v)
      const l = Math.hypot(...c)
      if (l > 1e-6) sum += (Math.acos(Math.max(-1, Math.min(1, dot(u, v)))) * c[2]) / l
      for (let j = 0; j < 12; j++) {
        const e = unit(mix(p, n, j / 12))
        onBall.push(...put(e))
        below.push(...put([e[0], e[1], 0]))
      }
    })
    // 내린 모양은 오목할 수 있어 가운데에서 부채꼴로 채운다
    const fan = (pts: number[], c: Color) => {
      const m = [0, 0]
      for (let i = 0; i < pts.length; i += 2) {
        m[0]! += (pts[i]! * 2) / pts.length
        m[1]! += (pts[i + 1]! * 2) / pts.length
      }
      for (let i = 0; i < pts.length; i += 2) q.tri(m[0]!, m[1]!, pts[i]!, pts[i + 1]!, pts[(i + 2) % pts.length]!, pts[(i + 3) % pts.length]!, c)
    }
    fan(below, [0.45, 0.85, 0.5, 0.55])
    q.polyline(below, COLORS.green, 2 * k, true)
    fan(onBall, [0.4, 0.65, 1, 0.4])
    q.polyline(onBall, COLORS.blue, 2.5 * k, true)
    for (const p of cut) {
      const e = unit(p)
      q.line(...put([0, 0, 0]), ...put(p), [1, 0.82, 0.4, 0.28], 1.2 * k)
      q.line(...put(e), ...put([e[0], e[1], 0]), [0.45, 0.85, 0.5, 0.5], 1.2 * k)
    }
  }
  q.circle(...put([0, 0, 0]), 4 * k, COLORS.text)
  q.arrow(...put([0, 0, 0]), ...put([0, 0, 0.5]), COLORS.dim, 1.6 * k)
  const top = (n: number) => (q.compact ? 26 + n * 19 : 58 + n * 23) * k
  q.label(18 * k, top(0), `받는 빛 = 초록 넓이 ÷ 원의 넓이 = ${(Math.abs(sum) / T).toFixed(3)}`, COLORS.text, 'l')
  q.label(18 * k, top(1), '노랑: 판 · 파랑: 하늘에서 차지하는 자리 · 초록: 바닥에 내린 것', COLORS.dim, 'l')
  q.end()
}

/** 표에서 읽는다 (두 방향으로 섞어서). */
function look(rough: number, cos: number): number[] {
  const x = rough * (SIZE - 1)
  const y = Math.sqrt(1 - cos) * (SIZE - 1)
  const [i, j] = [Math.min(SIZE - 2, Math.floor(x)), Math.min(SIZE - 2, Math.floor(y))]
  const at = (a: number, b: number, n: number) => TABLE[(b * SIZE + a) * 6 + n]!
  return [0, 1, 2, 3, 4, 5].map((n) => (at(i, j, n) * (1 - x + i) + at(i + 1, j, n) * (x - i)) * (1 - y + j) + (at(i, j + 1, n) * (1 - x + i) + at(i + 1, j + 1, n) * (x - i)) * (y - j))
}

/** 옆에서 본 반사 모양과, 그것을 코사인으로 펴는 비틀기. */
function drawTwist(): void {
  const q = d!
  q.begin()
  const k = q.dpr
  const rough = values.rough
  const t = (values.angle * Math.PI) / 180
  const cos = Math.max(0.05, Math.cos(t))
  const V: V3 = [Math.sin(t), 0, cos]
  const [m11, m13, m31, m33, size] = look(rough, cos) as [number, number, number, number, number]
  const det = m11 * m33 - m13 * m31
  const a = Math.max(rough, 0.045) ** 2
  const ggx = (L: V3) => {
    if (L[2] <= 0) return 0
    const h = unit([V[0] + L[0], V[1] + L[1], V[2] + L[2]])
    const e = h[2] * h[2] * (a * a - 1) + 1
    const g = L[2] * Math.sqrt(cos * cos * (1 - a * a) + a * a) + cos * Math.sqrt(L[2] * L[2] * (1 - a * a) + a * a)
    return (((a * a) / (Math.PI * e * e)) * 0.5 * L[2]) / g
  }
  const twisted = (L: V3) => {
    const p: V3 = [m11 * L[0] + m13 * L[2], L[1], m31 * L[0] + m33 * L[2]]
    const l = Math.hypot(...p)
    return (size * Math.max(p[2] / l, 0) * Math.abs(det)) / Math.PI / l ** 3
  }
  const wideView = q.w > q.h * 1.15
  const R = Math.min(q.w * (wideView ? 0.2 : 0.4), q.h * (wideView ? 0.56 : 0.27))
  const left: [number, number] = wideView ? [q.w * 0.26, q.h * 0.8] : [q.w * 0.5, q.h * 0.49]
  const right: [number, number] = wideView ? [q.w * 0.74, q.h * 0.8] : [q.w * 0.5, q.h * 0.88]
  let peak = 0
  for (let i = 1; i < 180; i++) {
    const s = (i / 180) * Math.PI
    peak = Math.max(peak, ggx([Math.cos(s), 0, Math.sin(s)]))
  }
  const lobe = ([x, y]: [number, number], f: (L: V3) => number, top: number, line: Color, body: Color | null) => {
    const pts: number[] = []
    for (let i = 0; i <= 240; i++) {
      const s = (i / 240) * Math.PI
      const v = Math.sqrt(f([Math.cos(s), 0, Math.sin(s)]) / top)
      pts.push(x + Math.cos(s) * v * R, y - Math.sin(s) * v * R)
    }
    if (body) for (let i = 0; i + 3 < pts.length; i += 2) q.tri(x, y, pts[i]!, pts[i + 1]!, pts[i + 2]!, pts[i + 3]!, body)
    q.polyline(pts, line, 2.2 * k)
  }
  for (const [x, y] of [left, right]) q.line(x - R * 1.1, y, x + R * 1.1, y, COLORS.axis, 1.5 * k)
  lobe(left, ggx, peak, [1, 0.82, 0.4, 0.95], [1, 0.82, 0.4, 0.22])
  lobe(left, twisted, peak, COLORS.blue, null)
  const [lx, ly] = left
  q.arrow(lx + Math.sin(t) * R * 0.95, ly - Math.cos(t) * R * 0.95, lx + Math.sin(t) * R * 0.2, ly - Math.cos(t) * R * 0.2, COLORS.dim, 2 * k)
  lobe(right, (L) => L[2], 1, COLORS.blue, [0.4, 0.65, 1, 0.22])
  // 같은 판이 두 세계에서 어디에 놓이나
  const seg: [number, number][] = [[-1.02, 0.5], [-0.72, 0.98]]
  const swing = Math.sin(clock * 0.6) * 0.25
  const move = seg.map(([x, z]) => [x + swing, z] as [number, number])
  const draw = ([x, y]: [number, number], pts: [number, number][]) => {
    const [p, r] = pts.map(([u, w]) => [x + u * R, y - w * R] as [number, number]) as [[number, number], [number, number]]
    q.line(x, y, ...p, [1, 0.5, 0.42, 0.35], 1.2 * k)
    q.line(x, y, ...r, [1, 0.5, 0.42, 0.35], 1.2 * k)
    q.line(...p, ...r, COLORS.red, 5 * k)
  }
  draw(left, move)
  const there = move.map(([x, z]) => [m11 * x + m13 * z, m31 * x + m33 * z] as [number, number])
  const far = Math.max(...there.map(([x, z]) => Math.hypot(x, z)))
  draw(right, there.map(([x, z]) => [(x / far) * 1.05, (z / far) * 1.05] as [number, number]))
  q.label(lx, ly + 18 * k, '진짜 반사 모양 (노랑)과 맞춘 것 (파랑)', COLORS.text)
  q.label(right[0], right[1] + 18 * k, '비튼 세계: 그냥 코사인', COLORS.text)
  const top = (n: number) => (q.compact ? 26 + n * 19 : 58 + n * 23) * k
  q.label(18 * k, top(0), `거칠기 ${rough.toFixed(2)} · 보는 각도 ${values.angle}도`, COLORS.text, 'l')
  q.label(18 * k, top(1), '빨간 판도 함께 비튼다', COLORS.dim, 'l')
  q.end()
}

export function frame(time: number): void {
  if (!g || !d) return
  const dt = Math.max(0, Math.min(time - last, 0.05))
  last = time
  if (values.move === 1 || values.picture > 0) clock += dt
  if (values.picture > 0) {
    g.submit()
    if (values.picture === 1) drawSphere()
    else drawTwist()
    seen = ''
    return
  }
  d.begin()
  d.end()
  const p = g
  const k = Math.min(1, Math.sqrt(MAX_PIXELS / (p.w * p.h)))
  const [w, h] = [Math.round(p.w * k), Math.round(p.h * k)]
  const wide = w / h
  const f = [-Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)]
  const eye = [0, 0.85, 0.2].map((v, i) => Math.max(v - f[i]! * 6.4, i === 1 ? 0.15 : -99))
  const right = [Math.cos(yaw), 0, -Math.sin(yaw)]
  const up = [right[1]! * f[2]! - right[2]! * f[1]!, right[2]! * f[0]! - right[0]! * f[2]!, right[0]! * f[1]! - right[1]! * f[0]!]
  const n = values.count
  const size = values.size
  const colors = n === 1 ? [[5, 4.1, 2.9]] : [[4.6, 1.1, 2.4], [4.4, 3.8, 2.8], [0.7, 2.6, 4.8]]
  const lamps = [0, 1, 2].flatMap((i) => {
    const x = n === 1 ? 0 : n === 2 ? (i - 0.5) * 3.6 : (i - 1) * 2.35
    const turn = (n === 1 ? 0 : (1 - i) * 1.15) + Math.sin(clock * 0.7 + i * 1.3) * (values.move === 1 ? 0.9 : 0)
    const c = colors[i] ?? [0, 0, 0]
    const strong = values.shape === 3 ? 6 : 1
    return [x, 1.05 * size + 0.08, n === 1 || (i === 1 && n === 3) ? -1.3 : 0.75, turn, ...c.map((v) => v * strong), size]
  })
  const key = JSON.stringify([values, w, h, yaw, pitch, clock])
  if (key !== seen) count = 0
  seen = key
  const most = values.method === 3 ? 4000 : 48
  const u = (sizes = [w, h], view: number = values.view) => [
    ...sizes, count === 0 ? 0 : halton(count, 2) - 0.5, count === 0 ? 0 : halton(count, 3) - 0.5,
    ...eye, wide, ...right, 0.32 * Math.max(1, 1.45 / wide), ...up, values.method, ...f, view,
    values.rough, values.shape, values.shadow, (ticks * 7919) % 1000003, ...lamps, n, count + 1, values.fix, 0,
  ]
  const [ta, tb] = [p.image('table a', SIZE, SIZE), p.image('table b', SIZE, SIZE)]
  if (!baked) {
    p.run('bake', [], ta, u([w, h], 0))
    p.run('bake', [], tb, u([w, h], 1))
    baked = true
  }
  const [now, before] = [p.image(`sum${ticks % 2}`, w, h), p.image(`sum${(ticks + 1) % 2}`, w, h)]
  let result = before
  if (count < most) {
    const one = p.image('one', w, h)
    p.run('scene', [ta, ta, tb], one, u())
    p.run('average', [one, before], now, u())
    result = now
    ticks++
    count++
  }
  p.run('show', [result], null, u([p.w, p.h]))
  p.info(0, ['가운데의 점 하나로 치기', '대표하는 점', '다각형 그대로', '판 위를 마구 찍어 더하기'][values.method]!)
  p.info(1, values.method === 3 ? `픽셀마다 판 하나에 ${(count * 4).toLocaleString()}번` : `바닥의 거칠기 ${values.rough.toFixed(2)}${values.view === 1 ? ' · 퍼진 빛만' : values.view === 2 ? ' · 반짝임만' : ''}`, DIM)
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
}
