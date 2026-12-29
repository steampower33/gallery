// GPU 병렬 알고리즘: 누적합과 기수 정렬.
//   steps.ts               그림에 쓰는 셈 (글 끝에 실린다)
//   show.wgsl              정렬한 열쇠를 점으로 보이기
//   ../_shared/sorter.wgsl  진짜 GPU 정렬 (글 끝에 실린다)
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import { createFullscreen, type Fullscreen } from '../_shared/fullscreen'
import { createSorter, SORTER_CODE, type Sorter } from '../_shared/sorter'
import { byDigit, doubling, oneByOne, upAndDown } from './steps'
import stepsCode from './steps.ts?raw'
import showCode from './show.wgsl?raw'
import notesHtml from './notes.md'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{code}}', () => escapeHtml(stepsCode.trim())).replace('{{shader}}', () => escapeHtml(SORTER_CODE.trim()))

const values = {
  scene: 0, // 0 막대, 1 누적합, 2 골라내기, 3 세어 담기, 4 자리마다, 5 GPU
  method: 1, // 0 하나씩, 1 힐리스·스틸, 2 블렐로크
  size: 3, // 누적합 칸 수 (2의 몇 제곱)
  bits: 2,
  stable: 1,
  passes: 8,
  count: 18,
  again: 0,
  move: 1,
}

export const params: readonly ParamDef[] = [
  { key: 'scene', label: '장면 (0 막대 · 1 누적합 · 2 골라내기 · 3 세어 담기 · 4 자리마다 · 5 GPU)', min: 0, max: 5, step: 1, value: values.scene },
  { key: 'method', label: '누적합 (0 하나씩 · 1 거리 두 배 · 2 올라갔다 내려오기)', min: 0, max: 2, step: 1, value: values.method },
  { key: 'size', label: '누적합의 칸 수 (2의 몇 제곱)', min: 2, max: 4, step: 1, value: values.size },
  { key: 'bits', label: '한 번에 보는 비트 (막대)', min: 1, max: 4, step: 1, value: values.bits },
  { key: 'stable', label: '같은 숫자끼리 순서 지키기', min: 0, max: 1, step: 1, value: values.stable },
  { key: 'passes', label: '몇 번 옮겼나 (GPU)', min: 0, max: 8, step: 1, value: values.passes },
  { key: 'count', label: '열쇠의 수 (2의 몇 제곱, GPU)', min: 10, max: 20, step: 1, value: values.count },
  { key: 'again', label: '다시 섞기', min: 0, max: 9, step: 1, value: values.again },
  { key: 'move', label: '움직이기', min: 0, max: 1, step: 1, value: values.move },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 막대가 줄을 선다
  chain: { scene: 1, method: 0 }, // 앞의 답을 기다린다
  double: { scene: 1, method: 1 }, // 거리를 두 배씩
  tree: { scene: 1, method: 2 }, // 올라갔다 내려오기
  compact: { scene: 2 }, // 골라내기
  count: { scene: 3 }, // 세어 담기
  digits: { scene: 4 }, // 낮은 자리부터
  stable: { scene: 4, stable: 0 }, // 순서를 지키지 않으면
  gpu: { scene: 5, passes: 7 }, // GPU 에서
  many: { scene: 5, count: 20 }, // 백만 개
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

const DIGIT: Color[] = [COLORS.blue, COLORS.green, COLORS.yellow, COLORS.red]
const BOX: Color = [0.14, 0.16, 0.22, 1]
const LIT: Color = [0.24, 0.3, 0.42, 1]

let d: Draw | null = null
let fs: Fullscreen | null = null
let sorter: Sorter | null = null
let deviceRef: GPUDevice | null = null
let groups: GPUBindGroup[] = []
let shown = 0
let sorted = ''
let gpuMs = 0
let cpuMs = 0
let last = 0
let clock = 0
let seen = ''

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  deviceRef = device
  fs = createFullscreen(canvas, device, gpu, showCode, 4)
  d = createDraw(canvas, device, gpu)
  sorter = createSorter(device, 2 ** 20)
  groups = sorter.keys.map((buffer) => fs!.bindGroup([{ binding: 1, resource: { buffer } }]))
  sorted = seen = ''
  last = clock = gpuMs = cpuMs = 0
}

/** 늘 같은 것이 나오는 난수. */
function random(seed: number): () => number {
  let s = seed * 7919 + 17
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    let v = s ^ (s >>> 15)
    v = Math.imul(v, 0x2c1b3c6d) >>> 0
    return ((v ^ (v >>> 13)) >>> 0) / 2 ** 32
  }
}
const ease = (t: number) => t * t * (3 - 2 * t)
const clamp = (t: number) => Math.max(0, Math.min(1, t))
const mix = (a: number, b: number, t: number) => a + (b - a) * t

export function frame(time: number): void {
  if (!d || !fs) return
  const dt = values.move === 1 ? Math.min(Math.max(0, time - last), 0.1) : 0
  last = time
  const key = [values.scene, values.method, values.size, values.bits, values.stable, values.again].join()
  if (key !== seen) clock = 0
  seen = key
  clock += dt

  if (values.scene === 5) {
    // 그림 도구의 글자를 비우고 그 위에 그린다
    d.begin()
    d.end()
    gpuScene()
    return
  }
  fs.draw(new Float32Array(4), groups[0]!)
  d.begin()
  if (values.scene === 0) bars(d)
  else if (values.scene === 1) scan(d)
  else if (values.scene === 2) pick(d)
  else if (values.scene === 3) counting(d)
  else digits(d)
  d.end()
}

/** 왼쪽 위의 설명 두 줄. */
function info(g: Draw, a: string, b = ''): void {
  const at = (n: number) => ((g.compact ? 44 : 58) + n * (g.compact ? 15 : 23)) * g.dpr
  g.label(12 * g.dpr, at(0), a, COLORS.text, 'l')
  if (b) g.label(12 * g.dpr, at(1), b, COLORS.dim, 'l')
}
/** 그림을 그릴 칸. */
function area(g: Draw) {
  const top = (g.compact ? 74 : 110) * g.dpr
  const side = Math.max(14 * g.dpr, (g.w - 860 * g.dpr) / 2)
  const h = Math.min(g.h - top - (g.compact ? 8 : 40) * g.dpr, 560 * g.dpr)
  return { x: side, y: top + Math.max(0, g.h - top - h - 40 * g.dpr) * 0.35, w: g.w - side * 2, h }
}
function box(g: Draw, x: number, y: number, w: number, h: number, text: string, fill: Color, color: Color = COLORS.text): void {
  g.fill([x - w / 2, y - h / 2, x + w / 2, y - h / 2, x + w / 2, y + h / 2, x - w / 2, y + h / 2], fill)
  if (text) g.label(x, y, text, color)
}

// ---- 막대 ----

function bars(g: Draw): void {
  const n = g.compact ? 64 : 110
  const next = random(values.again + 1)
  const start = Array.from({ length: n }, () => Math.floor(next() * 256))
  const base = 2 ** values.bits
  const total = Math.ceil(8 / values.bits)
  // 판마다의 순서
  const orders = [start.map((_, i) => i)]
  for (let p = 0; p < total; p++) {
    const now = orders[p]!
    const { from } = byDigit(now.map((i) => start[i]!), (k) => Math.floor(k / base ** p) % base, base, values.stable === 1)
    orders.push(from.map((j) => now[j]!))
  }
  const t = values.move === 0 && clock === 0 ? total : (clock / 2.2) % (total + 1.2)
  const p = Math.min(Math.floor(t), total - 1)
  const moved = t >= total ? 1 : ease(clamp((t - p) * 1.7 - 0.35))
  const place = (order: number[]) => {
    const out = new Array<number>(n)
    order.forEach((i, at) => (out[i] = at))
    return out
  }
  const [a, b] = [place(orders[p]!), place(orders[p + 1]!)]
  const r = area(g)
  const w = r.w / n
  for (let i = 0; i < n; i++) {
    const v = start[i]!
    const x = r.x + (mix(a[i]!, b[i]!, moved) + 0.5) * w
    const h = ((v + 6) / 262) * r.h
    const now = Math.floor(v / base ** p) % base
    const color = t >= total ? hue(v / 256) : hue(now / base)
    const lift = Math.sin(moved * Math.PI) * 0.04 * r.h * (i % 2 ? 1 : 0.4)
    g.fill([x - w * 0.4, r.y + r.h - h - lift, x + w * 0.4, r.y + r.h - h - lift, x + w * 0.4, r.y + r.h - lift, x - w * 0.4, r.y + r.h - lift], color)
  }
  info(g, t >= total ? '줄을 다 섰다' : `${p + 1}번째 옮기기 / ${total}`, `8비트 숫자 ${n}개 · 한 번에 ${values.bits}비트씩 · 견주기 0번`)
}
const hue = (t: number): Color => {
  const c = [0.95, 0.62, 0.3].map((k) => 0.55 + 0.42 * Math.cos(6.2832 * (k + t * 0.85)))
  return [c[0]!, c[1]!, c[2]!, 1]
}

// ---- 누적합 ----

function scan(g: Draw): void {
  const n = 2 ** values.size
  const next = random(values.again + 3)
  const input = Array.from({ length: n }, () => 1 + Math.floor(next() * 8))
  const { rows, adds, steps: count } = values.method === 0 ? oneByOne(input) : values.method === 1 ? doubling(input) : upAndDown(input)
  const r = area(g)
  const gap = r.h / rows.length
  const h = Math.min(gap * 0.62, 34 * g.dpr)
  const w = Math.min((r.w / n) * 0.72, 62 * g.dpr)
  const cx = (i: number) => r.x + (r.w * (i + 0.5)) / n
  const cy = (k: number) => r.y + gap * (k + 0.5)
  const speed = values.method === 0 ? 0.45 : 1
  const at = (clock / speed) % (rows.length + 2) // 지금 몇째 줄까지 나왔는가
  rows.forEach((row, k) => {
    const on = clamp(at - k + 0.2)
    if (on === 0 && values.move === 1) return
    const alpha = values.move === 1 ? on : 1
    for (const l of row.links) {
      const c = l.plus ? COLORS.yellow : COLORS.purple
      const color: Color = [c[0], c[1], c[2], 0.85 * alpha]
      g.line(cx(l.from), cy(k - 1) + h / 2, mix(cx(l.from), cx(l.to), alpha), mix(cy(k - 1) + h / 2, cy(k) - h / 2, alpha), color, 1.6)
    }
    if (k > 0) for (const i of new Set(row.links.map((l) => l.to))) g.line(cx(i), cy(k - 1) + h / 2, cx(i), cy(k) - h / 2, [0.5, 0.53, 0.62, 0.5 * alpha], 1.2)
    const hit = new Set(row.links.map((l) => l.to))
    row.values.forEach((v, i) => box(g, cx(i), cy(k), w, h, String(v), k === 0 || hit.has(i) ? LIT : BOX, k === 0 || hit.has(i) || k === rows.length - 1 ? COLORS.text : COLORS.dim))
  })
  info(g, `${['하나씩 더하기', '거리를 두 배씩', '올라갔다 내려오기'][values.method]} · ${n}칸`, `${count}단계 · 더하기 ${adds}번`)
}

// ---- 골라내기 ----

function pick(g: Draw): void {
  const n = 12
  const next = random(values.again + 5)
  const keep = Array.from({ length: n }, () => next() < 0.5)
  keep[1] = true
  keep[2] = false
  let sum = 0
  const at = keep.map((k) => (k ? sum++ : sum))
  const r = area(g)
  const cx = (i: number) => r.x + (r.w * (i + 0.5)) / n
  const y = [0.1, 0.36, 0.62, 0.93].map((k) => r.y + r.h * k)
  const h = Math.min(r.h * 0.15, 40 * g.dpr)
  const w = Math.min((r.w / n) * 0.74, 62 * g.dpr)
  const t = values.move === 1 ? (clock / 1.3) % 5.5 : 4
  const names = 'ABCDEFGHIJKL'
  keep.forEach((k, i) => {
    box(g, cx(i), y[0]!, w, h, names[i]!, k ? [0.2, 0.42, 0.3, 1] : BOX, k ? COLORS.text : COLORS.dim)
    if (t > 1) box(g, cx(i), y[1]!, w, h, k ? '1' : '0', k ? LIT : BOX, k ? COLORS.text : COLORS.dim)
    if (t > 2) box(g, cx(i), y[2]!, w, h, String(at[i]), k ? [0.42, 0.34, 0.14, 1] : BOX, k ? COLORS.yellow : COLORS.dim)
  })
  for (let i = 0; i < n; i++) box(g, cx(i), y[3]!, w, h, '', [0.09, 0.1, 0.14, 1])
  if (t > 3)
    keep.forEach((k, i) => {
      if (!k) return
      const e = ease(clamp(t - 3))
      const x = mix(cx(i), cx(at[i]!), e)
      g.line(cx(i), y[2]! + h / 2, x, mix(y[2]! + h / 2, y[3]! - h / 2, e), [0.45, 0.85, 0.5, 0.8], 1.6)
      if (e === 1 || values.move === 0) box(g, cx(at[i]!), y[3]!, w, h, names[i]!, [0.2, 0.42, 0.3, 1])
    })
  info(g, `${n}개 가운데 ${sum}개를 남긴다`, ['남길 것 고르기', '남기면 1, 버리면 0', '앞까지의 누적합이 내 자리', '자리로 옮기기'][Math.min(3, Math.floor(t))])
}

// ---- 세어 담기 ----

function counting(g: Draw): void {
  const n = 12
  const next = random(values.again + 9)
  const keys = Array.from({ length: n }, () => Math.floor(next() * 4))
  const { counts, starts, from } = byDigit(keys, (k) => k, 4)
  const to = new Array<number>(n)
  from.forEach((i, at) => (to[i] = at))
  const r = area(g)
  const cx = (i: number) => r.x + (r.w * (i + 0.5)) / n
  const w = Math.min((r.w / n) * 0.74, 62 * g.dpr)
  const h = Math.min(r.h * 0.14, 40 * g.dpr)
  const y = [0.09, 0.36, 0.58, 0.93].map((k) => r.y + r.h * k)
  const t = values.move === 1 ? (clock / 1.3) % 6 : 4.5
  const color = (k: number): Color => [DIGIT[k]![0] * 0.45, DIGIT[k]![1] * 0.45, DIGIT[k]![2] * 0.45, 1]
  keys.forEach((k, i) => box(g, cx(i), y[0]!, w, h, String(k), color(k)))
  for (let i = 0; i < n; i++) box(g, cx(i), y[3]!, w, h, '', [0.09, 0.1, 0.14, 1])
  const bx = (k: number) => r.x + r.w * (0.2 + 0.2 * k)
  if (t > 1) {
    counts.forEach((c, k) => box(g, bx(k), y[1]!, w * 1.6, h, `${k}이 ${c}개`, color(k)))
  }
  if (t > 2) starts.forEach((c, k) => box(g, bx(k), y[2]!, w * 1.6, h, `${c}번부터`, BOX, DIGIT[k]))
  if (t > 3)
    keys.forEach((k, i) => {
      const e = ease(clamp((t - 3) * 1.6 - i * 0.05))
      const c = DIGIT[k]!
      g.line(cx(i), y[0]! + h / 2, mix(cx(i), cx(to[i]!), e), mix(y[0]! + h / 2, y[3]! - h / 2, e), [c[0], c[1], c[2], 0.32], 1.4)
      if (e >= 1) box(g, cx(to[i]!), y[3]!, w, h, String(k), color(k))
    })
  info(g, '견주지 않고 줄 세우기', ['숫자는 0, 1, 2, 3 뿐이다', '몇 개씩인지 센다', '누적합이 시작 자리다', '차례로 옮긴다'][Math.min(3, Math.floor(t))])
}

// ---- 자리마다 ----

function digits(g: Draw): void {
  const n = 8
  const next = random(values.again + 12)
  const start = Array.from({ length: n }, () => Math.floor(next() * 10) * 100 + Math.floor(next() * 4) * 10 + Math.floor(next() * 10))
  start[5] = Math.floor(start[2]! / 100) * 100 + ((start[2]! + 37) % 100) // 백의 자리가 같은 짝을 둔다
  const rows = [start]
  const froms: number[][] = []
  for (let p = 0; p < 3; p++) {
    const { from } = byDigit(rows[p]!, (k) => Math.floor(k / 10 ** p) % 10, 10, values.stable === 1)
    froms.push(from)
    rows.push(from.map((i) => rows[p]![i]!))
  }
  const r = area(g)
  const cx = (i: number) => r.x + (r.w * (i + 0.5)) / n
  const cy = (k: number) => r.y + r.h * (0.1 + 0.27 * k)
  const h = Math.min(r.h * 0.13, 40 * g.dpr)
  const w = Math.min((r.w / n) * 0.76, 74 * g.dpr)
  const t = values.move === 1 ? (clock / 1.5) % 5 : 4
  const size = (g.compact ? 6.4 : 8.2) * g.dpr
  rows.forEach((row, k) => {
    const e = k === 0 ? 1 : ease(clamp(t - k + 1))
    if (e === 0) return
    if (k > 0) froms[k - 1]!.forEach((i, at) => g.line(cx(i), cy(k - 1) + h / 2, mix(cx(i), cx(at), e), mix(cy(k - 1) + h / 2, cy(k) - h / 2, e), [0.4, 0.65, 1, 0.55], 1.5))
    if (e < 1) return
    row.forEach((v, i) => {
      const bad = k === 3 && i > 0 && row[i - 1]! > v
      box(g, cx(i), cy(k), w, h, '', bad ? [0.5, 0.16, 0.14, 1] : BOX)
      const s = String(v).padStart(3, '0')
      // 다음에 볼 자리를 밝게
      for (let c = 0; c < 3; c++) g.label(cx(i) + (c - 1) * size, cy(k), s[c]!, k < 3 && c === 2 - k ? COLORS.yellow : k === 3 ? COLORS.text : COLORS.dim)
    })
  })
  const wrong = rows[3]!.some((v, i) => i > 0 && rows[3]![i - 1]! > v)
  info(g, values.stable === 1 ? '낮은 자리부터, 순서를 지키며' : '같은 숫자끼리의 순서를 뒤집으면', t >= 3 ? (wrong ? '틀렸다: 붉은 칸이 제자리가 아니다' : '세 번 만에 줄을 섰다') : ['일의 자리로', '십의 자리로', '백의 자리로'][Math.min(2, Math.floor(t))]!)
}

// ---- GPU ----

function gpuScene(): void {
  const s = sorter!
  const f = fs!
  const device = deviceRef!
  const n = 2 ** values.count
  const key = [n, values.passes, values.again].join()
  if (key !== sorted) {
    sorted = key
    const next = random(values.again + 21)
    const keys = new Uint32Array(n)
    const index = new Uint32Array(n)
    for (let i = 0; i < n; i++) {
      keys[i] = Math.floor(next() * 2 ** 32)
      index[i] = i
    }
    const copy = keys.slice()
    copy.sort()
    copy.set(keys)
    const c0 = performance.now()
    copy.sort()
    cpuMs = performance.now() - c0
    gpuMs = 0
    const run = () => {
      device.queue.writeBuffer(s.keys[0], 0, keys)
      device.queue.writeBuffer(s.values[0], 0, index)
      const encoder = device.createCommandEncoder()
      shown = s.encode(encoder, n, values.passes)
      device.queue.submit([encoder.finish()])
      return device.queue.onSubmittedWorkDone()
    }
    // 첫 번은 준비하는 시간이 섞이므로 버리고, 두 번째를 잰다
    void run().then(async () => {
      if (sorted !== key || sorter !== s) return
      const t0 = performance.now()
      await run()
      if (sorted === key) gpuMs = performance.now() - t0
    })
  }
  const across = 2 ** Math.ceil(values.count / 2)
  f.info(0, `32비트 열쇠 ${n.toLocaleString()}개 · 4비트씩 ${values.passes}번`)
  f.info(1, gpuMs > 0 ? `GPU ${gpuMs.toFixed(1)}ms · 같은 일을 CPU 로 ${cpuMs.toFixed(1)}ms` : '셈하는 중', COLORS.dim)
  f.draw(new Float32Array([f.w, f.h, n, across]), groups[shown]!)
}

export function dispose(): void {
  d?.dispose()
  fs?.dispose()
  sorter?.dispose()
  d = null
  fs = null
  sorter = null
}
