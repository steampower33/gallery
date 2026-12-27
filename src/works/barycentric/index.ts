// 무게중심 좌표. 삼각형의 꼭짓점과 점 P 를 끌어 움직이면서 세 가중치가 어떻게 변하는지 본다.
//   math.ts  변 함수와 무게중심 좌표 (글 끝에 실린다)
// 그리기는 ../_shared/draw.ts 를 쓴다. 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import mathCode from './math.ts?raw'
import notesHtml from './notes.md'
import { barycentric, inside, interpolate, lerp, type Vec2 } from './math'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{code}}', () => escapeHtml(mathCode.trim()))

const values = {
  view: 1, // 0 두 점 사이, 1 넓이와 가중치, 2 안과 밖, 3 색 섞기, 4 픽셀 칠하기
  t: 0.3, // 두 점 사이에서의 위치 (보기 0)
  px: 0.3, // 점 P
  py: 0,
  grid: 3, // 픽셀의 크기 (보기 4): 클수록 굵은 픽셀
}

export const params: readonly ParamDef[] = [
  { key: 'view', label: '보기 (0 두 점 · 1 넓이 · 2 안팎 · 3 색 · 4 픽셀)', min: 0, max: 4, step: 1, value: values.view },
  { key: 't', label: '두 점 사이의 위치', min: -0.5, max: 1.5, step: 0.05, value: values.t },
  { key: 'px', label: 'P의 x', min: -5, max: 5, step: 0.1, value: values.px },
  { key: 'py', label: 'P의 y', min: -4, max: 4, step: 0.1, value: values.py },
  { key: 'grid', label: '픽셀 크기', min: 1, max: 5, step: 1, value: values.grid },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  lerp: { view: 0, t: 0.3 }, // 두 점을 섞기
  three: { view: 1 }, // 세 점을 섞기
  area: { view: 1, px: 1.2, py: -0.6 }, // 넓이의 비
  special: { view: 1, px: 0.17, py: -0.17 }, // 꼭짓점, 변, 한가운데
  outside: { view: 2, px: 3.2, py: 1.8 }, // 음수면 밖이다
  color: { view: 3 }, // 꼭짓점의 값을 섞기
  pixels: { view: 4 }, // 삼각형을 칠하는 법
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

// 삼각형의 세 꼭짓점. 끌어서 옮길 수 있다.
const START: Vec2[] = [[-3.2, -2.2], [3.6, -1.6], [0.1, 3.1]]
const corners: Vec2[] = START.map((p) => [...p] as unknown as Vec2)
const CORNER_COLORS: Color[] = [COLORS.red, COLORS.green, COLORS.blue]
const NAMES = ['A', 'B', 'C']
const WEIGHTS = ['u', 'v', 'w']

let draw: Draw | null = null
let dragging = -1 // 0 ~ 2 꼭짓점, 3 점 P
let wasDown = false

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  draw = createDraw(canvas, device, gpu)
  canvas.style.cursor = 'grab'
  START.forEach((p, i) => (corners[i] = [p[0], p[1]]))
  dragging = -1
  wasDown = false
}

const f2 = (n: number) => (Math.abs(n) < 0.005 ? 0 : n).toFixed(2)

export function frame(): void {
  if (!draw) return
  const d = draw
  const view = values.view
  const cx = d.w / 2
  const cy = d.h * 0.54
  const unit = Math.min(d.w, d.h) / 10.5
  const toPx = (p: Vec2): Vec2 => [cx + p[0] * unit, cy - p[1] * unit]
  const [a, b, c] = corners as [Vec2, Vec2, Vec2]
  let p: Vec2 = view === 0 ? lerp(a, b, values.t) : [values.px, values.py]

  // ---- 끌기 ----
  const ptr = d.pointer
  if (ptr.down && !wasDown) {
    const handles: Vec2[] = view === 0 ? [a, b, [1e9, 1e9], p] : view === 4 ? [a, b, c] : [a, b, c, p]
    let best = 34 * d.dpr
    dragging = -1
    handles.forEach((h, i) => {
      const q = toPx(h)
      const dist = Math.hypot(q[0] - ptr.x, q[1] - ptr.y)
      if (dist < best) {
        best = dist
        dragging = i
      }
    })
  }
  if (!ptr.down) dragging = -1
  wasDown = ptr.down
  if (dragging >= 0) {
    const x = Math.max(-5, Math.min(5, (ptr.x - cx) / unit))
    const y = Math.max(-4, Math.min(4, (cy - ptr.y) / unit))
    if (dragging < 3) corners[dragging] = [x, y]
    else if (view === 0) {
      // 선분 위로만 움직인다: 포인터를 선분에 내린 자리.
      const ab: Vec2 = [b[0] - a[0], b[1] - a[1]]
      const len = ab[0] * ab[0] + ab[1] * ab[1]
      values.t = Math.max(-0.5, Math.min(1.5, ((x - a[0]) * ab[0] + (y - a[1]) * ab[1]) / len))
      p = lerp(a, b, values.t)
    } else {
      values.px = x
      values.py = y
      p = [x, y]
    }
  }

  d.begin()
  for (let i = -7; i <= 7; i++) {
    d.line(cx + i * unit, 0, cx + i * unit, d.h, COLORS.grid, 1)
    d.line(0, cy - i * unit, d.w, cy - i * unit, COLORS.grid, 1)
  }
  const left = 14 * d.dpr
  const top = (d.compact ? 44 : 58) * d.dpr
  const row = (d.compact ? 14 : 22) * d.dpr
  const info = (n: number, s: string, color: Color = COLORS.text) => d.label(left, top + n * row, s, color, 'l')
  const dot = (q: Vec2, color: Color, name: string, r = 7) => {
    const s = toPx(q)
    d.circle(s[0], s[1], r, color)
    d.ring(s[0], s[1], r + 4, [1, 1, 1, 0.3], 1.5)
    d.label(s[0] + 16 * d.dpr, s[1] - 14 * d.dpr, name, color)
  }
  const fade = (col: Color, alpha: number): Color => [col[0], col[1], col[2], alpha]
  const A = toPx(a)
  const B = toPx(b)
  const C = toPx(c)
  const P = toPx(p)

  if (view === 0) {
    // ---- 두 점 사이 ----
    const t = values.t
    const ext0 = toPx(lerp(a, b, -0.5))
    const ext1 = toPx(lerp(a, b, 1.5))
    d.line(ext0[0], ext0[1], ext1[0], ext1[1], COLORS.grid, 1.5)
    // P 에서 본 두 조각: B 쪽 조각의 길이가 A 의 몫이다.
    d.line(P[0], P[1], B[0], B[1], COLORS.red, 6)
    d.line(A[0], A[1], P[0], P[1], COLORS.green, 6)
    dot(a, COLORS.red, 'A')
    dot(b, COLORS.green, 'B')
    dot(p, COLORS.text, 'P', 6)
    info(0, `P = ${f2(1 - t)} · A + ${f2(t)} · B`)
    info(1, `A의 몫 ${f2(1 - t)} = 빨간 조각의 길이 비`, COLORS.red)
    info(2, `B의 몫 ${f2(t)} = 초록 조각의 길이 비`, COLORS.green)
    if (t < 0 || t > 1) info(3, '몫 하나가 음수다: P가 선분 밖에 있다', COLORS.purple)
    d.end()
    return
  }

  const weights = barycentric(a, b, c, p)
  const isInside = inside(weights)

  if (view === 4) {
    // ---- 픽셀 칠하기: 픽셀의 한가운데가 삼각형 안에 있으면 칠한다 ----
    const size = values.grid * 0.25
    const n = Math.ceil(6 / size)
    let count = 0
    for (let j = -n; j < n; j++) {
      for (let i = -n; i < n; i++) {
        const center: Vec2 = [(i + 0.5) * size, (j + 0.5) * size]
        const w = barycentric(a, b, c, center)
        const s0 = toPx([i * size, (j + 1) * size])
        const s1 = toPx([(i + 1) * size, j * size])
        if (inside(w)) {
          count++
          const col = interpolate(w, [1, 0.45, 0.38], [0.45, 0.85, 0.5], [0.4, 0.65, 1])
          d.fill([s0[0] + 1, s0[1] + 1, s1[0] - 1, s0[1] + 1, s1[0] - 1, s1[1] - 1, s0[0] + 1, s1[1] - 1], [col[0]!, col[1]!, col[2]!, 0.9])
        }
        const sc = toPx(center)
        if (values.grid >= 2) d.circle(sc[0], sc[1], 1.5, inside(w) ? [1, 1, 1, 0.9] : [1, 1, 1, 0.18])
      }
    }
    d.polyline([A[0], A[1], B[0], B[1], C[0], C[1]], COLORS.text, 1.5, true)
    corners.forEach((q, i) => dot(q, CORNER_COLORS[i]!, NAMES[i]!, 5))
    info(0, `칠한 픽셀 ${count}개`)
    info(1, '픽셀의 한가운데(흰 점)가 삼각형 안에 있으면 칠한다', COLORS.dim)
    d.end()
    return
  }

  if (view === 3) {
    // 꼭짓점의 색을 GPU 가 섞는다. 삼각형 하나를 꼭짓점마다 다른 색으로 그리면 된다.
    d.tri(A[0], A[1], B[0], B[1], C[0], C[1], [1, 0.45, 0.38, 1], [0.45, 0.85, 0.5, 1], [0.4, 0.65, 1, 1])
  } else {
    // 작은 삼각형 셋. 꼭짓점의 맞은편 삼각형에 그 꼭짓점의 색을 칠한다.
    const parts: [Vec2, Vec2, number][] = [[B, C, 0], [C, A, 1], [A, B, 2]]
    for (const [q, r, i] of parts) {
      const col = CORNER_COLORS[i]!
      const negative = weights[i]! < 0
      d.tri(P[0], P[1], q[0], q[1], r[0], r[1], fade(negative ? COLORS.purple : col, negative ? 0.45 : 0.3))
      d.line(P[0], P[1], q[0], q[1], [1, 1, 1, 0.25], 1)
    }
  }
  d.polyline([A[0], A[1], B[0], B[1], C[0], C[1]], COLORS.text, 2, true)
  corners.forEach((q, i) => dot(q, CORNER_COLORS[i]!, NAMES[i]!))

  if (view === 3) {
    const col = interpolate(weights.map((w) => Math.max(0, w)), [1, 0.45, 0.38], [0.45, 0.85, 0.5], [0.4, 0.65, 1])
    const color: Color = [col[0]!, col[1]!, col[2]!, 1]
    d.circle(P[0], P[1], 13, COLORS.text)
    d.circle(P[0], P[1], 10, isInside ? color : COLORS.bg)
    d.label(P[0] + 20 * d.dpr, P[1] - 16 * d.dpr, 'P', COLORS.text)
    info(0, `P의 색 = ${f2(weights[0])} · 빨강 + ${f2(weights[1])} · 초록 + ${f2(weights[2])} · 파랑`)
    if (!isInside) info(1, 'P가 삼각형 밖에 있다', COLORS.purple)
  } else {
    dot(p, COLORS.text, 'P', 6)
    info(0, `P = ${f2(weights[0])} · A + ${f2(weights[1])} · B + ${f2(weights[2])} · C`)
    weights.forEach((w, i) => {
      info(i + 1, `${WEIGHTS[i]} (${NAMES[i]}의 몫) = ${f2(w)}`, w < 0 ? COLORS.purple : CORNER_COLORS[i]!)
    })
    info(4, `합 = ${f2(weights[0] + weights[1] + weights[2])}`, COLORS.dim)
    if (view === 2) info(5, isInside ? '셋 다 0 이상: 안에 있다' : '음수가 있다: 밖에 있다', isInside ? COLORS.text : COLORS.purple)
  }
  d.end()
}

export function dispose(): void {
  draw?.dispose()
  draw = null
  dragging = -1
}
