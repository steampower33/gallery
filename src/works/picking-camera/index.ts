// 피킹과 카메라 조작: 눌러서 고르고, 끌어서 돌리고 옮기고, 다가가고, 화면에 맞춘다.
//   camera.ts  카메라, 눈길, 고르기, 턴테이블과 아크볼, 옮기기와 다가가기 (글 끝에 실린다)
//   stage.ts   입체 장면: 보이는 그림과 번호 그림, 픽셀 읽어 오기
//   index.ts   장면과 그림
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import { chart, escapeHtml, fade, fit, frameBox, info, rect, split, under, type Box } from '../_shared/figure'
import { add, dot, drag, eye, fitDistance, hit, join, matrix, mul, onBall, pan, pick, project, ray, right, sub, turntable, undo, zoomAt, type Camera, type Quat, type Thing, type V3 } from './camera'
import code from './camera.ts?raw'
import { createStage, type Shot, type Stage } from './stage'
import notesHtml from './notes.md'

export const notes = notesHtml.replace('{{code}}', () => escapeHtml(code.trim()))

const values = { scene: 0, view: 0, reach: 0, way: 0, sheet: 0, aim: 1, grip: 1, fov: 40, hold: 1 }

export const params: readonly ParamDef[] = [
  { key: 'scene', label: '장면 (0 고르기 · 1 눈길 · 2 번호 그림 · 3 돌리기 · 4 공 위의 점 · 5 다가가기 · 6 옮기기 · 7 맞추기)', min: 0, max: 7, step: 1, value: values.scene },
  { key: 'view', label: '번호 그림 (0 보이는 그림 · 1 번호로 칠한 그림)', min: 0, max: 1, step: 1, value: values.view },
  { key: 'reach', label: '번호 그림: 손가락 둘레 몇 픽셀까지 읽나', min: 0, max: 14, step: 1, value: values.reach },
  { key: 'way', label: '돌리기 (0 턴테이블 · 1 아크볼)', min: 0, max: 1, step: 1, value: values.way },
  { key: 'sheet', label: '공 밖의 점 (0 가장자리에 붙인다 · 1 쌍곡면으로 잇는다)', min: 0, max: 1, step: 1, value: values.sheet },
  { key: 'aim', label: '다가가기 (0 화면 가운데로 · 1 짚은 곳으로)', min: 0, max: 1, step: 1, value: values.aim },
  { key: 'grip', label: '옮기기 (0 보는 곳의 깊이로 · 1 잡은 물체의 깊이로)', min: 0, max: 1, step: 1, value: values.grip },
  { key: 'fov', label: '맞추기: 세로 시야각 (도)', min: 15, max: 100, step: 5, value: values.fov },
  { key: 'hold', label: '맞추기 (0 거리는 그대로 · 1 화면에 맞는 거리로)', min: 0, max: 1, step: 1, value: values.hold },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 눌러서 고른다
  ray: { scene: 1 }, // 눈길
  ids: { scene: 2, view: 1 }, // 번호 그림
  near: { scene: 2 }, // 가는 것 고르기
  turn: { scene: 3 }, // 턴테이블
  ball: { scene: 3, way: 1 }, // 아크볼
  map: { scene: 4 }, // 공 위의 점
  zoom: { scene: 5 }, // 다가가기
  pan: { scene: 6 }, // 옮기기
  fit: { scene: 7 }, // 맞추기
  free: {},
}

let fresh = true
export function setParam(key: string, value: number): void {
  if (!(key in values)) return
  const k = key as keyof typeof values
  if ((k === 'scene' || k === 'way') && values[k] !== value) fresh = true
  values[k] = value
}

// ── 장면의 물체들 ────────────────────────────────────────
const THINGS: readonly (Thing & { name: string; color: V3 })[] = [
  { kind: 'box', at: [0, -0.55, 0], half: [2.2, 0.05, 1.6], name: '바닥판', color: [0.5, 0.53, 0.6] },
  { kind: 'ball', at: [-1.0, 0.0, 0.3], r: 0.5, name: '노란 공', color: [0.98, 0.78, 0.3] },
  { kind: 'box', at: [0.2, -0.1, -0.4], half: [0.4, 0.4, 0.4], name: '붉은 상자', color: [0.92, 0.42, 0.35] },
  { kind: 'box', at: [1.3, 0.25, 0.5], half: [0.22, 0.75, 0.22], name: '파란 기둥', color: [0.38, 0.6, 0.95] },
  { kind: 'ball', at: [0.5, -0.25, 0.9], r: 0.25, name: '초록 공', color: [0.45, 0.82, 0.5] },
  { kind: 'box', at: [-0.4, -0.3, -1.0], half: [0.6, 0.2, 0.3], name: '보라 상자', color: [0.7, 0.52, 0.95] },
  { kind: 'box', at: [-1.7, 0.1, -0.9], half: [0.012, 0.6, 0.012], name: '가는 막대', color: [0.95, 0.95, 0.98] },
  { kind: 'box', at: [1.9, 0.1, -1.0], half: [0.012, 0.6, 0.012], name: '가는 막대', color: [0.95, 0.95, 0.98] },
  { kind: 'box', at: [0.3, 0.8, -0.9], half: [0.8, 0.012, 0.012], name: '가는 막대', color: [0.95, 0.95, 0.98] },
]
const CENTER: V3 = [0, 0.05, 0]
const RADIUS = 2.85 // 모든 물체를 감싸는 공
/** 꼭짓점마다 자리 셋, 법선 셋, 색 셋, 번호 하나. 번호는 1부터 (0은 빈 곳). */
function meshOf(): Float32Array {
  const out: number[] = []
  THINGS.forEach((t, index) => {
    const put = (p: V3, n: V3) => out.push(...add(t.at, p), ...n, ...t.color, index + 1)
    if (t.kind === 'box') {
      for (let axis = 0; axis < 3; axis++)
        for (const s of [-1, 1]) {
          const n: V3 = [0, 0, 0]
          n[axis] = s
          const [a, b] = [(axis + 1) % 3, (axis + 2) % 3]
          const corner = (u: number, v: number): V3 => {
            const p: V3 = [0, 0, 0]
            p[axis] = s * t.half[axis]!
            p[a] = u * t.half[a]!
            p[b] = v * t.half[b]!
            return p
          }
          for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) put(corner(u!, v!), n)
        }
      return
    }
    const [rows, cols] = [14, 24]
    const on = (i: number, j: number): V3 => {
      const [a, b] = [(i / rows) * Math.PI, (j / cols) * 2 * Math.PI]
      return [Math.sin(a) * Math.cos(b), Math.cos(a), Math.sin(a) * Math.sin(b)]
    }
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) for (const [di, dj] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) put(mul(on(i + di!, j + dj!), t.r), on(i + di!, j + dj!))
  })
  return new Float32Array(out)
}

let canvasRef: HTMLCanvasElement
let deviceRef: GPUDevice
let gpuRef: GpuContext
let flat: Draw | null = null
let stage: Stage | null = null
let last = 0
let clock = 0
const TAN = Math.tan((20 * Math.PI) / 180)
let cam: Camera = { target: CENTER, rot: turntable(0.55, 0.38), dist: 8, tan: TAN }
let [yaw, pitch] = [0.55, 0.38]
let picked = 0 // 고른 물체의 번호 (0은 없음)
let spot: V3 = [-1.0, 0.1, 0.8] // 짚은 점 (다가가기, 옮기기)
let held: { rot: Quat; from: V3 } | null = null // 아크볼: 누른 순간의 자세와 공 위의 점
let grab: { depth: number; at: V3 | null } | null = null // 옮기기: 누른 순간에 잡은 점
let base: Camera | null = null // 다가가기: 다가가기 전의 카메라
let idle = 0

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  canvasRef = canvas
  deviceRef = device
  gpuRef = gpu
  last = clock = 0
  fresh = true
}

type Lines = [string, string]
const deg = (a: number) => Math.round((a * 180) / Math.PI)

// ── 입체 장면 (0, 2, 3, 5, 6, 7) ─────────────────────────
function drawSolid(s: Stage): Lines {
  const aspect = s.w / s.h
  const p = s.pointer
  const [nx, ny] = [(p.x / s.w) * 2 - 1, 1 - (p.y / s.h) * 2]
  const inside = Math.abs(nx) <= 1 && Math.abs(ny) <= 1
  if (fresh) {
    ;[yaw, pitch, picked, held, grab, base, idle] = [0.55, 0.38, 0, null, null, null, 0]
    cam = { target: CENTER, rot: turntable(yaw, pitch), dist: fitDistance(RADIUS, TAN, aspect) * (aspect < 1 ? 0.97 : 0.88), tan: TAN }
    spot = [-1.0, 0.1, 0.8]
    if (values.scene === 6) cam = { ...cam, dist: cam.dist * 0.6 } // 옮기기는 가까이서 봐야 깊이의 차이가 드러난다
    fresh = false
  }
  const orbit = () => {
    if (!p.down) return
    yaw -= p.dx * 0.006
    pitch = Math.max(-1.56, Math.min(1.56, pitch + p.dy * 0.006))
    cam = { ...cam, rot: turntable(yaw, pitch) }
  }
  const pen = s.pen
  const k = s.dpr
  if (pen.canvas.width !== s.w || pen.canvas.height !== s.h) [pen.canvas.width, pen.canvas.height] = [s.w, s.h]
  pen.clearRect(0, 0, s.w, s.h)
  pen.lineWidth = 2 * k
  /** 화면 위의 자리 (캔버스 픽셀). */
  const onScreen = (c: Camera, at: V3): [number, number] => {
    const q = project(c, aspect, at)
    return [((q[0] + 1) / 2) * s.w, ((1 - q[1]) / 2) * s.h]
  }
  const ring = (x: number, y: number, r: number, color: string) => {
    pen.strokeStyle = color
    pen.beginPath()
    pen.arc(x, y, r * k, 0, 2 * Math.PI)
    pen.stroke()
  }
  const plus = (x: number, y: number, color: string) => {
    pen.strokeStyle = color
    pen.beginPath()
    pen.moveTo(x - 12 * k, y)
    pen.lineTo(x + 12 * k, y)
    pen.moveTo(x, y - 12 * k)
    pen.lineTo(x, y + 12 * k)
    pen.stroke()
  }
  const shot = (more: Partial<Shot> = {}): Shot => ({ camera: matrix(cam, aspect, 0.3, 60), eye: eye(cam), picked, hover: 0, numbers: false, ...more })
  const look = inside ? pick(ray(cam, aspect, nx, ny), THINGS) : { index: -1, t: Infinity }
  let lines: Lines = ['', '']

  if (values.scene === 0) {
    orbit()
    if (p.tapped) picked = look.index + 1
    s.draw(shot({ hover: p.down ? 0 : look.index + 1 }))
    const name = picked ? THINGS[picked - 1]!.name : ''
    lines = [picked ? `고른 것: ${name}` : '물체를 눌러 고른다 · 끌면 돈다', look.index >= 0 ? `손가락 아래: ${THINGS[look.index]!.name} · 눈에서 ${look.t.toFixed(2)} 떨어진 곳에서 눈길이 닿았다` : '손가락 아래에 아무것도 없다']
  } else if (values.scene === 2) {
    const reach = Math.round(values.reach * k)
    if (inside) s.ask(shot(), p.x, p.y, reach)
    const got = inside ? s.found : null
    s.draw(shot({ hover: got?.id ?? 0, numbers: !!values.view, picked: 0 }))
    if (inside) {
      pen.strokeStyle = '#ffd166'
      pen.strokeRect(Math.floor(p.x) - reach - 1, Math.floor(p.y) - reach - 1, 2 * reach + 3, 2 * reach + 3)
    }
    const byRay = look.index >= 0 ? THINGS[look.index]!.name : '없음'
    lines = [values.view ? '번호 그림: 같은 장면을 색 대신 물체의 번호로 칠했다' : '보이는 그림 · 뒤에서는 번호 그림을 따로 그리고 있다', got ? `네모 안의 ${got.pixels}픽셀을 읽었다 · ${got.id ? `${got.id}번 ${THINGS[got.id - 1]!.name}${got.far > 0.5 ? ` (손가락에서 ${(got.far / k).toFixed(0)}픽셀 옆)` : ''}` : '0번: 빈 곳'} · 답은 ${got.frames}프레임 뒤에 왔다 · 눈길로는 ${byRay}` : '그림 위로 손가락을 옮겨 보자']
  } else if (values.scene === 3) {
    if (!values.way) {
      orbit()
      s.draw(shot())
      lines = [`턴테이블 · 가로 ${deg(yaw)}도 · 세로 ${deg(pitch)}도`, Math.abs(pitch) > 1.55 ? '꼭대기에서 막혔다 · 넘어가면 위아래가 뒤집힌다' : '가로로 끌면 세로축 둘레로 돌고, 세로로 끌면 고개를 든다 · 바닥은 늘 수평이다']
    } else {
      const R = 0.42 * Math.min(s.w, s.h)
      const at = (): V3 => onBall((p.x - s.w / 2) / R, (s.h / 2 - p.y) / R, !!values.sheet)
      if (p.pressed) held = { rot: cam.rot, from: at() }
      if (!p.down) held = null
      // 누른 순간의 자세에서 다시 셈한다. 끄는 길이 아니라 처음 점과 지금 점만 본다
      if (held) cam = { ...cam, rot: join(held.rot, undo(drag(held.from, at()))) }
      s.draw(shot())
      ring(s.w / 2, s.h / 2, R / k, 'rgba(230,232,240,0.45)')
      if (held) {
        const [a, b] = [held.from, at()]
        for (const q of [a, b]) ring(s.w / 2 + q[0] * R, s.h / 2 - q[1] * R, 5, '#ffd166')
        pen.beginPath()
        pen.moveTo(s.w / 2 + a[0] * R, s.h / 2 - a[1] * R)
        pen.lineTo(s.w / 2 + b[0] * R, s.h / 2 - b[1] * R)
        pen.stroke()
      }
      const roll = deg(Math.asin(Math.max(-1, Math.min(1, right(cam)[1]))))
      const angle = held ? deg(Math.acos(Math.max(-1, Math.min(1, dot(held.from, at()))))) : 0
      lines = [`아크볼 · 화면 앞에 놓인 공을 손가락으로 굴린다${held ? ` · 공 위에서 ${angle}도 끌어 ${2 * angle}도 돌았다` : ''}`, `바닥이 ${Math.abs(roll)}도 기울었다 · 원 안에서는 어느 쪽으로든 굴리고, 원 밖에서 끌면 화면이 제자리에서 돈다`]
    }
  } else if (values.scene === 5) {
    if (p.tapped && look.index >= 0) {
      const r = ray(cam, aspect, nx, ny)
      spot = add(r.from, mul(r.dir, look.t))
      base = null
    }
    base ??= { ...cam, target: CENTER, dist: fitDistance(RADIUS, TAN, aspect) * (aspect < 1 ? 0.97 : 0.88) }
    const z = Math.exp(-0.95 * (0.5 - 0.5 * Math.cos(clock * 0.9))) // 1에서 0.39까지 오간다
    cam = values.aim ? zoomAt(base, spot, z) : { ...base, dist: base.dist * z }
    s.draw(shot({ picked: 0 }))
    const [home, now] = [onScreen(base, spot), onScreen(cam, spot)]
    plus(home[0], home[1], 'rgba(230,232,240,0.8)')
    ring(now[0], now[1], 9, '#ffd166')
    const off = Math.hypot(now[0] - home[0], now[1] - home[1]) / k
    lines = [values.aim ? '짚은 곳으로 다가간다 · 눈을 그 점 쪽으로 당긴다' : '화면 가운데로 다가간다 · 보는 곳은 그대로 두고 거리만 줄인다', `노란 고리가 짚은 점, 십자가 처음 자리 · 지금 ${off.toFixed(0)}픽셀 벗어났다 · 다른 물체를 눌러 보자`]
  } else if (values.scene === 6) {
    if (p.pressed) {
      const r = ray(cam, aspect, nx, ny)
      const at = look.index >= 0 ? add(r.from, mul(r.dir, look.t)) : null
      grab = { depth: at ? project(cam, aspect, at)[2] : cam.dist, at }
    }
    if (p.down && grab) {
      cam = pan(cam, p.dx, p.dy, s.h, values.grip ? grab.depth : cam.dist)
      idle = 0
    } else if ((idle += 1 / 60) > 2.5) cam = { ...cam, target: add(cam.target, mul(sub(CENTER, cam.target), 0.06)) } // 놓아두면 제자리로
    s.draw(shot({ picked: 0 }))
    let gap = 0
    if (p.down && grab?.at) {
      const now = onScreen(cam, grab.at)
      ring(now[0], now[1], 9, '#ffd166')
      plus(p.x, p.y, 'rgba(230,232,240,0.8)')
      gap = Math.hypot(now[0] - p.x, now[1] - p.y) / k
    }
    lines = [values.grip ? '잡은 물체의 깊이에 맞춰 옮긴다' : '보는 곳의 깊이에 맞춰 옮긴다', p.down && grab?.at ? `노란 고리가 잡은 점, 십자가 손가락 · ${gap.toFixed(0)}픽셀 떨어졌다` : '물체를 누른 채 끌어 보자 · 가까운 물체와 먼 물체를 번갈아 잡아 보자']
  } else {
    orbit()
    const tan = Math.tan((values.fov * Math.PI) / 360)
    const dist = values.hold ? fitDistance(RADIUS, tan, aspect) : fitDistance(RADIUS, TAN, aspect)
    cam = { ...cam, tan, dist, target: CENTER }
    s.draw(shot({ picked: 0 }))
    // 모든 물체를 감싸는 공의 테두리
    const edge = (RADIUS / Math.sqrt(Math.max(1e-6, dist * dist - RADIUS * RADIUS)) / tan) * (s.h / 2)
    ring(s.w / 2, s.h / 2, edge / k, 'rgba(255,209,102,0.7)')
    const full = (2 * edge) / Math.min(s.w, s.h)
    lines = [`시야각 ${values.fov}도 · 거리 ${dist.toFixed(1)}${values.hold ? ' (시야각에 맞춘 거리)' : ' (그대로 둔 거리)'}`, `노란 원이 모든 물체를 감싸는 공이다 · 화면의 ${Math.round(full * 100)}%를 채운다${values.hold ? ' · 크기는 그대로인데 원근이 달라진다' : ''}`]
  }
  return lines
}

// ── 평면 그림들이 함께 쓰는 것 ───────────────────────────
const NIGHT: Color = [0.075, 0.085, 0.12]
const SPAN = 1.5
const area = (d: Draw): Box => {
  const top = under(d, 2)
  return { x: 12 * d.dpr, y: top, w: d.w - 24 * d.dpr, h: d.h - top - 8 * d.dpr }
}
const to = (b: Box, p: readonly number[]): [number, number] => [b.x + ((p[0]! + SPAN) / (2 * SPAN)) * b.w, b.y + ((1 - p[1]!) / 2) * b.h]
const cover = (d: Draw, b: Box) => {
  rect(d, { x: 0, y: 0, w: d.w, h: b.y - 1 }, COLORS.bg)
  rect(d, { x: 0, y: b.y + b.h + 1, w: d.w, h: d.h }, COLORS.bg)
  rect(d, { x: 0, y: 0, w: b.x - 1, h: d.h }, COLORS.bg)
  rect(d, { x: b.x + b.w + 1, y: 0, w: d.w, h: d.h }, COLORS.bg)
  frameBox(d, b, COLORS.axis, 1)
}

// ── 1: 눈길 ──────────────────────────────────────────────
const SIDE: readonly (Thing & { name: string; color: Color })[] = [
  { kind: 'ball', at: [0.0, 0.28, 0], r: 0.3, name: '노란 공', color: COLORS.yellow },
  { kind: 'ball', at: [0.8, 0.12, 0], r: 0.3, name: '초록 공', color: COLORS.green },
  { kind: 'box', at: [0.35, -0.5, 0], half: [0.25, 0.2, 1], name: '붉은 상자', color: COLORS.red },
  { kind: 'box', at: [1.15, -0.3, 0], half: [0.16, 0.45, 1], name: '파란 기둥', color: COLORS.blue },
]
function drawRay(d: Draw): Lines {
  const b = fit(area(d), SPAN)
  rect(d, b, NIGHT)
  const from: V3 = [-1.3, 0, 0]
  const [sx, half, N] = [-0.78, 0.46, 13] // 화면이 놓인 자리, 화면의 반 높이, 픽셀 수
  const py = 1 - ((d.pointer.y - b.y) / b.h) * 2
  const on = d.pointer.x >= b.x && d.pointer.x <= b.x + b.w && Math.abs(py) <= 1
  const want = on ? (py * (sx - from[0])) / (((d.pointer.x - b.x) / b.w) * 2 * SPAN - SPAN - from[0] || 1e-6) : 0.32 * Math.sin(clock * 0.7)
  const row = Math.max(0, Math.min(N - 1, Math.floor(((Math.max(-half, Math.min(half, on && d.pointer.x < to(b, [sx, 0])[0] + 20 * d.dpr ? py : want)) + half) / (2 * half)) * N)))
  const y = -half + ((row + 0.5) / N) * 2 * half
  const dir: V3 = [sx - from[0], y, 0]
  const len = Math.hypot(...dir)
  const r = { from, dir: mul(dir, 1 / len) }
  const hits = SIDE.map((t, i) => ({ i, t: hit(r, t) })).filter((h) => Number.isFinite(h.t)).sort((p, q) => p.t - q.t)
  for (const [i, t] of SIDE.entries()) {
    const c = fade(t.color, hits[0]?.i === i ? 0.95 : 0.4)
    if (t.kind === 'ball') d.circle(...to(b, t.at), (t.r * b.h) / 2 / d.dpr, c)
    else rect(d, { x: to(b, [t.at[0] - t.half[0], 0])[0], y: to(b, [0, t.at[1] + t.half[1]])[1], w: (t.half[0] / SPAN) * b.w, h: t.half[1] * b.h }, c)
  }
  // 화면: 픽셀마다 한 칸
  for (let i = 0; i < N; i++) {
    const [y0, y1] = [-half + (i / N) * 2 * half, -half + ((i + 1) / N) * 2 * half]
    const [p, q] = [to(b, [sx, y0]), to(b, [sx, y1])]
    rect(d, { x: p[0] - 4 * d.dpr, y: q[1] + 1, w: 8 * d.dpr, h: p[1] - q[1] - 2 }, i === row ? COLORS.text : COLORS.axis)
  }
  const end = add(from, mul(r.dir, 3.2))
  d.line(...to(b, from), ...to(b, end), fade(COLORS.text, 0.7), 1.5)
  hits.forEach((h, n) => {
    const at = add(from, mul(r.dir, h.t))
    d.circle(...to(b, at), n ? 4 : 6.5, n ? fade(COLORS.text, 0.55) : COLORS.text)
    d.label(to(b, at)[0], to(b, at)[1] - 14 * d.dpr, h.t.toFixed(2), n ? COLORS.dim : COLORS.text, 'c', 0.85)
  })
  d.circle(...to(b, from), 7, COLORS.text)
  d.label(to(b, from)[0], to(b, from)[1] + 18 * d.dpr, '눈', COLORS.text)
  d.label(to(b, [sx, half])[0], to(b, [sx, half])[1] - 12 * d.dpr, '화면', COLORS.dim)
  cover(d, b)
  return ['옆에서 본 모습 · 눈에서 화면의 픽셀 하나를 지나 눈길을 쏜다', hits.length ? `눈길이 물체 ${hits.length}개에 닿는다 · 가장 가까운 ${SIDE[hits[0]!.i]!.name}(거리 ${hits[0]!.t.toFixed(2)})를 고른다 · 위아래로 짚어 보자` : '아무것에도 닿지 않는다 · 위아래로 짚어 보자']
}

// ── 4: 공 위의 점 ────────────────────────────────────────
function drawMap(d: Draw): Lines {
  const a = area(d)
  const [left, rightBox] = split(a, 0.5, 14 * d.dpr)
  const b = fit(left, 1)
  rect(d, b, NIGHT)
  const R = b.w * 0.36
  const [cx, cy] = [b.x + b.w / 2, b.y + b.h / 2]
  const over = d.pointer.x >= b.x && d.pointer.x <= b.x + b.w && d.pointer.y >= b.y && d.pointer.y <= b.y + b.h
  const [x, y] = over ? [(d.pointer.x - cx) / R, (cy - d.pointer.y) / R] : [0.75 * Math.cos(clock * 0.5) * (1 + 0.45 * Math.sin(clock * 0.23)), 0.75 * Math.sin(clock * 0.5) * (1 + 0.45 * Math.sin(clock * 0.23))]
  const start = onBall(-0.35, 0.1, !!values.sheet)
  const p = onBall(x, y, !!values.sheet)
  d.circle(cx, cy, R / d.dpr, [0.13, 0.15, 0.22])
  d.ring(cx, cy, R / d.dpr, COLORS.axis, 1.5)
  if (values.sheet) d.ring(cx, cy, (R * Math.SQRT1_2) / d.dpr, fade(COLORS.purple, 0.5), 1)
  d.line(cx + start[0] * R, cy - start[1] * R, cx + p[0] * R, cy - p[1] * R, fade(COLORS.yellow, 0.6), 2)
  d.circle(cx + start[0] * R, cy - start[1] * R, 5, COLORS.green)
  d.circle(cx + x * R, cy - y * R, 4, fade(COLORS.text, 0.6)) // 손가락이 있는 곳
  d.circle(cx + p[0] * R, cy - p[1] * R, 6, COLORS.yellow) // 공 위에 놓인 점 (위에서 본 자리)
  d.label(cx, b.y + 12 * d.dpr, '앞에서 본 공', COLORS.dim)
  cover(d, b)
  // 옆에서 본 모습: 가운데에서의 거리와 높이
  const c = chart(d, rightBox, [0, 1.6], [0, 1.15], [0.5, 1])
  const shape = (sheet: boolean) => Array.from({ length: 161 }, (_, i) => [i / 100, onBall(i / 100, 0, sheet)[2] * (sheet ? Math.hypot(i / 100, i / 100 <= Math.SQRT1_2 ? Math.sqrt(1 - (i / 100) ** 2) : 0.5 / (i / 100)) : 1)] as const)
  c.curve(shape(!values.sheet), fade(COLORS.dim, 0.45), 1.5)
  c.curve(shape(!!values.sheet), COLORS.text, 3)
  const far = Math.hypot(x, y)
  const tall = far <= (values.sheet ? Math.SQRT1_2 : 1) ? Math.sqrt(Math.max(0, 1 - far * far)) : values.sheet ? 0.5 / far : 0
  d.circle(c.X(Math.min(1.6, far)), c.Y(tall), 6, COLORS.yellow)
  d.label(rightBox.x + 6 * d.dpr, rightBox.y + 11 * d.dpr, '높이', COLORS.dim, 'l')
  d.label(rightBox.x + rightBox.w - 4 * d.dpr, rightBox.y + rightBox.h - 10 * d.dpr, '가운데에서의 거리', COLORS.dim, 'r')
  const angle = (Math.acos(Math.max(-1, Math.min(1, dot(start, p)))) * 180) / Math.PI
  const where = far <= (values.sheet ? Math.SQRT1_2 : 1) ? '공 위' : values.sheet ? '공 밖: 쌍곡면 위' : '공 밖: 가장자리에 붙었다'
  return [`손가락의 자리를 공 위의 점으로 올린다 · ${where} · 높이 ${tall.toFixed(2)}`, `초록 점에서 노란 점까지 공 위에서 ${angle.toFixed(0)}도 · 회전은 그 두 배인 ${(2 * angle).toFixed(0)}도`]
}

export function frame(time: number): void {
  clock += Math.max(0, Math.min(time - last, 0.05))
  last = time
  if ([1, 4].includes(values.scene)) {
    stage?.dispose()
    stage = null
    flat ??= createDraw(canvasRef, deviceRef, gpuRef)
    flat.begin()
    const [a, b] = (values.scene === 1 ? drawRay : drawMap)(flat)
    info(flat, 0, a)
    info(flat, 1, b)
    flat.end()
    return
  }
  flat?.dispose()
  flat = null
  if (!stage) {
    stage = createStage(canvasRef, deviceRef, gpuRef)
    stage.mesh(meshOf())
  }
  const [a, b] = drawSolid(stage)
  stage.info(0, a)
  stage.info(1, b, [0.5, 0.53, 0.62])
}

export function dispose(): void {
  flat?.dispose()
  stage?.dispose()
  flat = null
  stage = null
}
