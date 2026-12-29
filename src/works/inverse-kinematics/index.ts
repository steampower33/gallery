// 역운동학. 손의 자리에서 관절의 각을 거꾸로 푼다.
//   ik.ts     네 가지 풀이 (글 끝에 실린다)
//   index.ts  그림: 관절 사슬과, 언덕을 걷는 로봇
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import { bendsOf, ccd, fabrik, forward, jacobian, twoBone, type P } from './ik'
import code from './ik.ts?raw'
import notesHtml from './notes.md'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{code}}', () => escapeHtml(code.trim()))

const values = {
  scene: 0, // 0 걷는 로봇, 1 팔
  method: 0, // 0 정운동학, 1 두 뼈의 식, 2 CCD, 3 FABRIK, 4 야코비안
  bones: 6,
  turns: 10,
  fresh: 1, // 1 이면 늘 처음 자세에서 풀기 시작한다
  side: 1,
  damp: 0.1,
  limit: 180,
  a: 40,
  b: 50,
  show: 0, // 중간 과정 (1 자취, 2 야코비안의 열, 3 여러 답)
  spot: 0, // 0 움직이는 목표, 1 멀어서 안 닿는 곳, 2 가까운 곳, 3 정해 둔 곳, 4 쭉 편 팔 앞
  plant: 1,
  hip: 1,
  rough: 1,
  speed: 1,
}

export const params: readonly ParamDef[] = [
  { key: 'scene', label: '장면 (0 걷는 로봇 · 1 팔)', min: 0, max: 1, step: 1, value: values.scene },
  { key: 'method', label: '풀이 (0 각을 직접 · 1 두 뼈의 식 · 2 CCD · 3 FABRIK · 4 야코비안)', min: 0, max: 4, step: 1, value: values.method },
  { key: 'bones', label: '뼈의 수', min: 2, max: 20, step: 1, value: values.bones },
  { key: 'turns', label: '되풀이', min: 0, max: 60, step: 1, value: values.turns },
  { key: 'fresh', label: '늘 처음 자세에서 시작', min: 0, max: 1, step: 1, value: values.fresh },
  { key: 'side', label: '팔꿈치가 불거질 쪽 (-1 · 1)', min: -1, max: 1, step: 2, value: values.side },
  { key: 'damp', label: '감쇠', min: 0, max: 1, step: 0.01, value: values.damp },
  { key: 'limit', label: '관절이 꺾일 수 있는 각 (도, CCD)', min: 10, max: 180, step: 5, value: values.limit },
  { key: 'a', label: '어깨 (도)', min: -180, max: 180, step: 5, value: values.a },
  { key: 'b', label: '팔꿈치 (도)', min: -180, max: 180, step: 5, value: values.b },
  { key: 'show', label: '덧그림 (0 없음 · 1 중간 자세 · 2 관절마다 손이 갈 쪽 · 3 여러 답)', min: 0, max: 3, step: 1, value: values.show },
  { key: 'spot', label: '목표 (0 움직임 · 1 먼 곳 · 2 가까운 곳 · 3 멈춤 · 4 팔을 편 쪽)', min: 0, max: 4, step: 1, value: values.spot },
  { key: 'plant', label: '발을 땅에 붙이기', min: 0, max: 1, step: 1, value: values.plant },
  { key: 'hip', label: '몸의 높이 맞추기', min: 0, max: 1, step: 1, value: values.hip },
  { key: 'rough', label: '땅의 울퉁불퉁함', min: 0, max: 1.6, step: 0.1, value: values.rough },
  { key: 'speed', label: '걷는 빠르기', min: 0, max: 2.5, step: 0.1, value: values.speed },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 언덕을 걷는 로봇
  forward: { scene: 1, method: 0, bones: 2 }, // 각에서 손으로
  two: { scene: 1, method: 1, bones: 2 }, // 두 뼈는 식으로
  reach: { scene: 1, method: 1, bones: 2, spot: 1 }, // 닿지 않는 곳
  many: { scene: 1, method: 3, bones: 5, show: 3, spot: 3, turns: 30 }, // 답이 너무 많다
  ccd: { scene: 1, method: 2, turns: 1, show: 1, spot: 3 }, // 끝에서부터 하나씩
  fabrik: { scene: 1, method: 3, turns: 1, show: 1, spot: 3 }, // 당겨 놓기
  jacobian: { scene: 1, method: 4, show: 2, turns: 0, spot: 3 }, // 손이 갈 쪽
  singular: { scene: 1, method: 4, spot: 4, fresh: 0, turns: 1, damp: 0, bones: 3 }, // 쭉 편 팔
  limits: { scene: 1, method: 2, bones: 8, limit: 35, turns: 30 }, // 꺾이는 한도
  feet: { plant: 0, hip: 0 }, // 땅에 발 붙이기
  free: { scene: 1, method: 3, bones: 12, fresh: 0 },
}

export function setParam(key: string, value: number): void {
  if (!(key in values)) return
  if (values[key as keyof typeof values] !== value && ['method', 'bones', 'spot', 'limit', 'scene', 'damp'].includes(key)) held = null
  values[key as keyof typeof values] = value
}

let draw: Draw | null = null
let held: P[] | null = null // 지난 프레임의 팔
let picked: P | null = null // 사용자가 옮긴 목표
let lastSpot = -1
let last = 0
let clock = 0
let jump = 0

const REACH = 2 // 다 편 팔의 길이

// ── 걷는 로봇 ──
interface Leg {
  hip: number
  foot: P
  from: P
  to: P
  t: number // 0 에서 1. 1 이면 땅을 딛고 있다
}
const THIGH = 0.62
const SHIN = 0.68
let body: { x: number; y: number; tilt: number; dir: number }
let legs: Leg[] = []
const height = (x: number) => values.rough * (0.2 * Math.sin(x * 1.3) + 0.13 * Math.sin(x * 2.9 + 1) + 0.05 * Math.sin(x * 7.1))
function reset(): void {
  body = { x: 0, y: height(0) + 0.95, tilt: 0, dir: 1 }
  legs = [-0.52, -0.2, 0.2, 0.52].map((hip) => {
    const x = hip * 1.5
    const at: P = [x, height(x)]
    return { hip, foot: at, from: at, to: at, t: 1 }
  })
}

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  draw = createDraw(canvas, device, gpu)
  held = picked = null
  last = clock = jump = 0
  lastSpot = -1
  reset()
}

/** 뼈 하나: 양 끝이 둥근 막대. */
function bone(d: Draw, a: P, b: P, width: number, color: Color): void {
  d.line(a[0], a[1], b[0], b[1], color, width)
  d.circle(a[0], a[1], width / 2, color)
  d.circle(b[0], b[1], width / 2, color)
}

function walk(d: Draw, dt: number): void {
  const unit = Math.min(d.w / 4.6, d.h / 2.5)
  // 누르고 있으면 그쪽으로, 아니면 앞으로 걷는다.
  const want = d.pointer.down ? Math.max(-1.6, Math.min(1.6, (d.pointer.x - d.w / 2) / unit)) : 0.75
  const v = values.speed * (Math.abs(want) < 0.1 ? 0 : want)
  if (Math.abs(v) > 0.02) body.dir += (Math.sign(v) - body.dir) * Math.min(1, dt * 6)
  body.x += v * dt

  // 다리: 발이 제자리에서 너무 멀어지면 앞으로 한 걸음 옮긴다. 옆 다리가 떠 있으면 기다린다.
  const stretch = 0.3
  legs.forEach((leg, i) => {
    const home = body.x + leg.hip * 1.5
    if (values.plant === 0) {
      // 땅을 모르는 걸음: 정해 둔 동작만 되풀이한다.
      const p = body.x * 4.2 + (i % 2) * Math.PI
      leg.foot = [home + Math.cos(p) * 0.22, Math.max(0, -Math.sin(p)) * 0.2]
      leg.t = 1
      return
    }
    const next = legs[i ^ 1]!
    if (leg.t >= 1 && next.t >= 1 && Math.abs(leg.foot[0] - home) > stretch * (0.7 + 0.3 * Math.min(1, Math.abs(v)))) {
      const x = home + Math.max(-0.34, Math.min(0.34, v * 0.42))
      leg.from = leg.foot
      leg.to = [x, height(x)]
      leg.t = 0
    }
    if (leg.t < 1) {
      leg.t = Math.min(1, leg.t + dt * Math.max(3.4, Math.abs(v) * 5))
      const s = leg.t * leg.t * (3 - 2 * leg.t)
      const lift = Math.sin(Math.PI * leg.t) * 0.2
      leg.foot = [leg.from[0] + (leg.to[0] - leg.from[0]) * s, leg.from[1] + (leg.to[1] - leg.from[1]) * s + lift]
    } else leg.foot = [leg.foot[0], height(leg.foot[0])]
  })

  // 몸: 발들의 평균 높이 위에, 앞뒤 발의 높이 차이만큼 기운다.
  const mean = legs.reduce((s, l) => s + (l.t < 1 ? l.to[1] : l.foot[1]), 0) / 4
  const slope = (legs[2]!.foot[1] + legs[3]!.foot[1] - legs[0]!.foot[1] - legs[1]!.foot[1]) / 2 / 1.1
  const goal = values.plant === 1 && values.hip === 1 ? mean + 0.95 : 0.95
  const k = 1 - Math.exp(-dt * 9)
  body.y += (goal - body.y) * k
  body.tilt += ((values.hip === 1 && values.plant === 1 ? Math.atan(slope) * 0.7 : 0) - body.tilt) * k

  const cx = body.x
  const X = (x: number) => d.w / 2 + (x - cx) * unit
  const Y = (y: number) => d.h * 0.7 - (y - 0.12) * unit
  // 먼 산
  for (const [depth, base, c] of [[0.25, 1.15, [0.09, 0.11, 0.17, 1]], [0.5, 0.62, [0.12, 0.15, 0.22, 1]]] as [number, number, Color][]) {
    const n = 48
    for (let i = 0; i < n; i++) {
      const at = (j: number): P => {
        const px = (j / n) * d.w
        const x = (px - d.w / 2) / unit + cx * depth
        return [px, Y(base + 0.28 * Math.sin(x * 1.1 + depth * 9) + 0.12 * Math.sin(x * 2.7))]
      }
      const [a, b] = [at(i), at(i + 1)]
      d.fill([a[0], a[1], b[0], b[1], b[0], d.h, a[0], d.h], c)
    }
  }
  // 뒤쪽 다리, 몸, 앞쪽 다리의 순서로 그린다.
  const [c, s] = [Math.cos(body.tilt), Math.sin(body.tilt)]
  const local = (x: number, y: number): P => [X(body.x + x * c - y * s), Y(body.y + x * s + y * c)]
  const drawLeg = (i: number) => {
    const leg = legs[i]!
    const front = i % 2 === 1
    const root: P = [body.x + leg.hip * c, body.y + leg.hip * s - 0.06]
    // 무릎은 몸의 바깥쪽으로 솟는다.
    const joints = twoBone(root, THIGH, SHIN, leg.foot, leg.hip < 0 ? -1 : 1).map((p): P => [X(p[0]), Y(p[1])])
    const [upper, lower]: [Color, Color] = front ? [[0.96, 0.6, 0.3, 1], [0.98, 0.76, 0.42, 1]] : [[0.5, 0.33, 0.24, 1], [0.56, 0.42, 0.3, 1]]
    const w = (unit / d.dpr) * 0.1
    bone(d, joints[0]!, joints[1]!, w * 1.25, upper)
    bone(d, joints[1]!, joints[2]!, w, lower)
    d.circle(joints[1]![0], joints[1]![1], w * 0.42, [0.12, 0.12, 0.16, 1])
    d.circle(joints[2]![0], joints[2]![1], w * 0.85, upper)
  }
  drawLeg(0)
  drawLeg(2)
  const u = unit / d.dpr
  const shell = Array.from({ length: 28 }, (_, i) => {
    const a = (i / 28) * Math.PI * 2
    return local(Math.cos(a) * 0.62, Math.sin(a) * (Math.sin(a) > 0 ? 0.4 : 0.16))
  }).flat()
  d.fill(shell, [0.3, 0.62, 0.72, 1])
  d.fill(Array.from({ length: 20 }, (_, i) => {
    const a = (i / 19) * Math.PI
    return local(Math.cos(a) * 0.5, 0.1 + Math.sin(a) * 0.24)
  }).flat(), [0.42, 0.76, 0.82, 1])
  const eye = local(body.dir * 0.44, 0.1)
  d.circle(eye[0], eye[1], u * 0.13, [0.96, 0.97, 1, 1])
  d.circle(eye[0] + body.dir * u * 0.04 * d.dpr, eye[1], u * 0.062, [0.08, 0.09, 0.14, 1])
  const tip = local(-body.dir * 0.12, 0.72)
  const root = local(-body.dir * 0.1, 0.36)
  d.line(root[0], root[1], tip[0], tip[1], [0.3, 0.62, 0.72, 1], 2.5)
  d.circle(tip[0], tip[1], 4.5, [1, 0.45, 0.4, 1])
  drawLeg(1)
  drawLeg(3)
  // 땅
  const n = 110
  let bad = 0
  for (let i = 0; i < n; i++) {
    const [p, q] = [(i / n) * d.w, ((i + 1) / n) * d.w]
    const [a, b] = [Y(height((p - d.w / 2) / unit + cx)), Y(height((q - d.w / 2) / unit + cx))]
    d.fill([p, a, q, b, q, d.h, p, d.h], [0.2, 0.3, 0.22, 0.94])
    d.line(p, a, q, b, [0.45, 0.72, 0.42, 1], 3)
  }
  for (const leg of legs) {
    const gap = leg.foot[1] - height(leg.foot[0])
    if (values.plant === 0 && Math.abs(gap) > 0.05) {
      bad++
      d.ring(X(leg.foot[0]), Y(leg.foot[1]), 11, COLORS.red, 2)
    }
  }
  const line = d.compact ? 15 : 22
  const top = d.compact ? 46 : 60
  d.label(14 * d.dpr, top * d.dpr, values.plant === 1 ? '발을 땅에 놓고 무릎을 거꾸로 푼다' : `땅을 모르는 걸음 · 어긋난 발 ${bad}개`, values.plant === 1 ? COLORS.text : COLORS.red, 'l')
  d.label(14 * d.dpr, (top + line) * d.dpr, '화면을 누르면 그쪽으로 걷는다', COLORS.dim, 'l')
}

// ── 팔 ──
/** 처음 자세: 살짝 휜 팔. */
const rest = (n: number): P[] => forward([0, 0], Array(n).fill(REACH / n), [0.9, ...Array(n - 1).fill(-0.9 / Math.max(1, n - 1))])

function solve(joints: P[], lengths: number[], target: P, turns: number, trace?: P[][]): { count: number; joints: P[]; biggest: number } {
  let biggest = 0
  let count = 0
  const m = values.method
  if (m === 1) return { count: 0, joints: twoBone([0, 0], lengths[0]!, lengths[1]!, target, values.side), biggest }
  for (; count < turns; count++) {
    const hand = joints.at(-1)!
    if (Math.hypot(hand[0] - target[0], hand[1] - target[1]) < 0.002) break
    if (m === 2) ccd(joints, target, (values.limit * Math.PI) / 180)
    else if (m === 3) fabrik(joints, lengths, target)
    else if (m === 4) biggest = Math.max(biggest, jacobian(joints, lengths, target, values.damp))
    trace?.push(joints.map((p) => [...p] as P))
  }
  return { count, joints, biggest }
}

function arm(d: Draw, dt: number): void {
  const unit = Math.min(d.w / 4.7, d.h / 4.5)
  const [cx, cy] = [d.w * 0.5, d.h * 0.56]
  const X = (p: P) => cx + p[0] * unit
  const Y = (p: P) => cy - p[1] * unit
  const n = values.method <= 1 ? 2 : Math.round(values.bones)
  const lengths: number[] = values.method === 1 ? [1.08, 0.92] : Array(n).fill(REACH / n)

  if (values.spot !== lastSpot) {
    lastSpot = values.spot
    picked = held = null
  }
  if (values.method !== 0 && d.pointer.down) picked = [(d.pointer.x - cx) / unit, (cy - d.pointer.y) / unit]
  const orbit: P = [1.15 * Math.cos(clock * 0.5) + 0.35 * Math.cos(clock * 1.3), 0.3 + 0.95 * Math.sin(clock * 0.7)]
  const spots: P[] = [orbit, [1.75, 1.25], [0.12, 0.08], [-0.55, 1.15], [1.92 + 0.12 * Math.sin(clock * 0.9), 0.02 * Math.sin(clock * 0.37)]]
  const target = picked ?? spots[values.spot]!

  // 닿을 수 있는 곳
  d.ring(cx, cy, (REACH * unit) / d.dpr, [0.2, 0.23, 0.32, 1], 1.5)
  if (values.method === 1) d.ring(cx, cy, (0.16 * unit) / d.dpr, [0.2, 0.23, 0.32, 1], 1.5)

  let joints: P[]
  const trace: P[][] = []
  let count = 0
  let biggest = 0
  if (values.method === 0) joints = forward([0, 0], lengths, [values.a, values.b].map((v) => (v * Math.PI) / 180))
  else {
    const start = values.fresh === 0 && held?.length === n + 1 ? held : values.spot === 4 ? forward([0, 0], lengths, [0.02, ...Array(n - 1).fill(0)]) : rest(n)
    if (values.show === 1) trace.push(start.map((p) => [...p] as P))
    const out = solve(start.map((p) => [...p] as P), lengths, target, values.turns, trace)
    joints = out.joints
    count = out.count
    biggest = out.biggest
    held = joints
  }
  jump = Math.max(biggest, jump * Math.exp(-dt * 1.5))

  if (values.show === 3) {
    // 같은 자리에 닿는 다른 자세들: 서로 다른 처음 자세에서 푼다.
    const tints: Color[] = [[0.4, 0.65, 1, 0.42], [0.45, 0.85, 0.5, 0.42], [0.75, 0.55, 1, 0.42], [1, 0.45, 0.38, 0.42]]
    tints.forEach((c, i) => {
      const bends = [0.4 + i * 1.5, ...Array.from({ length: n - 1 }, (_, k) => (i % 2 ? 1 : -1) * (0.55 + 0.25 * ((k + i) % 3)))]
      const other = solve(forward([0, 0], lengths, bends), lengths, target, 60).joints
      for (let k = 0; k < n; k++) bone(d, [X(other[k]!), Y(other[k]!)], [X(other[k + 1]!), Y(other[k + 1]!)], 9, c)
    })
  }
  if (values.show === 1)
    trace.slice(0, -1).forEach((t, i) => {
      const a = 0.12 + (0.4 * (i + 1)) / trace.length
      d.polyline(t.flatMap((p) => [X(p), Y(p)]), [0.55, 0.6, 0.75, a], 3)
    })

  const width = Math.max(7, 20 - n * 0.6)
  for (let i = 0; i < n; i++) {
    const f = n > 1 ? i / (n - 1) : 0
    bone(d, [X(joints[i]!), Y(joints[i]!)], [X(joints[i + 1]!), Y(joints[i + 1]!)], width * (1 - f * 0.45), [0.35 + 0.6 * f, 0.62 + 0.1 * f, 0.95 - 0.6 * f, 1])
  }
  for (let i = 0; i < n; i++) d.circle(X(joints[i]!), Y(joints[i]!), Math.max(3, width * 0.24), [0.07, 0.08, 0.12, 1])
  const hand = joints[n]!

  if (values.method === 0) {
    // 각을 부채꼴로 표시한다.
    let before = 0
    ;[values.a, values.b].forEach((deg, i) => {
      const at = joints[i]!
      const turn = (deg * Math.PI) / 180
      const r = 0.34
      const points = Array.from({ length: 19 }, (_, k) => [at[0] + Math.cos(before + (turn * k) / 18) * r, at[1] + Math.sin(before + (turn * k) / 18) * r] as P)
      for (let k = 0; k < 18; k++) d.tri(X(at), Y(at), X(points[k]!), Y(points[k]!), X(points[k + 1]!), Y(points[k + 1]!), i ? [1, 0.6, 0.35, 0.35] : [0.4, 0.65, 1, 0.35])
      const end: P = [at[0] + Math.cos(before) * 0.7, at[1] + Math.sin(before) * 0.7]
      d.line(X(at), Y(at), X(end), Y(end), COLORS.axis, 1.5)
      before += turn
    })
    d.circle(X(hand), Y(hand), 8, COLORS.yellow)
    d.label(X(hand) + 14 * d.dpr, Y(hand) - 14 * d.dpr, `손 (${hand[0].toFixed(2)}, ${hand[1].toFixed(2)})`, COLORS.yellow, 'l')
  } else {
    d.ring(X(target), Y(target), 13, COLORS.red, 2.5)
    d.circle(X(target), Y(target), 4, COLORS.red)
    if (values.method === 1) {
      d.line(X([0, 0]), Y([0, 0]), X(hand), Y(hand), [1, 0.82, 0.4, 0.8], 2)
      const mid: P = [hand[0] / 2, hand[1] / 2]
      d.label(X(mid), Y(mid) + 14 * d.dpr, 'd', COLORS.yellow)
      const half = (p: P, q: P): P => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]
      d.label(X(half(joints[0]!, joints[1]!)) - 18 * d.dpr, Y(half(joints[0]!, joints[1]!)), 'a', COLORS.blue)
      d.label(X(half(joints[1]!, joints[2]!)) + 18 * d.dpr, Y(half(joints[1]!, joints[2]!)), 'b', [1, 0.7, 0.4, 1])
    }
  }
  if (values.show === 2) {
    joints.slice(0, n).forEach((p, i) => {
      const c: Color = [0.45 + 0.5 * (i / n), 0.85 - 0.25 * (i / n), 0.5, 0.95]
      const to: P = [hand[0] - (hand[1] - p[1]) * 0.45, hand[1] + (hand[0] - p[0]) * 0.45]
      d.line(X(p), Y(p), X(hand), Y(hand), [0.5, 0.55, 0.68, 0.35], 1)
      d.arrow(X(hand), Y(hand), X(to), Y(to), c, 2.5)
    })
    d.arrow(X(hand), Y(hand), X(target), Y(target), COLORS.red, 2)
  }

  const line = d.compact ? 15 : 22
  const top = d.compact ? 46 : 60
  const say = (k: number, t: string, c: Color = COLORS.text) => d.label(14 * d.dpr, (top + k * line) * d.dpr, t, c, 'l')
  const off = Math.hypot(hand[0] - target[0], hand[1] - target[1])
  const names = ['각을 정하면 손이 따라온다', '두 뼈의 식', 'CCD', 'FABRIK', '야코비안']
  if (values.method === 0) say(0, names[0]!)
  else if (values.method === 1) {
    say(0, off < 0.01 ? `어깨 ${Math.round((bendsOf(joints)[0]! * 180) / Math.PI)}도 · 팔꿈치 ${Math.round((bendsOf(joints)[1]! * 180) / Math.PI)}도` : '닿지 않는다 · 가장 가까운 데까지')
    say(1, '빨간 동그라미를 끌어 보자', COLORS.dim)
  } else {
    say(0, `${names[values.method]} · 뼈 ${n}개 · ${values.fresh ? '' : '이어서 '}${count}번`)
    if (values.spot === 4) say(1, `한 번에 돈 각 ${Math.round((jump * 180) / Math.PI)}도`, jump > 1 ? COLORS.red : COLORS.green)
    else say(1, off < 0.004 ? '닿았다' : `남은 거리 ${off.toFixed(3)}`, off < 0.004 ? COLORS.green : COLORS.yellow)
  }
}

export function frame(time: number): void {
  if (!draw) return
  const dt = Math.max(0, Math.min(time - last, 0.05))
  last = time
  clock += dt
  draw.begin()
  if (values.scene === 0) walk(draw, dt)
  else arm(draw, dt)
  draw.end()
}

export function dispose(): void {
  draw?.dispose()
  draw = null
  held = picked = null
}
