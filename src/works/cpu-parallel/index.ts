// CPU 병렬: SIMD 와 스레드. 재는 것은 모두 지금 이 기기에서 실제로 돌린 것이다 (나눠 주기와 경쟁은 셈으로 흉내 낸다).
//   parallel.ts  손으로 지은 WebAssembly SIMD 모듈, 자료의 놓임, 망델브로, 암달, 나눠 주기, 경쟁 (글 끝에 실린다)
//   worker.ts    다른 스레드에서 도는 일꾼
//   pool.ts      일꾼들에게 일을 나눠 주는 곳
//   index.ts     장면과 그림
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import { chart, escapeHtml, fade, fit, frameBox, info, mix, rect, split, under, type Box } from '../_shared/figure'
import { FIELDS, amdahl, gustafson, kernels, race, rows, schedule, stepApart, stepTogether, type Kernels } from './parallel'
import { Pool, type Done } from './pool'
import code from './parallel.ts?raw'
import poolCode from './pool.ts?raw'
import workerCode from './worker.ts?raw'
import notesHtml from './notes.md'

export const notes = notesHtml.replace('{{code}}', () => escapeHtml(`${code.trim()}\n\n// ━━ worker.ts ━━\n${workerCode.trim()}\n\n// ━━ pool.ts ━━\n${poolCode.trim()}`))

const values = { scene: 0, wide: 1, layout: 0, data: 0, serial: 5, chunk: 0, seed: 1, lock: 0, pad: 0 }

export const params: readonly ParamDef[] = [
  { key: 'scene', label: '장면 (0 넷씩 셈하기 · 1 자료의 놓임 · 2 가지와 마스크 · 3 스레드 · 4 암달의 법칙 · 5 나눠 주기 · 6 경쟁 · 7 같은 줄)', min: 0, max: 7, step: 1, value: values.scene },
  { key: 'wide', label: '넷씩 셈하기 (0 하나씩 · 1 넷씩)', min: 0, max: 1, step: 1, value: values.wide },
  { key: 'layout', label: '자료의 놓임 (0 입자마다 한 덩어리 · 1 갈래별로)', min: 0, max: 1, step: 1, value: values.layout },
  { key: 'data', label: '가지: 값의 차례 (0 뒤섞였다 · 1 줄 세웠다)', min: 0, max: 1, step: 1, value: values.data },
  { key: 'serial', label: '암달: 나눌 수 없는 몫 (%)', min: 0, max: 50, step: 1, value: values.serial },
  { key: 'chunk', label: '나눠 주기: 한 번에 주는 줄 수 (0 미리 넷으로 나눈다)', min: 0, max: 24, step: 1, value: values.chunk },
  { key: 'seed', label: '경쟁: 차례가 섞이는 모양', min: 1, max: 8, step: 1, value: values.seed },
  { key: 'lock', label: '경쟁: 잠그기 (0 안 잠근다 · 1 잠근다)', min: 0, max: 1, step: 1, value: values.lock },
  { key: 'pad', label: '같은 줄: 수 사이를 띄우기 (0 붙어 있다 · 1 띄웠다)', min: 0, max: 1, step: 1, value: values.pad },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 넷씩 셈하기
  layout: { scene: 1 }, // 자료의 놓임
  mask: { scene: 2 }, // 가지와 마스크
  threads: { scene: 3 }, // 스레드
  amdahl: { scene: 4 }, // 암달의 법칙
  share: { scene: 5 }, // 나눠 주기
  race: { scene: 6 }, // 경쟁
  line: { scene: 7 }, // 같은 줄
  free: {},
}

export function setParam(key: string, value: number): void {
  if (!(key in values)) return
  const k = key as keyof typeof values
  if ((k === 'seed' || k === 'lock' || k === 'scene') && values[k] !== value) told = clock
  values[k] = value
}

let canvasRef: HTMLCanvasElement
let deviceRef: GPUDevice
let gpuRef: GpuContext
let d: Draw | null = null
let last = 0
let clock = 0
let told = 0 // 경쟁 장면이 다시 시작한 때

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  canvasRef = canvas
  deviceRef = device
  gpuRef = gpu
  last = clock = told = 0
  pool = null
  running = false
  wall.clear()
  line = null
  shown = null
}

type Lines = [string, string]
const area = (dr: Draw): Box => {
  const top = under(dr, 2)
  return { x: 12 * dr.dpr, y: top, w: dr.w - 24 * dr.dpr, h: dr.h - top - 10 * dr.dpr }
}
const PANEL: Color = [0.075, 0.085, 0.12]
/** 가로로 긴 판인가 (좁은 화면에서는 그림이 낮고 넓다). 그러면 좌우로 나눈다. */
const flat = (b: Box) => b.w > b.h * 1.15
const TEAM: readonly Color[] = [COLORS.blue, COLORS.red, COLORS.green, COLORS.yellow, COLORS.purple, [0.4, 0.85, 0.85], [1, 0.6, 0.3], [0.8, 0.8, 0.8]]
const short = (v: number) => (v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2))

// ── 재기 ─────────────────────────────────────────────────
// 브라우저의 시계는 0.1밀리초까지만 알려 준다. 충분히 길어질 때까지 되풀이해서 나눈다
function timeIt(run: () => unknown): number {
  let best = Infinity
  for (let round = 0; round < 2; round++) {
    let reps = 1
    for (;;) {
      const t0 = performance.now()
      for (let k = 0; k < reps; k++) run()
      const spent = performance.now() - t0
      if (spent >= 8) {
        best = Math.min(best, spent / reps)
        break
      }
      reps *= 4
    }
  }
  return best
}
const SMALL = 16384
const BIG = 1 << 20
const [A, B, C, MIXED, SORTED] = [0, BIG * 4, BIG * 8, BIG * 12, BIG * 16] // 메모리 안의 자리 (바이트)
let K: Kernels | null | undefined // null 이면 이 브라우저가 SIMD 를 모른다
function wasm(): Kernels | null {
  if (K !== undefined) return K
  try {
    K = kernels(320)
  } catch {
    return (K = null)
  }
  const f = new Float32Array(K.memory.buffer)
  let state = 12345
  for (let i = 0; i < BIG; i++) {
    f[i] = Math.sin(i * 0.37) * 3
    f[BIG + i] = Math.cos(i * 0.11) * 4
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    f[BIG * 3 + i] = f[BIG * 4 + i] = (state >>> 0) / 4294967296
  }
  f.subarray(BIG * 4, BIG * 5).sort()
  return K
}
const timed = new Map<string, number>() // 이름 → 한 번에 걸린 밀리초
let apart: { all: Float32Array; x: Float32Array; vx: Float32Array } | null = null
const JOBS: Record<string, () => number | null> = {
  'small.one': () => wasm() && timeIt(() => K!.lengthOne(A, B, C, SMALL * 4)),
  'small.four': () => wasm() && timeIt(() => K!.lengthFour(A, B, C, SMALL * 4)),
  'big.one': () => wasm() && timeIt(() => K!.lengthOne(A, B, C, BIG * 4)),
  'big.four': () => wasm() && timeIt(() => K!.lengthFour(A, B, C, BIG * 4)),
  'mixed.branch': () => wasm() && timeIt(() => K!.keepBranch(MIXED, BIG * 4, 0.5)),
  'mixed.times': () => wasm() && timeIt(() => K!.keepTimes(MIXED, BIG * 4, 0.5)),
  'mixed.four': () => wasm() && timeIt(() => K!.keepFour(MIXED, BIG * 4, 0.5)),
  'sorted.branch': () => wasm() && timeIt(() => K!.keepBranch(SORTED, BIG * 4, 0.5)),
  'sorted.times': () => wasm() && timeIt(() => K!.keepTimes(SORTED, BIG * 4, 0.5)),
  'sorted.four': () => wasm() && timeIt(() => K!.keepFour(SORTED, BIG * 4, 0.5)),
  'layout.together': () => {
    apart ??= { all: new Float32Array(BIG * FIELDS).fill(1), x: new Float32Array(BIG), vx: new Float32Array(BIG).fill(1) }
    return timeIt(() => stepTogether(apart!.all, 0.001))
  },
  'layout.apart': () => timeIt(() => stepApart(apart!.x, apart!.vx, 0.001)),
}
/** 이름들 가운데 아직 재지 않은 것 하나를 잰다. 다 쟀으면 true. */
function measure(names: readonly string[]): boolean {
  const name = names.find((n) => !timed.has(n))
  if (!name) return true
  timed.set(name, JOBS[name]!() || 0)
  return false
}
/** 가로 막대들. 가장 긴 것이 폭을 채운다. */
function bars(dr: Draw, b: Box, items: readonly { name: string; value: number | undefined; color: Color; unit: string }[]): void {
  rect(dr, b, PANEL)
  const top = items.reduce((m, it) => Math.max(m, it.value ?? 0), 1e-9)
  const row = b.h / items.length
  items.forEach((it, k) => {
    const y = b.y + k * row
    if (it.value) rect(dr, { x: b.x, y: y + row * 0.52, w: Math.max(2, (it.value / top) * b.w), h: row * 0.36 }, it.color)
    dr.label(b.x + 6 * dr.dpr, y + row * 0.26, `${it.name} · ${it.value === undefined ? '재는 중' : it.value ? `${short(it.value)}${it.unit}` : '이 브라우저는 SIMD 를 모른다'}`, COLORS.text, 'l', 0.8)
  })
}

// ── 0: 넷씩 셈하기 ───────────────────────────────────────
function drawLanes(dr: Draw): Lines {
  const done = measure(['small.one', 'small.four', 'big.one', 'big.four'])
  const a = area(dr)
  const [top, bottom] = split(a, flat(a) ? 0.46 : 0.3, 12 * dr.dpr)
  rect(dr, top, PANEL)
  const wide = values.wide ? 4 : 1
  const cells = 16
  const size = Math.min((top.w - 40 * dr.dpr) / cells, top.h / 5.6)
  const x0 = top.x + 32 * dr.dpr + (top.w - 40 * dr.dpr - size * cells) / 2
  // 한 걸음에 0.3초. 다 하면 잠깐 쉬고 다시 한다
  const beats = cells / wide + 4
  const beat = Math.floor((clock / 0.3) % beats)
  const at = Math.min(beat, cells / wide) * wide
  const up = top.y + (top.h - size * 5.2) / 2
  const rowY = [up, up + size * 1.25, up + size * 3.1]
  ;['a', 'b', '길이'].forEach((t, r) => dr.label(x0 - 8 * dr.dpr, rowY[r]! + size / 2, t, COLORS.dim, 'r', 0.8))
  for (let i = 0; i < cells; i++) {
    const x = x0 + i * size
    const live = i >= at && i < at + wide && at < cells
    for (const r of [0, 1]) rect(dr, { x: x + 1.5, y: rowY[r]!, w: size - 3, h: size - 3 }, live ? (r ? COLORS.blue : COLORS.red) : fade(r ? COLORS.blue : COLORS.red, 0.3))
    rect(dr, { x: x + 1.5, y: rowY[2]!, w: size - 3, h: size - 3 }, i < at ? COLORS.green : live ? COLORS.yellow : [0.16, 0.18, 0.24])
  }
  if (at < cells) {
    const [l, r] = [x0 + at * size, x0 + (at + wide) * size]
    frameBox(dr, { x: l, y: rowY[0]! - 3, w: r - l, h: rowY[2]! + size - rowY[0]! + 3 }, COLORS.yellow, 2)
    dr.label((l + r) / 2, rowY[2]! + size + 11 * dr.dpr, '명령 한 번', COLORS.yellow, 'c', 0.78)
  }
  const per = (name: string, n: number) => (timed.has(name) ? (timed.get(name)! * 1e6) / n : undefined)
  bars(dr, bottom, [
    { name: '작은 배열 · 하나씩', value: per('small.one', SMALL), color: COLORS.red, unit: '나노초 (값 하나에)' },
    { name: '작은 배열 · 넷씩', value: per('small.four', SMALL), color: COLORS.green, unit: '나노초' },
    { name: '큰 배열 · 하나씩', value: per('big.one', BIG), color: COLORS.red, unit: '나노초' },
    { name: '큰 배열 · 넷씩', value: per('big.four', BIG), color: COLORS.green, unit: '나노초' },
  ])
  const gain = (s: string) => (timed.get(`${s}.one`) && timed.get(`${s}.four`) ? (timed.get(`${s}.one`)! / timed.get(`${s}.four`)!).toFixed(1) : '?')
  return [
    values.wide ? '넷씩 · 명령 한 번이 네 칸을 한꺼번에 셈한다' : '하나씩 · 명령 한 번이 한 칸을 셈한다',
    K === null ? '이 브라우저는 SIMD 를 모른다' : !done ? '이 기기에서 재는 중' : `작은 배열 (${SMALL.toLocaleString()}개)에서 넷씩이 ${gain('small')}배 빠르다 · 큰 배열 (100만 개)에서는 ${gain('big')}배`,
  ]
}

// ── 1: 자료의 놓임 ───────────────────────────────────────
const FIELD_NAMES = ['x', 'y', 'z', 'vx', 'vy', 'vz', 'm', '']
function drawLayout(dr: Draw): Lines {
  const done = measure(['layout.together', 'layout.apart'])
  const a = area(dr)
  const [top, bottom] = split(a, flat(a) ? 0.56 : 0.4, 12 * dr.dpr)
  rect(dr, top, PANEL)
  const cells = 32
  const size = Math.min((top.w - 16 * dr.dpr) / cells, top.h / 6)
  const x0 = top.x + (top.w - size * cells) / 2
  const strip = (y: number, color: (i: number) => Color, name: (i: number) => string) => {
    for (let i = 0; i < cells; i++) {
      rect(dr, { x: x0 + i * size + 1, y, w: size - 2, h: size * 1.5 }, color(i))
      if (size > 9 * dr.dpr && name(i)) dr.label(x0 + (i + 0.5) * size, y + size * 0.75, name(i), [0.05, 0.06, 0.09], 'c', 0.62)
    }
  }
  const bracket = (y: number, text: string) => {
    dr.line(x0, y, x0 + 16 * size, y, COLORS.yellow, 2)
    dr.line(x0, y, x0, y - 5 * dr.dpr, COLORS.yellow, 2)
    dr.line(x0 + 16 * size, y, x0 + 16 * size, y - 5 * dr.dpr, COLORS.yellow, 2)
    dr.label(x0 + 8 * size, y + 10 * dr.dpr, text, COLORS.yellow, 'c', 0.78)
  }
  const y1 = top.y + top.h * 0.2
  if (values.layout === 0) {
    // 입자마다 여덟 칸. 쓰는 것은 x 와 vx 뿐이다
    strip(y1, (i) => (i % FIELDS === 0 ? COLORS.red : i % FIELDS === 3 ? COLORS.blue : [0.22, 0.25, 0.32]), (i) => (i < FIELDS ? FIELD_NAMES[i]! : ''))
    for (let p = 0; p < cells / FIELDS; p++) dr.label(x0 + (p * FIELDS + FIELDS / 2) * size, y1 - 9 * dr.dpr, `입자 ${p + 1}`, COLORS.dim, 'c', 0.74)
    bracket(y1 + size * 1.5 + 8 * dr.dpr, '캐시 한 줄 (16칸) · 쓰는 값은 4칸')
  } else {
    strip(y1, () => COLORS.red, () => '')
    dr.label(x0, y1 - 9 * dr.dpr, 'x 만 모은 배열', COLORS.dim, 'l', 0.74)
    bracket(y1 + size * 1.5 + 8 * dr.dpr, '캐시 한 줄 (16칸) · 16칸을 다 쓴다')
    const y2 = y1 + size * 1.5 + 44 * dr.dpr
    strip(y2, () => COLORS.blue, () => '')
    dr.label(x0, y2 - 9 * dr.dpr, 'vx 만 모은 배열', COLORS.dim, 'l', 0.74)
  }
  bars(dr, bottom, [
    { name: '입자마다 한 덩어리', value: timed.get('layout.together'), color: COLORS.red, unit: '밀리초' },
    { name: '갈래별로', value: timed.get('layout.apart'), color: COLORS.green, unit: '밀리초' },
  ])
  const [t, s] = [timed.get('layout.together'), timed.get('layout.apart')]
  return [
    values.layout ? '갈래별로 · 같은 값끼리 붙어 있다 · 네 칸을 한 번에 집을 수 있다' : '입자마다 한 덩어리 · x 다음 x 는 여덟 칸 뒤에 있다',
    !done || !t || !s ? '이 기기에서 재는 중' : `입자 100만 개의 x 에 vx 를 더한다 · 갈래별로가 ${(t / s).toFixed(1)}배 빠르다`,
  ]
}

// ── 2: 가지와 마스크 ─────────────────────────────────────
const SAMPLE = [0.83, 0.12, 0.67, 0.41, 0.95, 0.08, 0.29, 0.74]
function drawMask(dr: Draw): Lines {
  const kind = values.data ? 'sorted' : 'mixed'
  const done = measure([`${kind}.branch`, `${kind}.times`, `${kind}.four`])
  const a = area(dr)
  const [top, bottom] = split(a, flat(a) ? 0.54 : 0.5, 12 * dr.dpr)
  rect(dr, top, PANEL)
  // 자리가 좁으면 한 묶음(넷)만 보인다
  const list = (values.data ? [...SAMPLE].sort((p, q) => p - q) : SAMPLE).slice(0, flat(a) ? 4 : 8)
  const span = list.length + (list.length > 4 ? 0.4 : 0)
  const w = Math.min((top.w - 64 * dr.dpr) / span, 52 * dr.dpr)
  const x0 = top.x + 58 * dr.dpr + (top.w - 64 * dr.dpr - w * span) / 2
  const row = top.h / 5
  const X = (i: number) => x0 + i * w + (i >= 4 ? 0.4 * w : 0)
  ;['값', '0.5보다 큰가', '남은 값'].forEach((t, r) => dr.label(x0 - 8 * dr.dpr, top.y + row * (r + 0.9), t, COLORS.dim, 'r', 0.76))
  let sum = 0
  list.forEach((v, i) => {
    const keep = v > 0.5
    if (keep) sum += v
    const box = (r: number, color: Color) => rect(dr, { x: X(i) + 1.5, y: top.y + row * (r + 0.55), w: w - 3, h: row * 0.7 }, color)
    box(0, [0.16, 0.18, 0.24])
    dr.label(X(i) + w / 2, top.y + row * 0.9, v.toFixed(2), COLORS.text, 'c', 0.74)
    box(1, keep ? COLORS.yellow : [0.1, 0.11, 0.15])
    dr.label(X(i) + w / 2, top.y + row * 1.9, keep ? '1111' : '0000', keep ? [0.05, 0.06, 0.09] : COLORS.dim, 'c', 0.66)
    box(2, keep ? fade(COLORS.green, 0.85) : [0.1, 0.11, 0.15])
    dr.label(X(i) + w / 2, top.y + row * 2.9, keep ? v.toFixed(2) : '0', keep ? [0.05, 0.06, 0.09] : COLORS.dim, 'c', 0.74)
  })
  for (let g = 0; g < list.length; g += 4) frameBox(dr, { x: X(g) - 2, y: top.y + row * 0.45, w: 4 * w + 4, h: row * 2.9 }, COLORS.axis, 1)
  dr.label(top.x + top.w / 2, top.y + row * 4.1, `모두 더한다 → ${sum.toFixed(2)}`, COLORS.text, 'c', 0.82)
  bars(dr, bottom, [
    { name: '가지 · 값마다 묻는다', value: timed.get(`${kind}.branch`), color: COLORS.red, unit: '밀리초' },
    { name: '곱해서 고르기 · 묻지 않는다', value: timed.get(`${kind}.times`), color: COLORS.yellow, unit: '밀리초' },
    { name: '넷씩 마스크', value: timed.get(`${kind}.four`), color: COLORS.green, unit: '밀리초' },
  ])
  const [br, four] = [timed.get(`${kind}.branch`), timed.get(`${kind}.four`)]
  return [
    values.data ? '줄 세운 값 100만 개 · 가지가 한쪽으로만 간다' : '뒤섞인 값 100만 개 · 가지가 어느 쪽으로 갈지 알 수 없다',
    K === null ? '이 브라우저는 SIMD 를 모른다' : !done || !br || !four ? '이 기기에서 재는 중' : `0.5보다 큰 값만 더한다 · 넷씩 마스크가 가지보다 ${(br / four).toFixed(0)}배 빠르다`,
  ]
}

// ── 3: 스레드 ────────────────────────────────────────────
const SHOT = { w: 600, h: 400, limit: 1500, chunk: 4 }
const CORES = Math.max(1, Math.min(navigator.hardwareConcurrency || 4, 8))
const COUNTS = [1, 2, 4, 8].filter((k) => k < CORES).concat(CORES)
let pool: Pool | null = null
let running = false
const wall = new Map<number, number>() // 일꾼 수 → 가장 빨랐던 시간
let line: { use: number; record: boolean }[] | null = null
let shown: { done: Done; use: number; rgba: Uint8ClampedArray<ArrayBuffer> } | null = null
const tint = (image: Uint16Array, owner: (y: number) => number, w: number, limit: number) => {
  const rgba = new Uint8ClampedArray(image.length * 4)
  for (let i = 0; i < image.length; i++) {
    const n = image[i]!
    const who = TEAM[owner(Math.floor(i / w)) % TEAM.length]!
    const c = n >= limit ? mix(who, [0, 0, 0], 0.72) : mix(mix(who, [0, 0, 0], 0.35), [1, 1, 1], Math.min(1, Math.sqrt(n / 60)) * 0.75)
    rgba[i * 4] = c[0] * 255
    rgba[i * 4 + 1] = c[1] * 255
    rgba[i * 4 + 2] = c[2] * 255
    rgba[i * 4 + 3] = 255
  }
  return rgba
}
function pump(): void {
  // 처음 한 번은 몸풀기다 (일꾼이 뜨고 코드가 데워진다). 그다음 일꾼 수마다 두 번씩 잰다
  line ??= [{ use: CORES, record: false }, ...COUNTS.flatMap((use) => [{ use, record: true }, { use, record: true }])]
  if (running || !line.length) return
  pool ??= new Pool(CORES)
  const job = line.shift()!
  const mine = pool
  running = true
  void pool.run(job.use, SHOT.w, SHOT.h, SHOT.limit, SHOT.chunk).then((done) => {
    if (pool !== mine) return // 그사이에 장을 떠났다
    running = false
    if (job.record) wall.set(job.use, Math.min(wall.get(job.use) ?? Infinity, done.wall))
    shown = { done, use: job.use, rgba: tint(done.image, (y) => done.owner[y]!, SHOT.w, SHOT.limit) }
  })
}
function drawThreads(dr: Draw): Lines {
  pump()
  const a = area(dr)
  const [top, bottom] = split(a, 0.46, (flat(a) ? 14 : 30) * dr.dpr)
  const pic = fit(top, SHOT.w / SHOT.h)
  if (shown) dr.image('shot', shown.rgba, SHOT.w, SHOT.h, pic)
  else rect(dr, pic, PANEL)
  frameBox(dr, pic, COLORS.axis, 1)
  const b: Box = { x: bottom.x + 30 * dr.dpr, y: bottom.y, w: bottom.w - 40 * dr.dpr, h: bottom.h - 20 * dr.dpr }
  const c = chart(dr, b, [0.5, CORES + 0.5], [0, CORES + 0.5], COUNTS)
  for (const k of COUNTS) {
    dr.label(c.X(k), b.y + b.h + 11 * dr.dpr, `${k}명`, COLORS.dim, 'c', 0.74)
    dr.label(b.x - 5 * dr.dpr, c.Y(k), `${k}배`, COLORS.dim, 'r', 0.72)
  }
  dr.label(b.x + 4 * dr.dpr, b.y + 9 * dr.dpr, '혼자 할 때보다 몇 배 빠른가 · 흐린 줄은 일꾼 수만큼', COLORS.dim, 'l', 0.74)
  dr.line(c.X(1), c.Y(1), c.X(CORES), c.Y(CORES), fade(COLORS.dim, 0.6), 1.5)
  const one = wall.get(1)
  const got = COUNTS.filter((k) => one && wall.has(k)).map((k) => [k, one! / wall.get(k)!] as const)
  c.curve(got, COLORS.blue, 2.5)
  for (const [k, s] of got) dr.circle(c.X(k), c.Y(s), 4, COLORS.blue)
  const left = line?.length ?? 1
  return [
    `이 기기가 알려 준 논리 코어 ${navigator.hardwareConcurrency || '?'}개 · ${left || running ? `일꾼 ${shown?.use ?? CORES}명으로 그리는 중` : '다 쟀다 · 색은 그 줄을 그린 일꾼'}`,
    one ? COUNTS.filter((k) => wall.has(k)).map((k) => (k === 1 ? `1명 ${one.toFixed(0)}밀리초` : `${k}명 ${wall.get(k)!.toFixed(0)} (${(one / wall.get(k)!).toFixed(1)}배)`)).join(' · ') : '일꾼을 깨우는 중',
  ]
}

// ── 4: 암달의 법칙 ───────────────────────────────────────
function drawAmdahl(dr: Draw): Lines {
  const top = under(dr, 2)
  const b: Box = { x: 40 * dr.dpr, y: top + 6 * dr.dpr, w: dr.w - 54 * dr.dpr, h: dr.h - top - 36 * dr.dpr }
  const ticks = [0, 2, 4, 6, 8, 10]
  const c = chart(dr, b, [0, 10], [0, 10], ticks)
  for (const e of ticks) {
    dr.line(c.X(e), b.y, c.X(e), b.y + b.h, COLORS.grid, 1)
    dr.label(c.X(e), b.y + b.h + 11 * dr.dpr, `${2 ** e}`, COLORS.dim, 'c', 0.72)
    dr.label(b.x - 5 * dr.dpr, c.Y(e), `${2 ** e}배`, COLORS.dim, 'r', 0.72)
  }
  dr.label(b.x + b.w, b.y + b.h + 24 * dr.dpr, '코어의 수', COLORS.dim, 'r', 0.78)
  const p = 1 - values.serial / 100
  const curve = (f: (cores: number) => number) => Array.from({ length: 101 }, (_, k) => [k / 10, Math.log2(f(2 ** (k / 10)))] as const)
  c.curve(curve((n) => n), fade(COLORS.dim, 0.6), 1.5)
  c.curve(curve((n) => gustafson(p, n)), COLORS.green, 2)
  c.curve(curve((n) => amdahl(p, n)), COLORS.blue, 3)
  if (values.serial) {
    const cap = Math.log2(100 / values.serial)
    for (let k = 0; k < 20; k += 2) dr.line(c.X(k / 2), c.Y(cap), c.X((k + 1) / 2), c.Y(cap), COLORS.yellow, 2)
    dr.label(c.X(9.9), c.Y(cap) - 9 * dr.dpr, `넘지 못하는 줄 ${short(100 / values.serial)}배`, COLORS.yellow, 'r', 0.8)
  }
  return [
    `나눌 수 없는 몫 ${values.serial}% · 코어 8개에 ${amdahl(p, 8).toFixed(1)}배 · 64개에 ${amdahl(p, 64).toFixed(1)}배${values.serial ? ` · 끝없이 늘려도 ${short(100 / values.serial)}배` : ''}`,
    `초록: 코어만큼 일을 키우면 · 8개로 같은 시간에 ${gustafson(p, 8).toFixed(1)}배의 일을 한다`,
  ]
}

// ── 5: 나눠 주기 ─────────────────────────────────────────
const MINI = { w: 144, h: 96, limit: 300, workers: 4 }
let mini: { image: Uint16Array; cost: Float64Array; ideal: number; worst: number } | null = null
const tinted = new Map<number, Uint8ClampedArray<ArrayBuffer>>()
function drawShare(dr: Draw): Lines {
  if (!mini) {
    const image = rows(0, MINI.h, MINI.w, MINI.h, MINI.limit)
    const cost = new Float64Array(MINI.h)
    for (let i = 0; i < image.length; i++) cost[Math.floor(i / MINI.w)]! += image[i]!
    const ends = (plan: ReturnType<typeof schedule>) => Math.max(...plan.map((jobs) => jobs[jobs.length - 1]?.to ?? 0))
    mini = { image, cost, ideal: cost.reduce((s, v) => s + v, 0) / MINI.workers, worst: ends(schedule(cost, MINI.workers, 0)) }
  }
  const plan = schedule(mini.cost, MINI.workers, values.chunk)
  const a = area(dr)
  const [top, bottom] = split(a, 0.46, (flat(a) ? 10 : 26) * dr.dpr)
  const pic = fit(top, MINI.w / MINI.h)
  if (!tinted.has(values.chunk)) {
    const owner = new Uint8Array(MINI.h)
    plan.forEach((jobs, w) => jobs.forEach((j) => owner.fill(w, j.first, j.first + j.count)))
    tinted.set(values.chunk, tint(mini.image, (y) => owner[y]!, MINI.w, MINI.limit))
  }
  dr.image('mini', tinted.get(values.chunk)!, MINI.w, MINI.h, pic)
  frameBox(dr, pic, COLORS.axis, 1)
  rect(dr, bottom, PANEL)
  const row = bottom.h / MINI.workers
  const X = (t: number) => bottom.x + 44 * dr.dpr + (t / mini!.worst) * (bottom.w - 52 * dr.dpr)
  let end = 0
  plan.forEach((jobs, w) => {
    dr.label(bottom.x + 38 * dr.dpr, bottom.y + (w + 0.5) * row, `일꾼 ${w + 1}`, COLORS.dim, 'r', 0.76)
    for (const j of jobs) {
      rect(dr, { x: X(j.from) + 0.5, y: bottom.y + (w + 0.24) * row, w: Math.max(1, X(j.to) - X(j.from) - 1), h: row * 0.52 }, TEAM[w]!)
      end = Math.max(end, j.to)
    }
  })
  dr.line(X(mini.ideal), bottom.y, X(mini.ideal), bottom.y + bottom.h, COLORS.text, 1.5)
  dr.label(X(mini.ideal) + 4 * dr.dpr, bottom.y + 8 * dr.dpr, '고르게 나눴다면', COLORS.text, 'l', 0.72)
  dr.line(X(end), bottom.y, X(end), bottom.y + bottom.h, COLORS.yellow, 2)
  const pieces = plan.reduce((s, jobs) => s + jobs.length, 0)
  return [
    `${values.chunk ? `${values.chunk}줄씩 · 손이 빈 일꾼이 다음 덩이를 가져간다` : '미리 넷으로 똑같이 나눴다 · 줄 수는 같고 무게는 다르다'}`,
    `끝나는 때가 가장 좋을 때의 ${(end / mini.ideal).toFixed(2)}배 · 덩이 ${pieces}개를 주고받았다 (셈으로 흉내 낸 것)`,
  ]
}

// ── 6: 경쟁 ──────────────────────────────────────────────
const TIMES = 3
const many = new Map<string, number>()
function drawRace(dr: Draw): Lines {
  const locked = !!values.lock
  const log: { who: number; step: number; held: number; shared: number }[] = []
  const final = race(TIMES, values.seed * 7919, locked, (who, step, held, shared) => log.push({ who, step, held, shared }))
  const key = `${values.seed}${locked}`
  if (!many.has(key)) many.set(key, race(1000, values.seed * 7919, locked))
  const a = area(dr)
  rect(dr, a, PANEL)
  // 한 걸음에 0.35초씩 드러난다
  const seen = Math.min(log.length, Math.floor((clock - told) / 0.35))
  const lostAt = log.map((e, k) => e.step === 2 && e.shared <= (k ? log[k - 1]!.shared : 0)) // 쓴 뒤에도 수가 늘지 않았다: 남이 올린 것을 덮었다
  const dark: Color = [0.05, 0.06, 0.09]
  if (flat(a)) {
    // 낮고 넓은 판: 시간이 왼쪽에서 오른쪽으로 흐른다. 글자를 줄여 적는다
    const x0 = a.x + 44 * dr.dpr
    const w = (a.w - 50 * dr.dpr) / log.length
    const rows = [a.y + a.h * 0.22, a.y + a.h * 0.5, a.y + a.h * 0.78]
    const h = Math.min(a.h * 0.22, 26 * dr.dpr)
    dr.label(x0 - 6 * dr.dpr, rows[0]!, '가', COLORS.red, 'r', 0.9)
    dr.label(x0 - 6 * dr.dpr, rows[1]!, '함께', COLORS.text, 'r', 0.8)
    dr.label(x0 - 6 * dr.dpr, rows[2]!, '나', COLORS.blue, 'r', 0.9)
    for (let k = 0; k < seen; k++) {
      const e = log[k]!
      const lost = lostAt[k]!
      const x = x0 + (k + 0.5) * w
      const y = rows[e.who ? 2 : 0]!
      rect(dr, { x: x - w / 2 + 1, y: y - h / 2, w: w - 2, h }, fade(lost ? COLORS.yellow : e.who ? COLORS.blue : COLORS.red, lost ? 0.9 : e.step === 2 ? 0.55 : 0.22))
      dr.label(x, y, e.step === 0 ? `읽${e.held}` : e.step === 1 ? '+1' : `쓴${e.held}`, lost ? dark : COLORS.text, 'c', 0.78)
      if (e.step === 2) dr.label(x, rows[1]!, `${e.shared}`, lost ? COLORS.yellow : COLORS.text, 'c', 0.95)
      else dr.circle(x, rows[1]!, 1.5, COLORS.dim)
    }
  } else {
    const row = Math.min(a.h / (log.length + 1.6), 30 * dr.dpr)
    const col = [a.x + a.w * 0.2, a.x + a.w * 0.5, a.x + a.w * 0.8]
    const head = a.y + row * 0.7
    dr.label(col[0]!, head, '스레드 가', COLORS.red, 'c', 0.84)
    dr.label(col[1]!, head, '함께 쓰는 수', COLORS.text, 'c', 0.84)
    dr.label(col[2]!, head, '스레드 나', COLORS.blue, 'c', 0.84)
    for (let k = 0; k < seen; k++) {
      const e = log[k]!
      const lost = lostAt[k]!
      const y = a.y + row * (k + 1.7)
      const text = e.step === 0 ? `읽는다 ${e.held}` : e.step === 1 ? `더한다 ${e.held}` : `쓴다 ${e.held}`
      const x = col[e.who ? 2 : 0]!
      rect(dr, { x: x - a.w * 0.15, y: y - row * 0.4, w: a.w * 0.3, h: row * 0.8 }, fade(lost ? COLORS.yellow : e.who ? COLORS.blue : COLORS.red, lost ? 0.9 : e.step === 2 ? 0.55 : 0.22))
      dr.label(x, y, lost ? `${text} · 덮어썼다` : text, lost ? dark : COLORS.text, 'c', 0.76)
      if (e.step === 2) dr.label(col[1]!, y, `${e.shared}`, lost ? COLORS.yellow : COLORS.text, 'c', 0.95)
      else dr.circle(col[1]!, y, 1.5, COLORS.dim)
    }
  }
  return [
    locked ? `세 걸음을 묶어 잠갔다 · 둘이 세 번씩 올려 ${final}이 됐다` : `둘이 세 번씩 올렸다 · 6이어야 하는데 ${final}${final === 6 ? ' · 이번에는 운이 좋았다' : '이다'}`,
    `1,000번씩 올리면 2,000이어야 하는데 ${many.get(key)!.toLocaleString()}${locked ? ' · 맞다' : '이다'} (셈으로 흉내 낸 것)`,
  ]
}

// ── 7: 같은 줄 ───────────────────────────────────────────
function drawLine(dr: Draw): Lines {
  const a = area(dr)
  rect(dr, a, PANEL)
  const padded = !!values.pad
  const beat = Math.floor(clock / 0.7)
  const turn = beat % 2 // 지금 쓰는 코어
  const cells = 16
  const size = Math.min((a.w - 24 * dr.dpr) / cells, 22 * dr.dpr, a.h / 9)
  const x0 = a.x + (a.w - size * cells) / 2
  const strip = (y: number, mark: readonly (Color | null)[], alive: boolean) => {
    for (let i = 0; i < cells; i++) rect(dr, { x: x0 + i * size + 1, y, w: size - 2, h: size * 1.3 }, mark[i] ? fade(mark[i]!, alive ? 1 : 0.25) : alive ? [0.2, 0.23, 0.3] : [0.11, 0.12, 0.16])
    if (!alive) dr.line(x0, y + size * 0.65, x0 + cells * size, y + size * 0.65, fade(COLORS.red, 0.8), 2)
  }
  const both: (Color | null)[] = Array.from({ length: cells }, (_, i) => (i === 0 ? COLORS.red : i === 1 ? COLORS.blue : null))
  const only = (k: number): (Color | null)[] => Array.from({ length: cells }, (_, i) => (i === 0 ? (k ? COLORS.blue : COLORS.red) : null))
  const rowH = a.h / 2
  for (const k of [0, 1]) {
    const y = a.y + k * rowH + rowH * 0.36
    const writing = padded || turn === k
    dr.label(x0, y - 10 * dr.dpr, `코어 ${k + 1}의 캐시 · ${k ? '파란' : '붉은'} 수를 올린다`, k ? COLORS.blue : COLORS.red, 'l', 0.82)
    strip(y, padded ? only(k) : both, writing)
    dr.label(x0, y + size * 1.3 + 10 * dr.dpr, padded ? '자기 줄을 계속 쥐고 있다' : writing ? '줄을 쥐고 쓴다' : '줄을 빼앗겼다 · 다시 가져와야 쓴다', writing ? COLORS.text : COLORS.dim, 'l', 0.78)
  }
  if (!padded) {
    const [ya, yb] = [a.y + rowH * 0.36 + size * 1.3 + 4 * dr.dpr, a.y + rowH * 1.36 - 4 * dr.dpr]
    const x = x0 + cells * size * 0.86
    if (turn) dr.arrow(x, ya, x, yb, COLORS.yellow, 2.5)
    else dr.arrow(x, yb, x, ya, COLORS.yellow, 2.5)
    dr.label(x - 10 * dr.dpr, (ya + yb) / 2, '줄 하나가 통째로 건너간다', COLORS.yellow, 'r', 0.78)
  }
  return [
    padded ? '수 사이를 띄워 줄을 갈랐다 · 서로 방해하지 않는다' : `서로 다른 수인데 같은 줄에 있다 · 쓸 때마다 줄을 빼앗아 온다 (${beat}번)`,
    '그림으로 보인 것이다 · 이 사이트에서는 스레드끼리 메모리를 함께 쓸 수 없어 재지 못한다',
  ]
}

export function frame(time: number): void {
  clock += Math.max(0, Math.min(time - last, 0.05))
  last = time
  d ??= createDraw(canvasRef, deviceRef, gpuRef)
  d.begin()
  const [a, b] = [drawLanes, drawLayout, drawMask, drawThreads, drawAmdahl, drawShare, drawRace, drawLine][values.scene]!(d)
  info(d, 0, a)
  info(d, 1, b)
  d.end()
}

export function dispose(): void {
  pool?.close()
  pool = null
  running = false
  line = null
  d?.dispose()
  d = null
}
