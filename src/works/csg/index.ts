// CSG 와 메시 불리언: 도형을 더하고 빼고 겹치기.
//   csg.ts    자르기, 안팎 가리기, 이진 공간 분할 나무 (글 끝에 실린다)
//   index.ts  장면과 그림
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import { escapeHtml, fade, fit, frameBox, info, rect, split, under, type Box } from '../_shared/figure'
import { badEdges, ball, boolean, box, Bsp, keep, normal, pieces, rod, side, winding, type Face, type Op, type P, type V } from './csg'
import code from './csg.ts?raw'
import notesHtml from './notes.md'

export const notes = notesHtml.replace('{{code}}', () => escapeHtml(code.trim()))

const values = { scene: 0, op: 1, stage: 2, order: 0, smooth: 16, wire: 0, check: 0, shift: 0, exact: 0, turn: 0.35 }

export const params: readonly ParamDef[] = [
  { key: 'scene', label: '장면 (0 입체 · 1 점에게 묻기 · 2 변 자르기 · 3 감은 수 · 4 부호의 지도 · 5 딱 붙은 도형 · 6 모서리로 닿은 상자)', min: 0, max: 6, step: 1, value: values.scene },
  { key: 'op', label: '연산 (0 합치기 · 1 빼기 · 2 겹친 곳)', min: 0, max: 2, step: 1, value: values.op },
  { key: 'stage', label: '변 자르기의 단계 (0 자르기 · 1 안팎 가리기 · 2 남기기)', min: 0, max: 2, step: 1, value: values.stage },
  { key: 'order', label: '괄호 (0 (A∪B)−C · 1 A∪(B−C))', min: 0, max: 1, step: 1, value: values.order },
  { key: 'smooth', label: '둥근 면을 몇 조각으로', min: 8, max: 32, step: 4, value: values.smooth },
  { key: 'wire', label: '면의 테두리 보기', min: 0, max: 1, step: 1, value: values.wire },
  { key: 'check', label: '짝이 안 맞는 변 보기', min: 0, max: 1, step: 1, value: values.check },
  { key: 'shift', label: '두 도형 사이의 틈 (1000분의 1)', min: -4, max: 4, step: 1, value: values.shift },
  { key: 'exact', label: '부호를 정확하게 구하기', min: 0, max: 1, step: 1, value: values.exact },
  { key: 'turn', label: '저절로 돌기', min: 0, max: 1, step: 0.05, value: values.turn },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 깎아 만든 물건
  ask: { scene: 1, op: 0 }, // 점에게 묻기
  tree: { scene: 1 }, // 순서가 있는 나무
  cut: { scene: 2, stage: 0 }, // 만나는 자리마다 자르기
  sort: { scene: 2, stage: 1 }, // 안인지 밖인지
  winding: { scene: 3 }, // 감은 수
  keep: { scene: 2 }, // 남기고 잇기
  solid: { wire: 1 }, // 입체에서는
  sign: { scene: 4 }, // 부호를 믿을 수 없다
  touch: { scene: 5, op: 0 }, // 딱 붙은 도형
  edges: { check: 1, op: 1 }, // 변의 짝
  corner: { scene: 6, check: 1, turn: 0 }, // 모서리로 닿으면
  free: { wire: 1 },
}

let made = '' // 지금 만들어 둔 입체가 어떤 값으로 만든 것인가
export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

const OPS: readonly Op[] = ['union', 'minus', 'both']
const NAMES = ['합치기', '빼기', '겹친 곳']
const BODY: readonly Color[] = [[0.42, 0.62, 0.95], [1, 0.72, 0.34], [0.5, 0.82, 0.56], [0.86, 0.5, 0.75]]

let d: Draw | null = null
let clock = 0
let last = 0
let yaw = 0.7
let pitch = 0.45
let px = 0
let py = 0
let held = false
let solid: Face[] = []
let tree = new Bsp()
let bad: ReturnType<typeof badEdges> = []
let cost = 0
let given = 0
const move: [number, number] = [0.42, 0.12] // 둘째 도형의 자리 (끌어서 옮긴다)
let ask: [number, number] = [0.1, 0.05]
let pin: [number, number] = [-0.42, -0.02] // 감은 수를 재는 점

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  d = createDraw(canvas, device, gpu)
  last = 0
  made = ''
}

function build(): void {
  const key = [values.scene, values.op, values.smooth].join()
  if (key === made) return
  if (values.scene === 6 && !made.startsWith('6')) [yaw, pitch] = [-0.55, 0.35] // 닿은 모서리가 보이는 쪽
  made = key
  const n = values.smooth
  const t0 = performance.now()
  if (values.scene === 6) {
    const [a, b] = [box([-0.6, -0.6, 0], [0.6, 0.6, 0.6], 0), box([0.6, 0.6, 0], [0.6, 0.6, 0.6], 1)]
    solid = boolean(a, b, 'union')
    given = 12
  } else {
    const [a, b] = [box([0, 0, 0], [1, 1, 1], 0), ball([0, 0, 0], 1.32, n, 1)]
    const rods = [0, 1, 2].map((k) => rod(k, 0.58, 1.6, n, 2))
    given = a.length + b.length
    solid = boolean(a, b, 'both')
    if (values.op !== 2) {
      for (const r of rods) solid = boolean(solid, r, OPS[values.op]!)
      given += rods.reduce((s, r) => s + r.length, 0)
    }
  }
  cost = performance.now() - t0
  tree = new Bsp(solid)
  bad = badEdges(solid)
}

function drawSolid(draw: Draw, top: number): void {
  build()
  const p = draw.pointer
  if (p.down && held) {
    yaw -= ((p.x - px) / draw.w) * 5
    pitch = Math.max(-1.4, Math.min(1.4, pitch + ((p.y - py) / draw.h) * 4))
  }
  const [cy, sy, cp, sp] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)]
  const far = 7
  const eye: V = [sy * cp * far, sp * far, cy * cp * far]
  const size = Math.min(draw.w, draw.h - top) * (values.scene === 6 ? 1.9 : 2.05)
  const [mx, my] = [draw.w / 2, top + (draw.h - top) / 2]
  const screen = (v: V): [number, number] => {
    const x = v[0] * cy - v[2] * sy
    const z = v[0] * sy + v[2] * cy
    const y = v[1] * cp - z * sp
    const w = far - (v[1] * sp + z * cp)
    return [mx + (x / w) * size, my - (y / w) * size]
  }
  const light: V = [0.35, 0.8, 0.48]
  tree.farFirst(eye, (f) => {
    const n = normal(f.points)
    const c = f.points[0]!
    if (n[0] * (eye[0] - c[0]) + n[1] * (eye[1] - c[1]) + n[2] * (eye[2] - c[2]) <= 0) return // 뒤를 보는 면
    const facing = (n[0] * sy + n[2] * cy) * cp + n[1] * sp
    const k = 0.25 + 0.5 * Math.max(0, n[0] * light[0] + n[1] * light[1] + n[2] * light[2]) + 0.3 * Math.max(0, facing)
    const base = BODY[f.color]!
    const tone: Color = [base[0] * k, base[1] * k, base[2] * k]
    const list = f.points.flatMap((v) => screen(v))
    draw.fill(list, tone)
    draw.polyline(list, values.wire ? [0.04, 0.05, 0.09, 0.9] : tone, values.wire ? 1 : 0.7, true)
  })
  if (values.check)
    for (const e of bad) {
      const [a, b] = [screen(e.a), screen(e.b)]
      draw.line(a[0], a[1], b[0], b[1], e.uses > 2 ? COLORS.red : COLORS.yellow, e.uses > 2 ? 5 : 1.6)
    }
}

const blob = (cx: number, cy: number, r: number, n: number, wob = 0, turn = 0): P[] =>
  Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2 + turn
    const k = r * (1 + wob * Math.cos(a * 5))
    return [cx + k * Math.cos(a), cy + k * Math.sin(a)]
  })
const block = (cx: number, cy: number, w: number, h: number): P[] => [[cx - w, cy - h], [cx + w, cy - h], [cx + w, cy + h], [cx - w, cy + h]]

/** 가로 -1..1, 세로 -0.62..0.62 의 판을 네모 안에 놓는다. */
function board(b: Box) {
  const f = fit(b, 2 / 1.24)
  const k = f.w / 2
  return { k, box: f, X: (x: number) => f.x + (x + 1) * k, Y: (y: number) => f.y + (0.62 - y) * k, back: (sx: number, sy: number): [number, number] => [(sx - f.x) / k - 1, 0.62 - (sy - f.y) / k] }
}

function drawAsk(draw: Draw, top: number): string {
  const all: Box = { x: 10 * draw.dpr, y: top, w: draw.w - 20 * draw.dpr, h: draw.h - top - 10 * draw.dpr }
  const three = values.op !== 0
  const [left, right] = three ? split(all, 0.68, 10 * draw.dpr) : [all, all]
  const b = board(left)
  const [A, B, C] = [blob(-0.28, 0.05, 0.42, 40), block(0.2, 0.08, 0.36, 0.3), blob(0.08, -0.12, 0.3, 40)]
  if (draw.pointer.down) {
    const q = b.back(draw.pointer.x, draw.pointer.y)
    if (Math.abs(q[0]) < 1 && Math.abs(q[1]) < 0.62) ask = q
  }
  const answer = (q: P) => {
    const [a, bb, c] = [winding(A, q) !== 0, winding(B, q) !== 0, winding(C, q) !== 0]
    if (!three) return { a, b: bb, c, mid: false, out: a || bb }
    return values.order === 0 ? { a, b: bb, c, mid: a || bb, out: (a || bb) && !c } : { a, b: bb, c, mid: bb && !c, out: a || (bb && !c) }
  }
  // 점마다 물어서 색칠한다
  const [nx, ny] = [130, 80]
  const s = b.box.w / nx
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const q: P = [-1 + ((i + 0.5) / nx) * 2, 0.62 - ((j + 0.5) / ny) * 1.24]
      if (answer(q).out) rect(draw, { x: b.box.x + i * s, y: b.box.y + (j * b.box.h) / ny, w: s + 0.5, h: b.box.h / ny + 0.5 }, [0.2, 0.3, 0.5])
    }
  const line = (loop: P[], c: Color) => draw.polyline(loop.flatMap(([x, y]) => [b.X(x), b.Y(y)]), c, 2.5, true)
  line(A, BODY[0]!)
  line(B, BODY[1]!)
  if (three) line(C, BODY[3]!)
  draw.label(b.X(-0.6), b.Y(0.2), 'A', BODY[0]!)
  draw.label(b.X(0.48), b.Y(0.28), 'B', BODY[1]!)
  if (three) draw.label(b.X(0.08), b.Y(-0.34), 'C', BODY[3]!)
  const now = answer(ask)
  draw.circle(b.X(ask[0]), b.Y(ask[1]), 7, now.out ? COLORS.green : COLORS.dim)
  draw.ring(b.X(ask[0]), b.Y(ask[1]), 7, COLORS.text, 2)
  frameBox(draw, b.box, COLORS.grid)
  if (three) {
    // 나무: 잎은 도형, 가지는 연산
    const r = right
    const at = (u: number, v: number): [number, number] => [r.x + r.w * u, r.y + r.h * v]
    const first = values.order === 0
    const nodes: [string, [number, number], boolean, Color][] = first
      ? [['빼기', at(0.55, 0.2), now.out, COLORS.text], ['합치기', at(0.32, 0.5), now.mid, COLORS.text], ['C', at(0.8, 0.5), now.c, BODY[3]!], ['A', at(0.14, 0.82), now.a, BODY[0]!], ['B', at(0.5, 0.82), now.b, BODY[1]!]]
      : [['합치기', at(0.45, 0.2), now.out, COLORS.text], ['A', at(0.2, 0.5), now.a, BODY[0]!], ['빼기', at(0.68, 0.5), now.mid, COLORS.text], ['B', at(0.5, 0.82), now.b, BODY[1]!], ['C', at(0.86, 0.82), now.c, BODY[3]!]]
    const link = (i: number, j: number) => draw.line(...nodes[i]![1], ...nodes[j]![1], COLORS.axis, 2)
    if (first) for (const [i, j] of [[0, 1], [0, 2], [1, 3], [1, 4]] as const) link(i, j)
    else for (const [i, j] of [[0, 1], [0, 2], [2, 3], [2, 4]] as const) link(i, j)
    for (const [text, [x, y], on, c] of nodes) {
      const R = text.length > 1 ? 23 : 15
      draw.circle(x, y, draw.compact ? R * 0.72 : R, on ? [0.16, 0.42, 0.28] : [0.13, 0.15, 0.2])
      draw.ring(x, y, draw.compact ? R * 0.72 : R, on ? COLORS.green : COLORS.axis, 1.5)
      draw.label(x, y, text, c)
    }
  }
  const yes = (v: boolean) => (v ? '안' : '밖')
  return `이 점은 A ${yes(now.a)} · B ${yes(now.b)}${three ? ` · C ${yes(now.c)}` : ''} → ${now.out ? '속이다' : '비었다'}`
}

function drawPieces(draw: Draw, top: number): string {
  const b = board({ x: 10 * draw.dpr, y: top, w: draw.w - 20 * draw.dpr, h: draw.h - top - 10 * draw.dpr })
  const touch = values.scene === 5
  let [A, B]: [P[], P[]] = [blob(-0.22, 0, 0.42, 30, 0.16, 0.3), block(move[0], move[1], 0.4, 0.27)]
  if (touch) {
    // 왼쪽 상자의 오른쪽 변과 오른쪽 상자의 왼쪽 변이 거의 같은 자리에 있다
    const gap = values.shift / 1000
    A = [[-0.7, -0.4], [0, -0.4], [0, 0.35], [-0.7, 0.35]]
    B = [[gap, -0.3], [gap + 0.6, -0.3], [gap + 0.6, 0.45], [gap, 0.45]]
  } else if (draw.pointer.down && held) {
    move[0] = Math.max(-0.55, Math.min(0.6, move[0] + (draw.pointer.x - px) / b.k))
    move[1] = Math.max(-0.33, Math.min(0.33, move[1] - (draw.pointer.y - py) / b.k))
  }
  const op = OPS[values.op]!
  const list = pieces(A, B)
  const kept = list.filter((p) => keep(p, op) !== 'no')
  const stage = touch ? 2 : values.stage
  // 남긴 조각의 끝마다 들어오는 것과 나가는 것의 수가 같아야 닫힌 도형이다
  const ends = new Map<string, number>()
  const spot = new Map<string, P>()
  for (const p of kept)
    for (const [q, s] of [[p.a, 1], [p.b, -1]] as const) {
      const key = q.map((v) => Math.round(v * 1e6)).join()
      ends.set(key, (ends.get(key) ?? 0) + s * (keep(p, op) === 'flip' ? -1 : 1))
      spot.set(key, q)
    }
  const open = [...ends].filter(([, v]) => v !== 0).map(([k]) => spot.get(k)!)
  // 속 칠하기
  if (stage === 2) {
    const [nx, ny] = [130, 80]
    const s = b.box.w / nx
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const q: P = [-1 + ((i + 0.5) / nx) * 2, 0.62 - ((j + 0.5) / ny) * 1.24]
        const [a, c] = [winding(A, q) !== 0, winding(B, q) !== 0]
        if (op === 'union' ? a || c : op === 'minus' ? a && !c : a && c) rect(draw, { x: b.box.x + i * s, y: b.box.y + (j * b.box.h) / ny, w: s + 0.5, h: b.box.h / ny + 0.5 }, [0.13, 0.19, 0.31])
      }
  }
  const show = (p: (typeof list)[number], X: (x: number) => number, Y: (y: number) => number, w: number) => {
    const how = keep(p, op)
    const own = BODY[p.from]!
    const color: Color = stage === 0 ? own : stage === 1 ? (p.inside ? COLORS.red : COLORS.blue) : how === 'no' ? fade(COLORS.dim, 0.28) : own
    draw.line(X(p.a[0]), Y(p.a[1]), X(p.b[0]), Y(p.b[1]), color, stage === 2 && how === 'no' ? 1.2 : w)
    const l = Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1])
    if (stage === 2 && how !== 'no' && l > 0.12 && !touch) {
      const s = how === 'flip' ? -1 : 1
      const [mx, my] = [(p.a[0] + p.b[0]) / 2, (p.a[1] + p.b[1]) / 2]
      const [ux, uy] = [((p.b[0] - p.a[0]) / l) * s, ((p.b[1] - p.a[1]) / l) * s]
      draw.arrow(X(mx - ux * 0.035), Y(my - uy * 0.035), X(mx + ux * 0.035), Y(my + uy * 0.035), own, 4)
    }
  }
  for (const p of list) show(p, b.X, b.Y, 4)
  if (!touch) for (const p of list) draw.circle(b.X(p.a[0]), b.Y(p.a[1]), stage === 0 ? 4 : 2.5, COLORS.text)
  if (touch) {
    // 틈을 100배로 키워 보는 돋보기
    const R = Math.min(b.box.w, b.box.h) * 0.24
    const [cx, cy] = [b.box.x + b.box.w * 0.84, b.box.y + b.box.h * 0.72]
    const lens: Box = { x: cx - R, y: cy - R, w: 2 * R, h: 2 * R }
    rect(draw, lens, [0.03, 0.035, 0.05])
    const zoom = R / 0.006
    const cutX = (x: number) => Math.max(lens.x, Math.min(lens.x + lens.w, cx + (x - values.shift / 2000) * zoom))
    for (const p of kept) if (Math.abs(p.a[0] - p.b[0]) < 1e-9 && Math.abs(p.a[0]) < 0.006) draw.line(cutX(p.a[0]), lens.y + (p.from ? 0.04 : 0) * R, cutX(p.a[0]), lens.y + lens.h - (p.from ? 0 : 0.04) * R, BODY[p.from]!, 4)
    frameBox(draw, lens, COLORS.dim, 1.5)
    draw.label(cx, lens.y - 11 * draw.dpr, '맞닿은 자리', COLORS.dim)
    draw.line(b.X(0), b.Y(0), lens.x, cy, fade(COLORS.dim, 0.5), 1)
    for (const q of open) draw.ring(b.X(q[0]), b.Y(q[1]), 9, COLORS.red, 3)
    const gap = values.shift === 0 ? '딱 붙었다' : values.shift > 0 ? `틈 0.00${values.shift}` : `겹침 0.00${-values.shift}`
    return `${gap} · 남은 조각 ${kept.length}개 · ${open.length ? `이어지지 않는 끝 ${open.length}곳` : '빈틈없이 이어졌다'}`
  }
  if (stage === 0) return `조각 ${list.length}개 · 주황 상자를 끌 수 있다`
  if (stage === 1) return `파랑 상대의 밖 ${list.filter((p) => !p.inside).length} · 빨강 상대의 속 ${list.filter((p) => p.inside).length}`
  return `${NAMES[values.op]} · 남긴 조각 ${kept.length}${op === 'minus' ? ` (뒤집은 것 ${kept.filter((p) => keep(p, op) === 'flip').length})` : ''}`
}

function drawWinding(draw: Draw, top: number): string {
  const b = board({ x: 10 * draw.dpr, y: top, w: draw.w - 20 * draw.dpr, h: draw.h - top - 10 * draw.dpr })
  const star: P[] = Array.from({ length: 5 }, (_, i) => {
    const a = Math.PI / 2 + (i * 4 * Math.PI) / 5
    return [-0.42 + 0.52 * Math.cos(a), -0.04 + 0.52 * Math.sin(a)]
  })
  const loop = blob(0.5, 0, 0.36, 26, 0.22, 0.2)
  if (draw.pointer.down) {
    const q = b.back(draw.pointer.x, draw.pointer.y)
    if (Math.abs(q[0]) < 1 && Math.abs(q[1]) < 0.62) pin = q
  }
  const TONE: Color[] = [[0.06, 0.07, 0.1], [0.16, 0.28, 0.5], [0.5, 0.36, 0.14]]
  const [nx, ny] = [130, 80]
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const q: P = [-1 + ((i + 0.5) / nx) * 2, 0.62 - ((j + 0.5) / ny) * 1.24]
      const w = Math.abs(winding(star, q)) + Math.abs(winding(loop, q))
      if (w) rect(draw, { x: b.box.x + (i * b.box.w) / nx, y: b.box.y + (j * b.box.h) / ny, w: b.box.w / nx + 0.5, h: b.box.h / ny + 0.5 }, TONE[Math.min(2, w)]!)
    }
  for (const l of [star, loop]) draw.polyline(l.flatMap(([x, y]) => [b.X(x), b.Y(y)]), COLORS.text, 2, true)
  // 점에서 길을 따라 도는 바늘
  const path = pin[0] < 0.08 ? star : loop
  const t = ((clock * 0.12) % 1) * path.length
  const at = (s: number): P => {
    const [p, q] = [path[Math.floor(s) % path.length]!, path[(Math.floor(s) + 1) % path.length]!]
    return [p[0] + (q[0] - p[0]) * (s % 1), p[1] + (q[1] - p[1]) * (s % 1)]
  }
  let swept = 0
  let from = Math.atan2(path[0]![1] - pin[1], path[0]![0] - pin[0])
  const spiral: number[] = []
  const N = Math.max(2, Math.round(t * 14))
  for (let i = 0; i <= N; i++) {
    const p = at(Math.min(t, path.length - 1e-6) * (i / N))
    const a = Math.atan2(p[1] - pin[1], p[0] - pin[0])
    let turn = a - from
    if (turn > Math.PI) turn -= 2 * Math.PI
    if (turn < -Math.PI) turn += 2 * Math.PI
    swept += turn
    from = a
    const r = 0.05 + 0.012 * Math.abs(swept)
    spiral.push(b.X(pin[0] + r * Math.cos(a)), b.Y(pin[1] + r * Math.sin(a)))
  }
  draw.polyline(spiral, COLORS.yellow, 3)
  const tip = at(t)
  draw.arrow(b.X(pin[0]), b.Y(pin[1]), b.X(tip[0]), b.Y(tip[1]), COLORS.yellow, 2.5)
  draw.circle(b.X(pin[0]), b.Y(pin[1]), 6, COLORS.red)
  frameBox(draw, b.box, COLORS.grid)
  return `이 점에서 감은 수 ${Math.abs(winding(path, pin))} · 지금까지 ${(swept / 2 / Math.PI).toFixed(2)}바퀴 · 누르면 점이 옮겨진다`
}

function drawSign(draw: Draw, top: number): string {
  // 한 직선 위의 두 점 (12, 12), (24, 24) 를 두고, (0.5, 0.5) 둘레의 점을 실수의 가장 작은 눈금으로 옮겨 가며 묻는다
  const N = 64
  const b = fit({ x: 10 * draw.dpr, y: top, w: draw.w - 20 * draw.dpr, h: draw.h - top - 26 * draw.dpr }, 1)
  const s = b.w / N
  const u = 2 ** -53
  let wrong = 0
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const truth = Math.sign(j - i)
      const got = values.exact ? truth : Math.sign(side([0.5 + i * u, 0.5 + j * u], [12, 12], [24, 24]))
      if (got !== truth) wrong++
      rect(draw, { x: b.x + i * s, y: b.y + (N - 1 - j) * s, w: s * 0.96, h: s * 0.96 }, got > 0 ? [0.3, 0.52, 0.92] : got < 0 ? [0.92, 0.4, 0.34] : [0.98, 0.82, 0.4])
    }
  draw.line(b.x, b.y + b.h, b.x + b.w, b.y, [1, 1, 1, 0.9], 1.5)
  draw.label(b.x + b.w / 2, b.y + b.h + 13 * draw.dpr, '한 칸 = 0.5 근처에서 실수의 가장 작은 눈금', COLORS.dim)
  return `파랑 왼쪽 · 빨강 오른쪽 · 노랑 한 줄 · 틀린 답 ${wrong.toLocaleString()} / ${(N * N).toLocaleString()}`
}

export function frame(time: number): void {
  if (!d) return
  const dt = Math.max(0, Math.min(time - last, 0.05))
  last = time
  clock += dt
  if (!d.pointer.down) yaw += dt * values.turn
  d.begin()
  const top = under(d, 2)
  const scene = values.scene
  let second = ''
  if (scene === 0 || scene === 6) {
    drawSolid(d, top)
    const four = bad.filter((e) => e.uses > 2).length
    second = values.check
      ? scene === 6 ? `네 면이 함께 쓰는 변 ${four}개` : `짝이 맞지 않는 변 ${bad.length.toLocaleString()}개`
      : `면 ${given.toLocaleString()} → ${solid.length.toLocaleString()} · ${cost.toFixed(0)}ms · 끌면 돌아간다`
  } else if (scene === 1) second = drawAsk(d, top)
  else if (scene === 3) second = drawWinding(d, top)
  else if (scene === 4) second = drawSign(d, top)
  else second = drawPieces(d, top)
  const title = [
    ['(상자와 공이 겹친 곳) + 막대 셋', '(상자와 공이 겹친 곳) − 막대 셋', '상자와 공이 겹친 곳'][values.op]!,
    values.op === 0 ? 'A ∪ B' : values.order === 0 ? '(A ∪ B) − C' : 'A ∪ (B − C)',
    ['서로 만나는 자리마다 자른다', '조각마다 안팎을 가린다', '골라서 남긴다'][values.stage]!,
    '감은 수',
    values.exact ? '정확한 부호' : '실수로 구한 부호',
    '거의 같은 자리의 두 변',
    '모서리로만 닿은 두 상자',
  ][scene]!
  info(d, 0, title)
  info(d, 1, second)
  px = d.pointer.x
  py = d.pointer.y
  held = d.pointer.down
  d.end()
}

export function dispose(): void {
  d?.dispose()
  d = null
}
