// 동작 섞기. 걷기에서 뛰기로, 뛰기에서 서기로 끊김 없이 건너간다.
//   blend.ts   섞기, 관성으로 잇기, 더하기, 찾기 (글 끝에 실린다)
//   clips.ts   이 장에서 쓰는 동작
//   body.wgsl  나무 인형과 그래프 그리기
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { cameraMatrix, createSolid, type Solid } from '../_shared/solid'
import { add, BODY, mix, place, rotate, type Pose, type Vec } from '../skinning/skeleton'
import { carry, catalog, closest, layer, masked, nothing, remember, type Leftover, type Library } from './blend'
import blendCode from './blend.ts?raw'
import shaderCode from './body.wgsl?raw'
import { clip, flinch, gait, LENGTH, NAMES, pick, RATE, still, wave } from './clips'
import notesHtml from './notes.md'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{code}}', () => escapeHtml(blendCode.trim()))

const values = {
  scene: 0, // 0 갈아타기, 1 둘을 섞기, 2 겹치기, 3 찾기
  method: 2, // 0 뚝, 1 겹쳐 넘기기, 2 관성
  a: 1,
  b: 2,
  t: 0.5,
  every: 1.7, // 갈아타는 간격. 0 이면 a 에 머문다
  length: 0.35,
  half: 0.1,
  sync: 1,
  slip: 0, // 바닥이 움직이는 빠르기를 잘못 잡은 정도
  add: 0,
  mask: 0,
  speed: 1.2,
  graph: 1,
  slow: 1,
}

export const params: readonly ParamDef[] = [
  { key: 'scene', label: '장면 (0 갈아타기 · 1 둘을 섞기 · 2 겹치기 · 3 찾기)', min: 0, max: 3, step: 1, value: values.scene },
  { key: 'method', label: '갈아타는 법 (0 뚝 · 1 겹쳐 넘기기 · 2 관성)', min: 0, max: 2, step: 1, value: values.method },
  { key: 'a', label: '첫 동작 (0 서기 · 1 걷기 · 2 뛰기 · 3 살금살금)', min: 0, max: 3, step: 1, value: values.a },
  { key: 'b', label: '둘째 동작', min: 0, max: 3, step: 1, value: values.b },
  { key: 't', label: '섞는 정도', min: 0, max: 1, step: 0.05, value: values.t },
  { key: 'every', label: '갈아타는 간격 (초, 0 이면 멈춤)', min: 0, max: 3, step: 0.1, value: values.every },
  { key: 'length', label: '겹치는 시간 (초)', min: 0.05, max: 1.5, step: 0.05, value: values.length },
  { key: 'half', label: '반감기 (초)', min: 0.02, max: 0.6, step: 0.02, value: values.half },
  { key: 'sync', label: '발 맞추기', min: 0, max: 1, step: 1, value: values.sync },
  { key: 'slip', label: '몸을 옮기는 빠르기 (0 보폭대로 · 1 뛰기에 맞춤)', min: 0, max: 1, step: 0.1, value: values.slip },
  { key: 'add', label: '움츠리기를 더하기', min: 0, max: 1.5, step: 0.1, value: values.add },
  { key: 'mask', label: '손 흔들기 (0 없음 · 1 온몸에 · 2 상체에만)', min: 0, max: 2, step: 1, value: values.mask },
  { key: 'speed', label: '원하는 빠르기 (0 서기 · 1 걷기 · 2 뛰기)', min: 0, max: 2, step: 0.1, value: values.speed },
  { key: 'graph', label: '무릎의 각 그래프', min: 0, max: 1, step: 1, value: values.graph },
  { key: 'slow', label: '시간의 빠르기', min: 0.1, max: 1, step: 0.1, value: values.slow },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: { graph: 0, every: 1.3 }, // 이리저리 갈아타기
  between: { scene: 1, a: 0, b: 3, graph: 0 }, // 자세의 사이
  cut: { method: 0, b: 3 }, // 뚝 끊긴다
  cross: { method: 1, b: 3 }, // 겹쳐 넘기기
  sync: { scene: 1, sync: 0 }, // 발이 엉킨다
  slide: { scene: 1, slip: 1, t: 0.4, graph: 0 }, // 발이 미끄러진다
  interrupt: { method: 1, every: 0.4, length: 0.6, b: 3 }, // 도중에 갈아타기
  inertia: { b: 3 }, // 차이만 남긴다
  half: { b: 0, half: 0.3 }, // 반감기
  layer: { scene: 2, add: 1, graph: 0 }, // 얹기
  mask: { scene: 2, mask: 2, graph: 0 }, // 상체만
  match: { scene: 3 }, // 찾기
  free: { scene: 3, graph: 1 },
}

export function setParam(key: string, value: number): void {
  if (!(key in values)) return
  if (['scene', 'method', 'a', 'b', 'every'].includes(key) && values[key as keyof typeof values] !== value) fresh = true
  values[key as keyof typeof values] = value
}

type Rgb = readonly [number, number, number]
const DIM: Rgb = [0.6, 0.63, 0.72]
const BLUE: Rgb = [0.3, 0.58, 0.95]
const ORANGE: Rgb = [0.95, 0.55, 0.25]
const TEAL: Rgb = [0.25, 0.68, 0.62]
const WHITE: Rgb = [0.82, 0.84, 0.9]
const FLOOR = -0.955
const ROD = 11 * 14 * 6 // 막대 하나의 꼭짓점 수
const MAX = 2400
const HISTORY = 240

let solid: Solid | null = null
let device: GPUDevice | null = null
let buffer: GPUBuffer | null = null
const data = new Float32Array(MAX * 12)
let count = 0
let fresh = true
let last = 0
let clock = 0
let walked = 0
let turn = 0
let tilt = 0

// 갈아타기의 상태
let phases = [0, 0, 0, 0]
let now = 1 // 지금의 동작
let old = 1 // 겹쳐 넘기기에서 빠져나가는 동작
let since = 9 // 갈아탄 뒤 지난 시간
let wait = 0
let turnOf = 0
let left: Leftover = nothing(BODY.length)
let shown: Pose = still()
let shownBefore: Pose = still()
let seen: { knee: number; raw: number; cut: boolean }[] = []

let slideSpeed = 0
let feet: [Vec, Vec] | null = null

// 찾기: 빠르기가 이리저리 바뀌는 걸음 60초를 '기록' 으로 삼는다.
const FPS = 30
interface Moment { pose: Pose; speed: number }
let record: Moment[] = []
let library: Library | null = null
let features: number[][] = []
let head = 0
let hunt = 0
let jumps: number[] = []
let searchMs = 0
const ahead = [10, 20, 30]

export function init(canvas: HTMLCanvasElement, gpuDevice: GPUDevice, gpu: GpuContext): void {
  device = gpuDevice
  solid = createSolid(canvas, gpuDevice, gpu, shaderCode, 24, {
    arrayStride: 48,
    stepMode: 'instance',
    attributes: [0, 1, 2].map((n) => ({ shaderLocation: n, offset: n * 16, format: 'float32x4' as const })),
  })
  buffer = gpuDevice.createBuffer({ size: data.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST })
  last = clock = walked = turn = tilt = 0
  fresh = true
}

const joints = (pose: Pose) => place(BODY, pose)
/** 두 발 앞꿈치의 자리. */
function footing(pose: Pose): [Vec, Vec] {
  const p = joints(pose)
  return [7, 12].map((i) => add(p[i]!.joint, rotate(p[i]!.turn, add(BODY[i]!.tip, BODY[i]!.at, -1)))) as [Vec, Vec]
}

function makeRecord(): void {
  let phase = 0
  record = Array.from({ length: 60 * FPS }, (_, i) => {
    const t = i / FPS
    const speed = Math.max(0, Math.min(2, 1 + 0.9 * Math.sin(t * 0.55) + 0.7 * Math.sin(t * 1.31 + 1) + 0.3 * Math.sin(t * 2.9)))
    phase += pick(RATE, speed) / FPS
    return { pose: gait(speed, phase), speed }
  })
  const steps2 = record.map((m) => footing(m.pose))
  features = record.slice(0, -ahead.at(-1)! - 1).map((m, i) => {
    const f = steps2[i]!
    const g = steps2[i + 1]!
    return [...f[0], ...f[1], ...add(g[0], f[0], -1), ...add(g[1], f[1], -1), m.speed, ...ahead.map((k) => record[i + k]!.speed)]
  })
  library = catalog(features, [...Array(6).fill(0.6), ...Array(6).fill(0.7), 1, 1.2, 1.2, 1.2])
}

function put(a: readonly number[], r0: number, b: readonly number[], r1: number, color: Rgb, kind = 1): void {
  if (count >= MAX) return
  data.set([a[0]!, a[1]!, a[2] ?? 0, r0, b[0]!, b[1]!, b[2] ?? 0, r1, ...color, kind], count++ * 12)
}
function person(pose: Pose, x: number, color: Rgb, dim = 1): void {
  const p = joints(pose)
  const shade = (c: Rgb, k: number): Rgb => [c[0] * k * dim, c[1] * k * dim, c[2] * k * dim]
  const wood: Rgb = [0.86, 0.68, 0.48]
  BODY.forEach((b, i) => {
    const at = add(p[i]!.joint, [x, 0, 0])
    const end = add(at, rotate(p[i]!.turn, add(b.tip, b.at, -1)))
    const side = i >= 8 ? 0.62 : 1 // 오른쪽 팔다리는 어둡게 칠해 왼쪽과 가른다
    const skin = i === 2 || i === 4 || i === 9
    put(at, b.r0 * 0.94, end, b.r1 * 0.94, skin ? shade(wood, i === 9 ? 0.7 : 1) : shade(color, i === 0 ? 0.55 : i % 5 === 2 ? side * 0.45 : side))
    if (i === 2) {
      // 눈가리개처럼 띠를 둘러 앞을 알린다
      const face = (sx: number): Vec => add(end, rotate(p[i]!.turn, [sx * 0.06, 0.01, 0.1]))
      put(face(-1), 0.034, face(1), 0.034, shade([0.12, 0.13, 0.18], 1))
    }
  })
}

const knee = (pose: Pose) => (2 * Math.atan2(pose.turns[6]![0], pose.turns[6]![3]) * 180) / Math.PI

/** 새 동작으로 갈아탄다. */
function change(to: number, dt: number): void {
  if (to === now) return
  const before = (which: number) => clip(which, phases[which]! - RATE[which]! * dt)
  if (values.sync === 1) phases[to] = phases[now]!
  if (values.method === 2) left = remember(shown, shownBefore, clip(to, phases[to]!), before(to), Math.max(dt, 1e-3))
  old = now
  now = to
  since = 0
}

export function frame(time: number): void {
  if (!solid || !buffer || !device) return
  const s = solid
  const dt = Math.max(0, Math.min(time - last, 0.05)) * values.slow
  last = time
  clock += dt
  if (fresh) {
    fresh = false
    phases = [0, 0, 0, 0]
    now = old = values.a
    since = 9
    wait = 0
    turnOf = 0
    left = nothing(BODY.length)
    seen = []
    feet = null

    shown = shownBefore = clip(now, 0)
    head = 200
    jumps = []
  }
  count = 0
  const people: [Pose, number, Rgb, number][] = []
  let raw: Pose | null = null
  let pace = 0 // 바닥이 지나가는 빠르기
  let cut = false
  const lines: [string, Rgb?][] = []

  if (values.scene === 0) {
    if (values.every > 0 && (wait += dt) > values.every) {
      wait = 0
      turnOf++
      // 첫 장면에서는 네 동작을 돌아가며, 나머지에서는 두 동작을 오간다.
      const round = values.graph === 0 ? [1, 2, 0, 3] : [values.a, values.b]
      change(round[turnOf % round.length]!, dt)
      cut = true
    }
    // 겹치는 동안에는 두 동작의 바퀴를 함께 돌린다.
    const u = values.method === 0 ? 1 : Math.min(1, since / (values.method === 1 ? values.length : values.half * 3))
    const w = u * u * (3 - 2 * u)
    since += dt
    const rate = RATE[old]! * (1 - w) + RATE[now]! * w
    if (values.sync === 1) phases[old] = phases[now] = phases[now]! + (values.method === 2 ? RATE[now]! : rate) * dt
    else {
      phases[now]! += RATE[now]! * dt
      if (old !== now) phases[old]! += RATE[old]! * dt
    }
    raw = clip(now, phases[now]!)
    const pose = values.method === 0 ? raw : values.method === 1 ? mix(clip(old, phases[old]!), raw, w) : carry(raw, left, values.half, dt)
    pace = (LENGTH[old]! * RATE[old]!) * (1 - w) + LENGTH[now]! * RATE[now]! * w
    shownBefore = shown
    shown = pose
    people.push([pose, 0, now === 0 ? WHITE : now === 1 ? BLUE : now === 2 ? ORANGE : TEAL, 1])
    lines.push([`${NAMES[now]} · ${['뚝 갈아타기', '겹쳐 넘기기', '관성으로 잇기'][values.method]}`])
    const busy = values.method === 1 && w < 1 && old !== now
    lines.push([`셈하는 동작 ${busy ? 2 : 1}개`, busy ? [1, 0.82, 0.4] : DIM])
  } else if (values.scene === 1) {
    const [a, b, t] = [values.a, values.b, values.t]
    const rate = RATE[a]! * (1 - t) + RATE[b]! * t
    if (values.sync === 1) phases[a] = phases[b] = phases[b]! + rate * dt
    else {
      phases[a]! += RATE[a]! * dt
      if (a !== b) phases[b]! += RATE[b]! * dt
    }
    const [p, q] = [clip(a, phases[a]!), clip(b, phases[b]!)]
    const pose = mix(p, q, t)
    people.push([p, -1.05, BLUE, 0.6], [q, 1.05, ORANGE, 0.6], [pose, 0, TEAL, 1])
    const length = LENGTH[a]! * (1 - t) + LENGTH[b]! * t
    pace = values.slip * LENGTH[b]! * RATE[b]! + (1 - values.slip) * length * rate
    shown = pose
    lines.push([`${NAMES[a]} ${Math.round((1 - t) * 100)}% + ${NAMES[b]} ${Math.round(t * 100)}%`])
    if (LENGTH[a]! > 0 && LENGTH[b]! > 0) lines.push([values.sync === 1 ? '발을 맞춤' : '저마다의 빠르기로', values.sync === 1 ? DIM : [1, 0.5, 0.42]])
  } else if (values.scene === 2) {
    phases[1]! += RATE[1] * dt
    let pose = clip(1, phases[1]!)
    pace = LENGTH[1] * RATE[1]
    if (values.mask > 0) {
      const upper = BODY.map((_, i) => (values.mask === 1 ? 1 : i === 3 || i === 4 ? 1 : i === 2 ? 0.7 : i === 1 ? 0.35 : 0))
      pose = masked(pose, wave(clock), upper)
      lines.push([values.mask === 1 ? '손 흔들기가 온몸을 차지한다' : '다리는 걷고 팔은 흔든다'])
    }
    if (values.add > 0) {
      const t = clock % 1.6
      pose = layer(pose, flinch(t), flinch(9), values.add)
      lines.push([`걷기 + 움츠리기 × ${values.add.toFixed(1)}`])
    }
    if (lines.length === 0) lines.push(['걷기'])
    shown = pose
    people.push([pose, 0, BLUE, 1])
  } else {
    if (!library) makeRecord()
    const max = features.length - 1
    const before = Math.floor(head)
    head = Math.min(max, head + dt * FPS)
    const at = (h: number) => {
      const i = Math.floor(h)
      return mix(record[i]!.pose, record[i + 1]!.pose, h - i)
    }
    if ((hunt += dt) > 0.1 || head >= max) {
      hunt = 0
      const f = features[Math.floor(head)]!
      const goal = ahead.map((_, k) => f[12]! + (values.speed - f[12]!) * (1 - Math.pow(0.35, k + 1)))
      const started = performance.now()
      const best = closest(library!, [...f.slice(0, 13), ...goal])
      searchMs += (performance.now() - started - searchMs) * 0.05
      // 지금 이어지는 곳과 가까우면 굳이 건너뛰지 않는다.
      if (Math.abs(best.index - before) > 6) {
        left = remember(shown, shownBefore, at(best.index), at(Math.max(0, best.index - dt * FPS)), Math.max(dt, 1e-3))
        head = best.index
        jumps.push(clock)
        cut = true
      }
    }
    raw = at(head)
    const speed = record[Math.floor(head)]!.speed
    pace = pick(LENGTH, speed) * pick(RATE, speed)
    shownBefore = shown
    shown = carry(raw, left, values.half, dt)
    people.push([shown, 0, ORANGE.map((v, i) => v * (speed / 2) + BLUE[i]! * (1 - speed / 2)) as unknown as Rgb, 1])
    jumps = jumps.filter((j) => clock - j < 5)
    lines.push([`원하는 빠르기 ${values.speed.toFixed(1)} · 지금 ${speed.toFixed(1)}`])
    lines.push([`기록 ${features.length.toLocaleString()}순간에서 찾기 · 5초에 ${jumps.length}번 건너뜀`, DIM])
  }
  walked += pace * dt

  // 디딘 발이 바닥 위에서 미끄러지는 빠르기
  const f = footing(shown)
  if (feet && dt > 0) {
    const i = f[0][1] < f[1][1] ? 0 : 1
    const v = Math.abs((f[i]![2] - feet[i]![2]) / dt + pace)
    slideSpeed += (v - slideSpeed) * Math.min(1, dt * 1.5)
  }
  feet = f
  if (values.scene === 1 && values.slip > 0) lines.push([`디딘 발이 미끄러지는 빠르기 ${slideSpeed.toFixed(1)}`, slideSpeed > 1.5 ? [1, 0.5, 0.42] : DIM])

  // 카메라
  const m = Math.min(s.w, s.h)
  turn -= (s.pointer.dx / m) * 2.5
  tilt = Math.max(-0.35, Math.min(1.1, tilt + (s.pointer.dy / m) * 1.5))
  const three = values.scene === 1
  const graph = values.graph === 1 && values.scene !== 2
  const tan = 0.42 * Math.max(1, (s.h / s.w) * (three ? 1.75 : 0.8))
  const yaw = (three ? 0.5 : 0.95) + turn
  const pitch = 0.13 + tilt
  const look: Vec = [0, graph ? -0.3 : -0.04, 0]
  const eye = add(look, [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)], graph ? 3.35 : 2.85)
  const camera = cameraMatrix(eye, look, tan, s.w / s.h, 0.05, 40)

  for (const [pose, x, color, dim] of people) {
    // 셋을 나란히 세울 때는 화면의 가로 방향으로 늘어놓는다.
    person(pose, 0, color, dim)
    if (x !== 0) {
      const side: Vec = [Math.cos(yaw) * x, 0, -Math.sin(yaw) * x]
      for (let k = (count - BODY.length - 1) * 12; k < count * 12; k += 12) {
        data[k]! += side[0]; data[k + 2]! += side[2]; data[k + 4]! += side[0]; data[k + 6]! += side[2]
      }
    }
  }
  const rods = count
  put([0, FLOOR, 0], 0, [0, 0, 0], 0, [0, 0, 0], 0)

  // 무릎의 각 그래프
  if (dt > 0) seen.push({ knee: knee(shown), raw: raw ? knee(raw) : NaN, cut })
  if (seen.length > HISTORY) seen.shift()
  if (graph) {
    const [x0, x1] = [s.w * 0.05, s.w * 0.95]
    const [y0, y1] = [s.h * 0.97, s.h * 0.77]
    const X = (i: number) => x0 + ((x1 - x0) * i) / (HISTORY - 1)
    const Y = (v: number) => y0 - ((y0 - y1) * Math.max(-5, Math.min(115, v) )) / 115
    const line = (a: number[], b: number[], w: number, c: Rgb, z: number) => put([a[0]!, a[1]!, z], w * s.dpr, b, 0, c, 2)
    line([x0, (y0 + y1) / 2], [x1, (y0 + y1) / 2], ((y0 - y1) * 1.15) / s.dpr, [0.07, 0.08, 0.12], 0.009)
    line([x0, Y(0)], [x1, Y(0)], 1, [0.25, 0.28, 0.36], 0.008)
    for (let i = 1; i < seen.length; i++) {
      const [p, q] = [seen[i - 1]!, seen[i]!]
      if (q.cut) line([X(i), y0], [X(i), y1], 1.5, [0.42, 0.4, 0.3], 0.007)
      if (!Number.isNaN(p.raw + q.raw) && values.method !== 0) line([X(i - 1), Y(p.raw)], [X(i), Y(q.raw)], 1.5, [0.42, 0.45, 0.55], 0.006)
      line([X(i - 1), Y(p.knee)], [X(i), Y(q.knee)], 2.5, Math.abs(q.knee - p.knee) > 14 ? [1, 0.4, 0.35] : [1, 0.82, 0.4], 0.005)
    }
    lines.push(['노란 선: 왼 무릎이 굽은 각', [1, 0.82, 0.4]])
  }

  device.queue.writeBuffer(buffer, 0, data, 0, count * 12)
  lines.forEach(([t, c], i) => s.info(i, t, c))
  for (let i = lines.length; i < 5; i++) s.info(i, '')
  s.draw(new Float32Array([...camera, ...eye, 0, walked, three ? 0 : 1, s.w, s.h]), [
    { buffer, vertices: ROD, instances: rods },
    { buffer, vertices: 6, instances: count - rods, firstInstance: rods },
  ], [0.05, 0.06, 0.09])
}

export function dispose(): void {
  solid?.dispose()
  buffer?.destroy()
  solid = null
  buffer = null
  library = null
  record = []
  features = []
}
