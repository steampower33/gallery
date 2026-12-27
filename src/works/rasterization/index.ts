// 삼각형 래스터화. 굵은 픽셀 격자 위에서 삼각형이 어느 픽셀을 덮는지 가리는 과정을 본다.
//   math.ts  변 함수, 감싸는 상자, 왼쪽 위 규칙, 표본별 덮임 (글 끝에 실린다)
// 그리기는 ../_shared/draw.ts 와 ../_shared/grid.ts 를 쓴다. 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import { dragPoints, fitGrid, gridFrame, gridLines, newDrag, paintCells } from '../_shared/grid'
import mathCode from './math.ts?raw'
import notesHtml from './notes.md'
import { boundingBox, coverage, covers, edge, oriented, SAMPLES_4X, type EdgeRule, type Triangle, type Vec2 } from './math'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{code}}', () => escapeHtml(mathCode.trim()))

const values = {
  view: 3, // 0 픽셀과 한가운데, 1 감싸는 상자, 2 변 함수, 3 칠하기, 4 함께 쓰는 변, 5 표본 여러 개
  edge: 3, // 보여 줄 변 (보기 2): 0 ~ 2 변 하나, 3 셋 모두
  rule: 2, // 변 위의 픽셀 (보기 4): 0 넣는다, 1 뺀다, 2 왼쪽 위 규칙
  res: 2, // 격자의 촘촘함: 1 굵게 ~ 4 잘게
}

export const params: readonly ParamDef[] = [
  { key: 'view', label: '보기 (0 픽셀 · 1 상자 · 2 변 함수 · 3 칠하기 · 4 함께 쓰는 변 · 5 표본 4개)', min: 0, max: 5, step: 1, value: values.view },
  { key: 'edge', label: '변 (0 ~ 2 하나씩 · 3 모두)', min: 0, max: 3, step: 1, value: values.edge },
  { key: 'rule', label: '변 위의 픽셀 (0 넣기 · 1 빼기 · 2 왼쪽 위 규칙)', min: 0, max: 2, step: 1, value: values.rule },
  { key: 'res', label: '격자 (1 굵게 ~ 4 잘게)', min: 1, max: 4, step: 1, value: values.res },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  pixels: { view: 0 }, // 픽셀은 점이다
  bbox: { view: 1 }, // 감싸는 상자
  edge: { view: 2, edge: 0 }, // 변 함수
  fill: { view: 3 }, // 셋 다 통과하면 칠한다
  shared: { view: 4, rule: 0 }, // 함께 쓰는 변
  alias: { view: 3, res: 1 }, // 계단
  msaa: { view: 5, res: 1 }, // 표본을 늘린다
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

// 삼각형의 꼭짓점. 가장 굵은 격자(12 × 8)의 좌표로 적어 두고, 격자가 촘촘해지면 그만큼 곱한다.
const START: [number, number][] = [[1.7, 1.2], [10.6, 3.1], [3.9, 7.3]]
const corners: [number, number][] = START.map((p) => [p[0], p[1]])
const EDGE_COLORS: Color[] = [COLORS.red, COLORS.green, COLORS.blue]
const RULES: EdgeRule[] = ['include', 'exclude', 'top-left']

let draw: Draw | null = null
const drag = newDrag()

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  draw = createDraw(canvas, device, gpu)
  canvas.style.cursor = 'grab'
  START.forEach((p, i) => (corners[i] = [p[0], p[1]]))
  drag.index = -1
  drag.wasDown = false
}

export function frame(): void {
  if (!draw) return
  const d = draw
  const view = values.view
  const scale = view === 4 ? 2 : 2 ** (values.res - 1) // 격자 한 칸이 처음의 몇 분의 일인가
  const cols = 12 * scale
  const rows = 8 * scale
  const g = fitGrid(d, cols, rows, d.compact ? 86 : 128)
  const top = (d.compact ? 44 : 58) * d.dpr
  const row = (d.compact ? 14 : 22) * d.dpr
  const info = (n: number, s: string, color: Color = COLORS.text) => d.label(14 * d.dpr, top + n * row, s, color, 'l')
  const outline = (t: Triangle, color: Color, width = 2) => {
    d.polyline(t.flatMap((p) => g.toPx(p[0], p[1])), color, width, true)
  }
  const centers = (lit: (i: number, j: number) => boolean) => {
    if (g.cell < 9 * d.dpr) return
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const p = g.toPx(i + 0.5, j + 0.5)
        d.circle(p[0], p[1], 1.6, lit(i, j) ? [1, 1, 1, 0.95] : [1, 1, 1, 0.22])
      }
    }
  }

  d.begin()
  gridFrame(d, g, [0.03, 0.035, 0.05, 1], COLORS.axis)

  if (view === 4) {
    // ---- 변을 함께 쓰는 두 삼각형. 꼭짓점이 픽셀 한가운데에 있어서 변이 픽셀의 한가운데들을 정확히 지난다 ----
    const a: Vec2 = [4.5, 2.5]
    const b: Vec2 = [14.5, 2.5]
    const c: Vec2 = [14.5, 12.5]
    const e: Vec2 = [4.5, 12.5]
    const first: Triangle = [a, b, c]
    const second: Triangle = [a, c, e]
    const rule = RULES[values.rule]!
    let once = 0
    let twice = 0
    paintCells(d, g, (i, j) => {
      const p: Vec2 = [i + 0.5, j + 0.5]
      const n = (covers(first, p, rule) ? 1 : 0) + (covers(second, p, rule) ? 1 : 0)
      if (n === 2) twice++
      if (n === 1) once++
      if (n === 2) return [1, 1, 1, 0.95]
      if (n === 1) return covers(first, p, rule) ? [1, 0.82, 0.4, 0.8] : [0.4, 0.65, 1, 0.8]
      return null
    })
    gridLines(d, g, COLORS.grid)
    centers(() => false)
    outline(first, COLORS.yellow)
    outline(second, COLORS.blue)
    info(0, ['변 위의 픽셀을 넣는다', '변 위의 픽셀을 뺀다', '왼쪽 위 규칙'][values.rule]!)
    info(1, `한 번 칠한 픽셀 ${once}개 · 두 번 칠한 픽셀 ${twice}개`, twice > 0 ? COLORS.red : COLORS.text)
    info(2, values.rule === 0 ? '흰 픽셀: 두 삼각형이 모두 칠했다' : values.rule === 1 ? '대각선과 테두리의 픽셀을 아무도 칠하지 않았다' : '모든 픽셀을 정확히 한 번씩 칠했다 (10 × 10 = 100개)', values.rule === 2 ? COLORS.green : COLORS.red)
    d.end()
    return
  }

  // 꼭짓점 끌기 (격자 좌표로 바꿔서 옮기고 되돌린다).
  const points: [number, number][] = corners.map((p) => [p[0] * scale, p[1] * scale])
  dragPoints(d, g, points, drag)
  points.forEach((p, i) => (corners[i] = [p[0] / scale, p[1] / scale]))
  const triangle = oriented(points as unknown as Triangle)
  const box = boundingBox(triangle, cols, rows)
  const inBox = (i: number, j: number) => i >= box.x0 && i <= box.x1 && j >= box.y0 && j <= box.y1

  if (view === 0) {
    gridLines(d, g, COLORS.grid)
    centers(() => true)
    info(0, `화면은 픽셀 ${cols} × ${rows}개`)
    info(1, '흰 점이 픽셀의 한가운데다. 삼각형은 여기서만 검사한다', COLORS.dim)
  } else if (view === 1) {
    paintCells(d, g, (i, j) => (inBox(i, j) ? [0.4, 0.65, 1, 0.22] : null))
    gridLines(d, g, COLORS.grid)
    centers(inBox)
    const tested = (box.x1 - box.x0 + 1) * (box.y1 - box.y0 + 1)
    info(0, `감싸는 상자 안의 픽셀 ${tested}개만 검사한다`, COLORS.blue)
    info(1, `화면 전체는 ${cols * rows}개`, COLORS.dim)
  } else if (view === 2) {
    // 변 함수의 부호. 변 하나를 고르면 그 변의 안쪽과 바깥쪽을, 모두를 고르면 통과한 변의 수를 보여 준다.
    const which = values.edge
    paintCells(d, g, (i, j) => {
      const p: Vec2 = [i + 0.5, j + 0.5]
      const passed = [0, 1, 2].map((k) => edge(triangle[k]!, triangle[(k + 1) % 3]!, p) >= 0)
      if (which < 3) {
        const c = EDGE_COLORS[which]!
        return passed[which] ? [c[0], c[1], c[2], 0.5] : [c[0], c[1], c[2], 0.07]
      }
      const n = passed.filter(Boolean).length
      return n === 3 ? [1, 0.82, 0.4, 0.85] : [1, 1, 1, 0.04 + n * 0.05]
    })
    gridLines(d, g, COLORS.grid)
    centers(() => true)
    // 고른 변을 화면 끝까지 늘여 그린다.
    for (let k = 0; k < 3; k++) {
      if (which < 3 && k !== which) continue
      const a = triangle[k]!
      const b = triangle[(k + 1) % 3]!
      const far = 40 * scale
      const len = Math.hypot(b[0] - a[0], b[1] - a[1])
      const ux = (b[0] - a[0]) / len
      const uy = (b[1] - a[1]) / len
      const p0 = g.toPx(a[0] - ux * far, a[1] - uy * far)
      const p1 = g.toPx(b[0] + ux * far, b[1] + uy * far)
      d.line(p0[0], p0[1], p1[0], p1[1], [...EDGE_COLORS[k]!.slice(0, 3), 0.55] as unknown as Color, 1.5)
    }
    info(0, which < 3 ? `변 ${which + 1}의 변 함수: 진한 쪽이 양수 (안쪽)` : '세 변 함수가 모두 양수인 픽셀', which < 3 ? EDGE_COLORS[which]! : COLORS.yellow)
    info(1, '변 함수는 직선 하나로 화면을 둘로 가른다', COLORS.dim)
  } else {
    const samples = view === 5 ? 4 : 1
    let full = 0
    let partial = 0
    paintCells(d, g, (i, j) => {
      if (!inBox(i, j)) return null
      const n = coverage(triangle, i, j, samples)
      if (n === 0) return null
      if (n === samples) full++
      else partial++
      return [1, 0.82, 0.4, 0.1 + 0.8 * (n / samples)]
    })
    gridLines(d, g, COLORS.grid)
    if (view === 5 && g.cell > 20 * d.dpr) {
      for (let j = box.y0; j <= box.y1; j++) {
        for (let i = box.x0; i <= box.x1; i++) {
          for (const [dx, dy] of SAMPLES_4X) {
            const hit = covers(triangle, [i + 0.5 + dx, j + 0.5 + dy])
            const p = g.toPx(i + 0.5 + dx, j + 0.5 + dy)
            d.circle(p[0], p[1], 1.8, hit ? [1, 1, 1, 0.95] : [1, 1, 1, 0.22])
          }
        }
      }
    } else if (view === 3) centers((i, j) => inBox(i, j) && coverage(triangle, i, j, 1) > 0)
    if (view === 5) {
      info(0, `다 덮인 픽셀 ${full}개 · 일부만 덮인 픽셀 ${partial}개`)
      info(1, '픽셀마다 표본 4개. 덮인 표본의 수만큼 진하게 칠한다', COLORS.dim)
    } else {
      info(0, `칠한 픽셀 ${full}개 (화면 ${cols} × ${rows})`)
      info(1, '한가운데가 삼각형 안에 있는 픽셀만 칠한다', COLORS.dim)
    }
  }

  outline(triangle, view === 2 ? [1, 1, 1, 0.5] : COLORS.text, view === 2 ? 1.5 : 2)
  points.forEach((p) => {
    const s = g.toPx(p[0], p[1])
    d.circle(s[0], s[1], 5, COLORS.text)
    d.ring(s[0], s[1], 10, [1, 1, 1, 0.3], 1.5)
  })
  d.end()
}

export function dispose(): void {
  draw?.dispose()
  draw = null
}
