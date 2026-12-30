// GPU 계산의 기초: 조, 차례, 판 둘, 끊기지 않는 더하기, 함께 쓰는 칠판, 바이트 자리, 가져오기.
//   compute.wgsl  진짜로 도는 셰이더 여섯 (글 끝에 실린다)
//   lab.ts        버퍼를 만들고 돌리고 가져오기 (글 끝에 실린다)
//   model.ts      구조체의 자리와, 조가 함께 더하는 과정의 그림
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import { escapeHtml, fade, fit, frameBox, info, mix, pixels, rect, split, under, type Box } from '../_shared/figure'
import { gridIn } from '../_shared/grid'
import { createLab, type Lab } from './lab'
import { layout, teamSum, type Member } from './model'
import shader from './compute.wgsl?raw'
import code from './lab.ts?raw'
import notesHtml from './notes.md'

export const notes = notesHtml.replace('{{shader}}', () => escapeHtml(shader.trim())).replace('{{code}}', () => escapeHtml(code.trim()))

const values = { scene: 0, kind: 0, gw: 4, gh: 4, bins: 0, wait: 1, order: 0, items: 100, again: 0 }

export const params: readonly ParamDef[] = [
  { key: 'scene', label: '장면 (0 무늬 · 1 조 · 2 차례 · 3 잃어버린 더하기 · 4 판 하나와 둘 · 5 함께 더하기 · 6 세 군데 · 7 바이트 · 8 남는 사람 · 9 가져오기)', min: 0, max: 9, step: 1, value: values.scene },
  { key: 'kind', label: '무늬 (0 산호 · 1 세포 · 2 미로)', min: 0, max: 2, step: 1, value: values.kind },
  { key: 'gw', label: '조의 가로', min: 1, max: 8, step: 1, value: values.gw },
  { key: 'gh', label: '조의 세로', min: 1, max: 8, step: 1, value: values.gh },
  { key: 'bins', label: '숫자판의 수 (0 하나 · 1 열여섯 · 2 사천구십육)', min: 0, max: 2, step: 1, value: values.bins },
  { key: 'wait', label: '서로 기다리기', min: 0, max: 1, step: 1, value: values.wait },
  { key: 'order', label: '멤버의 차례 (0 섞어서 · 1 짝을 맞춰 · 2 vec3f 만)', min: 0, max: 2, step: 1, value: values.order },
  { key: 'items', label: '일감의 수', min: 1, max: 256, step: 1, value: values.items },
  { key: 'again', label: '다시 (바꿀 때마다)', min: 0, max: 1, step: 1, value: values.again },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 칸마다 한 명
  groups: { scene: 1 }, // 조로 나눈다
  order: { scene: 2 }, // 차례는 없다
  lost: { scene: 3 }, // 잃어버린 더하기
  boards: { scene: 4 }, // 판 하나와 둘
  team: { scene: 5 }, // 함께 더하기
  hurry: { scene: 5, wait: 0 }, // 기다리지 않으면
  places: { scene: 6 }, // 세 군데의 메모리
  bytes: { scene: 7 }, // 바이트 자리
  spare: { scene: 8 }, // 남는 사람
  back: { scene: 9 }, // 가져오기
  free: {},
}

let restart = true
export function setParam(key: string, value: number): void {
  if (!(key in values)) return
  const k = key as keyof typeof values
  if (values[k] !== value) restart = true
  values[k] = value
}

let d: Draw | null = null
let lab: Lab | null = null
let alive = 0 // init 할 때마다 하나 올린다. 늦게 도착한 결과를 버리는 데 쓴다
let last = 0
let clock = 0

// 무늬
const NX = 256
const NY = 160
const FOOD: readonly (readonly [number, number])[] = [[0.0545, 0.062], [0.03, 0.062], [0.029, 0.057]]
let ink: { info: GPUBuffer; cells: GPUBuffer[]; groups: GPUBindGroup[]; turn: number; steps: number } | null = null
let shown: Uint8ClampedArray<ArrayBuffer> | null = null
let busy = false
let waits: number[] = [] // 결과를 돌려받기까지 걸린 시간 (ms)

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  d = createDraw(canvas, device, gpu)
  lab = createLab(device)
  alive++
  ink = null
  shown = null
  busy = false
  waits = []
  ranks = null
  tallies = []
  pair = null
  sums = null
  last = clock = 0
  restart = true
}

const area = (d: Draw, foot = 8): Box => {
  const top = under(d, 2)
  return { x: 12 * d.dpr, y: top, w: d.w - 24 * d.dpr, h: d.h - top - foot * d.dpr }
}
const TEAM: Color[] = [COLORS.blue, COLORS.yellow, COLORS.green, COLORS.purple, COLORS.red]
/** 이웃한 조끼리 색이 다르게 */
const teamColor = (gx: number, gy: number): Color => TEAM[(gx + gy * 2) % 5]!
type Lines = [string, string]

// ── 0, 9: 번지며 반응하는 물감 ─────────────────────────────
function pour(): void {
  const start = new Float32Array(NX * NY * 2)
  for (let j = 0; j < NY; j++)
    for (let i = 0; i < NX; i++) {
      const k = (j * NX + i) * 2
      start[k] = 1
      const spot = [[60, 50], [180, 40], [128, 90], [70, 125], [200, 120]].some(([x, y]) => Math.hypot(i - x!, j - y!) < 6)
      start[k + 1] = spot ? 1 : 0
    }
  if (!ink) {
    const cells = [lab!.buffer(start), lab!.buffer(start)]
    const infoBuffer = lab!.buffer(new Float32Array(8), true)
    ink = { info: infoBuffer, cells, turn: 0, steps: 0, groups: [0, 1].map((k) => lab!.bind('react', { 0: infoBuffer, 1: cells[k]!, 2: cells[1 - k]! })) }
  } else for (const c of ink.cells) lab!.write(c, start)
  ink.turn = ink.steps = 0
}
function stir(box: Box, times: number): void {
  const k = ink!
  const data = new ArrayBuffer(32)
  new Uint32Array(data, 0, 2).set([NX, NY])
  const p = d!.pointer
  const [x, y] = [((p.x - box.x) / box.w) * NX, ((p.y - box.y) / box.h) * NY]
  new Float32Array(data, 8).set([...FOOD[values.kind]!, x, y, p.down ? 5 : 0, 0])
  lab!.write(k.info, new Uint32Array(data))
  const jobs = []
  for (let n = 0; n < times; n++) {
    jobs.push({ entry: 'react' as const, group: k.groups[k.turn]!, size: [NX / 8, NY / 8] as const })
    k.turn = 1 - k.turn
  }
  k.steps += times
  lab!.run(jobs)
  if (busy) return
  busy = true
  const mine = alive
  const asked = performance.now()
  void lab!.read(k.cells[k.turn]!).then((words) => {
    if (mine !== alive) return
    busy = false
    if (!words) return
    waits.push(performance.now() - asked)
    if (waits.length > 60) waits.shift()
    const got = new Float32Array(words.buffer)
    shown = pixels(Float32Array.from({ length: NX * NY }, (_, i) => got[i * 2 + 1]!), (v) => mix(mix([0.05, 0.07, 0.13], [0.2, 0.55, 0.75], Math.min(1, v * 4)), [1, 0.9, 0.55], Math.max(0, Math.min(1, v * 4 - 1))))
  })
}
function drawInk(d: Draw): Lines {
  const b = fit(area(d), NX / NY)
  stir(b, 12)
  if (shown) d.image('ink', shown, NX, NY, b)
  frameBox(d, b, COLORS.axis, 1)
  return [`칸 ${(NX * NY).toLocaleString()}개를 저마다 한 명씩 맡는다`, `${ink!.steps.toLocaleString()}걸음 · 한 번 그릴 때 열두 걸음 · 끌면 물감이 떨어진다`]
}

// ── 1: 조 ────────────────────────────────────────────────
function drawGroups(d: Draw): Lines {
  const [cols, rows] = [32, 16]
  const b = area(d)
  const g = gridIn(cols, rows, b.x, b.y, b.w, b.h)
  const { gw, gh } = values
  const p = d.pointer
  let [i, j] = g.fromPx(p.x, p.y).map(Math.floor) as [number, number]
  if (!(p.x > 0 && i >= 0 && j >= 0 && i < cols && j < rows)) {
    const k = Math.floor(clock * 2.5) % (cols * rows)
    const hop = (k * 37) % (cols * rows)
    i = hop % cols
    j = Math.floor(hop / cols)
  }
  const [gx, gy] = [Math.floor(i / gw), Math.floor(j / gh)]
  const gap = Math.min(1 * d.dpr, g.cell * 0.1)
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      const mine = Math.floor(x / gw) === gx && Math.floor(y / gh) === gy
      const c = teamColor(Math.floor(x / gw), Math.floor(y / gh))
      rect(d, { x: g.x0 + x * g.cell + gap, y: g.y0 + y * g.cell + gap, w: g.cell - 2 * gap, h: g.cell - 2 * gap }, x === i && y === j ? COLORS.text : fade(c, mine ? 0.95 : 0.34))
    }
  const [x0, y0] = g.toPx(gx * gw, gy * gh)
  frameBox(d, { x: x0, y: y0, w: Math.min(gw, cols - gx * gw) * g.cell, h: Math.min(gh, rows - gy * gh) * g.cell }, COLORS.text, 2)
  return [`한 조에 ${gw}×${gh} = ${gw * gh}명 · 조 ${Math.ceil(cols / gw)}×${Math.ceil(rows / gh)}개`, `나는 전체에서 (${i}, ${j}) · 조 (${gx}, ${gy})의 (${i - gx * gw}, ${j - gy * gh})`]
}

// ── 2: 시작한 차례 ───────────────────────────────────────
const [GX, GY] = [64, 40]
let ranks: Uint32Array | null = null
let ticket: { count: GPUBuffer; turn: GPUBuffer; group: GPUBindGroup } | null = null
let next = 0
let runs = 0
function drawOrder(d: Draw): Lines {
  if (clock >= next && !busy) {
    if (!ticket || runs === 0) {
      const count = lab!.buffer(new Uint32Array(1))
      const turn = lab!.buffer(new Uint32Array(GX * GY))
      ticket = { count, turn, group: lab!.bind('order', { 3: count, 4: turn }) }
    }
    lab!.write(ticket.count, new Uint32Array(1))
    lab!.run([{ entry: 'order', group: ticket.group, size: [GX, GY] }])
    busy = true
    next = clock + 1.6
    runs++
    const mine = alive
    void lab!.read(ticket.turn).then((r) => {
      if (mine !== alive) return
      busy = false
      if (r) ranks = r
    })
  }
  const b = area(d)
  const g = gridIn(GX, GY, b.x, b.y, b.w, b.h)
  rect(d, { x: g.x0, y: g.y0, w: GX * g.cell, h: GY * g.cell }, [0.08, 0.09, 0.13])
  if (!ranks) return ['조마다 번호표를 뽑는다', '…']
  const n = GX * GY
  let swapped = 0
  for (let k = 0; k < n; k++) {
    const r = ranks[k]! / n
    if (k > 0 && ranks[k]! < ranks[k - 1]!) swapped++
    const c = r < 0.5 ? mix([1, 0.85, 0.4], [0.85, 0.35, 0.45], r * 2) : mix([0.85, 0.35, 0.45], [0.15, 0.2, 0.55], r * 2 - 1)
    rect(d, { x: g.x0 + (k % GX) * g.cell, y: g.y0 + Math.floor(k / GX) * g.cell, w: g.cell * 0.94, h: g.cell * 0.94 }, c)
  }
  return ['이 기기에서 조들이 시작한 차례 (노랑 먼저 · 남색 나중)', `조 ${n.toLocaleString()}개 가운데 ${swapped.toLocaleString()}개가 앞 번호보다 먼저 시작했다`]
}

// ── 3: 잃어버린 더하기 ───────────────────────────────────
const BINS = [1, 16, 4096]
const PEOPLE = 64 * 4096
let tallies: number[] = []
let kept: Uint32Array | null = null
function drawLost(d: Draw): Lines {
  if (clock >= next && !busy) {
    const n = BINS[values.bins]!
    const [plain, safe] = [lab!.buffer(new Uint32Array(n)), lab!.buffer(new Uint32Array(n))]
    lab!.run([{ entry: 'tally', group: lab!.bind('tally', { 5: plain, 6: safe }), size: [PEOPLE / 64] }])
    busy = true
    next = clock + 0.5
    const mine = alive
    void Promise.all([lab!.read(plain), lab!.read(safe)]).then(([a, b]) => {
      plain.destroy()
      safe.destroy()
      if (mine !== alive) return
      busy = false
      if (!a || !b || a.length !== BINS[values.bins]) return
      const sum = (v: Uint32Array) => v.reduce((s, x) => s + x, 0)
      tallies.push(sum(a))
      if (tallies.length > 24) tallies.shift()
      kept = Uint32Array.of(sum(b))
    })
  }
  const b = area(d, 10)
  const [top, low] = split(b, 0.46, 8 * d.dpr, false)
  const right = kept?.[0] ?? 0
  const now = tallies.at(-1) ?? 0
  const bar = (y: number, h: number, v: number, c: Color, name: string) => {
    rect(d, { x: b.x, y, w: b.w, h }, [0.09, 0.1, 0.14])
    rect(d, { x: b.x, y, w: Math.max(d.dpr, (b.w * v) / PEOPLE), h }, fade(c, 0.75))
    d.label(b.x + 8 * d.dpr, y + h / 2, name, COLORS.text, 'l')
    d.label(b.x + b.w - 8 * d.dpr, y + h / 2, v.toLocaleString(), COLORS.text, 'r')
  }
  const h = (top.h - 6 * d.dpr) / 2
  bar(top.y, h, now, COLORS.red, '읽고, 더하고, 쓰기')
  bar(top.y + h + 6 * d.dpr, h, right, COLORS.green, '끊기지 않는 더하기')
  // 아래: 되풀이한 결과들
  rect(d, low, [0.075, 0.085, 0.12])
  const most = Math.max(1, ...tallies) * 1.15
  tallies.forEach((v, i) => {
    const w = low.w / 24
    const t = (v / most) * (low.h - 22 * d.dpr)
    rect(d, { x: low.x + i * w + w * 0.15, y: low.y + low.h - t, w: w * 0.7, h: t }, fade(COLORS.red, i === tallies.length - 1 ? 0.95 : 0.5))
  })
  d.label(low.x + 6 * d.dpr, low.y + 10 * d.dpr, `되풀이할 때마다 (가장 큰 것 ${Math.max(0, ...tallies).toLocaleString()})`, COLORS.dim, 'l')
  return [`${PEOPLE.toLocaleString()}명이 숫자판 ${BINS[values.bins]!.toLocaleString()}개에 하나씩 더한다`, `그냥 더하면 ${(Math.floor((1 - now / PEOPLE) * 10000) / 100).toFixed(2)}%를 잃어버렸다 · 이 기기에서 잰 값`]
}

// ── 4: 판 하나와 둘 ──────────────────────────────────────
const [PX, PY] = [96, 64]
const face = () =>
  Uint32Array.from({ length: PX * PY }, (_, k) => {
    const [x, y] = [k % PX, Math.floor(k / PX)]
    const r = Math.hypot(x - 34, y - 32)
    const eye = Math.hypot(x - 26, y - 25) < 4 || Math.hypot(x - 42, y - 25) < 4
    const mouth = r > 12 && r < 16 && y > 37
    if (r < 24) return eye || mouth ? 1 : 3
    return x > 66 && x < 90 && y > 10 && y < 54 && (Math.floor(x / 4) + Math.floor(y / 4)) % 2 === 0 ? 2 : 0
  })
let pair: { same: GPUBuffer; two: GPUBuffer[]; steps: number; view: Uint8ClampedArray<ArrayBuffer>[] } | null = null
const PAINT: Color[] = [[0.08, 0.1, 0.15], [0.12, 0.1, 0.14], [0.36, 0.62, 0.95], [1, 0.8, 0.36]]
function drawBoards(d: Draw): Lines {
  if (!pair) {
    const paint = pixels(face(), (v) => PAINT[v]!)
    pair = { same: lab!.buffer(face()), two: [lab!.buffer(face()), lab!.buffer(face())], steps: 0, view: [paint, paint] }
    next = clock + 1.2
  }
  if (clock >= next && !busy) {
    const k = pair
    lab!.run([
      { entry: 'shiftSame', group: lab!.bind('shiftSame', { 7: k.same }), size: [PX / 8, PY / 8] },
      { entry: 'shiftTwo', group: lab!.bind('shiftTwo', { 8: k.two[0]!, 9: k.two[1]! }), size: [PX / 8, PY / 8] },
    ])
    k.two.reverse()
    busy = true
    next = clock + 0.12
    const mine = alive
    void Promise.all([lab!.read(k.same), lab!.read(k.two[0]!)]).then((got) => {
      if (mine !== alive) return
      busy = false
      if (pair !== k || !got[0] || !got[1]) return
      k.steps++
      k.view = got.map((v) => pixels(v!, (c) => PAINT[c]!))
    })
    if (k.steps >= PX) {
      pair = null
      return drawBoards(d)
    }
  }
  const boxes = split(area(d), 0.5, 12 * d.dpr)
  boxes.forEach((box, k) => {
    const b = fit({ x: box.x, y: box.y + 16 * d.dpr, w: box.w, h: box.h - 16 * d.dpr }, PX / PY)
    d.image(`board${k}`, pair!.view[k]!, PX, PY, b)
    frameBox(d, b, k ? COLORS.green : COLORS.red, 1.5)
    d.label(b.x + b.w / 2, b.y - 9 * d.dpr, k ? '읽는 판과 쓰는 판을 나눴다' : '한 판에서 읽고 쓴다', k ? COLORS.green : COLORS.red)
  })
  return ['칸마다 왼쪽 이웃을 베낀다 = 그림이 오른쪽으로 간다', `${pair.steps}걸음 · 같은 일을 이 기기의 GPU 에 시킨 결과`]
}

// ── 5: 함께 더하기 ───────────────────────────────────────
let sums: Uint32Array | null = null
const HAND = [3, 1, 4, 1, 5, 9, 2, 6]
/** 사람과 차례마다 걸리는 시간. 늘 같은 값이 나온다. */
const pace = (who: number, round: number) => 0.7 + 1.5 * (((who * 53 + round * 31 + 17) % 29) / 29)
function drawTeam(d: Draw): Lines {
  if (!sums && !busy) {
    const out = lab!.buffer(new Uint32Array(1))
    lab!.run([{ entry: 'together', group: lab!.bind('together', { 10: out }), size: [1] }])
    busy = true
    const mine = alive
    void lab!.read(out).then((v) => {
      if (mine !== alive) return
      busy = false
      sums = v
    })
  }
  const team = teamSum(HAND, pace, values.wait === 1)
  const end = Math.max(...team.jobs.map((j) => j.to))
  const b = area(d, 6)
  const now = Math.min(end, (clock * 1.1) % (end + 2.2))
  const left = 46 * d.dpr
  const X = (t: number) => b.x + left + (t / end) * (b.w - left - 6 * d.dpr)
  const row = b.h / 8
  HAND.forEach((v, who) => {
    const y = b.y + row * who
    d.label(b.x, y + row / 2, `${who}번: ${v}`, COLORS.dim, 'l')
    d.line(X(0), y + row / 2, X(end), y + row / 2, COLORS.grid, 1)
  })
  // 저마다 어떤 값을 읽어야 맞는가
  const honest = teamSum(HAND, pace, true).jobs
  team.jobs.forEach((j, k) => {
    if (now < j.from) return
    const ok = j.read === honest[k]!.read && j.wrote === honest[k]!.wrote
    const y = b.y + row * j.who + row * 0.14
    const w = X(Math.min(now, j.to)) - X(j.from)
    rect(d, { x: X(j.from), y, w, h: row * 0.72 }, fade(ok ? COLORS.green : COLORS.red, 0.55))
    if (now >= j.to) d.label((X(j.from) + X(j.to)) / 2, y + row * 0.36, d.compact ? `${j.wrote}` : `${j.wrote - j.read}+${j.read}=${j.wrote}`, COLORS.text)
    const from = b.y + row * (j.who + 2 ** j.round + 0.5)
    d.line(X(j.from), from, X(j.from), y + row * 0.72, fade(ok ? COLORS.green : COLORS.red, 0.7), 1.4)
  })
  for (const t of team.walls) if (now >= t) d.line(X(t), b.y, X(t), b.y + b.h, COLORS.yellow, 2)
  const right = HAND.reduce((a, v) => a + v, 0)
  return [values.wait ? '노란 줄에서 모두 기다린다' : '저마다 제 속도로 간다 (빨강은 낡은 값을 읽은 것)', `${now >= end ? `0번에 모인 값 ${team.answer}` : '둘씩 짝지어 더하는 중'} · 정답 ${right}${sums ? ` · 이 기기에서 64명이 더한 값 ${sums[0]!.toLocaleString()}` : ''}`]
}

// ── 6: 세 군데의 메모리 ──────────────────────────────────
function drawPlaces(d: Draw): Lines {
  const b = area(d, 6)
  const teams = 3
  const gap = 10 * d.dpr
  const store = { x: b.x, y: b.y + b.h * 0.74, w: b.w, h: b.h * 0.26 }
  rect(d, store, fade(COLORS.blue, 0.22))
  frameBox(d, store, COLORS.blue, 1.5)
  d.label(store.x + store.w / 2, store.y + store.h / 2, d.compact ? 'storage: 모두가 함께 본다 · 128MB까지' : 'storage 버퍼: 모든 조가 함께 본다 · 한 번에 128MB까지', COLORS.text)
  const w = (b.w - gap * (teams - 1)) / teams
  const beat = Math.floor(clock * 1.2) % 3
  for (let t = 0; t < teams; t++) {
    const box = { x: b.x + t * (w + gap), y: b.y, w, h: b.h * 0.62 }
    frameBox(d, box, COLORS.axis, 1.2)
    const board = { x: box.x + w * 0.08, y: box.y + box.h * 0.62, w: w * 0.84, h: box.h * 0.3 }
    rect(d, board, fade(COLORS.yellow, 0.2))
    frameBox(d, board, COLORS.yellow, 1.5)
    d.label(board.x + board.w / 2, board.y + board.h / 2, d.compact ? '칠판 16KB' : 'workgroup: 조의 칠판 · 16KB', COLORS.text)
    for (let p = 0; p < 4; p++) {
      const x = box.x + (w * (p + 0.5)) / 4
      const y = box.y + box.h * 0.24
      const s = Math.min(w / 5.2, box.h * 0.3)
      rect(d, { x: x - s / 2, y: y - s / 2, w: s, h: s }, fade(COLORS.green, 0.25))
      frameBox(d, { x: x - s / 2, y: y - s / 2, w: s, h: s }, COLORS.green, 1.3)
      const on = (p + t) % 3 === beat
      if (on) d.line(x, y + s / 2, x, board.y, COLORS.yellow, 1.6)
    }
    const x = board.x + board.w / 2
    if (beat === t) d.arrow(x, board.y + board.h, x, store.y, COLORS.blue, 2)
  }
  return ['초록: 저마다의 쪽지(private) · 노랑: 조의 칠판 · 파랑: 버퍼', '아래로 갈수록 크고 멀다 · 숫자는 기본 한도']
}

// ── 7: 바이트 자리 ───────────────────────────────────────
const SHAPES: readonly (readonly Member[])[] = [
  [{ name: 'mass', kind: 'f32' }, { name: 'pos', kind: 'vec3f' }, { name: 'life', kind: 'f32' }, { name: 'vel', kind: 'vec3f' }],
  [{ name: 'pos', kind: 'vec3f' }, { name: 'mass', kind: 'f32' }, { name: 'vel', kind: 'vec3f' }, { name: 'life', kind: 'f32' }],
  [{ name: 'pos', kind: 'vec3f' }],
]
function drawBytes(d: Draw): Lines {
  const members = SHAPES[values.order]!
  const { offsets, size, used } = layout(members)
  const b = area(d, 4)
  const rows = 6
  const per = 4 // 한 줄에 네 칸(16바이트)
  const side = 40 * d.dpr
  const cell = { w: (b.w - side) / per, h: Math.min(b.h / rows, 74 * d.dpr) }
  const count = Math.max(1, Math.ceil((rows * 16) / size))
  for (let r = 0; r < rows; r++) {
    d.label(b.x + side - 6 * d.dpr, b.y + (r + 0.5) * cell.h, `${r * 16}`, COLORS.dim, 'r')
    for (let c = 0; c < per; c++) frameBox(d, { x: b.x + side + c * cell.w, y: b.y + r * cell.h, w: cell.w, h: cell.h }, COLORS.grid, 1)
  }
  for (let n = 0; n < count; n++)
    members.forEach((m, k) => {
      const words = { f32: 1, vec2f: 2, vec3f: 3, vec4f: 4 }[m.kind]
      for (let w = 0; w < words; w++) {
        const at = (n * size + offsets[k]!) / 4 + w
        const [r, c] = [Math.floor(at / per), at % per]
        if (r >= rows) return
        const box = { x: b.x + side + c * cell.w + 2 * d.dpr, y: b.y + r * cell.h + 2 * d.dpr, w: cell.w - 4 * d.dpr, h: cell.h - 4 * d.dpr }
        rect(d, box, fade(m.kind === 'f32' ? COLORS.yellow : m.name === 'pos' ? COLORS.blue : COLORS.green, n % 2 ? 0.28 : 0.6))
        d.label(box.x + box.w / 2, box.y + box.h / 2, words === 1 ? m.name : `${m.name}.${'xyzw'[w]}`, COLORS.text)
      }
    })
  return [`구조체 하나 ${size}바이트 · 쓰는 것은 ${used}바이트`, `빈칸 ${size - used}바이트 (${(((size - used) / size) * 100).toFixed(0)}%) · 한 줄이 16바이트`]
}

// ── 8: 남는 사람 ─────────────────────────────────────────
function drawSpare(d: Draw): Lines {
  const size = 64
  const n = values.items
  const teams = Math.ceil(n / size)
  const b = area(d)
  const g = gridIn(32, 8, b.x, b.y, b.w, b.h)
  const gap = Math.min(d.dpr, g.cell * 0.1)
  for (let k = 0; k < 256; k++) {
    // 한 조는 8×8 네모
    const t = Math.floor(k / 64)
    const [x, y] = [t * 8 + (k % 8), Math.floor((k % 64) / 8)]
    const c: Color = k < n ? fade(TEAM[t]!, 0.8) : k < teams * size ? fade(COLORS.red, 0.3) : [0.09, 0.1, 0.14]
    rect(d, { x: g.x0 + x * g.cell + gap, y: g.y0 + y * g.cell + gap, w: g.cell - 2 * gap, h: g.cell - 2 * gap }, c)
  }
  for (let t = 0; t < teams; t++) frameBox(d, { x: g.x0 + t * 8 * g.cell, y: g.y0, w: 8 * g.cell, h: 8 * g.cell }, COLORS.text, 1.5)
  return [`일감 ${n}개, 한 조에 ${size}명 → 조 ${teams}개를 부른다`, `할 일이 없는 사람 ${teams * size - n}명 (붉은 칸)은 바로 돌아간다`]
}

// ── 9: 가져오기 ──────────────────────────────────────────
function drawBack(d: Draw): Lines {
  const b = area(d, 6)
  const [pic, line] = split(b, 0.42, 12 * d.dpr)
  const p = fit(pic, NX / NY)
  stir(p, 12)
  if (shown) d.image('ink', shown, NX, NY, p)
  frameBox(d, p, COLORS.axis, 1)
  const t = (clock * 0.32) % 1.25
  const lane = line.h / 2
  const X = (v: number) => line.x + 34 * d.dpr + v * (line.w - 40 * d.dpr)
  const names = ['CPU', 'GPU']
  names.forEach((n, k) => {
    d.label(line.x, line.y + lane * (k + 0.5), n, COLORS.dim, 'l')
    rect(d, { x: X(0), y: line.y + lane * k + lane * 0.2, w: X(1) - X(0), h: lane * 0.6 }, [0.09, 0.1, 0.14])
  })
  const block = (k: number, a: number, z: number, c: Color, text: string) => {
    if (t < a) return
    rect(d, { x: X(a), y: line.y + lane * k + lane * 0.2, w: X(Math.min(t, z)) - X(a), h: lane * 0.6 }, fade(c, 0.6))
    if (t > (a + z) / 2) d.label((X(a) + X(z)) / 2, line.y + lane * (k + 0.5), text, COLORS.text)
  }
  block(0, 0, 0.16, COLORS.yellow, '시킴')
  block(0, 0.16, 0.82, [0.35, 0.38, 0.48], d.compact ? '다른 일' : '기다리지 않고 다른 일')
  block(0, 0.82, 1, COLORS.green, '받음')
  block(1, 0.2, 0.6, COLORS.blue, '계산')
  block(1, 0.6, 0.8, COLORS.purple, d.compact ? '복사' : '옮겨 적기')
  if (t > 0.16) d.arrow(X(0.16), line.y + lane * 0.8, X(0.2), line.y + lane * 1.2, COLORS.yellow, 2)
  if (t > 0.8) d.arrow(X(0.8), line.y + lane * 1.2, X(0.83), line.y + lane * 0.8, COLORS.green, 2)
  const sorted = [...waits].sort((a, b) => a - b)
  return ['시킨 일의 결과는 나중에 온다', sorted.length ? `이 기기: 시킨 뒤 돌려받기까지 ${sorted[sorted.length >> 1]!.toFixed(1)}ms (가운데 값)` : '…']
}

export function frame(time: number): void {
  if (!d || !lab) return
  const dt = Math.max(0, Math.min(time - last, 0.05))
  last = time
  clock += dt
  if (restart) {
    clock = next = runs = 0
    tallies = []
    kept = null
    pair = null
    ranks = null
    pour()
    restart = false
  }
  d.begin()
  const draw = [drawInk, drawGroups, drawOrder, drawLost, drawBoards, drawTeam, drawPlaces, drawBytes, drawSpare, drawBack][values.scene]!
  const [a, b] = draw(d)
  info(d, 0, a)
  info(d, 1, b)
  d.end()
}

export function dispose(): void {
  alive++
  d?.dispose()
  d = null
  lab = null
  ink = null
}
