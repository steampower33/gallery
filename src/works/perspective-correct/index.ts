// 원근 보정 보간. 멀어지는 바닥에 체크무늬를 입히고, 화면에서 그대로 섞은 결과와 원근을 보정한 결과를 견준다.
//   math.ts  아핀 보간과 원근 보정 보간 (글 끝에 실린다)
// 그리기는 ../_shared/draw.ts 와 ../_shared/grid.ts 를 쓴다. 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import { fitGrid, gridFrame, paintCells } from '../_shared/grid'
import mathCode from './math.ts?raw'
import notesHtml from './notes.md'
import { affine, correctT, perspective, screenWeights, type Vec2, type Vertex } from './math'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{code}}', () => escapeHtml(mathCode.trim()))

const values = {
  view: 1, // 0 옆에서 본 그림, 1 체크무늬 바닥
  mode: 1, // 0 화면에서 그대로 섞기 (아핀), 1 원근 보정
  depth: 5, // 바닥이 뒤로 뻗은 길이: 0 이면 카메라를 마주 본 벽
  sub: 1, // 사각형을 가로세로 몇 조각으로 잘게 나누는가
  t: 0.5, // 화면에서의 위치 (보기 0)
}

export const params: readonly ParamDef[] = [
  { key: 'view', label: '보기 (0 옆에서 · 1 체크무늬 바닥)', min: 0, max: 1, step: 1, value: values.view },
  { key: 'mode', label: '보간 (0 화면에서 그대로 · 1 원근 보정)', min: 0, max: 1, step: 1, value: values.mode },
  { key: 'depth', label: '뒤로 뻗은 길이', min: 0, max: 10, step: 0.5, value: values.depth },
  { key: 'sub', label: '잘게 나누기', min: 1, max: 8, step: 1, value: values.sub },
  { key: 't', label: '화면에서의 위치', min: 0, max: 1, step: 0.05, value: values.t },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  warp: { view: 1, mode: 0 }, // 그대로 섞으면 무늬가 휜다
  side: { view: 0, t: 0.5 }, // 옆에서 보면
  half: { view: 0, t: 0.5 }, // 화면의 절반은 표면의 절반이 아니다
  recip: { view: 0, t: 0.25 }, // 거리로 나눈 값은 고르게 변한다
  correct: { view: 1, mode: 1 }, // 원근 보정
  flat: { view: 1, mode: 0, depth: 0 }, // 마주 보면 차이가 없다
  subdivide: { view: 1, mode: 0, sub: 4 }, // 잘게 나누면 줄어든다
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

const COLS = 72
const ROWS = 48
const NEAR = 1.6 // 바닥 앞쪽 변까지의 거리
const CHECKS = 8

let draw: Draw | null = null

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  draw = createDraw(canvas, device, gpu)
}

const f2 = (n: number) => n.toFixed(2)

/** 바닥 위의 점 (u: 좌우, v: 앞뒤, 둘 다 0 ~ 1) 을 화면의 꼭짓점으로. depth 가 0 이면 바닥 대신 마주 본 벽이 된다. */
function vertex(u: number, v: number): Vertex {
  const depth = values.depth
  const x = (u - 0.5) * 2.6
  const flat = depth === 0
  const y = flat ? (0.5 - v) * 1.7 : -1
  const z = NEAR + (flat ? 0.5 : v * depth)
  const focal = flat ? 1.25 * (NEAR + 0.5) / NEAR : 1.25
  // 화면 좌표 (격자 칸 단위). 바닥은 화면 아래쪽에, 지평선은 위쪽에 온다.
  const sx = COLS / 2 + ((x * focal * NEAR) / z) * (COLS / 4.4)
  const sy = (flat ? ROWS / 2 : ROWS * 0.2) - ((y * focal * NEAR) / z) * (flat ? ROWS / 2.3 : ROWS * 0.6)
  return { screen: [sx, sy], w: z, uv: [u, v] }
}

function frameSide(d: Draw): void {
  // ---- 옆에서 본 그림: 왼쪽에 카메라, 세로선이 화면, 아래에 바닥 ----
  const top = (d.compact ? 44 : 58) * d.dpr
  const row = (d.compact ? 14 : 22) * d.dpr
  const info = (n: number, s: string, color: Color = COLORS.text) => d.label(14 * d.dpr, top + n * row, s, color, 'l')
  const depth = Math.max(values.depth, 0.5)
  const zA = NEAR
  const zB = NEAR + depth
  const span = zB + 0.6
  const unit = Math.min((d.w - 40 * d.dpr) / span, (d.h - top - row * 5) / 1.9)
  const ox = (d.w - span * unit) / 2
  const oy = top + row * 4.4 + 0.35 * unit
  const P = (z: number, y: number): Vec2 => [ox + z * unit, oy - y * unit]
  const screenZ = 1
  const yFloor = -1
  const cam = P(0, 0)
  // 바닥의 칸들과 화면에 맺힌 칸들.
  for (let k = 0; k < CHECKS; k++) {
    const z0 = zA + (depth * k) / CHECKS
    const z1 = zA + (depth * (k + 1)) / CHECKS
    const col: Color = k % 2 === 0 ? [0.9, 0.9, 0.95, 1] : [0.3, 0.45, 0.75, 1]
    const a = P(z0, yFloor)
    const b = P(z1, yFloor)
    d.line(a[0], a[1], b[0], b[1], col, 7)
    const sa = P(screenZ, (yFloor * screenZ) / z0)
    const sb = P(screenZ, (yFloor * screenZ) / z1)
    d.line(sa[0], sa[1], sb[0], sb[1], col, 7)
    d.line(cam[0], cam[1], b[0], b[1], [1, 1, 1, 0.1], 1)
  }
  const a0 = P(zA, yFloor)
  d.line(cam[0], cam[1], a0[0], a0[1], [1, 1, 1, 0.1], 1)
  const s0 = P(screenZ, 0.25)
  const s1 = P(screenZ, yFloor - 0.1)
  d.line(s0[0], s0[1], s1[0], s1[1], COLORS.axis, 1.5)
  d.circle(cam[0], cam[1], 6, COLORS.text)
  d.label(cam[0], cam[1] - 16 * d.dpr, '카메라', COLORS.dim)
  d.label(s0[0], s0[1] - 10 * d.dpr, '화면', COLORS.dim)
  const A = P(zA, yFloor)
  const B = P(zB, yFloor)
  d.label(A[0], A[1] + 18 * d.dpr, `A (거리 ${f2(zA)})`, COLORS.dim)
  d.label(B[0], B[1] + 18 * d.dpr, `B (거리 ${f2(zB)})`, COLORS.dim)

  // 화면에서 A' 와 B' 사이를 t 만큼 간 점.
  const t = values.t
  const yA = (yFloor * screenZ) / zA
  const yB = (yFloor * screenZ) / zB
  const ys = yA + (yB - yA) * t
  const S = P(screenZ, ys)
  const real = correctT(t, zA, zB)
  const zReal = zA + depth * real
  const zGuess = zA + depth * t
  const R = P(zReal, yFloor)
  const G = P(zGuess, yFloor)
  d.line(cam[0], cam[1], R[0], R[1], COLORS.green, 1.5)
  d.circle(S[0], S[1], 5, COLORS.yellow)
  d.circle(R[0], R[1], 6, COLORS.green)
  d.ring(G[0], G[1], 7, COLORS.red, 2)
  d.label(R[0], R[1] - 16 * d.dpr, '실제', COLORS.green)
  if (Math.abs(G[0] - R[0]) > 24 * d.dpr) d.label(G[0], G[1] - 16 * d.dpr, '그대로 섞은 자리', COLORS.red)
  info(0, `화면에서 A와 B 사이를 ${Math.round(t * 100)}% 간 점`, COLORS.yellow)
  info(1, `실제로는 바닥의 ${Math.round(real * 100)}% 자리다`, COLORS.green)
  info(2, `그대로 섞으면 ${Math.round(t * 100)}% 자리의 값을 가져온다`, COLORS.red)
  info(3, `1/거리: A ${f2(1 / zA)} · 이 점 ${f2(1 / zReal)} · B ${f2(1 / zB)}`, COLORS.dim)

  // 끌어서 t 를 바꾼다.
  const ptr = d.pointer
  if (ptr.down) {
    const y = (oy - ptr.y) / unit
    values.t = Math.max(0, Math.min(1, (y - yA) / (yB - yA)))
  }
}

export function frame(): void {
  if (!draw) return
  const d = draw
  d.begin()
  if (values.view === 0) {
    frameSide(d)
    d.end()
    return
  }
  const g = fitGrid(d, COLS, ROWS, d.compact ? 82 : 100)
  const top = (d.compact ? 44 : 58) * d.dpr
  const row = (d.compact ? 14 : 22) * d.dpr
  const info = (n: number, s: string, color: Color = COLORS.text) => d.label(14 * d.dpr, top + n * row, s, color, 'l')
  gridFrame(d, g, [0.03, 0.035, 0.05, 1], COLORS.axis)

  // 사각형을 sub × sub 조각으로 나누고, 조각마다 삼각형 둘로 가른다.
  const n = values.sub
  const triangles: [Vertex, Vertex, Vertex][] = []
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const v00 = vertex(i / n, j / n)
      const v10 = vertex((i + 1) / n, j / n)
      const v11 = vertex((i + 1) / n, (j + 1) / n)
      const v01 = vertex(i / n, (j + 1) / n)
      triangles.push([v00, v10, v11], [v00, v11, v01])
    }
  }
  const interpolate = values.mode === 1 ? perspective : affine
  paintCells(
    d,
    g,
    (i, j) => {
      const p: Vec2 = [i + 0.5, j + 0.5]
      for (const [a, b, c] of triangles) {
        const w = screenWeights(a.screen, b.screen, c.screen, p)
        if (!w) continue
        const uv = interpolate(w, a, b, c)
        const check = (Math.floor(uv[0] * CHECKS + 1e-6) + Math.floor(uv[1] * CHECKS + 1e-6)) % 2 === 0
        return check ? [0.9, 0.9, 0.95, 1] : [0.3, 0.45, 0.75, 1]
      }
      return null
    },
    0,
  )
  // 삼각형의 테두리.
  for (const [a, b, c] of triangles) {
    d.polyline([a, b, c].flatMap((v) => g.toPx(v.screen[0], v.screen[1])), [1, 0.82, 0.4, n > 4 ? 0.35 : 0.7], 1, true)
  }
  info(0, values.mode === 1 ? '원근 보정 보간' : '화면에서 그대로 섞기 (아핀 보간)', values.mode === 1 ? COLORS.green : COLORS.red)
  info(1, `삼각형 ${triangles.length}개 (노란 선)`, COLORS.dim)
  info(2, values.depth === 0 ? '면이 카메라를 마주 본다: 모든 꼭짓점의 거리가 같다' : `거리: 앞 ${f2(NEAR)} · 뒤 ${f2(NEAR + values.depth)}`, COLORS.dim)
  d.end()
}

export function dispose(): void {
  draw?.dispose()
  draw = null
}
