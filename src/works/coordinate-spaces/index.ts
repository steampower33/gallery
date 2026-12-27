// 좌표계 변환: Model 에서 Screen 까지. 같은 장면을 공간을 바꿔 가며 바깥에서 지켜본다.
//   math.ts  모델, 뷰, 투영 행렬과 원근 나눗셈, 뷰포트 변환, 클리핑 (글 끝에 실린다)
// 그리기는 ../_shared/draw.ts 를 쓴다. 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import mathCode from './math.ts?raw'
import notesHtml from './notes.md'
import { cameraToWorld, clipSegment, lookAt, multiply, perspective, rotationY, toNdc, toScreen, transform, translation, type Mat4, type Vec3, type Vec4 } from './math'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{code}}', () => escapeHtml(mathCode.trim()))

const values = {
  stage: 1, // 보여 줄 공간: 0 모델, 1 세계, 2 뷰, 3 NDC (클립 공간을 w 로 나눈 것), 4 화면
  turn: 30, // 집을 돌린 각도 (모델 행렬)
  camYaw: 25, // 장면 속 카메라가 놓인 방향
  fov: 50, // 시야각
  near: 1.5, // 가까운 면
  far: 8, // 먼 면
}

export const params: readonly ParamDef[] = [
  { key: 'stage', label: '공간 (0 모델 · 1 세계 · 2 뷰 · 3 NDC · 4 화면)', min: 0, max: 4, step: 1, value: values.stage },
  { key: 'turn', label: '집의 회전 (도)', min: 0, max: 360, step: 5, value: values.turn },
  { key: 'camYaw', label: '카메라 위치 (도)', min: -70, max: 70, step: 5, value: values.camYaw },
  { key: 'fov', label: '시야각 (도)', min: 20, max: 90, step: 5, value: values.fov },
  { key: 'near', label: '가까운 면', min: 0.5, max: 3, step: 0.1, value: values.near },
  { key: 'far', label: '먼 면', min: 4, max: 12, step: 0.5, value: values.far },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  model: { stage: 0 },
  world: { stage: 1 },
  view: { stage: 2 },
  clip: { stage: 3 },
  divide: { stage: 3, fov: 70 },
  screen: { stage: 4 },
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

// ---- 장면 --------------------------------------------------------------------------------------------------
type Segment = readonly [Vec3, Vec3]
const edges = (points: readonly Vec3[], pairs: readonly (readonly [number, number])[]): Segment[] => pairs.map(([i, j]) => [points[i]!, points[j]!])

// 집: 정육면체에 지붕을 얹었다. 문이 +z 쪽에 있어서 어느 쪽이 앞인지 알 수 있다. (모델 공간의 좌표)
const HOUSE_POINTS: Vec3[] = [
  [-0.5, 0, -0.5], [0.5, 0, -0.5], [0.5, 0, 0.5], [-0.5, 0, 0.5],
  [-0.5, 0.8, -0.5], [0.5, 0.8, -0.5], [0.5, 0.8, 0.5], [-0.5, 0.8, 0.5],
  [0, 1.3, -0.5], [0, 1.3, 0.5],
  [-0.15, 0, 0.5], [-0.15, 0.45, 0.5], [0.15, 0.45, 0.5], [0.15, 0, 0.5],
]
const HOUSE = edges(HOUSE_POINTS, [
  [0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7],
  [4, 8], [5, 8], [7, 9], [6, 9], [8, 9], [10, 11], [11, 12], [12, 13],
])
const ROOF_TIP: Vec3 = [0, 1.3, 0.5] // 좌표를 따라가 볼 점
// 나무: 세계에 놓인 두 번째 물체.
const TREE = edges(
  [[0, 0, 0], [0, 0.5, 0], [-0.4, 0.5, -0.4], [0.4, 0.5, -0.4], [0.4, 0.5, 0.4], [-0.4, 0.5, 0.4], [0, 1.6, 0]],
  [[0, 1], [2, 3], [3, 4], [4, 5], [5, 2], [2, 6], [3, 6], [4, 6], [5, 6]],
)
const FLOOR: Segment[] = []
for (let i = -4; i <= 4; i++) {
  FLOOR.push([[i, 0, -5], [i, 0, 3]])
  FLOOR.push([[-4, 0, i - 1], [4, 0, i - 1]])
}

let draw: Draw | null = null
let shownStage = values.stage
// 바깥에서 지켜보는 눈. 끌어서 돌린다.
const observer = { yaw: 0.65, pitch: 0.38 }
let last: { x: number; y: number } | null = null

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  draw = createDraw(canvas, device, gpu)
  canvas.style.cursor = 'grab'
  shownStage = values.stage
  observer.yaw = 0.65
  observer.pitch = 0.38
  last = null
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const mix3 = (a: Vec3, b: Vec3, t: number): Vec3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]
const NAMES = ['모델 공간', '세계 공간', '뷰 공간', 'NDC', '화면']

export function frame(): void {
  if (!draw) return
  const d = draw
  shownStage += (values.stage - shownStage) * 0.12
  if (Math.abs(values.stage - shownStage) < 0.002) shownStage = values.stage
  const s = shownStage

  // 끌어서 지켜보는 눈을 돌린다.
  if (d.pointer.down) {
    if (last) {
      observer.yaw -= ((d.pointer.x - last.x) / d.dpr) * 0.006
      observer.pitch = Math.max(-0.2, Math.min(1.2, observer.pitch + ((d.pointer.y - last.y) / d.dpr) * 0.006))
    }
    last = { x: d.pointer.x, y: d.pointer.y }
  } else last = null

  // ---- 장면 속 카메라와 행렬들 ----
  const aspect = 16 / 9
  const yaw = (values.camYaw * Math.PI) / 180
  const eye: Vec3 = [Math.sin(yaw) * 4.5, 1.7, Math.cos(yaw) * 4.5 - 1]
  const target: Vec3 = [0, 0.6, -1]
  const up: Vec3 = [0, 1, 0]
  const model = multiply(translation(-0.9, 0, -0.6), rotationY((values.turn * Math.PI) / 180))
  const treeModel = translation(1.3, 0, -2.4)
  const view = lookAt(eye, target, up)
  const camWorld = cameraToWorld(eye, target, up)
  const proj = perspective((values.fov * Math.PI) / 180, aspect, values.near, values.far)
  const SCREEN_W = 1280
  const SCREEN_H = 720

  // 점 하나를 공간마다의 좌표로. 그림에 놓을 자리(display)도 함께 낸다.
  const k = 2.4 // NDC 와 화면을 그림에서 키우는 배율
  const spaces = (local: Vec3, toWorld: Mat4 | null) => {
    const m: Vec4 = [local[0], local[1], local[2], 1]
    const w = toWorld ? transform(toWorld, m) : m
    const v = transform(view, w)
    const c = transform(proj, v)
    return { m, w, v, c }
  }
  const display = (p: { m: Vec4; w: Vec4; v: Vec4; c: Vec4 }): Vec3 => {
    const n = toNdc(p.c)
    const at = [
      [p.m[0] * 2, p.m[1] * 2, p.m[2] * 2],
      [p.w[0], p.w[1], p.w[2]],
      [p.v[0], p.v[1], p.v[2]],
      [n[0] * k * aspect, n[1] * k, -n[2] * k * 1.6], // 깊이는 그림의 안쪽으로 커지게 둔다
      [n[0] * k * aspect, n[1] * k, 0],
    ] as Vec3[]
    const i = Math.min(3, Math.floor(s))
    return mix3(at[i]!, at[i + 1]!, s - i)
  }

  // ---- 바깥에서 지켜보는 눈 ----
  const flat = Math.max(0, Math.min(1, s - 3)) // 화면 단계에서는 정면에서 본다
  const oy = observer.yaw * (1 - flat)
  const op = observer.pitch * (1 - flat)
  const centers: Vec3[] = [[0, 1.2, 0], [0, 0.8, -1], [0, 0, -3.5], [0, 0, -k * 0.8], [0, 0, 0]]
  const ci = Math.min(3, Math.floor(s))
  const center = mix3(centers[ci]!, centers[ci + 1]!, s - ci)
  const dist = 15
  const oEye: Vec3 = [center[0] + Math.sin(oy) * Math.cos(op) * dist, center[1] + Math.sin(op) * dist, center[2] + Math.cos(oy) * Math.cos(op) * dist]
  const oView = lookAt(oEye, center, up)
  const focal = Math.min(d.w, d.h) * 1.55
  const cx = d.w / 2
  const cy = d.h * 0.5
  const px = (p: Vec3): readonly [number, number] | null => {
    const q = transform(oView, [p[0], p[1], p[2], 1])
    if (q[2] > -0.5) return null
    return [cx + (q[0] / -q[2]) * focal, cy - (q[1] / -q[2]) * focal]
  }

  d.begin()
  const seg = (a: Vec3, b: Vec3, color: Color, width = 1.5) => {
    const p0 = px(a)
    const p1 = px(b)
    if (p0 && p1) d.line(p0[0], p0[1], p1[0], p1[1], color, width)
  }
  const fade = (c: Color, a: number): Color => [c[0], c[1], c[2], (c[3] ?? 1) * a]
  const others = Math.max(0, Math.min(1, (s - 0.4) * 2.5)) // 모델 공간에서는 집만 보인다

  // 화면에 실제로 찍힐 선분들 (오른쪽 아래의 작은 화면용).
  const picture: { a: Vec3; b: Vec3; color: Color }[] = []

  const drawSegments = (segments: readonly Segment[], toWorld: Mat4 | null, color: Color, alpha: number, width = 1.5) => {
    for (const [p, q] of segments) {
      const a = spaces(p, toWorld)
      const b = spaces(q, toWorld)
      // 완전히 잘라 낸 것은 작은 화면에.
      const inside = clipSegment(a.c, b.c)
      if (inside) {
        const at = (t: number): Vec3 => toScreen(toNdc([0, 1, 2, 3].map((i) => lerp(a.c[i]!, b.c[i]!, t)) as unknown as Vec4), SCREEN_W, SCREEN_H)
        picture.push({ a: at(inside[0]), b: at(inside[1]), color })
      }
      if (alpha <= 0) continue
      if (s <= 2) {
        seg(display(a), display(b), fade(color, alpha), width)
        continue
      }
      // 나눗셈을 하는 단계부터는 카메라 뒤로 넘어가는 부분을 먼저 잘라 낸다.
      const front = clipSegment(a.c, b.c, true)
      if (!front) continue
      const cut = (t: number) => {
        const mixed = (u: Vec4, v: Vec4) => [0, 1, 2, 3].map((i) => lerp(u[i]!, v[i]!, t)) as unknown as Vec4
        return { m: mixed(a.m, b.m), w: mixed(a.w, b.w), v: mixed(a.v, b.v), c: mixed(a.c, b.c) }
      }
      // 나눗셈 뒤에는 직선이 직선으로 남지만 간격은 고르지 않다. 짧게 나눠 그리면 넘어가는 동안에도 모양이 맞는다.
      const parts = 12
      for (let i = 0; i < parts; i++) {
        const t0 = lerp(front[0], front[1], i / parts)
        const t1 = lerp(front[0], front[1], (i + 1) / parts)
        const visible = clipSegment(cut(t0).c, cut(t1).c)
        seg(display(cut(t0)), display(cut(t1)), fade(color, alpha * (visible ? 1 : 0.25)), width)
      }
    }
  }

  drawSegments(FLOOR, null, COLORS.grid, others, 1)
  drawSegments(TREE, treeModel, COLORS.green, others)
  // 집은 모델 공간에서 세계 공간으로 넘어갈 때 모델 행렬로 옮겨진다.
  drawSegments(HOUSE, model, COLORS.yellow, 1, 2)

  // 보이는 영역(절두체): 뷰 공간에서 만든 여덟 꼭짓점.
  const th = Math.tan((values.fov * Math.PI) / 360)
  const corner = (z: number, sx: number, sy: number): Vec3 => [sx * z * th * aspect, sy * z * th, -z]
  const ring = (z: number): Vec3[] => [corner(z, -1, -1), corner(z, 1, -1), corner(z, 1, 1), corner(z, -1, 1)]
  const nearRing = ring(values.near)
  const farRing = ring(values.far)
  const frustum: Segment[] = []
  for (let i = 0; i < 4; i++) {
    frustum.push([nearRing[i]!, nearRing[(i + 1) % 4]!], [farRing[i]!, farRing[(i + 1) % 4]!], [nearRing[i]!, farRing[i]!])
  }
  if (others > 0) {
    for (const [p, q] of frustum) {
      const a = spaces(p, camWorld)
      const b = spaces(q, camWorld)
      seg(display(a), display(b), fade(COLORS.blue, others * 0.9), 1.5)
    }
    // 카메라의 자리. 나눗셈 뒤에는 카메라가 무한히 먼 곳으로 가므로 그리지 않는다.
    if (s <= 2.02) {
      const camera = display(spaces([0, 0, 0], camWorld))
      for (const p of nearRing) seg(camera, display(spaces(p, camWorld)), fade(COLORS.blue, others * 0.5), 1)
      const c = px(camera)
      if (c) {
        d.circle(c[0], c[1], 5, fade(COLORS.blue, others))
        d.label(c[0], c[1] - 16 * d.dpr, '카메라', fade(COLORS.blue, others))
      }
    }
  }

  // 지금 공간의 축. 원점에서 한 칸씩.
  const axisLength = s < 0.5 ? 1.4 : s > 2.5 ? k : 1
  const origin: Vec3 = [0, 0, 0]
  const axes: [Vec3, Color, string][] = [
    [[axisLength * (s > 2.5 ? aspect : 1), 0, 0], COLORS.red, 'x'],
    [[0, axisLength, 0], COLORS.green, 'y'],
    [[0, 0, s > 2.5 ? -axisLength * 1.6 : axisLength], COLORS.purple, 'z'],
  ]
  for (const [tip, color, name] of axes) {
    if (s > 3.5 && name === 'z') continue
    const p0 = px(origin)
    const p1 = px(tip)
    if (!p0 || !p1) continue
    d.arrow(p0[0], p0[1], p1[0], p1[1], color, 2.5)
    d.label(p1[0] + 10 * d.dpr, p1[1] - 8 * d.dpr, name, color)
  }

  // 따라가 볼 점: 지붕 끝.
  const tip = spaces(ROOF_TIP, model)
  const tipPx = px(display(tip))
  if (tipPx) d.circle(tipPx[0], tipPx[1], 5, COLORS.red)

  // ---- 글자 ----
  const left = 14 * d.dpr
  const top = (d.compact ? 44 : 58) * d.dpr
  const row = (d.compact ? 14 : 22) * d.dpr
  const f = (n: number) => n.toFixed(2)
  const v3 = (p: readonly number[]) => `(${p.slice(0, 3).map(f).join(', ')})`
  const stage = Math.round(s)
  d.label(left, top, `지금 보는 공간: ${NAMES[stage]}`, COLORS.text, 'l')
  const ndc = toNdc(tip.c)
  const screen = toScreen(ndc, SCREEN_W, SCREEN_H)
  const rows: [string, string][] = [
    ['모델', v3(ROOF_TIP)],
    ['세계', v3(tip.w)],
    ['뷰', v3(tip.v)],
    ['클립', `(${tip.c.map(f).join(', ')})`],
    ['NDC', v3(ndc)],
    ['화면', `(${screen[0].toFixed(0)}, ${screen[1].toFixed(0)}) 픽셀, 깊이 ${f(screen[2])}`],
  ]
  const current = [0, 1, 2, 4, 5][stage]!
  rows.forEach(([name, value], i) => {
    const on = i === current || (stage === 3 && i === 3)
    d.label(left, top + (i + 1.3) * row, `${name}  ${value}`, on ? COLORS.red : COLORS.dim, 'l')
  })
  d.label(left, top + 7.6 * row, '빨간 점 (지붕 끝) 의 좌표', COLORS.dim, 'l')

  // ---- 오른쪽 아래: 카메라가 찍은 화면 ----
  const pw = Math.min(d.w * 0.34, 300 * d.dpr)
  const ph = (pw * SCREEN_H) / SCREEN_W
  const x0 = d.w - pw - 12 * d.dpr
  const y0 = d.h - ph - 12 * d.dpr
  d.fill([x0, y0, x0 + pw, y0, x0 + pw, y0 + ph, x0, y0 + ph], [0.03, 0.035, 0.05, 0.92])
  for (const { a, b, color } of picture) {
    d.line(x0 + (a[0] / SCREEN_W) * pw, y0 + (a[1] / SCREEN_H) * ph, x0 + (b[0] / SCREEN_W) * pw, y0 + (b[1] / SCREEN_H) * ph, color, 1.2)
  }
  d.polyline([x0, y0, x0 + pw, y0, x0 + pw, y0 + ph, x0, y0 + ph], COLORS.blue, 1.5, true)
  d.label(x0, y0 - 12 * d.dpr, '카메라가 찍은 화면', COLORS.blue, 'l')
  d.end()
}

export function dispose(): void {
  draw?.dispose()
  draw = null
  last = null
}
