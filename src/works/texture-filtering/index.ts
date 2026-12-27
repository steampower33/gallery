// UV 매핑과 텍스처 필터링. 8 × 8 텍스처를 화면의 굵은 픽셀에 입히면서, 좌표가 텍셀로 바뀌는 과정과 필터링의 차이를 본다.
//   math.ts  텍스처 좌표에서 색을 꺼내는 함수들 (글 끝에 실린다)
// 그리기는 ../_shared/draw.ts 와 ../_shared/grid.ts 를 쓴다. 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import { dragPoints, fitGrid, fitTwoGrids, gridFrame, gridIn, gridLines, newDrag, paintCells, type Grid } from '../_shared/grid'
import mathCode from './math.ts?raw'
import notesHtml from './notes.md'
import { footprint, sampleBilinear, sampleNearest, texel, type AddressMode, type Rgb, type Texture } from './math'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{code}}', () => escapeHtml(mathCode.trim()))

const values = {
  view: 0, // 0 좌표와 텍스처, 1 화면에 입히기, 2 네 텍셀의 몫
  filter: 0, // 0 가장 가까운 텍셀, 1 이중 선형
  tiles: 0.5, // 화면 가로에 텍스처가 몇 번 들어가는가
  wrap: 1, // 텍스처 밖의 좌표: 0 가장자리 늘이기, 1 반복, 2 거울 반복
}

export const params: readonly ParamDef[] = [
  { key: 'view', label: '보기 (0 좌표 · 1 화면에 입히기 · 2 네 텍셀의 몫)', min: 0, max: 2, step: 1, value: values.view },
  { key: 'filter', label: '필터 (0 가장 가까운 텍셀 · 1 이중 선형)', min: 0, max: 1, step: 1, value: values.filter },
  { key: 'tiles', label: '화면에 들어가는 텍스처의 수', min: 0.25, max: 14, step: 0.25, value: values.tiles },
  { key: 'wrap', label: '텍스처 밖 (0 가장자리 · 1 반복 · 2 거울)', min: 0, max: 2, step: 1, value: values.wrap },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  uv: { view: 0 }, // 텍스처 좌표
  lookup: { view: 0 }, // 좌표에서 텍셀로
  nearest: { view: 1, filter: 0, tiles: 0.5 }, // 확대: 가장 가까운 텍셀
  bilinear: { view: 1, filter: 1, tiles: 0.5 }, // 확대: 이중 선형
  weights: { view: 2 }, // 네 텍셀의 몫
  wrap: { view: 1, filter: 0, tiles: 3, wrap: 1 }, // 텍스처 밖의 좌표
  minify: { view: 1, filter: 1, tiles: 13, wrap: 1 }, // 축소
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

// 8 × 8 텍스처. 좌우와 위아래가 구분되는 무늬여야 뒤집힌 것을 알아볼 수 있다.
const ART = ['........', '.RRRRR..', '.R......', '.RRRR...', '.R......', '.R....Y.', '.R...YYY', '........']
const SIZE = 8
const texture: Texture = (() => {
  const data = new Float32Array(SIZE * SIZE * 3)
  ART.forEach((line, j) => {
    for (let i = 0; i < SIZE; i++) {
      const ch = line[i]
      const c: Rgb = ch === 'R' ? [1, 0.42, 0.3] : ch === 'Y' ? [1, 0.85, 0.3] : (i + j) % 2 === 0 ? [0.13, 0.17, 0.3] : [0.2, 0.26, 0.44]
      data.set(c, (j * SIZE + i) * 3)
    }
  })
  return { width: SIZE, height: SIZE, data }
})()
const MODES: AddressMode[] = ['clamp-to-edge', 'repeat', 'mirror-repeat']
const MODE_NAMES = ['가장자리 늘이기', '반복', '거울 반복']
const SCREEN = 48 // 화면의 픽셀 수 (보기 1)

// 끌 수 있는 점들.
const START_SCREEN: [number, number] = [14.5, 13.5] // 보기 0: 화면 위의 점 (화면 픽셀 좌표)
const START_SAMPLE: [number, number] = [2.2, 2.8] // 보기 2: 텍스처 위의 점 (텍셀 좌표)
const screenPoint: [number, number][] = [[...START_SCREEN]]
const samplePoint: [number, number][] = [[...START_SAMPLE]]
const drag = newDrag()

let draw: Draw | null = null

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  draw = createDraw(canvas, device, gpu)
  canvas.style.cursor = 'grab'
  screenPoint[0] = [...START_SCREEN]
  samplePoint[0] = [...START_SAMPLE]
  drag.index = -1
  drag.wasDown = false
}

const f2 = (n: number) => n.toFixed(2)
const col = (c: Rgb, a = 1): Color => [c[0], c[1], c[2], a]

/** 텍스처를 격자에 그대로 그린다. */
function paintTexture(d: Draw, g: Grid): void {
  gridFrame(d, g, [0.03, 0.035, 0.05, 1], COLORS.axis)
  paintCells(d, g, (i, j) => col(texel(texture, i, j, 'clamp-to-edge')), 0)
  gridLines(d, g, [0, 0, 0, 0.35])
}

export function frame(): void {
  if (!draw) return
  const d = draw
  const view = values.view
  const top = (d.compact ? 44 : 58) * d.dpr
  const row = (d.compact ? 14 : 22) * d.dpr
  const info = (n: number, s: string, color: Color = COLORS.text) => d.label(14 * d.dpr, top + n * row, s, color, 'l')
  const title = (g: Grid, s: string) => d.label(g.x0, g.y0 - (d.compact ? 8 : 11) * d.dpr, s, COLORS.dim, 'l')
  d.begin()

  if (view === 0) {
    // ---- 왼쪽: 텍스처. 오른쪽: 화면에 비스듬히 놓인 사각형 ----
    const [left, rightBox] = fitTwoGrids(d, SIZE, SIZE, d.compact ? 82 : 108, d.compact ? 14 : 20)
    const N = 32
    const right = gridIn(N, N, rightBox.x0, rightBox.y0, rightBox.cell * SIZE, rightBox.cell * SIZE)
    // 사각형: 한 꼭짓점 O 와 두 변 (u 방향, v 방향). 화면 픽셀 좌표.
    const O: [number, number] = [7, 4]
    const eu: [number, number] = [20, 5]
    const ev: [number, number] = [-3, 21]
    const det = eu[0] * ev[1] - eu[1] * ev[0]
    const toUv = (x: number, y: number): [number, number] => {
      const px = x - O[0]
      const py = y - O[1]
      return [(px * ev[1] - py * ev[0]) / det, (eu[0] * py - eu[1] * px) / det]
    }
    dragPoints(d, right, screenPoint, drag)
    const p = screenPoint[0]!
    const [u, v] = toUv(p[0], p[1])
    const inside = u >= 0 && u <= 1 && v >= 0 && v <= 1

    paintTexture(d, left)
    title(left, '텍스처 (8 × 8 텍셀)')
    gridFrame(d, right, [0.03, 0.035, 0.05, 1], COLORS.axis)
    paintCells(d, right, (i, j) => {
      const [a, b] = toUv(i + 0.5, j + 0.5)
      if (a < 0 || a >= 1 || b < 0 || b >= 1) return null
      return col(sampleNearest(texture, a, b, 'clamp-to-edge'))
    }, 0)
    title(right, '화면 (사각형에 텍스처를 입혔다)')
    // 사각형의 꼭짓점과 좌표
    const cornersUv: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1]]
    const cornerPx = cornersUv.map(([a, b]) => right.toPx(O[0] + eu[0] * a + ev[0] * b, O[1] + eu[1] * a + ev[1] * b))
    d.polyline(cornerPx.flat(), COLORS.text, 1.5, true)
    cornersUv.forEach(([a, b], n) => {
      const s = cornerPx[n]!
      d.circle(s[0], s[1], 4, COLORS.yellow)
      d.label(s[0] + (a === 0 ? -6 : 6) * d.dpr, s[1] + (b === 0 ? -12 : 12) * d.dpr, `(${a}, ${b})`, COLORS.yellow, a === 0 ? 'r' : 'l')
    })
    // 텍스처 쪽의 귀퉁이 좌표
    cornersUv.forEach(([a, b]) => {
      const s = left.toPx(a * SIZE, b * SIZE)
      d.circle(s[0], s[1], 4, COLORS.yellow)
    })
    const ps = right.toPx(p[0], p[1])
    d.circle(ps[0], ps[1], 6, COLORS.text)
    d.ring(ps[0], ps[1], 11, [1, 1, 1, 0.35], 1.5)
    if (inside) {
      const ti = Math.min(SIZE - 1, Math.floor(u * SIZE))
      const tj = Math.min(SIZE - 1, Math.floor(v * SIZE))
      const a = left.toPx(ti, tj)
      const b = left.toPx(ti + 1, tj + 1)
      d.polyline([a[0], a[1], b[0], a[1], b[0], b[1], a[0], b[1]], COLORS.text, 2.5, true)
      const m = left.toPx(u * SIZE, v * SIZE)
      d.circle(m[0], m[1], 5, COLORS.text)
      info(0, `이 점의 텍스처 좌표 (u, v) = (${f2(u)}, ${f2(v)})`)
      info(1, `텍셀 자리로는 (${f2(u * SIZE)}, ${f2(v * SIZE)}) → 텍셀 (${ti}, ${tj})`, COLORS.dim)
    } else {
      info(0, '점이 사각형 밖에 있다', COLORS.dim)
    }
    info(2, '노란 숫자가 꼭짓점마다 적어 둔 텍스처 좌표다', COLORS.yellow)
    d.end()
    return
  }

  if (view === 2) {
    // ---- 텍스처를 크게 그리고, 점 하나를 둘러싼 네 텍셀과 그 몫을 본다 ----
    const g = fitGrid(d, SIZE, SIZE, d.compact ? 96 : 150)
    paintTexture(d, g)
    dragPoints(d, g, samplePoint, drag)
    const p = samplePoint[0]!
    p[0] = Math.max(0.5, Math.min(SIZE - 0.5, p[0]))
    p[1] = Math.max(0.5, Math.min(SIZE - 0.5, p[1]))
    const u = p[0] / SIZE
    const v = p[1] / SIZE
    const f = footprint(texture, u, v)
    const centers: [number, number][] = [[f.i, f.j], [f.i + 1, f.j], [f.i, f.j + 1], [f.i + 1, f.j + 1]]
    const cpx = centers.map(([i, j]) => g.toPx(i + 0.5, j + 0.5))
    d.polyline([cpx[0]!, cpx[1]!, cpx[3]!, cpx[2]!].flat(), COLORS.text, 1.5, true)
    const ps = g.toPx(p[0], p[1])
    cpx.forEach((s, n) => {
      d.line(ps[0], ps[1], s[0], s[1], [1, 1, 1, 0.3], 1)
      d.circle(s[0], s[1], 4 + 12 * Math.sqrt(f.weights[n]!), COLORS.text)
      d.circle(s[0], s[1], 2 + 11 * Math.sqrt(f.weights[n]!), col(texel(texture, centers[n]![0], centers[n]![1], 'clamp-to-edge')))
      d.label(s[0], s[1] - 22 * d.dpr, `${Math.round(f.weights[n]! * 100)}%`, COLORS.text)
    })
    const near = sampleNearest(texture, u, v, 'clamp-to-edge')
    const lin = sampleBilinear(texture, u, v, 'clamp-to-edge')
    d.circle(ps[0], ps[1], 9, COLORS.text)
    d.circle(ps[0], ps[1], 7, col(lin))
    // 결과 두 가지를 견본으로.
    const sw = (d.compact ? 16 : 22) * d.dpr
    const sx = d.w - 14 * d.dpr - sw
    const swatch = (n: number, c: Rgb, name: string) => {
      const y = top + n * (sw + 6 * d.dpr) - sw * 0.5
      d.fill([sx, y, sx + sw, y, sx + sw, y + sw, sx, y + sw], col(c))
      d.polyline([sx, y, sx + sw, y, sx + sw, y + sw, sx, y + sw], COLORS.text, 1, true)
      d.label(sx - 8 * d.dpr, y + sw / 2, name, COLORS.dim, 'r')
    }
    swatch(0, near, '가장 가까운 텍셀')
    swatch(1, lin, '이중 선형')
    info(0, `텍셀 자리 (${f2(p[0])}, ${f2(p[1])})`)
    info(1, `네 텍셀의 몫: ${f.weights.map((w) => Math.round(w * 100) + '%').join(' · ')}`, COLORS.dim)
    info(2, '흰 점이 텍셀의 한가운데다. 가까울수록 몫이 크다', COLORS.dim)
    d.end()
    return
  }

  // ---- 화면의 굵은 픽셀에 텍스처를 입힌다 ----
  const g = fitGrid(d, SCREEN, SCREEN, d.compact ? 82 : 108)
  const mode = MODES[values.wrap]!
  const sample = values.filter === 1 ? sampleBilinear : sampleNearest
  const tiles = values.tiles
  gridFrame(d, g, [0.03, 0.035, 0.05, 1], COLORS.axis)
  paintCells(d, g, (i, j) => {
    const u = ((i + 0.5) / SCREEN - 0.5) * tiles + 0.5
    const v = ((j + 0.5) / SCREEN - 0.5) * tiles + 0.5
    return col(sample(texture, u, v, mode))
  }, 0)
  // 좌표 0 ~ 1 의 범위 (원래 텍스처 한 장의 자리)
  if (tiles > 1) {
    const a = g.toPx((0.5 - 0.5 / tiles) * SCREEN, (0.5 - 0.5 / tiles) * SCREEN)
    const b = g.toPx((0.5 + 0.5 / tiles) * SCREEN, (0.5 + 0.5 / tiles) * SCREEN)
    d.polyline([a[0], a[1], b[0], a[1], b[0], b[1], a[0], b[1]], COLORS.text, 1.5, true)
  }
  const perTexel = SCREEN / (tiles * SIZE)
  info(0, `${values.filter === 1 ? '이중 선형 필터' : '가장 가까운 텍셀'} · 텍스처 밖은 ${MODE_NAMES[values.wrap]}`)
  info(1, perTexel >= 1 ? `텍셀 하나가 화면 픽셀 ${f2(perTexel)}개 (확대)` : `화면 픽셀 하나에 텍셀 ${f2(1 / perTexel)}개 (축소)`, perTexel >= 1 ? COLORS.dim : COLORS.yellow)
  info(2, tiles > 1 ? '흰 네모 안이 좌표 0 ~ 1, 바깥은 텍스처 밖이다' : `화면 ${SCREEN} × ${SCREEN} 픽셀`, COLORS.dim)
  d.end()
}

export function dispose(): void {
  draw?.dispose()
  draw = null
}
