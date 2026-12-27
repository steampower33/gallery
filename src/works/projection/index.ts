// 원근 투영과 직교 투영, 깊이 정밀도. 카메라를 옆에서 본 그림과, 깊이값이 거리에 따라 어떻게 나뉘는지를 본다.
//   math.ts  투영과 깊이의 식 (글 끝에 실린다)
// 그리기는 ../_shared/draw.ts 를 쓴다. 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import mathCode from './math.ts?raw'
import notesHtml from './notes.md'
import { distanceAtDepth, orthographicDepth, orthographicY, perspectiveDepth, perspectiveY, representable } from './math'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{code}}', () => escapeHtml(mathCode.trim()))

const values = {
  view: 0, // 0 옆에서 본 투영, 1 깊이값의 분포
  mode: 0, // 0 원근, 1 직교
  fov: 50, // 시야각 (도)
  near: 1, // 가까운 면
  far: 20, // 먼 면
  reverse: 0, // 1 이면 깊이를 뒤집는다 (가까운 면이 1, 먼 면이 0)
  float: 0, // 깊이 버퍼의 종류: 0 정수형, 1 실수형
}

export const params: readonly ParamDef[] = [
  { key: 'view', label: '보기 (0 투영 · 1 깊이)', min: 0, max: 1, step: 1, value: values.view },
  { key: 'mode', label: '투영 (0 원근 · 1 직교)', min: 0, max: 1, step: 1, value: values.mode },
  { key: 'fov', label: '시야각 (도)', min: 20, max: 100, step: 5, value: values.fov },
  { key: 'near', label: '가까운 면', min: 0.1, max: 4, step: 0.1, value: values.near },
  { key: 'far', label: '먼 면', min: 10, max: 100, step: 5, value: values.far },
  { key: 'reverse', label: '깊이 뒤집기', min: 0, max: 1, step: 1, value: values.reverse },
  { key: 'float', label: '깊이 버퍼 (0 정수형 · 1 실수형)', min: 0, max: 1, step: 1, value: values.float },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  pinhole: { view: 0, mode: 0 }, // 닮은 삼각형
  fov: { view: 0, mode: 0, fov: 80 }, // 시야각
  divide: { view: 0, mode: 0 }, // 행렬과 w
  ortho: { view: 0, mode: 1 }, // 직교 투영
  depth: { view: 1, near: 1, far: 20 }, // 깊이는 고르지 않다
  near: { view: 1, near: 0.1, far: 20 }, // 가까운 면이 문제다
  reverse: { view: 1, near: 0.1, far: 20, reverse: 1, float: 1 }, // 뒤집힌 깊이
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

let draw: Draw | null = null
const shown = { fov: values.fov, near: values.near, far: values.far, mode: values.mode }

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  draw = createDraw(canvas, device, gpu)
  Object.assign(shown, { fov: values.fov, near: values.near, far: values.far, mode: values.mode })
}

const POSTS = [2.5, 4.5, 6.5, 8.5, 10.5] // 같은 키의 기둥들이 서 있는 거리
const POST_COLORS: Color[] = [COLORS.red, COLORS.yellow, COLORS.green, COLORS.blue, COLORS.purple]
const ORTHO_HALF = 2.2 // 직교 투영이 담는 높이의 절반

export function frame(): void {
  if (!draw) return
  const d = draw
  for (const key of ['fov', 'near', 'far', 'mode'] as const) shown[key] += (values[key] - shown[key]) * 0.16
  d.begin()
  if (values.view < 0.5) drawProjection(d)
  else drawDepth(d)
  d.end()
}

/** 카메라를 옆에서 본 그림. 왼쪽 끝이 눈이고 오른쪽으로 갈수록 멀다. */
function drawProjection(d: Draw): void {
  const fov = (shown.fov * Math.PI) / 180
  const tan = Math.tan(fov / 2)
  const near = Math.min(shown.near, 2)
  const m = shown.mode // 0 원근 ~ 1 직교 (넘어가는 동안 섞는다)
  const unit = Math.min((d.w * 0.86) / 12, (d.h * 0.42) / 5)
  const ex = d.w * 0.07
  const ey = d.h * 0.4
  const px = (z: number, y: number): [number, number] => [ex + z * unit, ey - y * unit]
  const line = (z0: number, y0: number, z1: number, y1: number, color: Color, width = 1.5) => {
    const a = px(z0, y0)
    const b = px(z1, y1)
    d.line(a[0], a[1], b[0], b[1], color, width)
  }
  // 보이는 영역의 위아래 경계: 원근은 눈에서 퍼지고, 직교는 나란하다.
  const half = (z: number) => z * tan * (1 - m) + ORTHO_HALF * m
  const farZ = 11.6
  line(0, 0, farZ, 0, COLORS.grid, 1)
  for (const sign of [1, -1]) {
    line(m > 0.5 ? 0 : 0, sign * half(0), farZ, sign * half(farZ), [0.4, 0.65, 1, 0.6], 1.5)
  }
  // 가까운 면 = 그림이 맺히는 면.
  line(near, -half(near), near, half(near), COLORS.blue, 3)
  const top = px(near, half(near))
  d.label(top[0], top[1] - 14 * d.dpr, '화면 (가까운 면)', COLORS.blue)

  // 기둥과, 기둥 끝에서 눈으로 가는 빛.
  POSTS.forEach((z, i) => {
    const color = POST_COLORS[i]!
    line(z, -1, z, 1, color, 4)
    for (const y of [1, -1]) {
      // 화면에 맺히는 높이: 원근은 y·near/z, 직교는 y 그대로.
      const hit = y * ((near / z) * (1 - m) + m)
      line(z, y, near, hit, [color[0], color[1], color[2], 0.45], 1)
      if (m < 0.5) line(near, hit, 0, 0, [color[0], color[1], color[2], 0.25], 1)
      const p = px(near, hit)
      d.circle(p[0], p[1], 3, color)
    }
  })
  const eye = px(0, 0)
  if (m < 0.5) {
    d.circle(eye[0], eye[1], 6, COLORS.text)
    d.label(eye[0], eye[1] + 18 * d.dpr, '눈', COLORS.text)
  }

  // 아래: 화면에 찍힌 모습. 기둥을 옆으로 늘어놓고 화면에서의 키만큼 그린다.
  const boxW = Math.min(d.w * 0.8, 520 * d.dpr)
  const boxH = d.h * 0.26
  const x0 = (d.w - boxW) / 2
  const y0 = d.h * 0.7
  d.fill([x0, y0, x0 + boxW, y0, x0 + boxW, y0 + boxH, x0, y0 + boxH], [0.03, 0.035, 0.05, 1])
  d.polyline([x0, y0, x0 + boxW, y0, x0 + boxW, y0 + boxH, x0, y0 + boxH], COLORS.blue, 1.5, true)
  d.label(x0, y0 - 12 * d.dpr, '화면에 찍힌 기둥들 (왼쪽이 가까운 것)', COLORS.blue, 'l')
  POSTS.forEach((z, i) => {
    const ndc = perspectiveY(1, z, fov) * (1 - m) + orthographicY(1, ORTHO_HALF) * m
    const h = Math.min(1, ndc) * boxH * 0.5
    const x = x0 + ((i + 0.5) / POSTS.length) * boxW
    d.line(x, y0 + boxH / 2 - h, x, y0 + boxH / 2 + h, POST_COLORS[i]!, 10)
    d.label(x, y0 + boxH + 12 * d.dpr, `거리 ${z} · ${(ndc * 50).toFixed(0)}%`, POST_COLORS[i]!)
  })
  d.label(14 * d.dpr, (d.compact ? 44 : 58) * d.dpr, values.mode < 0.5 ? `원근 투영 · 시야각 ${values.fov}°` : '직교 투영', COLORS.text, 'l')
}

/** 깊이값이 거리에 따라 어떻게 나뉘는가. 위: 깊이 버퍼가 구별할 수 있는 거리들. 아래: 거리와 깊이값의 그래프. */
function drawDepth(d: Draw): void {
  const near = shown.near
  const far = shown.far
  const ortho = values.mode > 0.5
  const reverse = values.reverse > 0.5
  const left = d.w * 0.09
  const right = d.w * 0.95
  const xOf = (distance: number) => left + ((distance - 0) / far) * (right - left)
  const depthOf = (distance: number) => {
    const depth = ortho ? orthographicDepth(distance, near, far) : perspectiveDepth(distance, near, far)
    return reverse ? 1 - depth : depth
  }
  const distanceOf = (stored: number) => {
    const depth = reverse ? 1 - stored : stored
    return ortho ? near + depth * (far - near) : distanceAtDepth(depth, near, far)
  }

  // ---- 위: 거리 축 위에, 깊이 버퍼의 값 하나하나가 가리키는 거리를 세로줄로 ----
  const stripTop = d.h * 0.16
  const stripBottom = d.h * 0.34
  d.fill([xOf(near), stripTop, xOf(far), stripTop, xOf(far), stripBottom, xOf(near), stripBottom], [0.4, 0.65, 1, 0.08])
  const levels = representable(values.float > 0.5)
  for (const stored of levels) {
    const x = xOf(distanceOf(stored))
    d.line(x, stripTop, x, stripBottom, COLORS.yellow, 1.2)
  }
  d.line(xOf(0), stripBottom, right, stripBottom, COLORS.axis, 1.5)
  d.circle(xOf(0), (stripTop + stripBottom) / 2, 6, COLORS.text)
  d.label(xOf(0), stripBottom + 14 * d.dpr, '눈', COLORS.text)
  d.label(xOf(near), stripBottom + 14 * d.dpr, `가까운 면 ${near.toFixed(1)}`, COLORS.blue)
  d.label(xOf(far), stripBottom + 14 * d.dpr, `먼 면 ${far.toFixed(0)}`, COLORS.blue, 'r')
  d.label(left, stripTop - 14 * d.dpr, `깊이 버퍼가 구별하는 거리들 (세로줄 하나가 값 하나, 모두 ${levels.length}개)`, COLORS.yellow, 'l')

  // ---- 아래: 그래프 ----
  const gTop = d.h * 0.5
  const gBottom = d.h * 0.9
  const yOf = (depth: number) => gBottom - depth * (gBottom - gTop)
  for (let i = 0; i <= 4; i++) {
    d.line(left, yOf(i / 4), right, yOf(i / 4), COLORS.grid, 1)
    d.label(left - 8 * d.dpr, yOf(i / 4), (i / 4).toFixed(2), COLORS.dim, 'r')
  }
  d.line(left, gBottom, right, gBottom, COLORS.axis, 1.5)
  const curve: number[] = []
  for (let i = 0; i <= 160; i++) {
    // 가까운 쪽에서 급히 변하므로 그쪽을 촘촘히 찍는다.
    const distance = near + (far - near) * (i / 160) ** 3
    curve.push(xOf(distance), yOf(depthOf(distance)))
  }
  d.polyline(curve, COLORS.green, 2.5)
  d.label(left, gTop - 14 * d.dpr, '세로: 깊이값 · 가로: 거리', COLORS.dim, 'l')

  // 가운데 거리의 점.
  const mid = (near + far) / 2
  const mx = xOf(mid)
  const my = yOf(depthOf(mid))
  d.line(mx, gBottom, mx, my, COLORS.dim, 1)
  d.circle(mx, my, 4, COLORS.red)
  d.label(mx + 10 * d.dpr, my + (reverse ? -14 : 14) * d.dpr, `한가운데 거리 ${mid.toFixed(1)}의 깊이값 = ${depthOf(mid).toFixed(3)}`, COLORS.red, 'l')

  const halfAt = distanceOf(0.5)
  d.label(14 * d.dpr, (d.compact ? 44 : 58) * d.dpr, `${ortho ? '직교' : '원근'} 투영 · 깊이값 0.5가 되는 거리 = ${halfAt.toFixed(2)}`, COLORS.text, 'l')
}

export function dispose(): void {
  draw?.dispose()
  draw = null
}
