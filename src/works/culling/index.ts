// 프러스텀 컬링과 오클루전 컬링. 위에서 내려다본 세계에서, 그리지 않아도 되는 물체를 걸러 내는 방법을 본다.
//   math.ts  경계와 원의 검사, 1차원 깊이 버퍼와 피라미드 (글 끝에 실린다)
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import { buildPyramid, circleVsPlanes, frustumPlanes, isOccluded, pixelSize, renderDepth, type Camera, type Wall } from './math'
import mathCode from './math.ts?raw'
import notesHtml from './notes.md'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{code}}', () => escapeHtml(mathCode.trim()))

const values = {
  frustum: 1, // 시야 밖을 버린다
  grid: 0, // 구역으로 묶어 검사한다
  occl: 0, // 벽 뒤를 버린다
  res: 6, // 깊이 버퍼의 칸 수 = 2 의 res 제곱
  tiny: 0, // 이 픽셀보다 작게 보이는 것을 버린다
  fov: 60,
  yaw: 0,
  turn: 1, // 카메라가 좌우로 돈다
}

export const params: readonly ParamDef[] = [
  { key: 'frustum', label: '시야 밖 버리기', min: 0, max: 1, step: 1, value: values.frustum },
  { key: 'grid', label: '구역으로 묶기', min: 0, max: 1, step: 1, value: values.grid },
  { key: 'occl', label: '가려진 것 버리기', min: 0, max: 1, step: 1, value: values.occl },
  { key: 'res', label: '깊이 버퍼의 칸 수 (2의 제곱)', min: 3, max: 8, step: 1, value: values.res },
  { key: 'tiny', label: '작은 것 버리기 (픽셀)', min: 0, max: 60, step: 1, value: values.tiny },
  { key: 'fov', label: '시야각', min: 30, max: 110, step: 5, value: values.fov },
  { key: 'yaw', label: '보는 방향', min: -70, max: 70, step: 1, value: values.yaw },
  { key: 'turn', label: '카메라 돌리기', min: 0, max: 1, step: 1, value: values.turn },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  all: { frustum: 0 }, // 전부 그리면
  frustum: { frustum: 1 }, // 시야 밖
  planes: { frustum: 1, turn: 0, yaw: 25 }, // 경계와 원
  grid: { frustum: 1, grid: 1 }, // 구역으로 묶기
  hidden: { frustum: 1, occl: 0, turn: 0, yaw: -8 }, // 시야 안이지만 안 보이는 것
  occlusion: { frustum: 1, occl: 1, turn: 0, yaw: -8 }, // 깊이 버퍼와 견주기
  pyramid: { frustum: 1, occl: 1, res: 4 }, // 피라미드
  tiny: { frustum: 1, occl: 1, tiny: 25 }, // 너무 작은 것
  free: { frustum: 1, grid: 1, occl: 1 },
}

let sway = 0 // 끌어서 더한 각도
let lastX = 0
let wasDown = false

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
  if (key === 'yaw') sway = 0
}

// ---------- 세계: 물체 500 개와 벽 넷 ----------

const FIELD = 20 // 세계는 x -20 ~ 20, y 0 ~ 40
const CELL = 5
const SCREEN = 1080 // 가상의 화면 가로 (픽셀)

interface Thing { x: number; y: number; r: number }
const things: Thing[] = []
{
  let seed = 7
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 4294967296
  }
  while (things.length < 500) {
    const x = (random() * 2 - 1) * (FIELD - 1)
    const y = 1 + random() * 38
    const r = 0.22 + random() * random() * 0.6
    if (Math.hypot(x, y - 3) > 3) things.push({ x, y, r })
  }
}
const walls: Wall[] = [
  { ax: -10, ay: 13, bx: -2.5, by: 13 },
  { ax: 2.5, ay: 16, bx: 10, by: 14.5 },
  { ax: -15, ay: 23, bx: -9, by: 26 },
  { ax: -1, ay: 25, bx: 6, by: 25 },
]

const GREEN: Color = [0.35, 0.85, 0.5, 1]
const GREY: Color = [0.26, 0.28, 0.34, 1]
const ORANGE: Color = [1.0, 0.6, 0.25, 1]
const PURPLE: Color = [0.72, 0.5, 0.95, 1]

let draw: Draw | null = null

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  draw = createDraw(canvas, device, gpu)
}

export function frame(time: number): void {
  const d = draw
  if (!d) return
  if (d.pointer.down) {
    if (wasDown) sway += ((d.pointer.x - lastX) / d.w) * 120
    lastX = d.pointer.x
  }
  wasDown = d.pointer.down
  const auto = values.turn === 1 ? Math.sin(time * 0.3) * 38 : 0
  const yawDeg = Math.max(-80, Math.min(80, values.yaw + sway + auto))
  const cam: Camera = { x: 0, y: 3, yaw: (yawDeg * Math.PI) / 180, half: (values.fov * Math.PI) / 360, near: 0.5, far: 34 }
  const planes = frustumPlanes(cam)

  // ---- 화면 배치 ----
  const top = (d.compact ? 44 : 58) * d.dpr
  const row = (d.compact ? 14 : 22) * d.dpr
  const strip = values.occl === 1 ? (d.compact ? 40 : 58) * d.dpr : 0
  const scale = Math.min(d.w / (FIELD * 2 + 2), (d.h - strip - 8 * d.dpr) / 41)
  const ox = d.w / 2
  const oy = d.h - strip - 6 * d.dpr
  const X = (x: number) => ox + x * scale
  const Y = (y: number) => oy - y * scale
  const css = scale / d.dpr // 세계의 1 이 CSS 픽셀로 몇인가

  // ---- 컬링 ----
  const columns = 1 << values.res
  const pyramid = values.occl === 1 ? buildPyramid(renderDepth(cam, walls, columns)) : []
  const status = new Uint8Array(things.length) // 0 그림, 1 시야 밖, 2 가려짐, 3 너무 작음
  let tests = 0
  const cells: { x: number; y: number; state: -1 | 0 | 1 }[] = []
  const cellState = new Map<number, -1 | 0 | 1>()
  if (values.frustum === 1 && values.grid === 1) {
    // 구역마다 먼저 한 번 검사한다. 구역을 감싸는 원으로 한다.
    const bound = (CELL / 2) * Math.SQRT2 + 0.85
    for (let cy = 0; cy < 8; cy++) {
      for (let cx = 0; cx < 8; cx++) {
        const x = -FIELD + (cx + 0.5) * CELL
        const y = (cy + 0.5) * CELL
        const state = circleVsPlanes(planes, x, y, bound)
        tests++
        cells.push({ x, y, state })
        cellState.set(cy * 8 + cx, state)
      }
    }
  }
  things.forEach((t, i) => {
    if (values.frustum === 1) {
      const cell = cellState.get(Math.min(7, Math.floor(t.y / CELL)) * 8 + Math.min(7, Math.floor((t.x + FIELD) / CELL)))
      if (cell === -1) { status[i] = 1; return } // 구역이 통째로 밖이면 물체는 검사하지 않는다
      if (cell !== 1) {
        tests++
        if (circleVsPlanes(planes, t.x, t.y, t.r) === -1) { status[i] = 1; return }
      }
    }
    if (values.tiny > 0 && pixelSize(cam, t.x, t.y, t.r, SCREEN) < values.tiny) { status[i] = 3; return }
    if (values.occl === 1 && isOccluded(cam, pyramid, t.x, t.y, t.r)) status[i] = 2
  })
  const count = [0, 0, 0, 0]
  for (const s of status) count[s]!++

  d.begin()
  // 세계의 테두리
  d.polyline([X(-FIELD), Y(0), X(FIELD), Y(0), X(FIELD), Y(40), X(-FIELD), Y(40)], COLORS.grid, 1, true)
  // 구역
  for (const c of cells) {
    const color: Color = c.state === -1 ? [0.3, 0.32, 0.4, 0.5] : c.state === 1 ? [0.35, 0.85, 0.5, 0.55] : [1, 0.82, 0.4, 0.7]
    const h = CELL / 2 - 0.08
    d.polyline([X(c.x - h), Y(c.y - h), X(c.x + h), Y(c.y - h), X(c.x + h), Y(c.y + h), X(c.x - h), Y(c.y + h)], color, 1, true)
  }
  // 시야
  const fx = Math.sin(cam.yaw)
  const fy = Math.cos(cam.yaw)
  const rx = Math.cos(cam.yaw)
  const ry = -Math.sin(cam.yaw)
  const t = Math.tan(cam.half)
  const corner = (depth: number, side: number): [number, number] => [X(cam.x + (fx + rx * t * side) * depth), Y(cam.y + (fy + ry * t * side) * depth)]
  const shape = [...corner(cam.near, -1), ...corner(cam.far, -1), ...corner(cam.far, 1), ...corner(cam.near, 1)]
  d.fill(shape, [0.45, 0.6, 1, 0.07])
  d.polyline(shape, [0.55, 0.7, 1, 0.9], 1.5, true)
  // 물체
  for (let i = 0; i < things.length; i++) {
    const o = things[i]!
    const s = status[i]!
    d.circle(X(o.x), Y(o.y), Math.max(1.2, o.r * css), s === 0 ? GREEN : s === 1 ? GREY : s === 2 ? ORANGE : PURPLE)
  }
  // 벽
  for (const w of walls) d.line(X(w.ax), Y(w.ay), X(w.bx), Y(w.by), COLORS.text, 3)
  // 카메라
  d.circle(X(cam.x), Y(cam.y), 5, COLORS.yellow)

  // 1차원 깊이 버퍼와 피라미드
  if (values.occl === 1) {
    const rows = Math.min(pyramid.length, d.compact ? 3 : 4)
    const rowH = (strip - 8 * d.dpr) / rows
    const left = 12 * d.dpr
    const width = d.w - 24 * d.dpr
    for (let level = 0; level < rows; level++) {
      const data = pyramid[level * (level === rows - 1 && rows < pyramid.length ? 1 : 1)]!
      const y0 = d.h - 4 * d.dpr - (level + 1) * rowH
      const w = width / data.length
      for (let i = 0; i < data.length; i++) {
        const v = 1 - Math.min(1, data[i]! / cam.far)
        const x0 = left + i * w
        d.fill([x0, y0, x0 + w - 1, y0, x0 + w - 1, y0 + rowH - 2, x0, y0 + rowH - 2], [0.12 + 0.88 * v, 0.14 + 0.72 * v, 0.2 + 0.3 * v, 1])
      }
    }
    d.label(left, d.h - strip - 6 * d.dpr, '깊이 버퍼 (맨 아래) 와 그것을 절반씩 줄인 것. 밝을수록 벽이 가깝다', COLORS.dim, 'l')
  }

  const info = (n: number, s: string, color: Color = COLORS.text) => d.label(14 * d.dpr, top + n * row, s, color, 'l')
  info(0, `그리는 물체 ${count[0]} / ${things.length}`)
  let line = 1
  if (values.frustum === 1) info(line++, `시야 밖 ${count[1]} · 검사 ${tests}번`, [0.6, 0.63, 0.72, 1])
  if (values.occl === 1) info(line++, `벽에 가려짐 ${count[2]} · 깊이 버퍼 ${columns}칸`, ORANGE)
  if (values.tiny > 0) info(line++, `${values.tiny}픽셀보다 작음 ${count[3]}`, PURPLE)
  d.end()
}

export function dispose(): void {
  draw?.dispose()
  draw = null
}
