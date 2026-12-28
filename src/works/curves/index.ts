// 베지어, B-스플라인, 서브디비전. 점 몇 개로 매끄러운 곡선과 곡면을 만드는 법.
//   curve.ts  곡선과 서브디비전의 계산 (글 끝에 실린다)
//   index.ts  그림
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import { bernstein, bezier, bspline4, catmullClark, catmullRom4, chaikin, deCasteljau, piecewise, type Mesh, type P, type V } from './curve'
import code from './curve.ts?raw'
import notesHtml from './notes.md'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{code}}', () => escapeHtml(code.trim()))

const values = {
  kind: 1, // 0 베지어 하나, 1 베지어 둘 잇기, 2 B-스플라인, 3 캣멀-롬, 4 차이킨, 5 캣멀-클라크
  count: 4, // 베지어의 점 수
  t: 0.5,
  play: 0, // 1 이면 t 가 저절로 움직인다
  build: 0, // 드 카스텔조의 중간 선
  weights: 0, // 무게 그래프
  wiggle: 0, // 점 하나를 흔든다
  join: 2, // 0 꺾인 채, 1 방향만 맞춤, 2 방향과 빠르기를 맞춤
  dots: 0, // 1 t 를 고르게 나눈 점, 2 거리를 고르게 나눈 점
  level: 0, // 서브디비전 단계
  cage: 1, // 조절하는 뼈대
  shape: 0, // 0 상자, 1 십자, 2 고리
}

export const params: readonly ParamDef[] = [
  { key: 'kind', label: '종류 (0 베지어 · 1 둘 잇기 · 2 B-스플라인 · 3 캣멀-롬 · 4 모서리 깎기 · 5 곡면)', min: 0, max: 5, step: 1, value: values.kind },
  { key: 'count', label: '베지어의 점 수', min: 2, max: 9, step: 1, value: values.count },
  { key: 't', label: 't', min: 0, max: 1, step: 0.01, value: values.t },
  { key: 'play', label: 't를 움직이기', min: 0, max: 1, step: 1, value: values.play },
  { key: 'build', label: '만드는 과정 보기', min: 0, max: 1, step: 1, value: values.build },
  { key: 'weights', label: '무게 그래프', min: 0, max: 1, step: 1, value: values.weights },
  { key: 'wiggle', label: '점 하나 흔들기', min: 0, max: 1, step: 1, value: values.wiggle },
  { key: 'join', label: '잇는 법 (0 꺾임 · 1 방향만 · 2 빠르기까지)', min: 0, max: 2, step: 1, value: values.join },
  { key: 'dots', label: '점 찍기 (0 없음 · 1 t를 고르게 · 2 거리를 고르게)', min: 0, max: 2, step: 1, value: values.dots },
  { key: 'level', label: '나누는 단계', min: 0, max: 5, step: 1, value: values.level },
  { key: 'cage', label: '뼈대 보기', min: 0, max: 1, step: 1, value: values.cage },
  { key: 'shape', label: '곡면의 뼈대 (0 상자 · 1 십자 · 2 고리)', min: 0, max: 2, step: 1, value: values.shape },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  two: { kind: 0, count: 2, play: 1, build: 1 }, // 두 점 사이
  three: { kind: 0, count: 3, play: 1, build: 1 }, // 섞은 것을 또 섞기
  four: { kind: 0, play: 1, build: 1 }, // 네 점
  weights: { kind: 0, play: 1, weights: 1 }, // 무게로 보기
  many: { kind: 0, count: 8, wiggle: 1 }, // 점이 많아지면
  join: { join: 0 }, // 토막을 잇는다
  bspline: { kind: 2, wiggle: 1 }, // 저절로 이어지는 곡선
  basis: { kind: 2, play: 1, weights: 1 }, // 무게가 넷뿐
  through: { kind: 3 }, // 점을 지나는 곡선
  speed: { kind: 0, count: 5, dots: 1 }, // t 는 거리가 아니다
  chaikin: { kind: 4, level: 1 }, // 모서리 깎기
  surface: { kind: 5, level: 0 }, // 곡면으로
  smooth: { kind: 5, level: 3, shape: 1 }, // 되풀이하면
  free: { kind: 2 },
}

let drag = -1
export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
  if (key === 'kind' || key === 'count') drag = -1
}

// 가로 -1..1, 세로 -0.5..0.5 의 판 위에 놓인 점들. 끌어서 옮길 수 있다.
const BEZIER: P[] = [[-0.85, 0.3], [-0.62, -0.38], [-0.3, -0.1], [-0.12, 0.4], [0.18, 0.25], [0.32, -0.4], [0.62, -0.3], [0.7, 0.35], [0.88, 0.05]]
const BEZIER_FEW: P[][] = [[], [], [[-0.75, 0.25], [0.75, -0.25]], [[-0.8, 0.3], [-0.1, -0.42], [0.8, 0.3]], [[-0.8, 0.32], [-0.55, -0.4], [0.5, -0.4], [0.8, 0.32]], [[-0.85, 0.15], [-0.8, -0.4], [-0.6, -0.42], [-0.35, 0], [0.85, 0.38]]]
const PAIR: P[] = [[-0.88, 0.1], [-0.7, -0.4], [-0.25, -0.38], [0, 0], [0.12, -0.3], [0.62, 0.42], [0.88, -0.1]]
const LONG: P[] = [[-0.9, 0.28], [-0.68, -0.3], [-0.38, 0.32], [-0.08, -0.32], [0.22, 0.3], [0.5, -0.28], [0.7, 0.24], [0.9, -0.2]]
const RING: P[] = [[-0.6, 0.36], [-0.72, -0.2], [-0.2, -0.4], [0, 0], [0.45, -0.4], [0.75, 0.05], [0.4, 0.4]]

const palette: Color[] = [COLORS.red, COLORS.yellow, COLORS.green, COLORS.blue, COLORS.purple, [1, 0.6, 0.25], [0.35, 0.85, 0.85], [0.95, 0.55, 0.8], [0.7, 0.75, 0.85]]
const faded = (c: Color, a: number): Color => [c[0], c[1], c[2], a]

const BASE: Mesh[] = (() => {
  // 칸마다 상자를 놓고, 이웃과 맞닿은 면은 뺀다.
  const build = (cells: V[], s: number): Mesh => {
    const points: V[] = []
    const ids = new Map<string, number>()
    const id = (p: V) => {
      const key = p.join()
      if (!ids.has(key)) {
        ids.set(key, points.length)
        points.push(p.map((x) => x * s) as V)
      }
      return ids.get(key)!
    }
    const has = new Set(cells.map((c) => c.join()))
    const faces: number[][] = []
    for (const c of cells)
      for (let axis = 0; axis < 3; axis++)
        for (const side of [-1, 1]) {
          const next = [...c] as V
          next[axis]! += side
          if (has.has(next.join())) continue
          const u = (axis + 1) % 3
          const v = (axis + 2) % 3
          const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => {
            const p = c.map((x) => x) as V
            p[axis]! += side * 0.5
            p[u]! += a! * 0.5
            p[v]! += b! * 0.5
            return id(p)
          })
          faces.push(side > 0 ? corners : corners.reverse())
        }
    return { points, faces }
  }
  const loop: V[] = [[-1, 0, -1], [0, 0, -1], [1, 0, -1], [1, 0, 0], [1, 0, 1], [0, 0, 1], [-1, 0, 1], [-1, 0, 0]]
  return [
    build([[0, 0, 0]], 1.5),
    build([[0, 0, 0], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]], 0.72),
    build(loop, 0.78),
  ]
})()
const levels: Mesh[][] = BASE.map((m) => [m])
function mesh(shape: number, level: number): Mesh {
  const list = levels[shape]!
  while (list.length <= level) list.push(catmullClark(list[list.length - 1]!))
  return list[level]!
}

let d: Draw | null = null
let clock = 0
let last = 0
let turn = 0
let tilt = 0
let px = 0
let py = 0
let wasDown = false

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  d = createDraw(canvas, device, gpu)
}

function control(): P[] {
  if (values.kind === 0) return BEZIER_FEW[values.count] ?? BEZIER.slice(0, values.count)
  if (values.kind === 1) return PAIR
  if (values.kind === 4) return RING
  return LONG
}

function flat(draw: Draw): void {
  const compact = draw.compact
  const graph = values.weights === 1
  const unit = Math.min(draw.w / 2.06, (draw.h * (graph ? 0.62 : 0.88)) / 1.05)
  const cx = draw.w / 2
  const cy = draw.h * (graph ? 0.36 : 0.53)
  const X = (p: P) => cx + p[0] * unit
  const Y = (p: P) => cy + p[1] * unit
  const own = control()

  // 점을 끌어 옮기기
  const { pointer } = draw
  if (pointer.down) {
    if (!wasDown) {
      drag = -1
      let best = 34 * draw.dpr
      own.forEach((p, i) => {
        const r = Math.hypot(X(p) - pointer.x, Y(p) - pointer.y)
        if (r < best) {
          best = r
          drag = i
        }
      })
    }
    const p = own[drag]
    if (p) {
      p[0] = Math.max(-0.98, Math.min(0.98, (pointer.x - cx) / unit))
      p[1] = Math.max(-0.5, Math.min(0.5, (pointer.y - cy) / unit))
    }
  }

  const points = own.map((p) => [...p] as P)
  if (values.wiggle === 1) {
    const i = values.kind === 0 ? 1 : 3
    points[Math.min(i, points.length - 1)]![1] += 0.16 * Math.sin(clock * 1.6)
  }
  if (values.kind === 1 && values.join > 0) {
    // 이음매 양쪽의 점을 한 직선 위에 놓는다. 빠르기까지 맞추려면 거리도 같게 한다.
    const [a, b, c] = [points[2]!, points[3]!, points[4]!]
    const dx = b[0] - a[0]
    const dy = b[1] - a[1]
    const s = values.join === 2 ? 1 : Math.hypot(c[0] - b[0], c[1] - b[1]) / Math.max(1e-3, Math.hypot(dx, dy))
    const k = values.join === 1 ? Math.min(s, 0.45) : s
    points[4] = [b[0] + dx * k, b[1] + dy * k]
  }

  const path = (at: (s: number) => P, from: number, to: number, color: Color, width = 3.5) => {
    const list: number[] = []
    for (let i = 0; i <= 90; i++) {
      const p = at(from + ((to - from) * i) / 90)
      list.push(X(p), Y(p))
    }
    draw.polyline(list, color, width)
  }
  const joined = (list: P[]) => list.flatMap((p) => [X(p), Y(p)])
  const t = values.play === 1 ? 0.5 - 0.5 * Math.cos(clock * 0.7) : values.t

  // 뼈대
  if (values.cage === 1 && values.kind !== 4) draw.polyline(joined(points), COLORS.axis, 1.5)

  let curve: ((s: number) => P) | null = null
  let spans = 1
  if (values.kind === 0) curve = (s) => bezier(points, s)
  if (values.kind === 1) {
    path((s) => bezier(points.slice(0, 4), s), 0, 1, COLORS.blue)
    path((s) => bezier(points.slice(3), s), 0, 1, COLORS.green)
  }
  if (values.kind === 2 || values.kind === 3) {
    const w = values.kind === 2 ? bspline4 : catmullRom4
    spans = points.length - 3
    curve = (s) => piecewise(points, s, w)
    for (let k = 0; k < spans; k++) path((s) => piecewise(points, s, w), k, k + 0.99999, k % 2 ? COLORS.green : COLORS.blue)
    for (let k = 0; k <= spans; k++) {
      const p = piecewise(points, k === spans ? k - 1e-6 : k, w)
      draw.circle(X(p), Y(p), 3.5, COLORS.text)
    }
  }
  if (values.kind === 0 && curve) path(curve, 0, 1, COLORS.blue)
  if (values.kind === 4) {
    let list = points
    if (values.cage === 1) draw.polyline(joined(points), COLORS.axis, 1.5, true)
    for (let i = 0; i < values.level; i++) list = chaikin(list)
    draw.polyline(joined(list), COLORS.blue, 3, true)
    if (values.level > 0 && values.level < 4) for (const p of list) draw.circle(X(p), Y(p), 4 - values.level * 0.7, COLORS.yellow)
  }

  if (values.dots > 0 && curve) {
    const n = 24
    const table: number[] = [0]
    let before = curve(0)
    for (let i = 1; i <= 600; i++) {
      const p = curve(((spans * i) / 600) * 0.999999)
      table.push(table[i - 1]! + Math.hypot(p[0] - before[0], p[1] - before[1]))
      before = p
    }
    for (let i = 0; i <= n; i++) {
      let s = i / n
      if (values.dots === 2) {
        const goal = table[600]! * s
        let k = table.findIndex((x) => x >= goal)
        if (k < 1) k = 1
        s = (k - 1 + (goal - table[k - 1]!) / Math.max(1e-9, table[k]! - table[k - 1]!)) / 600
      }
      const p = curve(s * spans * 0.999999)
      draw.circle(X(p), Y(p), 5, COLORS.yellow)
    }
  }

  if (values.build === 1 && values.kind === 0) {
    const rows = deCasteljau(points, t)
    rows.slice(1, -1).forEach((row, r) => {
      const c = palette[(r + 1) % palette.length]!
      draw.polyline(joined(row), c, 2)
      for (const p of row) draw.circle(X(p), Y(p), 4, c)
    })
  }

  const s = Math.min(t * spans, spans - 1e-6)
  const span = Math.floor(s)
  const moving = curve && (values.build === 1 || graph)
  points.forEach((p, i) => {
    let c: Color = COLORS.text
    let r = 6
    if (graph) {
      c = palette[i % palette.length]!
      const w = values.kind === 0 ? bernstein(points.length - 1, i, t) : i >= span && i < span + 4 ? bspline4(s - span)[i - span]! : 0
      r = 4 + 16 * Math.sqrt(w)
      draw.circle(X(p), Y(p), r, faded(c, 0.35))
    }
    draw.circle(X(p), Y(p), graph ? 5 : r, i === drag && pointer.down ? COLORS.yellow : c)
    draw.ring(X(p), Y(p), graph ? 5 : r, COLORS.bg, 1.5)
  })
  if (curve && moving) {
    const p = curve(values.kind === 0 ? t : s)
    draw.circle(X(p), Y(p), 8, COLORS.red)
  }

  if (graph) {
    // 아래쪽에 무게의 그래프
    const x0 = draw.w * 0.1
    const x1 = draw.w * 0.9
    const y1 = draw.h * 0.94
    const top = draw.h * (compact ? 0.72 : 0.73)
    const gy = (v: number) => y1 - (y1 - top) * v
    draw.line(x0, y1, x1, y1, COLORS.axis, 1.5)
    draw.line(x0, gy(1), x1, gy(1), COLORS.grid, 1)
    draw.label(x0 - 6 * draw.dpr, gy(1), '1', COLORS.dim, 'r')
    draw.label(x0 - 6 * draw.dpr, y1, '0', COLORS.dim, 'r')
    points.forEach((_, i) => {
      const list: number[] = []
      for (let k = 0; k <= 160; k++) {
        const v = (k / 160) * spans * 0.99999
        const q = Math.floor(v)
        const w = values.kind === 0 ? bernstein(points.length - 1, i, v) : i >= q && i < q + 4 ? bspline4(v - q)[i - q]! : 0
        list.push(x0 + ((x1 - x0) * k) / 160, gy(w))
      }
      draw.polyline(list, palette[i % palette.length]!, 2.5)
    })
    const x = x0 + (x1 - x0) * t
    draw.line(x, gy(1), x, y1, COLORS.red, 1.5)
  }
}

function solid(draw: Draw): void {
  const { pointer } = draw
  if (pointer.down && wasDown) {
    turn += ((pointer.x - px) / draw.w) * 5
    tilt = Math.max(-0.9, Math.min(0.9, tilt + ((pointer.y - py) / draw.h) * 3))
  }
  const a = clock * 0.3 + turn + 0.6
  const b = 0.5 + tilt
  const unit = Math.min(draw.w, draw.h) * 1.55
  const view = (p: V): V => {
    const x = p[0] * Math.cos(a) + p[2] * Math.sin(a)
    const z = -p[0] * Math.sin(a) + p[2] * Math.cos(a)
    return [x, p[1] * Math.cos(b) - z * Math.sin(b), p[1] * Math.sin(b) + z * Math.cos(b)]
  }
  const screen = (p: V): V => {
    const s = unit / (6 - p[2])
    return [draw.w / 2 + p[0] * s, draw.h * 0.52 - p[1] * s, p[2]]
  }
  const m = mesh(values.shape, values.level)
  const seen = m.points.map(view)
  const flatPoints = seen.map(screen)
  const items = m.faces
    .map((f) => {
      const [p, q, , r] = f.map((i) => seen[i]!)
      const u = [q![0] - p![0], q![1] - p![1], q![2] - p![2]]
      const v = [r![0] - p![0], r![1] - p![1], r![2] - p![2]]
      const n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!]
      const l = Math.hypot(n[0]!, n[1]!, n[2]!) || 1
      const corners = f.map((i) => flatPoints[i]!)
      const area = (corners[1]![0] - corners[0]![0]) * (corners[2]![1] - corners[0]![1]) - (corners[1]![1] - corners[0]![1]) * (corners[2]![0] - corners[0]![0])
      return { corners, area, z: corners.reduce((s, c) => s + c[2], 0) / 4, light: Math.max(0, (n[0]! * -0.4 + n[1]! * 0.7 + n[2]! * 0.6) / l) }
    })
    .filter((f) => f.area < 0) // 뒤를 보는 면은 그리지 않는다
    .sort((p, q) => p.z - q.z)
  for (const f of items) {
    const k = 0.18 + 0.75 * f.light
    const list = f.corners.flatMap((c) => [c[0], c[1]])
    draw.fill(list, [0.45 * k + 0.05, 0.68 * k + 0.05, 1.0 * k + 0.05])
    draw.polyline(list, values.level > 3 ? [0.45 * k + 0.05, 0.68 * k + 0.05, k + 0.05] : [0.03, 0.05, 0.12, 0.75], values.level > 3 ? 0.8 : 1.2, true)
  }
  if (values.cage === 1 && values.level > 0) {
    const base = BASE[values.shape]!
    const cage = base.points.map((p) => screen(view(p)))
    for (const f of base.faces)
      f.forEach((i, k) => {
        const j = f[(k + 1) % f.length]!
        if (i < j) draw.line(cage[i]![0], cage[i]![1], cage[j]![0], cage[j]![1], faded(COLORS.yellow, 0.65), 1.5)
      })
    for (const c of cage) draw.circle(c[0], c[1], 3.5, COLORS.yellow)
  }
}

const NAME = ['베지어 곡선', '베지어 둘 잇기', 'B-스플라인', '캣멀-롬 스플라인', '모서리 깎기', '캣멀-클라크 서브디비전']
const JOIN = ['꺾인 채로', '방향만 맞춤', '방향과 빠르기를 맞춤']

export function frame(time: number): void {
  if (!d) return
  clock += Math.min(time - last, 0.1)
  last = time
  d.begin()
  if (values.kind === 5) solid(d)
  else flat(d)
  px = d.pointer.x
  py = d.pointer.y
  wasDown = d.pointer.down

  const line = (n: number, text: string, color: Color) => d!.label(14 * d!.dpr, (d!.compact ? 42 : 48) * d!.dpr + n * (d!.compact ? 17 : 22) * d!.dpr, text, color, 'l')
  const extra =
    values.kind === 0 ? ` · 점 ${values.count}개`
    : values.kind === 1 ? ` · ${JOIN[values.join]}`
    : values.kind === 4 ? ` · ${values.level}단계`
    : values.kind === 5 ? ` · ${values.level}단계 · 면 ${mesh(values.shape, values.level).faces.length}개`
    : ''
  line(0, NAME[values.kind]! + extra, COLORS.text)
  line(1, values.kind === 5 ? '끌면 돌아간다' : '점을 끌어 옮길 수 있다', COLORS.dim)
  d.end()
}

export function dispose(): void {
  d?.dispose()
  d = null
}
