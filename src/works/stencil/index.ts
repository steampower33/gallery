// 스텐실 버퍼. 굵은 픽셀 격자 둘(색 버퍼와 스텐실 버퍼)에서 스텐실로 구멍을 내고, 테두리를 그리고, 겹친 횟수를 센다.
//   math.ts  스텐실 테스트와 연산, 도형을 그리는 함수 (글 끝에 실린다)
// 그리기는 ../_shared/draw.ts 와 ../_shared/grid.ts 를 쓴다. 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import { fitTwoGrids, gridFrame, gridLines, paintCells, type Grid } from '../_shared/grid'
import mathCode from './math.ts?raw'
import notesHtml from './notes.md'
import { clear, drawShape, type Buffers } from './math'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{code}}', () => escapeHtml(mathCode.trim()))

const values = {
  view: 0, // 0 창문 (가리개), 1 테두리, 2 겹친 횟수 세기
  stage: 2, // 몇 번째 그리기까지 했는가
  compare: 0, // 보기 0 의 테스트: 0 같으면 통과, 1 다르면 통과
  thick: 2, // 테두리의 두께 (보기 1)
}

export const params: readonly ParamDef[] = [
  { key: 'view', label: '보기 (0 창문 · 1 테두리 · 2 겹친 횟수)', min: 0, max: 2, step: 1, value: values.view },
  { key: 'stage', label: '그린 단계', min: 0, max: 4, step: 1, value: values.stage },
  { key: 'compare', label: '테스트 (0 같으면 통과 · 1 다르면 통과)', min: 0, max: 1, step: 1, value: values.compare },
  { key: 'thick', label: '테두리 두께', min: 1, max: 3, step: 1, value: values.thick },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  buffer: { view: 0, stage: 0 }, // 픽셀마다 정수 하나
  write: { view: 0, stage: 1 }, // 스텐실에만 그린다
  test: { view: 0, stage: 2 }, // 값이 같은 곳에만 그린다
  invert: { view: 0, stage: 2, compare: 1 }, // 반대로
  outline: { view: 1, stage: 2 }, // 테두리
  count: { view: 2, stage: 4 }, // 겹친 횟수
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

const COLS = 30
const ROWS = 20
const PALETTE: Color[] = [COLORS.red, COLORS.green, COLORS.blue, COLORS.yellow, COLORS.purple]
const STENCIL_COLORS: Color[] = [
  [0.1, 0.11, 0.15, 1],
  [0.2, 0.7, 0.7, 1],
  [0.95, 0.8, 0.35, 1],
  [1, 0.55, 0.3, 1],
  [1, 0.3, 0.3, 1],
]

let draw: Draw | null = null

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  draw = createDraw(canvas, device, gpu)
}

const circle = (cx: number, cy: number, r: number) => (x: number, y: number) => Math.hypot(x - cx, y - cy) <= r
const rect = (x0: number, y0: number, x1: number, y1: number) => (x: number, y: number) => x >= x0 && x <= x1 && y >= y0 && y <= y1

/** 테두리 보기의 물체: 머리(원)와 몸(네모). grow 만큼 부풀린다. */
const figure = (grow: number) => (x: number, y: number) =>
  circle(15, 6.5, 3.5 + grow)(x, y) || rect(10.5 - grow, 9 - grow, 19.5 + grow, 17 + grow)(x, y)

function render(): { buffers: Buffers; lines: string[] } {
  const buffers = clear(COLS, ROWS)
  const stage = values.stage
  const lines: string[] = []
  if (values.view === 0) {
    lines.push('지우기: 스텐실을 모두 0으로')
    if (stage >= 1) {
      // 창문 모양을 스텐실에만 그린다: 색은 적지 않고, 덮은 곳의 스텐실을 1로 바꾼다.
      drawShape(buffers, circle(15, 10, 7), { compare: 'always', reference: 1, failOp: 'keep', passOp: 'replace', color: -1 })
      lines.push('1. 창문을 그린다: 색은 안 쓰고 스텐실을 1로 (always, replace)')
    }
    if (stage >= 2) {
      // 화면 전체를 덮는 줄무늬 장면. 스텐실이 1 인 곳만 (또는 1 이 아닌 곳만) 통과한다.
      const compare = values.compare === 0 ? 'equal' : 'not-equal'
      for (let n = 0; n < 3; n++) {
        drawShape(buffers, (x, y) => Math.floor((x + y) / 4) % 3 === n, { compare, reference: 1, failOp: 'keep', passOp: 'keep', color: n })
      }
      lines.push(`2. 장면을 그린다: 스텐실이 1${values.compare === 0 ? '인' : '이 아닌'} 곳만 통과 (${compare}, keep)`)
    }
  } else if (values.view === 1) {
    lines.push('지우기: 스텐실을 모두 0으로')
    if (stage >= 1) {
      drawShape(buffers, figure(0), { compare: 'always', reference: 1, failOp: 'keep', passOp: 'replace', color: 2 })
      lines.push('1. 물체를 그린다: 색을 쓰고 스텐실도 1로 (always, replace)')
    }
    if (stage >= 2) {
      drawShape(buffers, figure(values.thick * 0.75), { compare: 'not-equal', reference: 1, failOp: 'keep', passOp: 'keep', color: 3 })
      lines.push('2. 부풀린 물체를 노랑으로: 스텐실이 1이 아닌 곳만 (not-equal)')
    }
  } else {
    lines.push('도형을 그릴 때마다 덮은 픽셀의 스텐실을 1씩 올린다 (increment-clamp)')
    const shapes = [circle(11, 8, 6), rect(12, 5, 25, 13), circle(18, 13, 5.5), rect(5, 10, 17, 18)]
    for (let n = 0; n < Math.min(stage, shapes.length); n++) {
      drawShape(buffers, shapes[n]!, { compare: 'always', reference: 0, failOp: 'keep', passOp: 'increment-clamp', color: n })
    }
    lines.push(`도형 ${Math.min(stage, shapes.length)}개를 그렸다`)
  }
  return { buffers, lines }
}

export function frame(): void {
  if (!draw) return
  const d = draw
  const { buffers, lines } = render()
  const [left, right] = fitTwoGrids(d, COLS, ROWS, d.compact ? 82 : 108, d.compact ? 14 : 20)
  const top = (d.compact ? 44 : 58) * d.dpr
  const row = (d.compact ? 14 : 22) * d.dpr
  const title = (g: Grid, s: string) => d.label(g.x0, g.y0 - (d.compact ? 8 : 11) * d.dpr, s, COLORS.dim, 'l')

  d.begin()
  gridFrame(d, left, [0.03, 0.035, 0.05, 1], COLORS.axis)
  paintCells(d, left, (i, j) => {
    const id = buffers.color[j * COLS + i]!
    if (id < 0) return null
    const c = PALETTE[id]!
    return [c[0], c[1], c[2], 0.9]
  })
  gridLines(d, left, [0, 0, 0, 0.25])
  title(left, '색 버퍼 (화면에 보이는 것)')

  gridFrame(d, right, [0.03, 0.035, 0.05, 1], COLORS.axis)
  let max = 0
  paintCells(d, right, (i, j) => {
    const v = buffers.stencil[j * COLS + i]!
    max = Math.max(max, v)
    return STENCIL_COLORS[Math.min(v, STENCIL_COLORS.length - 1)]!
  })
  gridLines(d, right, [0, 0, 0, 0.3])
  title(right, values.view === 2 ? '스텐실 버퍼 (어두움 0 · 청록 1 · 노랑 2 · 주황 3 · 빨강 4)' : '스텐실 버퍼 (어두움 0 · 청록 1)')

  lines.forEach((s, n) => d.label(14 * d.dpr, top + n * row, s, n === lines.length - 1 ? COLORS.text : COLORS.dim, 'l'))
  if (values.view === 2) d.label(14 * d.dpr, top + lines.length * row, `가장 많이 겹친 곳: ${max}번`, COLORS.yellow, 'l')
  d.end()
}

export function dispose(): void {
  draw?.dispose()
  draw = null
}
