// 3차원 강체. 상자를 던지고, 돌리고, 쌓는다.
//   world.ts   돌기, 열다섯 축, 닿은 점, 충격량 (글 끝에 실린다)
//   math.ts    벡터와 사원수
//   boxes.wgsl 그리기
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { cameraMatrix, createSolid, type Solid } from '../_shared/solid'
import shader from './boxes.wgsl?raw'
import { add, axes, cross, dot, len, mul, spin, sub, times, unit, type Q, type V3 } from './math'
import notesHtml from './notes.md'
import { box, energy, findAxis, momentum, step, touch, type Body, type World } from './world'
import code from './world.ts?raw'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{code}}', () => escapeHtml(code.trim()))

const values = { scene: 0, axis: 1, gyro: 2, meet: 0, points: 4, mu: 0.5, slope: 20, turns: 4, parts: 4, warm: 1, relax: 1, bounce: 0.2, tall: 9, marks: 0, slow: 1, again: 0 }

export const params: readonly ParamDef[] = [
  { key: 'scene', label: '장면 (0 벽 · 1 세 판 · 2 빈 곳에서 돌기 · 3 두 상자 · 4 닿은 점 · 5 비탈 · 6 탑 · 7 도미노)', min: 0, max: 7, step: 1, value: values.scene },
  { key: 'axis', label: '돌리는 축 (0 긴 축 · 1 가운데 · 2 얇은 축)', min: 0, max: 2, step: 1, value: values.axis },
  { key: 'gyro', label: '도는 축이 바뀌는 것 (0 무시 · 1 바로 셈하기 · 2 미리 풀기)', min: 0, max: 2, step: 1, value: values.gyro },
  { key: 'meet', label: '두 상자의 만남 (0 저절로 · 1 면과 면 · 2 모서리와 모서리 · 3 떨어짐)', min: 0, max: 3, step: 1, value: values.meet },
  { key: 'points', label: '닿은 점을 몇 개까지', min: 1, max: 4, step: 1, value: values.points },
  { key: 'mu', label: '마찰', min: 0, max: 1.2, step: 0.05, value: values.mu },
  { key: 'slope', label: '비탈의 각도 (도)', min: 0, max: 45, step: 1, value: values.slope },
  { key: 'turns', label: '몇 바퀴 고치나', min: 1, max: 20, step: 1, value: values.turns },
  { key: 'parts', label: '한 프레임을 몇 조각으로', min: 1, max: 10, step: 1, value: values.parts },
  { key: 'warm', label: '지난번 답에서 시작', min: 0, max: 1, step: 1, value: values.warm },
  { key: 'relax', label: '밀어낸 빠르기 버리기', min: 0, max: 1, step: 1, value: values.relax },
  { key: 'bounce', label: '튀는 정도', min: 0, max: 0.9, step: 0.05, value: values.bounce },
  { key: 'tall', label: '탑의 층수', min: 2, max: 14, step: 1, value: values.tall },
  { key: 'marks', label: '닿은 점 보기', min: 0, max: 1, step: 1, value: values.marks },
  { key: 'slow', label: '시간의 빠르기 (배)', min: 0, max: 1, step: 0.05, value: values.slow },
  { key: 'again', label: '다시 (바꿀 때마다)', min: 0, max: 1, step: 1, value: values.again },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 벽을 무너뜨리다
  inertia: { scene: 1 }, // 돌리기 쉬운 쪽
  racket: { scene: 2 }, // 빈 곳에서 뒤집히는 판
  gyro: { scene: 2, gyro: 1, parts: 1 }, // 셈하는 법
  axes: { scene: 3 }, // 열다섯 축
  manifold: { scene: 4, marks: 1, slow: 0.5 }, // 닿은 점
  points: { scene: 4, marks: 1, points: 1 }, // 한 점이면
  friction: { scene: 5, marks: 1 }, // 마찰
  tower: { scene: 6, warm: 0, tall: 14 }, // 탑
  parts: { scene: 6, parts: 1, turns: 16, tall: 14 }, // 조각
  domino: { scene: 7 }, // 도미노
  free: {},
}

let dirty = true
export function setParam(key: string, value: number): void {
  if (!(key in values)) return
  const k = key as keyof typeof values
  if (values[k] !== value && !['marks', 'slow'].includes(key)) dirty = true
  values[k] = value
}

const DIM = [0.62, 0.66, 0.76] as const
const WARN = [1, 0.55, 0.45] as const
const GOLD: V3 = [1, 0.82, 0.4]
const TINTS: V3[] = [[0.88, 0.52, 0.4], [0.93, 0.75, 0.42], [0.5, 0.74, 0.62], [0.45, 0.62, 0.88], [0.72, 0.55, 0.85]]
const FLOATS = 14
const MAX = 90000

let solid: Solid | null = null
let device: GPUDevice | null = null
let buffer: GPUBuffer | null = null
const data = new Float32Array(MAX * FLOATS)
let count = 0
let world: World = { bodies: [], contacts: [] }
let trail: V3[] = []
let clock = 0
let last = 0
let left = 0
let turn = 0
let tilt = 0
let pressed: { x: number; y: number; far: number } | null = null
let begin = { energy: 1, momentum: [0, 1, 0] as V3 }
let settled = 0

export function init(canvas: HTMLCanvasElement, d: GPUDevice, gpu: GpuContext): void {
  device = d
  const attribute = (shaderLocation: number, offset: number, format: GPUVertexFormat) => ({ shaderLocation, offset: offset * 4, format })
  solid = createSolid(canvas, d, gpu, shader, 24, {
    arrayStride: FLOATS * 4,
    attributes: [attribute(0, 0, 'float32x3'), attribute(1, 3, 'float32x3'), attribute(2, 6, 'float32x4'), attribute(3, 10, 'float32x4')],
  })
  buffer = d.createBuffer({ size: data.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST })
  dirty = true
  clock = last = left = turn = tilt = 0
  pressed = null
}

const FLOOR = (): Body => ({ ...box([0, -1, 0], [30, 1, 30], 0), mass: 0 })
const PLATE: V3 = [0.95, 0.42, 0.1]

function reset(): void {
  dirty = false
  const b: Body[] = [FLOOR()]
  const tint = (i: number) => TINTS[((i % 5) + 5) % 5]!
  if (values.scene === 0) {
    for (let y = 0; y < 7; y++)
      for (let i = 0; i < 7 - (y & 1); i++) b.push(box([(i - 3 + (y & 1) * 0.5) * 0.82, 0.2 + y * 0.4, 0], [0.4, 0.2, 0.22], 1, undefined, tint(i * 2 + y)))
    for (let y = 1; y < 7; y += 2) for (const s of [-1, 1]) b.push(box([s * 2.66, 0.2 + y * 0.4, 0], [0.19, 0.2, 0.22], 1, undefined, tint(y + s)))
  } else if (values.scene === 1) {
    // 같은 판 셋을 저마다 다른 축으로, 똑같은 세기로 튕긴다
    b.length = 0
    for (let i = 0; i < 3; i++) {
      const o = box([(i - 1) * 2.7, 1.7, 0], PLATE, 1, undefined, tint(i))
      o.w[i] = 0.3 / o.inertia[i]!
      b.push(o)
    }
  } else if (values.scene === 2) {
    b.length = 0
    const o = box([0, 1.8, 0], [1.25, 0.6, 0.14], 1, undefined, TINTS[3])
    o.w = [0.02, 0.02, 0.02]
    o.w[values.axis] = values.axis === 1 ? 5 : 6
    b.push(o)
  } else if (values.scene === 3) b.length = 0
  else if (values.scene === 4) {
    b.push(box([0, 0.5, 0], [1.1, 0.5, 0.9], 1, undefined, TINTS[3]))
    b.push(box([0.35, 2.1, 0.15], [0.7, 0.35, 0.6], 1, times(spin([0, 1, 0], 0.6), spin([1, 0, 0.6], 0.35)), TINTS[1]))
  } else if (values.scene === 5) {
    const a = (values.slope * Math.PI) / 180
    const q = spin([0, 0, 1], a)
    b.push({ ...box([0, 1.1, 0], [3.4, 0.12, 1.7], 0, q, [0.45, 0.5, 0.6]), mass: 0 })
    const up = axes(q)[1]!
    const along = axes(q)[0]!
    ;([[0.3, 0.3, 0.3], [0.55, 0.12, 0.35], [0.16, 0.5, 0.2]] as V3[]).forEach((h, i) => b.push(box(add(add(add([0, 1.1, 0], up, 0.121 + h[1]), along, 2.3), [0, 0, (i - 1) * 1.05]), h, 1, q, tint(i))))
  } else if (values.scene === 6) {
    for (let y = 0; y < values.tall; y++) b.push(box([0.02 * Math.sin(y * 2.1), 0.18 + y * 0.36, 0.02 * Math.cos(y * 1.7)], [0.42, 0.18, 0.42], 1, spin([0, 1, 0], 0.12 * Math.sin(y)), tint(y)))
  } else {
    // 소용돌이로 늘어놓은 도미노. 이웃과의 거리가 같게
    let a = 0
    for (let i = 0; i < 62; i++) {
      const r = 0.75 + a * 0.155
      const p: V3 = [Math.cos(a) * r, 0.42, Math.sin(a) * r]
      b.push(box(p, [0.055, 0.42, 0.2], 1, spin([0, 1, 0], -a - Math.PI / 2 + 0.1), tint(Math.floor(i / 4))))
      a += 0.36 / r
    }
    const first = b[1]!
    first.w = add([0, 0, 0], first.r[2]!, -3)
  }
  world = { bodies: b, contacts: [] }
  trail = []
  left = 0
  settled = 0
  const o = b[0]!
  if (values.scene === 2) begin = { energy: energy(o), momentum: momentum(o) }
}

// ---- 그리기 ----

function vertex(p: V3, n: V3, c: V3, kind: number, uv: readonly [number, number, number, number] = [0, 0, 1, 1]): void {
  if (count >= MAX) return
  data.set([p[0], p[1], p[2], n[0], n[1], n[2], c[0], c[1], c[2], kind, uv[0], uv[1], uv[2], uv[3]], count++ * FLOATS)
}
const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]] as const
function drawBox(o: Pick<Body, 'x' | 'r' | 'half'>, c: V3, kind: number, flat?: V3): void {
  for (let k = 0; k < 3; k++)
    for (const s of [1, -1]) {
      const n = mul(o.r[k]!, s)
      if (flat && dot(n, flat) < 0) continue // 그림자는 해를 보는 면만 눕힌다
      const [e, f] = [(k + 1) % 3, (k + 2) % 3]
      for (const [a, b] of CORNERS) {
        let p = add(add(add(o.x, n, o.half[k]!), o.r[e]!, a * o.half[e]!), o.r[f]!, b * o.half[f]!)
        if (flat) p = add([p[0], 0.004, p[2]], [flat[0], 0, flat[2]], -p[1] / flat[1])
        vertex(p, n, c, kind, [a, b, o.half[e]!, o.half[f]!])
      }
    }
}
function bar(a: V3, b: V3, thick: number, c: V3, kind = 1): void {
  const d = sub(b, a)
  const l = len(d)
  if (l < 1e-5) return
  const x = mul(d, 1 / l)
  const y = unit(cross(Math.abs(x[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], x))
  drawBox({ x: add(a, d, 0.5), r: [x, y, cross(x, y)], half: [l / 2, thick, thick] }, c, kind)
}
function arrow(a: V3, b: V3, thick: number, c: V3): void {
  const d = unit(sub(b, a))
  bar(a, b, thick, c)
  for (let k = 0; k < 4; k++) bar(add(b, d, (0.5 - k) * thick * 1.6), add(b, d, (1.6 - k) * thick * 1.6), thick * (0.7 + k * 0.75), c)
}

/** 두 상자와, 틈이 가장 큰 축에 드리운 그림자. */
function drawAxes(s: Solid): void {
  const t = clock * 0.35
  const poses: [V3, Q, Q][] = [
    [[1.25 + 0.55 * Math.sin(t * 1.3), 0.15 * Math.sin(t * 0.9), 0.3 * Math.cos(t)], spin([0.3, 1, 0.2], t), spin([1, 0.4, 0.7], t * 1.2)],
    [[1.38, 0.1, 0.1], spin([0, 1, 0], 0.2), spin([1, 0, 0], 0.5)],
    [[1.7, 0.25, 0.1], spin([0.3, 1, 0.2], 0.7), spin([1, 0.4, 0.7], 1.3)],
    [[2.05, 0.3, 0.1], spin([0.3, 1, 0.2], 0.7), spin([1, 0.4, 0.7], 1.3)],
  ]
  const [d, qa, qb] = poses[values.meet]!
  const a = box(add([0, 1.9, 0], d, -0.5), [0.75, 0.5, 0.6], 1, qa, TINTS[0])
  const b = box(add([0, 1.9, 0], d, 0.5), [0.6, 0.6, 0.5], 1, qb, TINTS[3])
  const gaps: number[] = []
  const best = findAxis(a, b, gaps)!
  const hit = best.gap <= 0
  drawBox(a, TINTS[0]!, 0)
  drawBox(b, TINTS[3]!, 0)
  // 축을 두 상자 아래로 옮겨 그리고, 두 상자가 차지하는 구간을 막대로 놓는다
  let down: V3 = sub([0, -1, 0], mul(best.n, -best.n[1]))
  down = len(down) < 0.3 ? [0, 0, 1] : unit(down)
  const o = add([0, 1.9, 0], down, 1.75)
  const span = (q: Body) => [0, 1, 2].reduce((r, k) => r + q.half[k]! * Math.abs(dot(q.r[k]!, best.n)), 0)
  const at = (q: Body, side: number) => dot(sub(q.x, [0, 1.9, 0]), best.n) + side * span(q)
  bar(add(o, best.n, -2.4), add(o, best.n, 2.4), 0.012, [0.55, 0.58, 0.68])
  const lift = mul(down, -0.05)
  bar(add(add(o, best.n, at(a, -1)), lift), add(add(o, best.n, at(a, 1)), lift), 0.045, TINTS[0]!)
  bar(add(sub(o, lift), best.n, at(b, -1)), add(sub(o, lift), best.n, at(b, 1)), 0.045, TINTS[3]!)
  for (const [q, side, c] of [[a, 1, TINTS[0]], [b, -1, TINTS[3]]] as [Body, number, V3][]) {
    const p = add(o, best.n, at(q, side))
    bar(p, add(p, down, -1.9), 0.006, c)
  }
  if (hit) for (const p of touch(a, b, best)) drawBox({ x: p.at, r: axes([0, 0, 0, 1]), half: [0.05, 0.05, 0.05] }, GOLD, 1)
  const name = ['주황 상자의 면', '파란 상자의 면', '모서리와 모서리'][best.kind]!
  s.info(0, hit ? `닿았다: 열다섯 축 모두에서 겹친다` : `떨어졌다: 틈이 보이는 축이 있다`, hit ? GOLD : [0.6, 0.9, 0.7])
  s.info(1, `${hit ? '가장 얕은 축' : '틈이 가장 큰 축'}: ${name} · ${hit ? '깊이' : '틈'} ${Math.abs(best.gap * 100).toFixed(0)}cm`, DIM)
}

export function frame(time: number): void {
  if (!solid || !device || !buffer) return
  const s = solid
  const dt = Math.max(0, Math.min(time - last, 0.05))
  last = time
  clock += dt * values.slow
  if (dirty) reset()
  const m = Math.min(s.w, s.h)
  turn -= (s.pointer.dx / m) * 2.4
  tilt = Math.max(-0.25, Math.min(1.1, tilt + (s.pointer.dy / m) * 1.6))

  // 카메라
  const free = values.scene >= 1 && values.scene <= 3
  const look: V3 = [0, [1.3, 1.7, 1.8, 1.55, 0.9, 1.1, values.tall * 0.19, 0.3][values.scene]!, 0]
  const base = [6.6, 7.6, 5.0, 5.6, 4.6, 6.6, 3.4 + values.tall * 0.3, 7.4][values.scene]!
  const far = base * Math.max(1, (s.h / s.w) * 1.35)
  const yaw = [0.45, 0.35, 0.5, 0.25, 0.5, 0.35, 0.6, 0.4][values.scene]! + turn
  const pitch = [0.24, 0.2, 0.18, 0.12, 0.3, 0.22, 0.14, 0.8][values.scene]! + tilt
  const eye = add(look, [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)], far)
  const f = unit(sub(look, eye))
  const right = unit(cross(f, [0, 1, 0]))
  const up = cross(right, f)
  const tan = 0.45

  // 눌렀다 바로 떼면 그쪽으로 상자를 던진다
  const p = s.pointer
  if (p.down) {
    pressed ??= { x: p.x, y: p.y, far: 0 }
    pressed.far = Math.max(pressed.far, Math.hypot(p.x - pressed.x, p.y - pressed.y))
  } else if (pressed) {
    if (pressed.far < 8 * s.dpr && !free) {
      const ray = unit(add(add(f, right, ((pressed.x / s.w) * 2 - 1) * tan * (s.w / s.h)), up, (1 - (pressed.y / s.h) * 2) * tan))
      const o = box(add(eye, ray, 1), [0.26, 0.26, 0.26], 4, spin([1, 1, 0], clock), [0.95, 0.95, 0.97])
      o.v = add(mul(ray, 13), [0, 1.2, 0])
      o.w = [3, 5, 2]
      world.bodies.push(o)
      if (world.bodies.length > 96) world.bodies.splice(1 + world.bodies.findIndex((b, i) => i > 0 && b.mass > 0), 1)
      world.contacts = []
      settled = 0
    }
    pressed = null
  }

  // 물리. 1/60초씩 나아간다
  const H = 1 / 60
  left += dt * values.slow
  for (let k = 0; left >= H && k < 3; k++) {
    left -= H
    if (values.scene === 3) continue
    step(world, H, { gravity: free ? 0 : 9.8, parts: values.parts, turns: values.turns, warm: values.warm === 1, relax: values.relax === 1, mu: values.mu, bounce: values.bounce, gyro: values.gyro, points: values.points })
    settled += H
    if (values.scene === 2) {
      trail.push(add(world.bodies[0]!.x, world.bodies[0]!.r[1]!, 1.0))
      if (trail.length > 260) trail.shift()
    }
  }
  if (left > H * 3) left = 0
  if (values.scene === 1 && settled > 9) dirty = true // 다시 튕긴다

  // 그리기
  count = 0
  const sun = unit([0.5, 1, 0.55])
  if (!free) {
    for (const [a, b] of CORNERS) vertex([a * 30, 0, b * 30], [0, 1, 0], [1, 1, 1], 2)
    for (const o of world.bodies) if (o.half[0] < 20) drawBox(o, [0, 0, 0], 3, sun)
  }
  for (const o of world.bodies) if (o.half[0] < 20) drawBox(o, o.tint, 0)
  s.info(0, '')
  s.info(1, '')
  if (values.scene === 3) drawAxes(s)
  else if (values.scene === 1) {
    world.bodies.forEach((o, i) => {
      const e: V3 = [0, 0, 0]
      e[i] = PLATE[i]! + 0.45
      bar(add(o.x, e, -1), add(o.x, e), 0.014, GOLD)
    })
    const w = world.bodies.map((o) => len(o.w))
    s.info(0, '같은 세기로 튕겼다')
    s.info(1, `1초에 ${w.map((v) => ((v * 180) / Math.PI).toFixed(0) + '도').join(' · ')}`, DIM)
  } else if (values.scene === 2) {
    const o = world.bodies[0]!
    const L = momentum(o)
    arrow(o.x, add(o.x, unit(L), 1.65), 0.018, [0.6, 0.95, 0.7])
    arrow(o.x, add(o.x, unit(o.w), 1.65), 0.018, GOLD)
    trail.forEach((q, i) => i > 0 && bar(trail[i - 1]!, q, 0.007 + 0.008 * (i / trail.length), mul([0.95, 0.5, 0.85], 0.25 + 0.75 * (i / trail.length))))
    s.info(0, `도는 축은 노랑, 돌기의 양은 초록`)
    const e = energy(o) / begin.energy
    const bad = Math.abs(e - 1) > 0.1
    s.info(1, `도는 에너지 처음의 ${e > 20 ? '20배 넘게' : (e * 100).toFixed(0) + '%'}`, bad ? WARN : DIM)
  } else {
    if (values.marks === 1)
      for (const c of world.contacts) {
        if (world.bodies.length > 40 && c.a === 0) continue
        drawBox({ x: c.at, r: axes([0, 0, 0, 1]), half: [0.035, 0.035, 0.035] }, GOLD, 1)
        arrow(c.at, add(c.at, c.n, 0.12 + Math.min(1.2, c.rows[0]!.sum * 22)), 0.012, [1, 0.6, 0.35])
      }
    if (values.scene === 5) s.info(0, `비탈 ${values.slope}도 · 마찰 ${values.mu.toFixed(2)} → ${((Math.atan(values.mu) * 180) / Math.PI).toFixed(0)}도까지 버틴다`)
    else if (values.scene === 4) s.info(0, `닿은 점 ${world.contacts.filter((c) => c.a === 1).length}개`)
    else if (values.scene === 6) {
      const top = Math.max(...world.bodies.slice(1, values.tall + 1).map((o) => o.x[1]))
      const fell = top < values.tall * 0.36 - 0.36 * 1.5
      s.info(0, `${values.tall}층 · ${values.parts}조각 × ${values.turns}바퀴${values.warm ? ' · 이어받기' : ''}`)
      s.info(1, fell ? '무너졌다' : `${settled.toFixed(0)}초째 서 있다`, fell ? WARN : DIM)
    } else s.info(0, values.scene === 7 ? `도미노 ${world.bodies.length - 1}개` : '누르면 상자를 던진다')
  }

  const uniforms = new Float32Array([...cameraMatrix(eye, look, tan, s.w / s.h, 0.1, 80), ...eye, 1, ...sun, 0])
  device.queue.writeBuffer(buffer, 0, data, 0, count * FLOATS)
  s.draw(uniforms, [{ buffer, vertices: count }], [0.105, 0.115, 0.165])
}

export function dispose(): void {
  solid?.dispose()
  buffer?.destroy()
  solid = null
  buffer = null
  device = null
}
