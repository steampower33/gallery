// 카메라 모델과 보정: 사진의 한 점과 세상의 한 점을 잇는 숫자들, 그리고 그 숫자를 알아내는 법.
//   camera.ts             찍는 식, 휨, 평면 변환, 보정 (글 끝에 실린다)
//   ../_shared/picture.ts 연습용 사진
//   index.ts              장면과 그림
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import { escapeHtml, fade, fit, frameBox, info, pixels, rect, split, under, type Box } from '../_shared/figure'
import { eye, photograph, read, shoot, type Eye, type Photo, type V3 } from '../_shared/picture'
import { bend, firstGuess, homography, misses, project, refine, rms, turn, unbend, warp, type Lens, type Pose, type V2 } from './camera'
import code from './camera.ts?raw'
import notesHtml from './notes.md'

export const notes = notesHtml.replace('{{code}}', () => escapeHtml(code.trim()))

const values = { scene: 0, f: 170, dolly: 0, yaw: 0, side: 0, wrong: 1, k1: -0.35, undo: 0, shots: 3, stage: 0, front: 0 }

export const params: readonly ParamDef[] = [
  { key: 'scene', label: '장면 (0 반직선 · 1 바늘구멍 · 2 가상 상자 · 3 렌즈의 휨 · 4 평면 펴기 · 5 보정)', min: 0, max: 5, step: 1, value: values.scene },
  { key: 'f', label: '초점거리 f (픽셀)', min: 90, max: 420, step: 5, value: values.f },
  { key: 'dolly', label: '바늘구멍: 공의 크기를 지키며 물러나기', min: 0, max: 1, step: 1, value: values.dolly },
  { key: 'yaw', label: '가상 상자: 카메라를 돌린 각', min: -20, max: 20, step: 1, value: values.yaw },
  { key: 'side', label: '가상 상자: 카메라를 옮긴 거리', min: -0.8, max: 0.8, step: 0.05, value: values.side },
  { key: 'wrong', label: '가상 상자: 초점거리를 잘못 안 정도 (배)', min: 0.7, max: 1.4, step: 0.01, value: values.wrong },
  { key: 'k1', label: '렌즈가 휜 정도 k1', min: -0.5, max: 0.5, step: 0.01, value: values.k1 },
  { key: 'undo', label: '렌즈의 휨 되돌리기', min: 0, max: 1, step: 1, value: values.undo },
  { key: 'shots', label: '보정: 사진 수', min: 2, max: 8, step: 1, value: values.shots },
  { key: 'stage', label: '보정 (0 첫 어림 · 1 다듬기)', min: 0, max: 1, step: 1, value: values.stage },
  { key: 'front', label: '보정: 마주 보고만 찍기', min: 0, max: 1, step: 1, value: values.front },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 한 점은 반직선
  pinhole: { scene: 1 }, // 깊이로 나눈다
  dolly: { scene: 1, dolly: 1, f: 330 }, // 물러나며 당긴다
  inside: { scene: 2 }, // 안의 숫자와 밖의 숫자
  wrong: { scene: 2, wrong: 1.3, side: 0.4 }, // 숫자가 틀리면
  lens: { scene: 3 }, // 렌즈가 휜다
  undo: { scene: 3, undo: 1 }, // 휨을 편다
  flat: { scene: 4 }, // 비스듬한 것을 편다
  guess: { scene: 5 }, // 바둑판을 찍는다
  refine: { scene: 5, stage: 1, shots: 6 }, // 모두 함께 다듬는다
  front: { scene: 5, stage: 1, shots: 6, front: 1 }, // 마주 보고만 찍으면
  free: { scene: 2, wrong: 1.1 },
}

let d: Draw | null = null
let last = 0
let clock = 0
let marks: V2[] | null = null
let held = -1
let solved: { shots: V2[][]; poses: Pose[]; lens: Lens; error: number } | null = null

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
  if (key === 'shots' || key === 'stage' || key === 'front') solved = null
  if (key === 'scene') marks = null
}
export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  d = createDraw(canvas, device, gpu)
  last = 0
  marks = null
}

const ORANGE: Color = [1, 0.66, 0.3]
type Lines = [string, string]
const area = (d: Draw): Box => {
  const top = under(d, 2)
  return { x: 12 * d.dpr, y: top, w: d.w - 24 * d.dpr, h: d.h - top - 12 * d.dpr }
}

// 같은 카메라로 찍은 사진은 다시 찍지 않는다. 칸(slot)마다 마지막 한 장만 기억한다
const album = new Map<string, { key: string; photo: Photo; rgba: Uint8ClampedArray<ArrayBuffer> }>()
function take(slot: string, w: number, h: number, f: number, e: Eye, samples = 1): { photo: Photo; rgba: Uint8ClampedArray<ArrayBuffer> } {
  const key = [w, h, f, e.at, e.rows, samples].join()
  let p = album.get(slot)
  if (!p || p.key !== key) {
    const photo = photograph(w, h, f, e, 0.2, samples)
    album.set(slot, (p = { key, photo, rgba: pixels(photo.gray) }))
  }
  return p
}

const HOME: Eye = eye([0, 1.3, -0.25], 0, 0.16)
const inside = (d: Draw, b: Box) => d.pointer.down && d.pointer.x > b.x && d.pointer.x < b.x + b.w && d.pointer.y > b.y && d.pointer.y < b.y + b.h
const back = (e: Eye, u: number, v: number, z: number): V3 => [0, 1, 2].map((i) => e.at[i]! + (e.rows[0][i]! * u + e.rows[1][i]! * v + e.rows[2][i]!) * z) as unknown as V3

/** 위에서 내려다본 방: 가로가 x, 위쪽이 z */
function plan(d: Draw, b: Box): { X: (x: number) => number; Y: (z: number) => number; s: number } {
  const s = Math.min(b.w / 4.6, b.h / 5.2)
  const X = (x: number) => b.x + b.w / 2 + x * s
  const Y = (z: number) => b.y + b.h - (z + 0.7) * s
  rect(d, b, [0.07, 0.08, 0.115])
  d.line(X(-2.2), Y(4.2), X(2.2), Y(4.2), COLORS.axis, 4)
  d.line(X(-0.73), Y(4.16), X(0.83), Y(4.16), COLORS.purple, 4)
  d.circle(X(-0.62), Y(2.5), (0.45 * s) / d.dpr, [0.42, 0.45, 0.55])
  const [c, w] = [Math.cos(0.6), Math.sin(0.6)]
  const corner = ([p, q]: readonly [number, number]): [number, number] => [X(0.62 + (c * p + w * q) * 0.36), Y(2.75 + (-w * p + c * q) * 0.36)]
  d.fill(([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).flatMap(corner), [0.55, 0.5, 0.4])
  frameBox(d, b, COLORS.grid)
  return { X, Y, s }
}

function drawRay(d: Draw): Lines {
  const [l, r] = split(area(d), 0.58, 12 * d.dpr)
  const [W, H, F] = [200, 150, 176]
  const a = fit(l, W / H)
  const { photo, rgba } = take('ray', W, H, F, HOME, 2)
  d.image('ray', rgba, W, H, a)
  frameBox(d, a, COLORS.grid)
  const p = d.pointer
  const [x, y] = inside(d, a) ? [((p.x - a.x) / a.w) * W, ((p.y - a.y) / a.h) * H] : [100 + 70 * Math.cos(clock * 0.5), 82 + 40 * Math.sin(clock * 0.8)]
  const z = photo.depth[Math.floor(y) * W + Math.floor(x)]!
  const [u, v] = [(x - W / 2) / F, (y - H / 2) / F]
  const at = back(HOME, u, v, z)
  const [px, py] = [a.x + (x / W) * a.w, a.y + (y / H) * a.h]
  d.ring(px, py, 8, COLORS.yellow, 2.5)
  d.circle(px, py, 2.5, COLORS.yellow)
  const m = plan(d, r)
  const eyeAt: [number, number] = [m.X(HOME.at[0]), m.Y(HOME.at[2])]
  for (const side of [-W / 2, W / 2]) {
    const q = back(HOME, side / F, 0, 4.2)
    const k = Math.min(1, (r.w / 2 - 4) / m.s / Math.max(1e-6, Math.abs(q[0])))
    d.line(...eyeAt, m.X(q[0] * k), m.Y(HOME.at[2] + (q[2] - HOME.at[2]) * k), COLORS.axis, 1.3)
  }
  const far = back(HOME, u, v, 4.9)
  const cut = Math.min(1, (r.w / 2 - 4) / m.s / Math.max(1e-6, Math.abs(far[0])), (4.35 - HOME.at[2]) / (far[2] - HOME.at[2]))
  d.line(...eyeAt, m.X(far[0] * cut), m.Y(HOME.at[2] + (far[2] - HOME.at[2]) * cut), fade(COLORS.yellow, 0.7), 2.2)
  d.circle(...eyeAt, 6, COLORS.blue)
  d.circle(m.X(at[0]), m.Y(at[2]), 6, COLORS.yellow)
  d.label(r.x + 8 * d.dpr, r.y + 12 * d.dpr, '위에서 본 방', COLORS.dim, 'l')
  return [`사진의 (${x.toFixed(0)}, ${y.toFixed(0)}) · 눌러서 옮긴다`, `이 반직선 위의 점은 모두 같은 픽셀에 찍힌다 · 진짜 깊이 ${z.toFixed(2)}m`]
}

function drawPinhole(d: Draw): Lines {
  const b = area(d)
  const [l, r] = split(b, 0.5, 12 * d.dpr)
  // 공의 크기를 지키려면 거리도 f 에 비례해 물러난다
  const f = values.f
  const base = 2.72
  const z = values.dolly ? (base * f) / 170 : base
  const e: Eye = eye([-0.25, 0.75, 2.5 - z], 0, 0.02)
  const [W, H] = [120, 90]
  const a = fit(l, W / H)
  d.image('pin', take('pin', W, H, (f * W) / 200, e, 2).rgba, W, H, a)
  frameBox(d, a, COLORS.grid)
  // 오른쪽: 옆에서 본 바늘구멍
  rect(d, r, [0.07, 0.08, 0.115])
  const s = Math.min(r.w / 7.6, r.h / 3.2)
  const [ox, oy] = [r.x + r.w - 0.9 * s, r.y + r.h * 0.56]
  // 공은 오른쪽에 두고 카메라가 왼쪽으로 물러난다
  const cam = Math.max(r.x + 8 * d.dpr, ox - z * s)
  const k = (ox - cam) / z
  const fl = (f / 170) * 0.62 * k // 사진이 맺히는 판까지의 거리
  const top = 0.45 * k
  d.line(r.x + 6 * d.dpr, oy, r.x + r.w - 6 * d.dpr, oy, COLORS.grid, 1.2)
  d.circle(ox, oy, top / d.dpr, [0.42, 0.45, 0.55])
  const image = (top * fl) / (ox - cam)
  d.line(cam, oy, ox, oy - top, fade(COLORS.yellow, 0.8), 1.8)
  d.line(cam, oy, ox, oy + top, fade(COLORS.yellow, 0.8), 1.8)
  d.line(cam + fl, oy - 0.62 * 0.44 * k, cam + fl, oy + 0.62 * 0.44 * k, COLORS.text, 2)
  d.line(cam + fl, oy - image, cam + fl, oy + image, ORANGE, 5)
  d.circle(cam, oy, 6, COLORS.blue)
  d.label(cam + fl / 2, oy + 0.62 * 0.44 * k + 12 * d.dpr, 'f', COLORS.text)
  d.label((cam + ox) / 2, r.y + r.h - 16 * d.dpr, `거리 ${z.toFixed(2)}m`, COLORS.dim)
  frameBox(d, r, COLORS.grid)
  const angle = (2 * Math.atan(100 / f) * 180) / Math.PI
  return [`초점거리 ${f}픽셀 · 가로로 ${angle.toFixed(0)}도가 보인다`, `공의 반지름 0.45m → 사진에서 ${((f * 0.45) / z).toFixed(0)}픽셀 = f × 0.45 ÷ ${z.toFixed(2)}`]
}

const CUBE = { at: [-0.03, 0, 2.1] as V3, half: 0.14 }
const DOWN = 0.22
function drawInside(d: Draw): Lines {
  const b = area(d)
  const [l, r] = split(b, 0.66, 14 * d.dpr)
  const yaw = (values.yaw * Math.PI) / 180
  const e = eye([values.side, 1.3, -0.25], yaw - Math.atan2(values.side, 3) * 0.8, DOWN)
  const [W, H, F] = [160, 120, 141]
  const a = fit(l, W / H)
  d.image('ar', take('ar', W, H, F, e, 2).rgba, W, H, a)
  // 가상 상자: 카메라가 바닥의 표시(노란 네모)에 맞게 놓였다고 믿고 그린다
  const px = (p: V3, f: number): [number, number] => {
    const [u, v] = shoot(p, e, f, W, H)
    return [a.x + (u / W) * a.w, a.y + (v / H) * a.h]
  }
  const h = CUBE.half
  const base = ([[-h, -h], [h, -h], [h, h], [-h, h]] as const).map(([x, z]): V3 => [CUBE.at[0] + x, 0, CUBE.at[2] + z])
  d.polyline(base.flatMap((p) => px(p, F)), COLORS.yellow, 2, true)
  const f = F * values.wrong
  const foot = base.map((p) => px(p, f))
  const roof = base.map((p) => px([p[0], h * 2, p[2]], f))
  const face = (i: number, j: number, c: Color) => d.fill([...foot[i]!, ...foot[j]!, ...roof[j]!, ...roof[i]!], c)
  face(3, 0, fade([0.25, 0.65, 0.5], 0.85))
  face(1, 2, fade([0.25, 0.65, 0.5], 0.85))
  face(0, 1, fade([0.4, 0.9, 0.68], 0.9))
  d.fill(roof.flat(), fade([0.62, 1, 0.84], 0.95))
  frameBox(d, a, COLORS.grid)
  // 오른쪽: 숫자들
  const line = (k: number, text: string, c: Color = COLORS.text) => d.label(r.x + 2 * d.dpr, r.y + (14 + k * (d.compact ? 17 : 25)) * d.dpr, text, c, 'l')
  line(0, '안의 숫자 (카메라의 것)', ORANGE)
  line(1, `f = ${f.toFixed(0)}`, values.wrong === 1 ? COLORS.text : COLORS.red)
  line(2, `한가운데 (${W / 2}, ${H / 2})`)
  line(3.4, '밖의 숫자 (어디서 찍었나)', COLORS.blue)
  line(4.4, `자리 (${e.at.map((v) => v.toFixed(2)).join(', ')})`)
  const deg = Math.atan2(e.rows[2][0], e.rows[2][2]) * (180 / Math.PI)
  line(5.4, `좌우 ${deg.toFixed(0)}도 · 아래로 ${((DOWN * 180) / Math.PI).toFixed(0)}도`)
  const off = Math.hypot(foot[0]![0] - px(base[0]!, F)[0], foot[0]![1] - px(base[0]!, F)[1]) / (a.w / W)
  return ['사진 위에 가상 상자를 얹는다', values.wrong === 1 ? '숫자가 맞으면 노란 네모 위에 딱 앉는다' : `초점거리를 ${values.wrong.toFixed(2)}배로 잘못 알았다 · ${off.toFixed(1)}픽셀 어긋났다`]
}

let bent: { key: string; rgba: Uint8ClampedArray<ArrayBuffer> } | null = null
function drawLens(d: Draw): Lines {
  const b = fit(area(d), 4 / 3)
  const [W, H, F] = [200, 150, 118]
  const lens: Lens = { f: F, cx: W / 2, cy: H / 2, k1: values.k1, k2: 0 }
  const key = `${values.k1}`
  if (bent?.key !== key) {
    // 휜 사진의 픽셀마다, 휘지 않은 카메라라면 어디를 봤을지 찾아서 넓게 찍은 사진에서 읽는다
    const wide = take('wide', 320, 240, F, HOME).photo
    const g = new Float32Array(W * H)
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const [u, v] = unbend([(x + 0.5 - W / 2) / F, (y + 0.5 - H / 2) / F], lens, 24)
        g[y * W + x] = read(wide.gray, 320, 240, u * F + 160, v * F + 120)
      }
    const back = new Float32Array(W * H)
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const [u, v] = bend([(x + 0.5 - W / 2) / F, (y + 0.5 - H / 2) / F], lens)
        back[y * W + x] = read(g, W, H, u * F + W / 2, v * F + H / 2)
      }
    bent = { key, rgba: pixels(g) }
    straight = { key, rgba: pixels(back) }
  }
  const undo = values.undo > 0
  d.image(undo ? 'straight' : 'bent', undo ? straight!.rgba : bent.rgba, W, H, b)
  // 세상에서는 곧은 바둑판 줄
  const at = (u: number, v: number): [number, number] => {
    const [x, y] = undo ? [u, v] : bend([u, v], lens)
    return [b.x + ((x * F + W / 2) / W) * b.w, b.y + ((y * F + H / 2) / H) * b.h]
  }
  const within = (q: readonly number[]) => q[0]! > b.x && q[0]! < b.x + b.w && q[1]! > b.y && q[1]! < b.y + b.h
  const rule = (f: (t: number) => [number, number], c: Color) => {
    let run: number[] = []
    for (let i = 0; i <= 60; i++) {
      const q = f(i / 60)
      if (within(q)) run.push(...q)
      else {
        if (run.length > 3) d.polyline(run, c, 1.6)
        run = []
      }
    }
    if (run.length > 3) d.polyline(run, c, 1.6)
  }
  for (let i = -4; i <= 4; i++) {
    rule((t) => at(i * 0.2, (t - 0.5) * 1.6), fade(COLORS.yellow, 0.75))
    if (Math.abs(i) < 4) rule((t) => at((t - 0.5) * 2, i * 0.2), fade(COLORS.yellow, 0.75))
  }
  frameBox(d, b, COLORS.grid)
  const edge = bend([0.8, 0], lens)[0] - 0.8
  return [undo ? '휨을 되돌린 사진' : `렌즈의 휨 k1 = ${values.k1.toFixed(2)} · ${values.k1 < 0 ? '술통처럼 부푼다' : values.k1 > 0 ? '실패처럼 오목하다' : '휘지 않았다'}`, `노란 줄은 세상에서 곧은 줄 · 옆 끝 가까이에서 ${Math.abs(edge * F).toFixed(1)}픽셀 ${undo ? '밀렸던 것을 폈다' : '밀린다'}`]
}
let straight: { key: string; rgba: Uint8ClampedArray<ArrayBuffer> } | null = null

const SLANT: Eye = eye([1.9, 1.35, 2.35], -0.86, -0.08)
let opened: { key: string; rgba: Uint8ClampedArray<ArrayBuffer> } | null = null
function drawFlat(d: Draw): Lines {
  const [l, r] = split(area(d), 0.5, 12 * d.dpr)
  const [W, H, F] = [200, 150, 190]
  const { photo, rgba } = take('slant', W, H, F, SLANT, 2)
  const a = fit(l, W / H)
  d.image('slant', rgba, W, H, a)
  const [x0, x1, y0, y1] = [0.05 - 0.78, 0.05 + 0.78, 1.55 + 0.5, 1.55 - 0.5]
  marks ??= ([[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as const).map(([x, y]): V2 => {
    const q = shoot([x, y, 4.2], SLANT, F, W, H)
    return [q[0], q[1]]
  })
  const P = (p: V2): [number, number] => [a.x + (p[0] / W) * a.w, a.y + (p[1] / H) * a.h]
  const p = d.pointer
  if (!p.down) held = -1
  else if (held < 0 && inside(d, a)) held = marks.map((m, i) => [Math.hypot(P(m)[0] - p.x, P(m)[1] - p.y), i] as const).sort((m, n) => m[0] - n[0])[0]![1]
  if (held >= 0) marks[held] = [Math.max(0, Math.min(W, ((p.x - a.x) / a.w) * W)), Math.max(0, Math.min(H, ((p.y - a.y) / a.h) * H))]
  const [ow, oh] = [156, 100]
  const key = marks.flat().map((v) => v.toFixed(1)).join()
  const Hm = homography([[0, 0], [ow, 0], [ow, oh], [0, oh]], marks)
  if (opened?.key !== key) {
    const g = new Float32Array(ow * oh)
    for (let y = 0; y < oh; y++)
      for (let x = 0; x < ow; x++) {
        const [u, v] = warp(Hm, [x + 0.5, y + 0.5])
        g[y * ow + x] = read(photo.gray, W, H, u, v)
      }
    opened = { key, rgba: pixels(g) }
  }
  const o = fit(r, ow / oh)
  d.image('open', opened.rgba, ow, oh, o)
  frameBox(d, a, COLORS.grid)
  frameBox(d, o, COLORS.yellow, 2)
  d.polyline(marks.flatMap(P), COLORS.yellow, 2, true)
  marks.forEach((m, i) => d.circle(...P(m), i === held ? 9 : 6.5, COLORS.yellow))
  return ['벽그림의 네 모서리를 끌어 보자', '오른쪽 픽셀마다 왼쪽의 어디인지 찾아서 읽어 온다']
}

// ---- 보정 ----

const REAL: Lens = { f: 560, cx: 331, cy: 228, k1: -0.22, k2: 0.06 }
const BOARD: V2[] = Array.from({ length: 48 }, (_, k): V2 => [((k % 8) - 3.5) * 0.1, (Math.floor(k / 8) - 2.5) * 0.1])
function calibrate() {
  if (solved) return solved
  let seed = values.front ? 5 : 11
  const dice = () => (seed = (seed * 48271) % 2147483647) / 2147483647
  const bell = () => Math.sqrt(-2 * Math.log(dice() + 1e-9)) * Math.cos(2 * Math.PI * dice())
  const real: Pose[] = Array.from({ length: values.shots }, () =>
    values.front
      ? [bell() * 1e-3, bell() * 1e-3, (dice() - 0.5) * 0.5, (dice() - 0.5) * 0.4, (dice() - 0.5) * 0.3, 1 + dice() * 0.7]
      : [(dice() - 0.5) * 1.3, (dice() - 0.5) * 1.5, (dice() - 0.5) * 0.7, (dice() - 0.5) * 0.5, (dice() - 0.5) * 0.36, 1 + dice() * 0.7],
  )
  const shots = real.map((p) => {
    const R = turn([p[0], p[1], p[2]])
    return BOARD.map((b): V2 => {
      const q = project([b[0], b[1], 0], R, [p[3], p[4], p[5]], REAL)
      return [q[0] + bell() * 0.3, q[1] + bell() * 0.3]
    })
  })
  const first = firstGuess(BOARD, shots, 640, 480)
  const got = values.stage ? refine(BOARD, shots, first.lens, first.poses, 14) : first
  return (solved = { shots, ...got, error: rms(misses(BOARD, shots, got.lens, got.poses)) })
}
function drawCalibrate(d: Draw): Lines {
  const s = calibrate()
  const b = area(d)
  const [l, r] = split(b, 0.68, 12 * d.dpr)
  const n = s.shots.length
  // 칸이 가장 커지는 줄 수를 고른다
  let best = { cols: 1, w: 0 }
  for (let cols = 1; cols <= n; cols++) {
    const w = Math.min(l.w / cols, (l.h / Math.ceil(n / cols)) * (4 / 3))
    if (w > best.w) best = { cols, w }
  }
  const { cols, w } = best
  s.shots.forEach((shot, i) => {
    const q: Box = { x: l.x + (i % cols) * w, y: l.y + Math.floor(i / cols) * w * 0.75, w: w - 6 * d.dpr, h: (w - 6 * d.dpr) * 0.75 }
    rect(d, q, [0.075, 0.085, 0.12])
    const k = q.w / 640
    const P = (p: V2): [number, number] => [q.x + p[0] * k, q.y + p[1] * k]
    const p = s.poses[i]!
    const R = turn([p[0], p[1], p[2]])
    for (let y = 0; y < 5; y++) for (let x = 0; x < 7; x++) if ((x + y) % 2) d.fill([shot[y * 8 + x]!, shot[y * 8 + x + 1]!, shot[y * 8 + x + 9]!, shot[y * 8 + x + 8]!].flatMap(P), [0.32, 0.35, 0.44])
    shot.forEach((m, j) => {
      const g = project([BOARD[j]![0], BOARD[j]![1], 0], R, [p[3], p[4], p[5]], s.lens)
      const from = P(m)
      // 어긋남은 12배로 부풀려 그린다
      d.line(...from, from[0] + (g[0] - m[0]) * k * 12, from[1] + (g[1] - m[1]) * k * 12, COLORS.red, 1.6)
      d.circle(...from, d.compact ? 1.6 : 2.3, COLORS.yellow)
    })
    frameBox(d, q, COLORS.grid)
  })
  const line = (k: number, text: string, c: Color = COLORS.text) => d.label(r.x + 2 * d.dpr, r.y + (14 + k * (d.compact ? 17 : 26)) * d.dpr, text, c, 'l')
  line(0, '찾은 값 / 진짜', COLORS.dim)
  const near = (a: number, e: number, tol: number): Color => (Math.abs(a - e) < tol ? COLORS.green : COLORS.red)
  line(1, `f    ${s.lens.f.toFixed(1)} / ${REAL.f}`, near(s.lens.f, REAL.f, 6))
  line(2, `cx  ${s.lens.cx.toFixed(1)} / ${REAL.cx}`, near(s.lens.cx, REAL.cx, 6))
  line(3, `cy  ${s.lens.cy.toFixed(1)} / ${REAL.cy}`, near(s.lens.cy, REAL.cy, 6))
  line(4, `k1  ${s.lens.k1.toFixed(3)} / ${REAL.k1}`, near(s.lens.k1, REAL.k1, 0.03))
  return [`${values.stage ? '모두 함께 다듬은 값' : '첫 어림'} · 사진 ${n}장${values.front ? ' · 마주 보고만 찍었다' : ''}`, `다시 찍어 보면 평균 ${s.error.toFixed(2)}픽셀 어긋난다 · 빨간 줄은 12배로 부풀린 어긋남`]
}

export function frame(time: number): void {
  if (!d) return
  const dt = Math.max(0, Math.min(time - last, 0.05))
  last = time
  clock += dt
  d.begin()
  const [title, second] = [drawRay, drawPinhole, drawInside, drawLens, drawFlat, drawCalibrate][values.scene]!(d)
  info(d, 0, title)
  info(d, 1, second)
  d.end()
}

export function dispose(): void {
  d?.dispose()
  d = null
}
