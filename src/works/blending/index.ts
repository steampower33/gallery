// 블렌딩과 투명도 정렬. 반투명한 판을 바탕 위에 올리고, 그리는 순서와 깊이 쓰기에 따라 결과가 어떻게 달라지는지 본다.
//   math.ts  위에 올리기, 더하기, 알파를 미리 곱하기, 판을 차례로 그리는 함수 (글 끝에 실린다)
// 그리기는 ../_shared/draw.ts 와 ../_shared/grid.ts 를 쓴다. 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import { fitGrid, gridFrame, paintCells } from '../_shared/grid'
import mathCode from './math.ts?raw'
import notesHtml from './notes.md'
import { drawPanes, lerp4, over, overPremultiplied, premultiply, type Buffers, type Pane, type Rgb, type Rgba } from './math'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{code}}', () => escapeHtml(mathCode.trim()))

const values = {
  view: 1, // 0 판 하나, 1 판 셋, 2 텍스처 가장자리
  alpha: 0.5, // 판의 알파
  order: 0, // 그리는 순서: 0 먼 것부터, 1 가까운 것부터
  write: 0, // 반투명한 판이 깊이를 적는가
  mode: 0, // 0 위에 올리기, 1 더하기
  hidden: 0, // 투명한 텍셀에 숨어 있는 색 (보기 2): 0 초록, 1 검정, 2 흰색
}

export const params: readonly ParamDef[] = [
  { key: 'view', label: '보기 (0 판 하나 · 1 판 셋 · 2 텍스처 가장자리)', min: 0, max: 2, step: 1, value: values.view },
  { key: 'alpha', label: '알파', min: 0, max: 1, step: 0.05, value: values.alpha },
  { key: 'order', label: '그리는 순서 (0 먼 것부터 · 1 가까운 것부터)', min: 0, max: 1, step: 1, value: values.order },
  { key: 'write', label: '깊이 쓰기 (0 끔 · 1 켬)', min: 0, max: 1, step: 1, value: values.write },
  { key: 'mode', label: '섞는 법 (0 위에 올리기 · 1 더하기)', min: 0, max: 1, step: 1, value: values.mode },
  { key: 'hidden', label: '숨은 색 (0 초록 · 1 검정 · 2 흰색)', min: 0, max: 2, step: 1, value: values.hidden },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  over: { view: 0, alpha: 0.5 }, // 위에 올리기
  alpha: { view: 0, alpha: 0.25 }, // 알파
  sorted: { view: 1, order: 0 }, // 먼 것부터
  wrong: { view: 1, order: 1 }, // 순서를 바꾸면
  holes: { view: 1, order: 1, write: 1 }, // 깊이를 적으면
  additive: { view: 1, mode: 1, order: 0 }, // 더하기
  fringe: { view: 2, hidden: 0 }, // 알파를 미리 곱하기
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

const COLS = 60
const ROWS = 40
const RED: Rgb = [1, 0.3, 0.25]
const GREEN: Rgb = [0.3, 0.85, 0.4]
const BLUE: Rgb = [0.3, 0.5, 1]
const NAMES = ['빨강', '초록', '파랑']

let draw: Draw | null = null

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  draw = createDraw(canvas, device, gpu)
}

const f2 = (n: number) => n.toFixed(2)
const rgbText = (c: readonly number[]) => `(${f2(c[0]!)}, ${f2(c[1]!)}, ${f2(c[2]!)})`

/** 바탕: 불투명한 체크무늬 벽. 더하기 보기에서는 빛이 잘 보이게 어둡게 한다. */
function background(dark: boolean): Buffers {
  const color = new Float32Array(COLS * ROWS * 3)
  for (let j = 0; j < ROWS; j++) {
    for (let i = 0; i < COLS; i++) {
      const light = (Math.floor(i / 5) + Math.floor(j / 5)) % 2 === 0
      const v = dark ? (light ? 0.16 : 0.08) : light ? 0.92 : 0.62
      color.set([v, v, v], (j * COLS + i) * 3)
    }
  }
  return { cols: COLS, rows: ROWS, color, depth: new Float32Array(COLS * ROWS).fill(1) }
}

function frameFringe(d: Draw): void {
  // ---- 텍스처의 가장자리: 불투명한 빨강 텍셀과 완전히 투명한 텍셀 사이를 섞는다 ----
  const top = (d.compact ? 44 : 58) * d.dpr
  const row = (d.compact ? 14 : 22) * d.dpr
  const info = (n: number, s: string, color: Color = COLORS.text) => d.label(14 * d.dpr, top + n * row, s, color, 'l')
  const hiddenColors: Rgb[] = [[0, 1, 0], [0, 0, 0], [1, 1, 1]]
  const hiddenNames = ['초록', '검정', '흰색']
  const hidden = hiddenColors[values.hidden]!
  const a: Rgba = [1, 0, 0, 1]
  const b: Rgba = [hidden[0], hidden[1], hidden[2], 0]
  const bg: Rgb = [0.92, 0.92, 0.95]
  const margin = 16 * d.dpr
  const y0 = top + row * 3.2
  const stripH = Math.min((d.h - y0 - margin) / 3 - row * 1.4, 90 * d.dpr)
  const x0 = margin
  const w = d.w - margin * 2
  const N = 32
  const rect = (x: number, y: number, ww: number, hh: number, c: Rgb) => d.fill([x, y, x + ww, y, x + ww, y + hh, x, y + hh], [c[0], c[1], c[2], 1])
  const strip = (n: number, title: string, color: (t: number) => Rgb) => {
    const y = y0 + n * (stripH + row * 1.6) + row
    d.label(x0, y - row * 0.45, title, COLORS.dim, 'l')
    for (let i = 0; i < N; i++) rect(x0 + (w * i) / N, y, w / N + 1, stripH, color(i / (N - 1)))
    d.polyline([x0, y, x0 + w, y, x0 + w, y + stripH, x0, y + stripH], COLORS.axis, 1, true)
  }
  // 원본 텍셀 둘: 투명한 텍셀은 숨은 색을 그대로 보여 준다.
  strip(0, `텍셀 둘: 빨강 (알파 1) · ${hiddenNames[values.hidden]} (알파 0, 화면에는 안 보인다)`, (t) => (t < 0.5 ? [1, 0, 0] : hidden))
  strip(1, '색을 그대로 섞은 뒤 알파로 올리기', (t) => over(lerp4(a, b, t), bg))
  strip(2, '알파를 미리 곱해 두고 섞기', (t) => overPremultiplied(lerp4(premultiply(a), premultiply(b), t), bg))
  const mid = lerp4(a, b, 0.5)
  info(0, `가운데의 색: 그대로 섞으면 ${rgbText(mid)}, 알파 ${f2(mid[3])}`, values.hidden === 1 ? COLORS.text : COLORS.red)
  const midP = lerp4(premultiply(a), premultiply(b), 0.5)
  info(1, `미리 곱해 두면 ${rgbText(midP)}, 알파 ${f2(midP[3])}`, COLORS.green)
}

export function frame(): void {
  if (!draw) return
  const d = draw
  const view = values.view
  d.begin()
  if (view === 2) {
    frameFringe(d)
    d.end()
    return
  }
  const top = (d.compact ? 44 : 58) * d.dpr
  const row = (d.compact ? 14 : 22) * d.dpr
  const info = (n: number, s: string, color: Color = COLORS.text) => d.label(14 * d.dpr, top + n * row, s, color, 'l')
  const g = fitGrid(d, COLS, ROWS, d.compact ? 82 : 104)
  const mode = values.mode === 1 ? 'additive' : 'over'
  const buffers = background(view === 1 && mode === 'additive')

  let panes: Pane[]
  if (view === 0) {
    panes = [{ id: 2, color: BLUE, alpha: values.alpha, depth: 0.5, rect: [12, 8, 48, 32] }]
  } else {
    const alpha = mode === 'additive' ? 0.7 : 0.6
    panes = [
      { id: 0, color: RED, alpha, depth: 0.8, rect: [6, 4, 36, 24] },
      { id: 1, color: GREEN, alpha, depth: 0.5, rect: [24, 10, 54, 30] },
      { id: 2, color: BLUE, alpha, depth: 0.2, rect: [14, 18, 44, 37] },
    ]
    if (values.order === 1) panes.reverse()
  }
  const sample: Rgb = [buffers.color[(20 * COLS + 30) * 3]!, buffers.color[(20 * COLS + 30) * 3 + 1]!, buffers.color[(20 * COLS + 30) * 3 + 2]!]
  drawPanes(buffers, panes, mode, values.write === 1)

  gridFrame(d, g, [0.03, 0.035, 0.05, 1], COLORS.axis)
  paintCells(d, g, (i, j) => {
    const k = (j * COLS + i) * 3
    return [Math.min(1, buffers.color[k]!), Math.min(1, buffers.color[k + 1]!), Math.min(1, buffers.color[k + 2]!), 1]
  }, 0)
  for (const p of panes) {
    const a = g.toPx(p.rect[0], p.rect[1])
    const b = g.toPx(p.rect[2], p.rect[3])
    d.polyline([a[0], a[1], b[0], a[1], b[0], b[1], a[0], b[1]], [p.color[0], p.color[1], p.color[2], 0.9], 1.5, true)
  }

  if (view === 0) {
    const out = over([BLUE[0], BLUE[1], BLUE[2], values.alpha], sample)
    const s = g.toPx(30.5, 20.5)
    d.ring(s[0], s[1], 7, COLORS.text, 2)
    info(0, `알파 ${f2(values.alpha)}: 판이 ${Math.round(values.alpha * 100)}% 가리고 바탕이 ${Math.round((1 - values.alpha) * 100)}% 비친다`)
    info(1, `동그라미 친 픽셀 = ${f2(values.alpha)} × 파랑 + ${f2(1 - values.alpha)} × 바탕`, COLORS.dim)
    info(2, `= ${rgbText(out)}`, COLORS.dim)
  } else {
    info(0, `그린 순서: ${panes.map((p) => NAMES[p.id]).join(' → ')} (${values.order === 0 ? '먼 것부터' : '가까운 것부터'})`)
    info(1, `거리: 빨강이 가장 멀고 파랑이 가장 가깝다 · ${mode === 'over' ? '위에 올리기' : '더하기'}`, COLORS.dim)
    info(2, values.write === 1 ? '깊이 쓰기 켬: 판이 자기 뒤에 그려질 것을 막는다' : '깊이 쓰기 끔', values.write === 1 ? COLORS.yellow : COLORS.dim)
  }
  d.end()
}

export function dispose(): void {
  draw?.dispose()
  draw = null
}
