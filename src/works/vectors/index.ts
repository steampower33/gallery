// 벡터, 내적, 외적. 두 벡터를 끌어 움직이면서 연산의 결과가 그림에서 무엇인지 본다.
//   math.ts  벡터 연산 (글 끝에 실린다)
// 그리기는 ../_shared/draw.ts 를 쓴다. 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import mathCode from './math.ts?raw'
import notesHtml from './notes.md'
import { add, angle, cross2, cross3, dot, length, normalize, project, type Vec2 } from './math'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{code}}', () => escapeHtml(mathCode.trim()))

const values = {
  view: 2, // 0 벡터 하나, 1 덧셈, 2 내적, 3 빛과 면, 4 넓이(2차원 외적), 5 3차원 외적
  ax: 3,
  ay: 1,
  bx: 1,
  by: 2.5,
}

export const params: readonly ParamDef[] = [
  { key: 'view', label: '보기 (0 벡터 · 1 덧셈 · 2 내적 · 3 빛 · 4 넓이 · 5 외적)', min: 0, max: 5, step: 1, value: values.view },
  { key: 'ax', label: 'a의 x', min: -4, max: 4, step: 0.1, value: values.ax },
  { key: 'ay', label: 'a의 y', min: -4, max: 4, step: 0.1, value: values.ay },
  { key: 'bx', label: 'b의 x', min: -4, max: 4, step: 0.1, value: values.bx },
  { key: 'by', label: 'b의 y', min: -4, max: 4, step: 0.1, value: values.by },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  vector: { view: 0 }, // 벡터는 화살표다
  add: { view: 1 }, // 이어 붙이기
  dot: { view: 2 }, // 내적은 그림자의 길이
  sign: { view: 2, bx: -1, by: 3 }, // 내적의 부호
  light: { view: 3, ax: 2, ay: 3 }, // 빛과 면
  area: { view: 4 }, // 2차원 외적은 넓이
  cross: { view: 5 }, // 3차원 외적은 수직인 벡터
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

let draw: Draw | null = null
let dragging: 'a' | 'b' | null = null
let wasDown = false

const fmt = (n: number) => (Math.abs(n) < 0.005 ? '0.00' : n.toFixed(2))
const vec = (v: readonly number[]) => `(${v.map((n) => n.toFixed(1)).join(', ')})`

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  draw = createDraw(canvas, device, gpu)
  canvas.style.cursor = 'grab'
  dragging = null
  wasDown = false
}

export function frame(time: number): void {
  if (!draw) return
  const d = draw
  const view = values.view
  const cx = d.w / 2
  const cy = d.h / 2
  const unit = Math.min(d.w, d.h) / (view === 5 ? 13 : 9.5) // 한 칸의 픽셀 수

  // ---- 끌기: 누른 자리에서 가까운 화살표 끝을 잡는다 ----
  const toPx = (v: Vec2): Vec2 => [cx + v[0] * unit, cy - v[1] * unit]
  const a: Vec2 = [values.ax, values.ay]
  const b: Vec2 = [values.bx, values.by]
  if (view !== 5) {
    const p = d.pointer
    if (p.down && !wasDown) {
      const near = (v: Vec2) => Math.hypot(toPx(v)[0] - p.x, toPx(v)[1] - p.y)
      const grab = 34 * d.dpr
      const da = near(a)
      const db = view === 0 || view === 3 ? Infinity : near(b)
      dragging = Math.min(da, db) < grab ? (da <= db ? 'a' : 'b') : null
    }
    if (!p.down) dragging = null
    if (dragging) {
      const clamp = (n: number) => Math.max(-4, Math.min(4, Math.round(n * 10) / 10))
      const x = clamp((p.x - cx) / unit)
      const y = clamp((cy - p.y) / unit)
      if (dragging === 'a') {
        values.ax = x
        values.ay = y
      } else {
        values.bx = x
        values.by = y
      }
    }
    wasDown = p.down
  }

  d.begin()
  const arrow = (from: Vec2, to: Vec2, color: Color, width = 3.5) => {
    const p0 = toPx(from)
    const p1 = toPx(to)
    d.arrow(p0[0], p0[1], p1[0], p1[1], color, width)
  }
  const dashed = (from: Vec2, to: Vec2, color: Color) => {
    const p0 = toPx(from)
    const p1 = toPx(to)
    const n = Math.max(1, Math.round(Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) / (10 * d.dpr)))
    for (let i = 0; i < n; i += 2) {
      const t0 = i / n
      const t1 = Math.min(1, (i + 1) / n)
      d.line(p0[0] + (p1[0] - p0[0]) * t0, p0[1] + (p1[1] - p0[1]) * t0, p0[0] + (p1[0] - p0[0]) * t1, p0[1] + (p1[1] - p0[1]) * t1, color, 1.5)
    }
  }
  const text = (at: Vec2, s: string, color: Color = COLORS.text, dx = 0, dy = 0) => {
    const p = toPx(at)
    d.label(p[0] + dx * d.dpr, p[1] + dy * d.dpr, s, color)
  }
  const O: Vec2 = [0, 0]

  if (view === 5) {
    drawCross3d(d, a, b, time, unit)
    d.end()
    return
  }

  // 모눈과 축.
  for (let i = -6; i <= 6; i++) {
    const c = i === 0 ? COLORS.axis : COLORS.grid
    d.line(cx + i * unit, 0, cx + i * unit, d.h, c, i === 0 ? 1.5 : 1)
    d.line(0, cy - i * unit, d.w, cy - i * unit, c, i === 0 ? 1.5 : 1)
  }

  const top = (d.compact ? 44 : 58) * d.dpr // 화면 위쪽에 값을 적는 줄
  const info = (line: number, s: string, color: Color = COLORS.text) => d.label(14 * d.dpr, top + line * (d.compact ? 14 : 22) * d.dpr, s, color, 'l')

  if (view === 0) {
    dashed(O, [a[0], 0], COLORS.dim)
    dashed([a[0], 0], a, COLORS.dim)
    arrow(O, normalize(a), COLORS.yellow, 5)
    arrow(O, a, COLORS.red)
    text([a[0] / 2, 0], `x = ${a[0].toFixed(1)}`, COLORS.dim, 0, a[1] >= 0 ? 14 : -14)
    text([a[0], a[1] / 2], `y = ${a[1].toFixed(1)}`, COLORS.dim, a[0] >= 0 ? 34 : -34, 0)
    text(a, 'a', COLORS.red, 12, -12)
    info(0, `a = ${vec(a)}`, COLORS.red)
    info(1, `길이 |a| = ${fmt(length(a))}`)
    info(2, `방향 (길이 1) = ${vec(normalize(a).map((n) => Math.round(n * 100) / 100))}`, COLORS.yellow)
  } else if (view === 1) {
    const sum = add(a, b)
    arrow(a, sum, [...COLORS.blue.slice(0, 3), 0.45] as unknown as Color, 2.5)
    arrow(b, sum, [...COLORS.red.slice(0, 3), 0.45] as unknown as Color, 2.5)
    arrow(O, a, COLORS.red)
    arrow(O, b, COLORS.blue)
    arrow(O, sum, COLORS.yellow)
    text(a, 'a', COLORS.red, 12, 12)
    text(b, 'b', COLORS.blue, -12, -12)
    text(sum, 'a + b', COLORS.yellow, 22, -12)
    info(0, `a = ${vec(a)}`, COLORS.red)
    info(1, `b = ${vec(b)}`, COLORS.blue)
    info(2, `a + b = ${vec(sum)}`, COLORS.yellow)
  } else if (view === 2) {
    const shadow = project(b, a)
    const value = dot(a, b)
    const color = value >= 0 ? COLORS.yellow : COLORS.purple
    // a 가 놓인 직선.
    const far = normalize(a)
    dashed([far[0] * -7, far[1] * -7], [far[0] * 7, far[1] * 7], COLORS.grid)
    dashed(b, shadow, COLORS.dim)
    arrow(O, a, COLORS.red)
    arrow(O, b, COLORS.blue)
    const p0 = toPx(O)
    const p1 = toPx(shadow)
    d.line(p0[0], p0[1], p1[0], p1[1], color, 6)
    d.circle(p1[0], p1[1], 4, color)
    text(a, 'a', COLORS.red, 12, 12)
    text(b, 'b', COLORS.blue, -12, -12)
    const theta = angle(a, b)
    info(0, `a · b = ${fmt(value)}`, color)
    info(1, `사이의 각 θ = ${((theta * 180) / Math.PI).toFixed(0)}°,  cos θ = ${fmt(Math.cos(theta))}`)
    info(2, `b의 그림자 길이 = ${fmt(length(a) > 0 ? value / length(a) : 0)}`, color)
  } else if (view === 3) {
    // 면은 가로로 누워 있고 법선 N 은 위를 본다. a 의 방향이 빛이 오는 쪽이다.
    const n: Vec2 = [0, 1]
    const l = normalize(a)
    const brightness = Math.max(0, dot(n, l))
    const left = toPx([-3.5, 0])
    const right = toPx([3.5, -0.5])
    const g = 0.08 + 0.9 * brightness
    d.fill([left[0], left[1], right[0], left[1], right[0], right[1], left[0], right[1]], [g, g * 0.95, g * 0.8, 1])
    // 빛줄기들.
    for (let i = -2; i <= 2; i++) {
      const foot: Vec2 = [i * 1.2, 0]
      const from: Vec2 = [foot[0] + l[0] * 4.2, foot[1] + l[1] * 4.2]
      if (l[1] > 0) arrow(from, foot, [...COLORS.yellow.slice(0, 3), 0.35] as unknown as Color, 1.5)
    }
    arrow(O, [0, 2], COLORS.green)
    arrow(O, [l[0] * 2, l[1] * 2], COLORS.yellow)
    const sun = toPx([l[0] * 4.2, l[1] * 4.2])
    d.circle(sun[0], sun[1], 11, COLORS.yellow)
    text([0, 2], 'N', COLORS.green, -14, -8)
    text([l[0] * 2, l[1] * 2], 'L', COLORS.yellow, 14, -8)
    info(0, `N · L = ${fmt(dot(n, l))}`, COLORS.yellow)
    info(1, `면의 밝기 = ${(brightness * 100).toFixed(0)}%`)
  } else {
    const value = cross2(a, b)
    const color = value >= 0 ? COLORS.green : COLORS.purple
    const sum = add(a, b)
    const q = [O, a, sum, b].flatMap((v) => toPx(v))
    d.fill(q, [color[0], color[1], color[2], 0.28])
    d.polyline(q, [color[0], color[1], color[2], 0.7], 1.5, true)
    arrow(O, a, COLORS.red)
    arrow(O, b, COLORS.blue)
    text(a, 'a', COLORS.red, 12, 12)
    text(b, 'b', COLORS.blue, -12, -12)
    info(0, `a × b = ${fmt(value)}`, color)
    info(1, `평행사변형의 넓이 = ${fmt(Math.abs(value))}`)
    info(2, value === 0 ? 'b는 a와 같은 직선 위에 있다' : value > 0 ? 'b는 a의 왼쪽에 있다 (반시계 방향)' : 'b는 a의 오른쪽에 있다 (시계 방향)', color)
  }

  if (view !== 3) {
    const tips: Vec2[] = view === 0 ? [a] : [a, b]
    for (const tip of tips) {
      const p = toPx(tip)
      d.ring(p[0], p[1], 9, [1, 1, 1, 0.35], 1.5)
    }
  } else {
    const p = toPx([normalize(a)[0] * 4.2, normalize(a)[1] * 4.2])
    d.ring(p[0], p[1], 15, [1, 1, 1, 0.35], 1.5)
  }
  d.end()
}

/** 3차원 외적. a 와 b 는 바닥(xy 평면)에 누워 있고, a × b 는 바닥에 수직으로 선다. 천천히 돌려 가며 보여 준다. */
function drawCross3d(d: Draw, a: Vec2, b: Vec2, time: number, unit: number): void {
  const spin = time * 0.25 + 0.6
  const cs = Math.cos(spin)
  const sn = Math.sin(spin)
  const cx = d.w / 2
  const cy = d.h * 0.62
  // 비스듬히 내려다보는 그림. z 가 위쪽이다.
  const toPx = (x: number, y: number, z: number): Vec2 => {
    const rx = x * cs - y * sn
    const ry = x * sn + y * cs
    return [cx + rx * unit, cy - ry * unit * 0.42 - z * unit * 0.9]
  }
  const line = (p: readonly number[], q: readonly number[], color: Color, width = 1) => {
    const p0 = toPx(p[0]!, p[1]!, p[2]!)
    const p1 = toPx(q[0]!, q[1]!, q[2]!)
    d.line(p0[0], p0[1], p1[0], p1[1], color, width)
  }
  const arrow = (q: readonly number[], color: Color) => {
    const p0 = toPx(0, 0, 0)
    const p1 = toPx(q[0]!, q[1]!, q[2]!)
    d.arrow(p0[0], p0[1], p1[0], p1[1], color, 3.5)
  }
  for (let i = -4; i <= 4; i++) {
    line([i, -4, 0], [i, 4, 0], i === 0 ? COLORS.axis : COLORS.grid, 1)
    line([-4, i, 0], [4, i, 0], i === 0 ? COLORS.axis : COLORS.grid, 1)
  }
  line([0, 0, -5], [0, 0, 5.5], COLORS.axis, 1.5)

  const a3 = [a[0], a[1], 0] as const
  const b3 = [b[0], b[1], 0] as const
  const c = cross3(a3, b3)
  const color = c[2] >= 0 ? COLORS.green : COLORS.purple
  // 길이가 넓이와 같으므로 길어지면 화면을 벗어난다. 그림에서는 절반 길이로 그린다.
  const shown = [0, 0, c[2] * 0.5] as const
  const quad = [toPx(0, 0, 0), toPx(a[0], a[1], 0), toPx(a[0] + b[0], a[1] + b[1], 0), toPx(b[0], b[1], 0)].flat()
  d.fill(quad, [color[0], color[1], color[2], 0.25])
  arrow(a3, COLORS.red)
  arrow(b3, COLORS.blue)
  arrow(shown, color)
  const label = (q: readonly number[], s: string, col: Color) => {
    const p = toPx(q[0]!, q[1]!, q[2]!)
    d.label(p[0] + 14 * d.dpr, p[1] - 10 * d.dpr, s, col)
  }
  label(a3, 'a', COLORS.red)
  label(b3, 'b', COLORS.blue)
  label(shown, 'a × b', color)
  const top = (d.compact ? 44 : 58) * d.dpr
  const info = (n: number, s: string, col: Color = COLORS.text) => d.label(14 * d.dpr, top + n * (d.compact ? 14 : 22) * d.dpr, s, col, 'l')
  info(0, `a × b = ${vec(c)}`, color)
  info(1, `길이 = 평행사변형의 넓이 = ${fmt(Math.abs(c[2]))}  (그림에서는 절반 길이)`)
  info(2, `(a × b) · a = ${fmt(dot([c[0], c[1]], a))},  (a × b) · b = ${fmt(dot([c[0], c[1]], b))}`)
}

export function dispose(): void {
  draw?.dispose()
  draw = null
  dragging = null
}
