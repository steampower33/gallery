// 그림으로 설명하는 장들이 함께 쓰는 작은 도구: 왼쪽 위의 설명 줄, 네모 채우기, 색 섞기, 그래프 틀.
// 그리기는 draw.ts 가 한다.

import { COLORS, type Color, type Draw } from './draw'

/** 코드 파일을 글 끝에 싣기 위해 HTML 에서 뜻이 있는 글자를 바꾼다. */
export const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** 좁고 높은 화면(휴대폰에서 크게 볼 때)인가. 이때는 긴 설명을 두 줄로 나눌 자리를 남긴다. */
const narrow = (d: Draw) => !d.compact && d.w / d.dpr < 560
/** 글자 폭의 어림 (em): 한글은 0.88, 나머지는 0.55 */
const ems = (text: string) => [...text].reduce((sum, c) => sum + (c > '\u2e80' ? 0.88 : c === ' ' ? 0.27 : 0.56), 0)

/** 왼쪽 위의 설명 줄. n 은 몇째 줄인가. 화면보다 길면 글자를 조금 줄이고, 그래도 길면 나누거나 뒤쪽 설명을 뺀다. */
export function info(d: Draw, n: number, text: string, color: Color = n ? COLORS.dim : COLORS.text): void {
  const y = (d.compact ? 48 : 58) + n * (d.compact ? 16 : 22)
  const room = d.w / d.dpr - 24
  const em = d.compact ? 10.6 : 13.1
  const size = (t: string) => Math.max(0.84, Math.min(1, room / (ems(t) * em)))
  const fits = (t: string) => ems(t) * em * 0.84 <= room
  const put = (t: string, at: number) => d.label(14 * d.dpr, at * d.dpr, t, color, 'l', size(t))
  if (fits(text)) return put(text, y)
  const parts = text.split(' · ')
  let head = parts[0]!
  let used = 1
  while (used < parts.length && fits(`${head} · ${parts[used]}`)) head += ` · ${parts[used++]}`
  if (!fits(head)) {
    // 가운뎃점이 없는 긴 문장은 낱말 사이에서 나눈다
    const words = text.split(' ')
    let k = words.length
    while (k > 1 && !fits(words.slice(0, k).join(' '))) k--
    head = words.slice(0, k).join(' ')
    put(narrow(d) && n ? head : `${head}…`, y)
    if (narrow(d) && n) put(words.slice(k).join(' '), y + 17)
    return
  }
  put(head, y)
  if (narrow(d) && n && used < parts.length) put(parts.slice(used).join(' · '), y + 17)
}
/** 설명 줄 n 개가 차지하는 높이 (캔버스 픽셀). 그 아래부터 그림을 놓는다. */
export const under = (d: Draw, n: number) => ((d.compact ? 42 : narrow(d) ? 68 : 52) + n * (d.compact ? 16 : 22)) * d.dpr

export const mix = (a: Color, b: Color, t: number): Color => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, (a[3] ?? 1) + ((b[3] ?? 1) - (a[3] ?? 1)) * t]
export const fade = (c: Color, a: number): Color => [c[0], c[1], c[2], a]

const LOW: Color = [0.16, 0.4, 0.86]
const HIGH: Color = [0.93, 0.36, 0.26]
const ZERO: Color = [0.1, 0.11, 0.16]
/** -1..1 을 파랑, 어둠, 빨강으로. */
export const diverge = (v: number): Color => (v < 0 ? mix(ZERO, LOW, Math.min(1, -v)) : mix(ZERO, HIGH, Math.min(1, v)))
export const gray = (v: number): Color => {
  const g = Math.max(0, Math.min(1, v))
  return [g, g, g]
}

export interface Box {
  x: number
  y: number
  w: number
  h: number
}
export const rect = (d: Draw, b: Box, c: Color) => d.fill([b.x, b.y, b.x + b.w, b.y, b.x + b.w, b.y + b.h, b.x, b.y + b.h], c)
export const frameBox = (d: Draw, b: Box, c: Color, width = 1) => d.polyline([b.x, b.y, b.x + b.w, b.y, b.x + b.w, b.y + b.h, b.x, b.y + b.h], c, width, true)
/** 네모 안에 가로세로 비가 aspect 인 가장 큰 네모를 가운데에 놓는다. */
export function fit(b: Box, aspect: number): Box {
  const w = Math.min(b.w, b.h * aspect)
  return { x: b.x + (b.w - w) / 2, y: b.y + (b.h - w / aspect) / 2, w, h: w / aspect }
}
/** 네모를 나란히 나눈다. 가로로 길면 좌우로, 세로로 길면 위아래로. share 는 첫째 칸의 몫. */
export function split(b: Box, share: number, gap: number, side = b.w > b.h * 1.15): [Box, Box] {
  if (side) {
    const w = (b.w - gap) * share
    return [{ ...b, w }, { x: b.x + w + gap, y: b.y, w: b.w - gap - w, h: b.h }]
  }
  const h = (b.h - gap) * share
  return [{ ...b, h }, { x: b.x, y: b.y + h + gap, w: b.w, h: b.h - gap - h }]
}

/** 가로 x0..x1, 세로 y0..y1 의 값을 네모 안에 놓는 그래프 틀. */
export interface Chart {
  X(x: number): number
  Y(y: number): number
  curve(points: readonly (readonly [number, number])[], color: Color, width?: number): void
}
export function chart(d: Draw, b: Box, x: readonly [number, number], y: readonly [number, number], lines: readonly number[] = []): Chart {
  const X = (v: number) => b.x + ((v - x[0]) / (x[1] - x[0])) * b.w
  const Y = (v: number) => b.y + b.h - ((v - y[0]) / (y[1] - y[0])) * b.h
  rect(d, b, [0.075, 0.085, 0.12])
  for (const v of lines) d.line(b.x, Y(v), b.x + b.w, Y(v), COLORS.grid, 1)
  d.line(b.x, b.y + b.h, b.x + b.w, b.y + b.h, COLORS.axis, 1.5)
  const clip = (v: number) => Math.max(b.y - 2, Math.min(b.y + b.h + 2, v))
  return {
    X,
    Y,
    curve(points, color, width = 2.5) {
      const list: number[] = []
      for (const [px, py] of points) if (Number.isFinite(py)) list.push(X(px), clip(Y(py)))
      d.polyline(list, color, width)
    },
  }
}

/** 픽셀마다의 값을 Draw.image 에 줄 색으로 바꾼다. 매 프레임 부르지 말고 값이 바뀔 때만 부른다. */
export function pixels(values: ArrayLike<number>, color: (v: number, i: number) => Color = gray): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(values.length * 4)
  for (let i = 0; i < values.length; i++) {
    const c = color(values[i]!, i)
    out[i * 4] = c[0] * 255
    out[i * 4 + 1] = c[1] * 255
    out[i * 4 + 2] = c[2] * 255
    out[i * 4 + 3] = (c[3] ?? 1) * 255
  }
  return out
}
