// 굵은 픽셀 격자. 래스터화 장들이 "GPU 가 픽셀마다 하는 일"을 눈에 보이게 하려고 함께 쓴다.
// 격자 좌표는 화면 좌표와 같은 방식이다: 왼쪽 위가 (0, 0), 아래로 갈수록 y 가 커지고, 픽셀 (i, j) 의 한가운데는 (i + 0.5, j + 0.5).

import type { Color, Draw } from './draw'

export interface Grid {
  readonly cols: number
  readonly rows: number
  /** 픽셀 한 칸의 크기 (캔버스 픽셀). */
  readonly cell: number
  /** 격자 왼쪽 위의 자리 (캔버스 픽셀). */
  readonly x0: number
  readonly y0: number
  /** 격자 좌표를 캔버스 픽셀로. */
  toPx(x: number, y: number): [number, number]
  /** 캔버스 픽셀을 격자 좌표로. */
  fromPx(x: number, y: number): [number, number]
}

/** 네모 (x, y, w, h: 캔버스 픽셀) 안에 cols × rows 격자를 가장 크게, 가운데에 놓는다. */
export function gridIn(cols: number, rows: number, x: number, y: number, w: number, h: number): Grid {
  const cell = Math.min(w / cols, h / rows)
  const x0 = x + (w - cell * cols) / 2
  const y0 = y + (h - cell * rows) / 2
  return {
    cols,
    rows,
    cell,
    x0,
    y0,
    toPx: (gx, gy) => [x0 + gx * cell, y0 + gy * cell],
    fromPx: (px, py) => [(px - x0) / cell, (py - y0) / cell],
  }
}

/** 캔버스 안에 cols × rows 격자를 가장 크게 놓는다. top 은 위쪽에 글자를 적으려고 비워 둘 높이 (CSS 픽셀). */
export function fitGrid(d: Draw, cols: number, rows: number, top = 0): Grid {
  const margin = 10 * d.dpr
  const topPx = top * d.dpr
  return gridIn(cols, rows, margin, topPx + margin, d.w - margin * 2, d.h - margin * 2 - topPx)
}

/**
 * 격자 둘을 나란히 놓는다. 캔버스가 가로로 길면 좌우로, 세로로 길면 위아래로 놓는다.
 * 격자마다 위에 제목 한 줄을 적을 자리(title: CSS 픽셀)를 남긴다.
 */
export function fitTwoGrids(d: Draw, cols: number, rows: number, top = 0, title = 20): [Grid, Grid] {
  const margin = 10 * d.dpr
  const topPx = top * d.dpr
  const t = title * d.dpr
  const w = d.w - margin * 2
  const h = d.h - margin * 2 - topPx
  // 두 방법 가운데 칸이 더 커지는 쪽을 고른다.
  const cellSide = Math.min((w - margin) / 2 / cols, (h - t) / rows)
  const cellStack = Math.min(w / cols, ((h - margin) / 2 - t) / rows)
  const sideBySide = cellSide >= cellStack
  if (sideBySide) {
    const half = (w - margin) / 2
    return [
      gridIn(cols, rows, margin, topPx + margin + t, half, h - t),
      gridIn(cols, rows, margin * 2 + half, topPx + margin + t, half, h - t),
    ]
  }
  const half = (h - margin) / 2
  return [
    gridIn(cols, rows, margin, topPx + margin + t, w, half - t),
    gridIn(cols, rows, margin, topPx + margin * 2 + half + t, w, half - t),
  ]
}

/** 픽셀마다 색을 칠한다. color 가 null 을 돌려주면 그 칸은 비워 둔다. gap 은 칸 사이의 틈 (CSS 픽셀). */
export function paintCells(d: Draw, g: Grid, color: (i: number, j: number) => Color | null, gap = 1): void {
  const inset = Math.min((gap * d.dpr) / 2, g.cell * 0.2)
  for (let j = 0; j < g.rows; j++) {
    for (let i = 0; i < g.cols; i++) {
      const c = color(i, j)
      if (!c) continue
      const x = g.x0 + i * g.cell + inset
      const y = g.y0 + j * g.cell + inset
      const s = g.cell - inset * 2
      d.tri(x, y, x + s, y, x + s, y + s, c)
      d.tri(x, y, x + s, y + s, x, y + s, c)
    }
  }
}

/** 격자의 바탕과 테두리. */
export function gridFrame(d: Draw, g: Grid, fill: Color, border: Color): void {
  const x1 = g.x0 + g.cols * g.cell
  const y1 = g.y0 + g.rows * g.cell
  d.fill([g.x0, g.y0, x1, g.y0, x1, y1, g.x0, y1], fill)
  d.polyline([g.x0, g.y0, x1, g.y0, x1, y1, g.x0, y1], border, 1, true)
}

/** 격자의 선. 칸이 아주 작으면 선이 그림을 덮으므로 그리지 않는다. */
export function gridLines(d: Draw, g: Grid, color: Color): void {
  if (g.cell < 6 * d.dpr) return
  for (let i = 0; i <= g.cols; i++) d.line(g.x0 + i * g.cell, g.y0, g.x0 + i * g.cell, g.y0 + g.rows * g.cell, color, 1)
  for (let j = 0; j <= g.rows; j++) d.line(g.x0, g.y0 + j * g.cell, g.x0 + g.cols * g.cell, g.y0 + j * g.cell, color, 1)
}

export interface DragState {
  index: number
  wasDown: boolean
}
export const newDrag = (): DragState => ({ index: -1, wasDown: false })

/**
 * 격자 좌표로 적힌 점들을 포인터로 끌어 옮긴다. 누른 자리에서 가장 가까운 점을 잡는다.
 * points 의 원소를 직접 고친다. snap 을 주면 그 간격에 맞춘다 (예: 0.25).
 */
export function dragPoints(d: Draw, g: Grid, points: [number, number][], state: DragState, snap = 0): void {
  const p = d.pointer
  if (p.down && !state.wasDown) {
    let best = 34 * d.dpr
    state.index = -1
    points.forEach((q, i) => {
      const s = g.toPx(q[0], q[1])
      const dist = Math.hypot(s[0] - p.x, s[1] - p.y)
      if (dist < best) {
        best = dist
        state.index = i
      }
    })
  }
  if (!p.down) state.index = -1
  state.wasDown = p.down
  if (state.index < 0) return
  let [x, y] = g.fromPx(p.x, p.y)
  x = Math.max(-1, Math.min(g.cols + 1, x))
  y = Math.max(-1, Math.min(g.rows + 1, y))
  if (snap > 0) {
    x = Math.round(x / snap) * snap
    y = Math.round(y / snap) * snap
  }
  points[state.index] = [x, y]
}
