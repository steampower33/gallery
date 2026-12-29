// 복셀과 희소 격자: 비어 있는 곳은 적지 않는 3차원 격자.
//   bricks.ts    벽돌, 해시 표, 비트 가면, 광선의 걸음 (글 끝에 실린다)
//   world.ts     떠 있는 섬
//   voxels.wgsl  벽돌을 걷는 광선
//   index.ts     장면과 그림
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import { chart, escapeHtml, fade, fit, frameBox, info, mix, rect, split, under } from '../_shared/figure'
import { createFullscreen, type Fullscreen } from '../_shared/fullscreen'
import { HashTable, march, rank } from './bricks'
import code from './bricks.ts?raw'
import notesHtml from './notes.md'
import shader from './voxels.wgsl?raw'
import { build } from './world'

export const notes = notesHtml.replace('{{code}}', () => escapeHtml(code.trim()))

const values = { scene: 0, cells: 256, view: 0, skip: 1, brick: 8, load: 50, solid: 1, turn: 0.25 }

export const params: readonly ParamDef[] = [
  { key: 'scene', label: '장면 (0 섬 · 1 칸의 수 · 2 벽돌 · 3 주소 · 4 해시 · 5 나무 · 6 가면 · 7 광선)', min: 0, max: 7, step: 1, value: values.scene },
  { key: 'cells', label: '섬의 한 변의 칸 수', min: 64, max: 256, step: 64, value: values.cells },
  { key: 'view', label: '보기 (0 색 · 1 광선의 걸음 수 · 2 벽돌)', min: 0, max: 2, step: 1, value: values.view },
  { key: 'skip', label: '빈 벽돌 건너뛰기', min: 0, max: 1, step: 1, value: values.skip },
  { key: 'brick', label: '벽돌의 한 변', min: 2, max: 32, step: 2, value: values.brick },
  { key: 'load', label: '해시 표를 채운 정도 (%)', min: 10, max: 95, step: 5, value: values.load },
  { key: 'solid', label: '속이 같은 묶음을 숫자 하나로', min: 0, max: 1, step: 1, value: values.solid },
  { key: 'turn', label: '저절로 돌기', min: 0, max: 1, step: 0.05, value: values.turn },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 칸으로 만든 섬
  cube: { scene: 1 }, // 세제곱으로 는다
  brick: { scene: 2 }, // 벽돌로 묶기
  size: { scene: 2, brick: 16 }, // 벽돌의 크기
  address: { scene: 3 }, // 주소 가르기
  hash: { scene: 4 }, // 표마저 크면
  tree: { scene: 5 }, // 나무와 타일
  mask: { scene: 6 }, // 비트 가면
  ray: { scene: 7 }, // 광선이 걷는 법
  skip: { view: 1 }, // 빈 벽돌 건너뛰기
  real: { view: 2 }, // 입체에서 얼마나 줄었나
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

let canvasRef: HTMLCanvasElement
let deviceRef: GPUDevice
let gpuRef: GpuContext
let flat: Draw | null = null
let full: Fullscreen | null = null
let last = 0
let clock = 0

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  canvasRef = canvas
  deviceRef = device
  gpuRef = gpu
  last = 0
}

// ---- 섬 ----

let yaw = 0.6
let pitch = 0.42
let world: { cells: number; buffers: GPUBuffer[]; group: GPUBindGroup; bricks: number; tiles: number; bytes: number } | null = null

function load(f: Fullscreen): NonNullable<typeof world> {
  const n = Math.max(64, Math.round(values.cells / 64) * 64)
  if (world?.cells === n) return world
  world?.buffers.forEach((b) => b.destroy())
  const { grid, tiles } = build(n)
  const send = (data: Uint32Array | Uint8Array) => {
    const b = deviceRef.createBuffer({ size: Math.ceil(data.byteLength / 4) * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST })
    deviceRef.queue.writeBuffer(b, 0, data as Uint8Array<ArrayBuffer>)
    return b
  }
  const buffers = [send(grid.table), send(grid.pool.subarray(0, grid.count * 512))]
  world = { cells: n, buffers, group: f.bindGroup(buffers.map((buffer, i) => ({ binding: i + 1, resource: { buffer } }))), bricks: grid.count - 1, tiles, bytes: grid.bytes }
  return world
}

const size = (bytes: number) => (bytes < 1e6 ? `${(bytes / 1024).toFixed(0)}KB` : `${(bytes / 1048576).toFixed(1)}MB`)

function drawWorld(f: Fullscreen, dt: number): void {
  const w = load(f)
  yaw -= (f.pointer.dx / f.w) * 5
  pitch = Math.max(-0.5, Math.min(1.4, pitch + (f.pointer.dy / f.h) * 4))
  f.pointer.dx = f.pointer.dy = 0
  if (!f.pointer.down) yaw += dt * values.turn
  const [cy, sy, cp, sp] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)]
  const aspect = f.w / f.h
  const far = 1.5
  const u = new Float32Array(20)
  u.set([0.5 + sy * cp * far, 0.42 + sp * far, 0.5 + cy * cp * far, 0.36 * Math.max(1, 1.05 / aspect)], 0)
  u.set([cy, 0, -sy, aspect], 4)
  u.set([-sy * sp, cp, -cy * sp, w.cells], 8)
  u.set([-sy * cp, -sp, -cy * cp, values.skip], 12)
  u.set([f.w, f.h, values.view, w.cells * 1.1], 16)
  const dense = w.cells ** 3
  f.info(0, `${w.cells}×${w.cells}×${w.cells}칸 · 끌면 돌아간다`)
  f.info(1, `다 적으면 ${size(dense)} · 벽돌로 묶으면 ${size(w.bytes)}`, [0.72, 0.78, 0.9])
  if (values.view === 1) f.info(2, `어두운 파랑이 적게 걸은 곳 · ${values.skip ? '빈 벽돌은 한 걸음' : '모든 칸을 걷는다'}`, [0.72, 0.78, 0.9])
  if (values.view === 2) f.info(2, `벽돌 ${w.bricks.toLocaleString()} · 타일 ${w.tiles.toLocaleString()} · 자리 ${(dense / 512).toLocaleString()}`, [0.72, 0.78, 0.9])
  f.draw(u, w.group)
}

// ---- 평면 그림 ----

const N = 64
const ink = new Uint8Array(N * N) // 손으로 그린 칸
const sketch = new Uint8Array(N * N) // 처음부터 있는 줄
for (let k = 0; k < 4000; k++) {
  const a = (k / 4000) * Math.PI * 2
  const r = 19 + 5 * Math.sin(a * 3 + 0.6) + 2.5 * Math.sin(a * 5)
  sketch[Math.floor(33 + r * 0.9 * Math.sin(a)) * N + Math.floor(31 + r * Math.cos(a))] = 1
}
const line = (x: number, y: number) => x >= 0 && y >= 0 && x < N && y < N && (sketch[y * N + x]! || ink[y * N + x]!) > 0
/** 줄의 안쪽까지 채운 모양 */
const inside = (x: number, y: number) => {
  const [dx, dy] = [x + 0.5 - 31, (y + 0.5 - 33) / 0.9]
  const a = Math.atan2(dy, dx)
  return Math.hypot(dx, dy) < 19 + 5 * Math.sin(a * 3 + 0.6) + 2.5 * Math.sin(a * 5)
}

const CELL: Color = [0.98, 0.76, 0.38]
const TILE_COLOR: Color = [0.5, 0.36, 0.7]
let hx = 41
let hy = 20
let angle = -0.35

export function frame(time: number): void {
  const dt = Math.max(0, Math.min(time - last, 0.05))
  last = time
  clock += dt
  if (values.scene === 0) {
    flat?.dispose()
    flat = null
    full ??= createFullscreen(canvasRef, deviceRef, gpuRef, shader, 20)
    drawWorld(full, dt)
    return
  }
  full?.dispose()
  full = null
  world?.buffers.forEach((b) => b.destroy())
  world = null
  flat ??= createDraw(canvasRef, deviceRef, gpuRef)
  const d = flat
  d.begin()
  const [title, second] = [drawCube, drawBricks, drawAddress, drawHash, drawTree, drawMask, drawRay][values.scene - 1]!(d)
  info(d, 0, title)
  info(d, 1, second)
  d.end()
}
type Lines = [string, string]
const area = (d: Draw) => {
  const top = under(d, 2)
  return { x: 12 * d.dpr, y: top, w: d.w - 24 * d.dpr, h: d.h - top - 12 * d.dpr }
}

function drawCube(d: Draw): Lines {
  const b = area(d)
  const inner = { x: b.x + 6 * d.dpr, y: b.y + 8 * d.dpr, w: b.w - 12 * d.dpr, h: b.h - 26 * d.dpr }
  const c = chart(d, inner, [5, 11], [0, 34], [10, 20, 30])
  const names = ['1천', '100만', '10억']
  ;[10, 20, 30].forEach((v, i) => d.label(inner.x + 4 * d.dpr, c.Y(v) - 9 * d.dpr, `${names[i]}칸`, COLORS.dim, 'l'))
  for (let k = 5; k <= 11; k += d.compact ? 2 : 1) d.label(Math.max(inner.x + 14 * d.dpr, Math.min(inner.x + inner.w - 18 * d.dpr, c.X(k))), inner.y + inner.h + 11 * d.dpr, `${2 ** k}`, COLORS.dim)
  // 로그 눈금에서는 기울기가 곧 몇 제곱인가다
  const xs = Array.from({ length: 13 }, (_, i) => 5 + i / 2)
  c.curve(xs.map((x) => [x, 3 * x]), COLORS.red, 3)
  c.curve(xs.map((x) => [x, 2 * x + 2.585]), COLORS.blue, 3) // 정육면체 겉면 6n²
  const k = 5 + ((clock * 0.6) % 6)
  const [n, v, s] = [Math.round(2 ** k), 2 ** (3 * k), 6 * 2 ** (2 * k)]
  d.circle(c.X(k), c.Y(3 * k), 6, COLORS.red)
  d.circle(c.X(k), c.Y(2 * k + 2.585), 6, COLORS.blue)
  d.label(c.X(8), c.Y(24) - 16 * d.dpr, '모든 칸', COLORS.red, 'r')
  d.label(c.X(9), c.Y(20.6) + 18 * d.dpr, '겉면의 칸', COLORS.blue, 'l')
  const many = (x: number) => (x >= 1e8 ? `${(x / 1e8).toFixed(1)}억` : x >= 1e4 ? `${Math.round(x / 1e4).toLocaleString()}만` : Math.round(x).toLocaleString())
  return ['한 변의 칸이 늘면', `한 변 ${n}칸: 모두 ${many(v)} · 겉면 ${many(s)} (${((s / v) * 100).toFixed(1)}%)`]
}

function drawBricks(d: Draw): Lines {
  const b = fit(area(d), 1)
  const s = b.w / N
  const B = Math.max(2, 2 ** Math.round(Math.log2(values.brick)))
  const p = d.pointer
  const [mx, my] = [Math.floor((p.x - b.x) / s), Math.floor((p.y - b.y) / s)]
  if (p.down) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (mx + i >= 0 && my + j >= 0 && mx + i < N && my + j < N) ink[(my + j) * N + mx + i] = 1
  let bricks = 0
  let filled = 0
  for (let y = 0; y < N; y += B)
    for (let x = 0; x < N; x += B) {
      let used = false
      for (let j = 0; j < B; j++) for (let i = 0; i < B; i++) if (line(x + i, y + j)) {
        used = true
        filled++
      }
      if (!used) continue
      bricks++
      rect(d, { x: b.x + x * s, y: b.y + y * s, w: B * s, h: B * s }, [0.13, 0.19, 0.32])
      if (B * s > 3 * d.dpr) frameBox(d, { x: b.x + x * s + 1, y: b.y + y * s + 1, w: B * s - 2, h: B * s - 2 }, fade(COLORS.blue, 0.8), 1)
    }
  for (let i = 0; i <= N; i += B) {
    d.line(b.x + i * s, b.y, b.x + i * s, b.y + b.h, COLORS.grid, 1)
    d.line(b.x, b.y + i * s, b.x + b.w, b.y + i * s, COLORS.grid, 1)
  }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (line(x, y)) rect(d, { x: b.x + x * s, y: b.y + y * s, w: s * 0.92, h: s * 0.92 }, CELL)
  const table = (N / B) ** 2
  // 칸은 1바이트, 표의 자리는 2바이트로 친다
  const total = bricks * B * B + table * 2
  return [`${B}×${B}칸 벽돌 · 끌면 그려진다`, `벽돌 ${bricks}개 ${(bricks * B * B).toLocaleString()} + 표 ${(table * 2).toLocaleString()} = ${total.toLocaleString()}바이트 (다 적으면 4,096) · 찬 칸 ${filled}`]
}

function drawAddress(d: Draw): Lines {
  const [l, r] = split(area(d), 0.58, 14 * d.dpr)
  const b = fit(l, 1)
  const s = b.w / N
  const p = d.pointer
  const [mx, my] = [Math.floor((p.x - b.x) / s), Math.floor((p.y - b.y) / s)]
  if (p.down && mx >= 0 && my >= 0 && mx < N && my < N) [hx, hy] = [mx, my]
  const list: number[] = []
  for (let k = 0; k < 64; k++) {
    let used = false
    for (let i = 0; i < 64; i++) if (sketch[((k >> 3) * 8 + (i >> 3)) * N + (k & 7) * 8 + (i & 7)]) used = true
    if (used) list.push(k)
  }
  const [bx, by] = [hx >> 3, hy >> 3]
  const slot = by * 8 + bx
  const number = list.indexOf(slot) + 1
  for (const k of list) rect(d, { x: b.x + (k & 7) * 8 * s, y: b.y + (k >> 3) * 8 * s, w: 8 * s, h: 8 * s }, [0.13, 0.19, 0.32])
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (sketch[y * N + x]) rect(d, { x: b.x + x * s, y: b.y + y * s, w: s * 0.92, h: s * 0.92 }, fade(CELL, 0.75))
  for (let i = 0; i <= 8; i++) {
    d.line(b.x + i * 8 * s, b.y, b.x + i * 8 * s, b.y + b.h, COLORS.axis, 1)
    d.line(b.x, b.y + i * 8 * s, b.x + b.w, b.y + i * 8 * s, COLORS.axis, 1)
  }
  frameBox(d, { x: b.x + bx * 8 * s, y: b.y + by * 8 * s, w: 8 * s, h: 8 * s }, COLORS.green, 3)
  d.circle(b.x + (hx + 0.5) * s, b.y + (hy + 0.5) * s, 6, COLORS.red)
  // 오른쪽: 위는 벽돌 속, 가운데 줄은 비트
  const side = Math.min(r.w, r.h * 0.55)
  const q = { x: r.x + (r.w - side) / 2, y: r.y + r.h - side, w: side, h: side }
  const cell = side / 8
  for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) {
    const on = sketch[(by * 8 + j) * N + bx * 8 + i]
    rect(d, { x: q.x + i * cell, y: q.y + j * cell, w: cell * 0.94, h: cell * 0.94 }, number ? (on ? CELL : [0.13, 0.19, 0.32]) : [0.08, 0.09, 0.12])
  }
  frameBox(d, { x: q.x + (hx & 7) * cell, y: q.y + (hy & 7) * cell, w: cell * 0.94, h: cell * 0.94 }, COLORS.red, 3)
  frameBox(d, q, number ? COLORS.green : COLORS.axis, 2)
  const bits = (v: number) => v.toString(2).padStart(6, '0')
  const row = (y: number, name: string, v: number) => {
    const t = bits(v)
    const w = Math.min(15 * d.dpr, r.w / 9)
    const x0 = r.x + r.w / 2 - 2.6 * w
    d.label(x0 - w * 1.1, y, `${name} ${v}`, COLORS.text, 'r')
    ;[...t].forEach((c, i) => d.label(x0 + i * w + (i > 2 ? w * 0.6 : 0), y, c, i < 3 ? COLORS.green : COLORS.red))
  }
  const gap = Math.min(24 * d.dpr, (r.h - side) / 4)
  row(q.y - gap * 2.4, '가로', hx)
  row(q.y - gap * 1.5, '세로', hy)
  return ['자리를 둘로 가른다 · 눌러서 고른다', number ? `벽돌 (${bx}, ${by}) → 표에 적힌 번호 ${number} → 속의 (${hx & 7}, ${hy & 7})` : `벽돌 (${bx}, ${by}) → 표에 0 → 비었다. 더 볼 것 없다`]
}

let table: { load: number; hash: HashTable; keys: [number, number][] } | null = null
function drawHash(d: Draw): Lines {
  const most = 64
  if (table?.load !== values.load) {
    const hash = new HashTable(most)
    const keys: [number, number][] = []
    let k = 0
    while (hash.used < Math.round((most * values.load) / 100)) {
      // 넓은 판에 드문드문 놓인 벽돌
      const [x, y] = [Math.floor(((k * 0.6180339) % 1) * 20), Math.floor(((k * 0.7548776 + 0.3) % 1) * 20)]
      k++
      const before = hash.used
      hash.find(x, y, true)
      if (hash.used > before) keys.push([x, y])
    }
    table = { load: values.load, hash, keys }
  }
  const { hash, keys } = table
  const [l, r] = split(area(d), 0.56, 14 * d.dpr)
  const b = fit(l, 1)
  const s = b.w / 20
  const now = keys[Math.floor(clock * 0.7) % keys.length]!
  for (let j = 0; j < 20; j++) for (let i = 0; i < 20; i++) rect(d, { x: b.x + i * s, y: b.y + j * s, w: s * 0.94, h: s * 0.94 }, [0.08, 0.09, 0.13])
  const tint = (k: number): Color => mix([0.3, 0.5, 0.95], [0.98, 0.7, 0.35], (k * 0.618) % 1)
  keys.forEach(([x, y], k) => rect(d, { x: b.x + x * s, y: b.y + y * s, w: s * 0.94, h: s * 0.94 }, tint(k)))
  const c = fit(r, 0.5)
  const h = c.h / 32
  const place = (at: number) => ({ x: c.x + (at >= 32 ? c.w * 0.55 : c.w * 0.05), y: c.y + (at % 32) * h, w: c.w * 0.4, h: h * 0.88 })
  for (let at = 0; at < most; at++) {
    const k = keys.findIndex(([x, y]) => hash.keys[at * 2] === x && hash.keys[at * 2 + 1] === y)
    rect(d, place(at), k < 0 ? [0.08, 0.09, 0.13] : tint(k))
  }
  const start = HashTable.mix(...now) % most
  const { looked } = hash.find(...now)
  for (let i = 0; i < looked; i++) frameBox(d, place((start + i) % most), i === looked - 1 ? COLORS.green : COLORS.red, 2.5)
  frameBox(d, { x: b.x + now[0] * s, y: b.y + now[1] * s, w: s * 0.94, h: s * 0.94 }, COLORS.green, 3)
  const to = place(start)
  d.arrow(b.x + (now[0] + 0.5) * s, b.y + (now[1] + 0.5) * s, to.x, to.y + to.h / 2, fade(COLORS.text, 0.7), 1.6)
  const mean = keys.reduce((a, k) => a + hash.find(...k).looked, 0) / keys.length
  return [`자리 400곳을 표 64칸으로 · ${hash.used}칸 참`, `(${now.join(', ')}) → ${start}번부터 ${looked}칸을 보았다 · 평균 ${mean.toFixed(1)}칸`]
}

function drawTree(d: Draw): Lines {
  const b = fit(area(d), 1)
  const s = b.w / N
  // 64 → 16 → 4 → 1. 한 층마다 4×4 로 가른다
  let numbers = 0
  let tiles = 0
  const visit = (x: number, y: number, w: number) => {
    let sum = 0
    for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) if (inside(x + i, y + j)) sum++
    const same = sum === 0 || sum === w * w
    const box = { x: b.x + x * s, y: b.y + y * s, w: w * s, h: w * s }
    const inner = { x: box.x + 0.8, y: box.y + 0.8, w: box.w - 1.6, h: box.h - 1.6 }
    if ((values.solid ? same : sum === 0) || w === 1) {
      numbers++
      if (sum && w > 1) tiles++
      rect(d, inner, sum === 0 ? [0.075, 0.085, 0.12] : w > 1 ? TILE_COLOR : CELL)
      return
    }
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) visit(x + (i * w) / 4, y + (j * w) / 4, w / 4)
  }
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) visit(i * 16, j * 16, 16)
  for (let i = 0; i <= 4; i++) {
    d.line(b.x + i * 16 * s, b.y, b.x + i * 16 * s, b.y + b.h, COLORS.axis, 1.5)
    d.line(b.x, b.y + i * 16 * s, b.x + b.w, b.y + i * 16 * s, COLORS.axis, 1.5)
  }
  return ['층마다 4×4로 가르는 나무', `적은 숫자 ${numbers.toLocaleString()}개 (다 적으면 4,096) · ${values.solid ? `보라색 타일 ${tiles}개` : '속이 차면 끝까지 내려간다'}`]
}

let maskAt = 43
function drawMask(d: Draw): Lines {
  const [l, r] = split(area(d), 0.62, 14 * d.dpr)
  const b = fit(l, 1)
  const s = b.w / 8
  const p = d.pointer
  const [mx, my] = [Math.floor((p.x - b.x) / s), Math.floor((p.y - b.y) / s)]
  if (p.down && mx >= 0 && my >= 0 && mx < 8 && my < 8) maskAt = my * 8 + mx
  const on = (k: number) => sketch[(8 + (k >> 3)) * N + 24 + (k & 7)] === 1 || sketch[(10 + (k >> 3)) * N + 27 + (k & 7)] === 1
  let [low, high] = [0, 0]
  for (let k = 0; k < 64; k++) if (on(k)) k < 32 ? (low |= 1 << k) : (high |= 1 << (k - 32))
  const before = rank(low, high, maskAt)
  let total = 0
  for (let k = 0; k < 64; k++) {
    const box = { x: b.x + (k & 7) * s, y: b.y + (k >> 3) * s, w: s * 0.94, h: s * 0.94 }
    const yes = on(k)
    if (yes) total++
    rect(d, box, yes ? (k < maskAt ? [0.3, 0.62, 0.42] : CELL) : k < maskAt ? [0.11, 0.16, 0.15] : [0.09, 0.1, 0.14])
    d.label(box.x + box.w / 2, box.y + box.h / 2, yes ? '1' : '0', yes ? [0.05, 0.06, 0.09] : COLORS.dim)
    if (k === maskAt) frameBox(d, box, COLORS.red, 3.5)
  }
  // 켜진 칸의 값만 빽빽하게 모은 줄
  const rows = Math.max(1, total)
  const vertical = r.h > r.w
  const c = vertical ? { x: r.x + r.w * 0.36, y: r.y, w: r.w * 0.28, h: r.h } : { x: r.x, y: r.y + r.h * 0.3, w: r.w, h: r.h * 0.4 }
  for (let i = 0; i < rows; i++) {
    const box = vertical ? { x: c.x, y: c.y + (i * c.h) / rows, w: c.w, h: (c.h / rows) * 0.92 } : { x: c.x + (i * c.w) / rows, y: c.y, w: (c.w / rows) * 0.92, h: c.h }
    const it = on(maskAt) && i === before
    rect(d, box, i < before ? [0.3, 0.62, 0.42] : CELL)
    if (it) frameBox(d, box, COLORS.red, 3.5)
  }
  return ['켜진 칸만 모아 적기 · 눌러서 고른다', on(maskAt) ? `앞에 켜진 비트 ${before}개 → 값은 줄의 ${before}번 · 64칸 대신 ${total}칸` : `비트가 0이다 → 비었다 · 64칸 대신 ${total}칸`]
}

function drawRay(d: Draw): Lines {
  const b = fit(area(d), 1)
  const s = b.w / N
  const eye: [number, number] = [2.4, 3.2]
  const p = d.pointer
  if (p.down) angle = Math.atan2((p.y - b.y) / s - eye[1], (p.x - b.x) / s - eye[0])
  else if (angle === -0.35 || !Number.isFinite(angle)) angle = 0.27
  const a = p.down ? angle : angle + 0.3 * Math.sin(clock * 0.5)
  const empty = (bx: number, by: number) => {
    for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) if (sketch[(by * 8 + j) * N + bx * 8 + i]) return false
    return true
  }
  const path = march(eye[0], eye[1], Math.cos(a), Math.sin(a), N, (x, y) => sketch[y * N + x] === 1, values.skip ? empty : () => false)
  for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) if (!empty(i, j)) rect(d, { x: b.x + i * 8 * s, y: b.y + j * 8 * s, w: 8 * s, h: 8 * s }, [0.11, 0.15, 0.25])
  path.forEach((v, i) => {
    const tone = mix([0.2, 0.42, 0.36], [0.3, 0.62, 0.5], i % 2)
    rect(d, { x: b.x + v.x * s + 0.5, y: b.y + v.y * s + 0.5, w: v.size * s - 1, h: v.size * s - 1 }, v.size > 1 ? fade(tone, 0.45) : tone)
  })
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (sketch[y * N + x]) rect(d, { x: b.x + x * s, y: b.y + y * s, w: s * 0.92, h: s * 0.92 }, CELL)
  for (let i = 0; i <= 8; i++) {
    d.line(b.x + i * 8 * s, b.y, b.x + i * 8 * s, b.y + b.h, COLORS.grid, 1)
    d.line(b.x, b.y + i * 8 * s, b.x + b.w, b.y + i * 8 * s, COLORS.grid, 1)
  }
  const end = path.at(-1)
  const stop = end ? end.t : 0
  const hit = end && end.size === 1 && sketch[end.y * N + end.x] === 1
  const X = (t: number) => [b.x + (eye[0] + Math.cos(a) * t) * s, b.y + (eye[1] + Math.sin(a) * t) * s] as const
  d.line(...X(0), ...X(stop), COLORS.yellow, 2.5)
  for (const v of path) d.circle(...X(v.t), 2.6, COLORS.text)
  if (hit) d.circle(...X(stop), 6, COLORS.red)
  d.circle(...X(0), 7, COLORS.yellow)
  return [values.skip ? '빈 벽돌은 한 걸음에' : '한 칸씩 걷기', `${path.length}걸음 · ${hit ? '닿았다' : '아무것도 만나지 않았다'} · 눌러서 겨눈다`]
}

export function dispose(): void {
  flat?.dispose()
  full?.dispose()
  world?.buffers.forEach((b) => b.destroy())
  flat = null
  full = null
  world = null
}
