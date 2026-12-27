// 행렬 변환과 동차 좌표. 모눈과 도형이 행렬 하나로 어떻게 옮겨지는지 본다.
//   math.ts  3×3 변환 행렬 (글 끝에 실린다)
// 그리기는 ../_shared/draw.ts 를 쓴다. 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import mathCode from './math.ts?raw'
import notesHtml from './notes.md'
import { determinant, inverse, multiply, rotation, scaling, shearing, transformPoint, transformVector, translation, type Mat3, type Vec2 } from './math'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{code}}', () => escapeHtml(mathCode.trim()))

const values = {
  sx: 1.5, // x 축 배율
  sy: 1, // y 축 배율
  shear: 0, // 기울이기
  angle: 30, // 회전 (도)
  tx: 1.5, // 이동
  ty: 0.5,
  order: 0, // 곱하는 순서: 0 크기 → 회전 → 이동, 1 크기 → 이동 → 회전
  undo: 0, // 1 이면 역행렬을 한 번 더 곱해 되돌린 모습을 보여 준다
}

export const params: readonly ParamDef[] = [
  { key: 'sx', label: 'x 배율', min: -2, max: 2, step: 0.1, value: values.sx },
  { key: 'sy', label: 'y 배율', min: -2, max: 2, step: 0.1, value: values.sy },
  { key: 'shear', label: '기울이기', min: -1.5, max: 1.5, step: 0.1, value: values.shear },
  { key: 'angle', label: '회전 (도)', min: -180, max: 180, step: 5, value: values.angle },
  { key: 'tx', label: 'x 이동', min: -3, max: 3, step: 0.1, value: values.tx },
  { key: 'ty', label: 'y 이동', min: -3, max: 3, step: 0.1, value: values.ty },
  { key: 'order', label: '순서 (0 회전 뒤 이동 · 1 이동 뒤 회전)', min: 0, max: 1, step: 1, value: values.order },
  { key: 'undo', label: '역행렬로 되돌리기', min: 0, max: 1, step: 1, value: values.undo },
]

const NONE = { sx: 1, sy: 1, shear: 0, angle: 0, tx: 0, ty: 0 }
// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  basis: { ...NONE, sx: 1.5, shear: 0.5 }, // 행렬의 열은 축이 가는 곳
  scale: { ...NONE, sx: 2, sy: 0.5 },
  rotate: { ...NONE, angle: 30 },
  shear: { ...NONE, shear: 1 },
  det: { ...NONE, sx: -1 }, // 행렬식과 뒤집힘
  translate: { ...NONE, tx: 2, ty: 1 }, // 이동과 동차 좌표
  compose: { ...NONE, angle: 45, tx: 2.5 }, // 순서
  inverse: { sx: 1.5, sy: 1, shear: 0.5, angle: 30, tx: 1.5, ty: 0.5, undo: 1 },
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

let draw: Draw | null = null
// 화면에 보이는 값. 목표값(values)을 부드럽게 따라가서 변환이 움직임으로 보이게 한다.
const shown = { ...values }

// 변환해 볼 도형: 글자 F. 좌우와 위아래가 다 달라서 뒤집히거나 돌면 바로 티가 난다.
const SHAPE: readonly (readonly number[])[] = [
  [0, 0, 0.6, 0, 0.6, 3, 0, 3],
  [0.6, 2.4, 2, 2.4, 2, 3, 0.6, 3],
  [0.6, 1.2, 1.5, 1.2, 1.5, 1.8, 0.6, 1.8],
]

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  draw = createDraw(canvas, device, gpu)
  Object.assign(shown, values)
}

/** 지금 값들로 행렬을 만든다. 오른쪽에 있는 것이 먼저 적용된다. */
function buildMatrix(v: typeof values): Mat3 {
  const linear = multiply(shearing(v.shear), scaling(v.sx, v.sy))
  const turn = rotation((v.angle * Math.PI) / 180)
  const move = translation(v.tx, v.ty)
  return v.order < 0.5
    ? multiply(move, multiply(turn, linear)) // 크기 → 회전 → 이동
    : multiply(turn, multiply(move, linear)) // 크기 → 이동 → 회전
}

export function frame(): void {
  if (!draw) return
  const d = draw
  for (const key of Object.keys(shown) as (keyof typeof shown)[]) {
    if (key === 'order' || key === 'undo') shown[key] = values[key]
    else shown[key] += (values[key] - shown[key]) * 0.18
  }
  let m = buildMatrix(shown)
  const forward = m
  const back = inverse(forward)
  if (shown.undo > 0.5 && back) m = multiply(back, forward)

  const cx = d.w / 2
  const cy = d.h * 0.56
  const unit = Math.min(d.w, d.h) / 11
  const px = (p: Vec2): Vec2 => [cx + p[0] * unit, cy - p[1] * unit]
  const line = (p: Vec2, q: Vec2, color: Color, width = 1) => {
    const a = px(p)
    const b = px(q)
    d.line(a[0], a[1], b[0], b[1], color, width)
  }

  d.begin()
  // 원래 모눈 (흐리게).
  for (let i = -8; i <= 8; i++) {
    line([i, -8], [i, 8], COLORS.grid)
    line([-8, i], [8, i], COLORS.grid)
  }
  // 원래 도형 (윤곽만).
  for (const part of SHAPE) d.polyline(part.flatMap((_, i) => (i % 2 ? [] : px([part[i]!, part[i + 1]!]))), COLORS.axis, 1.5, true)

  // 변환된 모눈.
  const gridColor: Color = [0.4, 0.65, 1.0, 0.35]
  for (let i = -6; i <= 6; i++) {
    line(transformPoint(m, [i, -6]), transformPoint(m, [i, 6]), gridColor, i === 0 ? 2 : 1)
    line(transformPoint(m, [-6, i]), transformPoint(m, [6, i]), gridColor, i === 0 ? 2 : 1)
  }
  // 한 칸짜리 정사각형: 넓이가 몇 배가 되는지 보여 준다.
  const det = determinant(m)
  const squareColor = det >= 0 ? COLORS.green : COLORS.purple
  const square = ([[0, 0], [1, 0], [1, 1], [0, 1]] as Vec2[]).flatMap((p) => px(transformPoint(m, p)))
  d.fill(square, [squareColor[0], squareColor[1], squareColor[2], 0.3])
  // 변환된 도형.
  for (const part of SHAPE) {
    const pts = part.flatMap((_, i) => (i % 2 ? [] : px(transformPoint(m, [part[i]!, part[i + 1]!]))))
    d.fill(pts, [1.0, 0.82, 0.4, 0.55])
  }
  // 축이 가는 곳.
  const origin = transformPoint(m, [0, 0])
  const ex = transformVector(m, [1, 0])
  const ey = transformVector(m, [0, 1])
  const o = px(origin)
  const tipX = px([origin[0] + ex[0], origin[1] + ex[1]])
  const tipY = px([origin[0] + ey[0], origin[1] + ey[1]])
  if (Math.hypot(origin[0], origin[1]) > 0.02) {
    const zero = px([0, 0])
    d.arrow(zero[0], zero[1], o[0], o[1], COLORS.dim, 2)
  }
  d.arrow(o[0], o[1], tipX[0], tipX[1], COLORS.red, 4)
  d.arrow(o[0], o[1], tipY[0], tipY[1], COLORS.green, 4)

  // 행렬의 숫자. 열마다 색을 맞춘다.
  const f = (n: number) => (Math.abs(n) < 0.005 ? 0 : n).toFixed(2).padStart(6, '\u2007')
  const left = 14 * d.dpr
  const top = (d.compact ? 44 : 58) * d.dpr
  const row = (d.compact ? 14 : 22) * d.dpr
  const col = 62 * d.dpr
  d.label(left, top, shown.undo > 0.5 ? '역행렬 · 행렬 =' : '행렬 =', COLORS.dim, 'l')
  for (let r = 0; r < 3; r++) {
    d.label(left + col, top + (r + 1) * row, f(m[r]!), COLORS.red, 'r')
    d.label(left + col * 2, top + (r + 1) * row, f(m[3 + r]!), COLORS.green, 'r')
    d.label(left + col * 3, top + (r + 1) * row, f(m[6 + r]!), COLORS.dim, 'r')
  }
  d.label(left, top + 4.4 * row, `넓이 배율 (행렬식) = ${det.toFixed(2)}${det < 0 ? '  뒤집혔다' : ''}`, squareColor, 'l')
  d.end()
}

export function dispose(): void {
  draw?.dispose()
  draw = null
}
