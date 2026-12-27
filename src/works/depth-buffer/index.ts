// 깊이 버퍼와 깊이 테스트. 굵은 픽셀 격자 둘(색 버퍼와 깊이 버퍼)에 삼각형을 차례로 그리면서 무엇이 남는지 본다.
//   math.ts  버퍼, 깊이 테스트를 하며 삼각형을 그리는 함수 (글 끝에 실린다)
// 그리기는 ../_shared/draw.ts 와 ../_shared/grid.ts 를 쓴다. 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import { fitTwoGrids, gridFrame, gridLines, paintCells, type Grid } from '../_shared/grid'
import mathCode from './math.ts?raw'
import notesHtml from './notes.md'
import { clear, drawTriangle, type Buffers, type Triangle } from './math'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{code}}', () => escapeHtml(mathCode.trim()))

const values = {
  view: 1, // 0 겹친 삼각형 셋, 1 서로 뚫고 지나가는 둘, 2 색을 계산한 횟수, 3 거의 같은 깊이의 두 면
  test: 1, // 깊이 테스트를 하는가
  order: 0, // 그리는 순서: 0 먼 것부터, 1 가까운 것부터
  drawn: 3, // 몇 개까지 그렸는가
  z: 0.2, // 파란 삼각형의 깊이
  bits: 6, // 깊이를 몇 비트로 저장하는가 (보기 3)
  bias: 0, // 둘째 면을 카메라 쪽으로 당기는 정도 (보기 3)
}

export const params: readonly ParamDef[] = [
  { key: 'view', label: '보기 (0 겹침 · 1 뚫고 지나감 · 2 계산 횟수 · 3 거의 같은 깊이)', min: 0, max: 3, step: 1, value: values.view },
  { key: 'test', label: '깊이 테스트 (0 끔 · 1 켬)', min: 0, max: 1, step: 1, value: values.test },
  { key: 'order', label: '그리는 순서 (0 먼 것부터 · 1 가까운 것부터)', min: 0, max: 1, step: 1, value: values.order },
  { key: 'drawn', label: '그린 삼각형의 수', min: 0, max: 3, step: 1, value: values.drawn },
  { key: 'z', label: '파란 삼각형의 깊이', min: 0.05, max: 0.95, step: 0.05, value: values.z },
  { key: 'bits', label: '깊이 버퍼의 비트 수', min: 3, max: 12, step: 1, value: values.bits },
  { key: 'bias', label: '깊이 바이어스', min: 0, max: 0.05, step: 0.005, value: values.bias },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  painter: { view: 0, test: 0, order: 0 }, // 먼 것부터 그리기
  wrong: { view: 0, test: 0, order: 1 }, // 순서가 틀리면
  cross: { view: 1, test: 0 }, // 순서로는 풀 수 없는 경우
  buffer: { view: 0, test: 1, order: 1, drawn: 1 }, // 깊이를 적어 둔다
  test: { view: 0, test: 1, order: 1 }, // 깊이 테스트
  solved: { view: 1, test: 1 }, // 뚫고 지나가도 된다
  early: { view: 2, test: 1, order: 0 }, // 색 계산을 아끼기
  fight: { view: 3 }, // 거의 같은 깊이
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

const COLS = 30
const ROWS = 20
const TRI_COLORS: Color[] = [COLORS.red, COLORS.green, COLORS.blue]
const NAMES = ['빨강', '초록', '파랑']

let draw: Draw | null = null

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  draw = createDraw(canvas, device, gpu)
}

/** 지금 보기의 삼각형들을 그리는 순서대로. */
function scene(): Triangle[] {
  if (values.view === 1) {
    // 두 삼각형이 서로를 뚫고 지나간다: 하나는 왼쪽이 가깝고 다른 하나는 오른쪽이 가깝다.
    return [
      { id: 0, points: [[2, 4], [28, 8], [4, 16]], depth: [0.15, 0.85, 0.15] },
      { id: 2, points: [[28, 3], [27, 17], [3, 11]], depth: [0.15, 0.15, 0.85] },
    ]
  }
  if (values.view === 3) {
    // 거의 같은 깊이에 놓인 두 면. 둘째 면이 아주 조금 더 가깝고 기울기가 살짝 다르다.
    return [
      { id: 0, points: [[3, 3], [27, 3], [3, 17]], depth: [0.4, 0.6, 0.4] },
      { id: 0, points: [[27, 3], [27, 17], [3, 17]], depth: [0.6, 0.6, 0.4] },
      { id: 1, points: [[6, 5], [24, 5], [6, 15]], depth: [0.414, 0.564, 0.42] },
      { id: 1, points: [[24, 5], [24, 15], [6, 15]], depth: [0.564, 0.57, 0.42] },
    ]
  }
  const far: Triangle = { id: 0, points: [[2, 3], [24, 2], [9, 18]], depth: [0.8, 0.8, 0.8] }
  const middle: Triangle = { id: 1, points: [[12, 5], [28, 9], [14, 19]], depth: [0.5, 0.5, 0.5] }
  const near: Triangle = { id: 2, points: [[6, 9], [22, 6], [20, 17]], depth: [values.z, values.z, values.z] }
  const list = [far, middle, near]
  return values.order === 0 ? list : list.reverse()
}

function render(): { buffers: Buffers; triangles: Triangle[]; count: number } {
  const triangles = scene()
  const buffers = clear(COLS, ROWS)
  const view = values.view
  const count = view === 0 || view === 2 ? Math.min(values.drawn, triangles.length) : triangles.length
  for (let n = 0; n < count; n++) {
    const t = triangles[n]!
    const second = view === 3 && t.id === 1
    drawTriangle(buffers, t, {
      test: values.test === 1 || view >= 2,
      write: values.test === 1 || view >= 2,
      levels: view === 3 ? 2 ** values.bits : 0,
      bias: second ? -values.bias : 0,
    })
  }
  return { buffers, triangles, count }
}

export function frame(): void {
  if (!draw) return
  const d = draw
  const view = values.view
  const { buffers, triangles, count } = render()
  const testing = values.test === 1 || view >= 2
  const [left, right] = fitTwoGrids(d, COLS, ROWS, d.compact ? 62 : 108, d.compact ? 14 : 20)
  const top = (d.compact ? 44 : 58) * d.dpr
  const row = (d.compact ? 14 : 22) * d.dpr
  const info = (n: number, s: string, color: Color = COLORS.text) => d.label(14 * d.dpr, top + n * row, s, color, 'l')
  const title = (g: Grid, s: string) => d.label(g.x0, g.y0 - (d.compact ? 8 : 11) * d.dpr, s, COLORS.dim, 'l')
  const outlines = (g: Grid) => {
    for (let n = 0; n < count; n++) {
      const t = triangles[n]!
      const c = TRI_COLORS[t.id]!
      d.polyline(t.points.flatMap((p) => g.toPx(p[0], p[1])), [c[0], c[1], c[2], 0.55], 1, true)
    }
  }

  d.begin()

  // ---- 왼쪽: 색 버퍼 ----
  gridFrame(d, left, [0.03, 0.035, 0.05, 1], COLORS.axis)
  paintCells(d, left, (i, j) => {
    const id = buffers.color[j * COLS + i]!
    if (id < 0) return null
    const c = TRI_COLORS[id]!
    return [c[0], c[1], c[2], 0.9]
  })
  gridLines(d, left, [0, 0, 0, 0.25])
  title(left, '색 버퍼 (화면에 보이는 것)')

  // ---- 오른쪽: 깊이 버퍼, 또는 색을 계산한 횟수 ----
  gridFrame(d, right, [0.03, 0.035, 0.05, 1], COLORS.axis)
  if (view === 2) {
    let total = 0
    let covered = 0
    paintCells(d, right, (i, j) => {
      const n = buffers.shaded[j * COLS + i]!
      total += n
      if (n > 0) covered++
      if (n === 0) return null
      return n === 1 ? [0.25, 0.6, 0.4, 0.9] : n === 2 ? [0.95, 0.75, 0.3, 0.9] : [1, 0.4, 0.35, 0.95]
    })
    gridLines(d, right, [0, 0, 0, 0.25])
    title(right, '색을 계산한 횟수 (초록 1 · 노랑 2 · 빨강 3)')
    info(0, values.order === 0 ? '먼 것부터 그렸다' : '가까운 것부터 그렸다')
    info(1, `색 계산 ${total}번 · 보이는 픽셀 ${covered}개`, total > covered ? COLORS.yellow : COLORS.green)
    info(2, total > covered ? `${total - covered}번은 덮여서 버려졌다` : '버려진 계산이 없다', COLORS.dim)
  } else {
    paintCells(d, right, (i, j) => {
      const z = buffers.depth[j * COLS + i]!
      const v = 0.08 + 0.9 * z
      return [v, v, v, 1]
    })
    gridLines(d, right, [0, 0, 0, 0.25])
    title(right, testing ? '깊이 버퍼 (어두울수록 가깝다)' : '깊이 버퍼 (쓰지 않는다)')
    if (!testing) {
      const x1 = right.x0 + COLS * right.cell
      const y1 = right.y0 + ROWS * right.cell
      d.fill([right.x0, right.y0, x1, right.y0, x1, y1, right.x0, y1], [0.05, 0.06, 0.09, 0.8])
    }
  }
  outlines(left)
  if (view !== 2) outlines(right)

  if (view === 0) {
    const names = triangles.slice(0, count).map((t) => NAMES[t.id]!)
    info(0, count === 0 ? '아직 아무것도 그리지 않았다' : `그린 순서: ${names.join(' → ')}`)
    info(1, testing ? '깊이 테스트 켬: 더 가까운 것만 덮어쓴다' : '깊이 테스트 끔: 나중에 그린 것이 덮는다', testing ? COLORS.green : COLORS.yellow)
    info(2, `깊이: 빨강 0.80 · 초록 0.50 · 파랑 ${values.z.toFixed(2)}`, COLORS.dim)
  } else if (view === 1) {
    info(0, '두 삼각형이 서로를 뚫고 지나간다')
    info(1, testing ? '깊이 테스트 켬: 픽셀마다 가까운 쪽이 남는다' : '깊이 테스트 끔: 나중에 그린 파랑이 다 덮는다', testing ? COLORS.green : COLORS.yellow)
  } else if (view === 3) {
    info(0, `깊이 버퍼 ${values.bits}비트: 깊이를 ${2 ** values.bits}단계로 구분한다`)
    info(1, values.bias > 0 ? `초록 면을 ${values.bias.toFixed(3)}만큼 앞으로 당겼다` : '초록 면이 빨강 면보다 아주 조금 앞에 있다', COLORS.dim)
  }
  d.end()
}

export function dispose(): void {
  draw?.dispose()
  draw = null
}
