// 클리핑과 백페이스 컬링. 삼각형을 면으로 자르는 과정, 카메라 뒤로 넘어간 점이 뒤집히는 모습, 도는 방향으로 앞뒤를 가리는 모습을 본다.
//   math.ts  다각형 자르기, 부채꼴 나누기, 부호 있는 넓이와 컬링 (글 끝에 실린다)
// 그리기는 ../_shared/draw.ts 를 쓴다. 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import mathCode from './math.ts?raw'
import notesHtml from './notes.md'
import { clipAll, clipPolygon, fan, isCulled, isFrontFacing, signedArea, type CullMode, type Point } from './math'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{code}}', () => escapeHtml(mathCode.trim()))

const values = {
  view: 0, // 0 화면 밖을 자르기, 1 카메라 뒤 (옆에서 본 그림), 2 삼각형의 도는 방향, 3 상자
  planes: 4, // 몇 개의 면까지 잘랐는가 (보기 0): 오른쪽, 위, 왼쪽, 아래
  clip: 1, // 가까운 면에서 자르는가 (보기 1)
  cull: 1, // 0 버리지 않음, 1 뒷면 버림, 2 앞면 버림
  spin: 1, // 저절로 도는가
  angle: 30, // 돌린 각도 (spin 이 0 일 때)
  open: 0, // 상자의 뚜껑을 여는가
}

export const params: readonly ParamDef[] = [
  { key: 'view', label: '보기 (0 자르기 · 1 카메라 뒤 · 2 도는 방향 · 3 상자)', min: 0, max: 3, step: 1, value: values.view },
  { key: 'planes', label: '자른 면의 수', min: 0, max: 4, step: 1, value: values.planes },
  { key: 'clip', label: '가까운 면에서 자르기 (0 끔 · 1 켬)', min: 0, max: 1, step: 1, value: values.clip },
  { key: 'cull', label: '컬링 (0 없음 · 1 뒷면 · 2 앞면)', min: 0, max: 2, step: 1, value: values.cull },
  { key: 'spin', label: '저절로 돌기', min: 0, max: 1, step: 1, value: values.spin },
  { key: 'angle', label: '각도', min: 0, max: 360, step: 5, value: values.angle },
  { key: 'open', label: '뚜껑 열기', min: 0, max: 1, step: 1, value: values.open },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  outside: { view: 0, planes: 0 }, // 화면 밖으로 나간 삼각형
  one: { view: 0, planes: 1 }, // 면 하나로 자르기
  all: { view: 0, planes: 4 }, // 네 면으로 차례로
  behind: { view: 1, clip: 0 }, // 카메라 뒤로 넘어가면
  near: { view: 1, clip: 1 }, // 나누기 전에 자른다
  winding: { view: 2, cull: 0 }, // 도는 방향
  cull: { view: 3, cull: 1 }, // 뒷면 버리기
  open: { view: 3, cull: 1, open: 1 }, // 열린 물체
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

type P2 = [number, number]
const START: P2[] = [[-2.4, -1.3], [4.6, 0.2], [0.4, 3.5]]
const corners: P2[] = START.map((p) => [p[0], p[1]])
const SIDE_START: P2 = [-1.2, 1.3] // 보기 1 의 점 B (z, y)
let sideB: P2 = [...SIDE_START]
const CULL: CullMode[] = ['none', 'back', 'front']

let draw: Draw | null = null
let dragging = -1
let wasDown = false

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  draw = createDraw(canvas, device, gpu)
  canvas.style.cursor = 'grab'
  START.forEach((p, i) => (corners[i] = [p[0], p[1]]))
  sideB = [...SIDE_START]
  dragging = -1
  wasDown = false
}

const fade = (c: Color, a: number): Color => [c[0], c[1], c[2], a]
const f2 = (n: number) => (Math.abs(n) < 0.005 ? 0 : n).toFixed(2)

/** 누른 자리에서 가장 가까운 손잡이를 잡는다. */
function grab(d: Draw, handles: P2[], toPx: (p: P2) => P2): void {
  const ptr = d.pointer
  if (ptr.down && !wasDown) {
    let best = 36 * d.dpr
    dragging = -1
    handles.forEach((h, i) => {
      const q = toPx(h)
      const dist = Math.hypot(q[0] - ptr.x, q[1] - ptr.y)
      if (dist < best) {
        best = dist
        dragging = i
      }
    })
  }
  if (!ptr.down) dragging = -1
  wasDown = ptr.down
}

export function frame(time: number): void {
  if (!draw) return
  const d = draw
  const view = values.view
  const top = (d.compact ? 44 : 58) * d.dpr
  const row = (d.compact ? 14 : 22) * d.dpr
  const info = (n: number, s: string, color: Color = COLORS.text) => d.label(14 * d.dpr, top + n * row, s, color, 'l')
  const cx = d.w / 2
  const cy = d.h * 0.56
  d.begin()

  if (view === 0) {
    // ---- 화면(네모) 밖으로 나간 부분을 면 하나씩으로 잘라 낸다 ----
    const unit = Math.min(d.w / 11, d.h / 9.5)
    const toPx = (p: P2): P2 => [cx + p[0] * unit, cy - p[1] * unit]
    grab(d, corners, toPx)
    if (dragging >= 0) corners[dragging] = [Math.max(-5.2, Math.min(5.2, (d.pointer.x - cx) / unit)), Math.max(-3.8, Math.min(3.8, (cy - d.pointer.y) / unit))]
    const X = 3
    const Y = 2
    const planes = [(p: Point) => X - p[0]!, (p: Point) => Y - p[1]!, (p: Point) => p[0]! + X, (p: Point) => p[1]! + Y]
    const names = ['오른쪽', '위', '왼쪽', '아래']
    const n = values.planes
    const polygon = clipAll(corners, planes.slice(0, n))
    const flat = (pts: readonly Point[]) => pts.flatMap((p) => toPx([p[0]!, p[1]!]))
    // 화면
    d.fill(flat([[-X, -Y], [X, -Y], [X, Y], [-X, Y]]), [1, 1, 1, 0.04])
    // 원래 삼각형 (잘려 나간 부분이 붉게 남는다)
    d.fill(flat(corners), fade(COLORS.red, 0.22))
    d.polyline(flat(corners), fade(COLORS.red, 0.6), 1, true)
    const triangles = fan(polygon)
    if (polygon.length >= 3) {
      d.fill(flat(polygon), fade(COLORS.blue, 0.75))
      for (const t of triangles) d.polyline(flat(t), [1, 1, 1, 0.5], 1, true)
      d.polyline(flat(polygon), COLORS.text, 2, true)
    }
    // 면들: 이미 자른 면은 밝게.
    const lines: [P2, P2][] = [[[X, -9], [X, 9]], [[-9, Y], [9, Y]], [[-X, -9], [-X, 9]], [[-9, -Y], [9, -Y]]]
    lines.forEach(([a, b], i) => {
      const p = toPx(a)
      const q = toPx(b)
      d.line(p[0], p[1], q[0], q[1], i < n ? COLORS.yellow : COLORS.axis, i < n ? 1.5 : 1)
    })
    // 새로 생긴 꼭짓점
    let added = 0
    for (const p of polygon) {
      const original = corners.some((c) => Math.abs(c[0] - p[0]!) < 1e-9 && Math.abs(c[1] - p[1]!) < 1e-9)
      const s = toPx([p[0]!, p[1]!])
      if (!original) {
        added++
        d.circle(s[0], s[1], 5, COLORS.yellow)
      }
    }
    corners.forEach((c) => {
      const s = toPx(c)
      d.circle(s[0], s[1], 5, COLORS.text)
      d.ring(s[0], s[1], 10, [1, 1, 1, 0.3], 1.5)
    })
    const sc = toPx([-X, Y])
    d.label(sc[0] + 6 * d.dpr, sc[1] + 12 * d.dpr, '화면', COLORS.dim, 'l')
    info(0, n === 0 ? '아직 자르지 않았다' : `자른 면: ${names.slice(0, n).join(' → ')}`, n === 0 ? COLORS.text : COLORS.yellow)
    info(1, polygon.length < 3 ? '남은 것이 없다: 통째로 화면 밖이다' : `꼭짓점 ${polygon.length}개 (새로 생긴 것 ${added}개) → 삼각형 ${triangles.length}개`)
    d.end()
    return
  }

  if (view === 1) {
    // ---- 옆에서 본 그림: 카메라는 원점, 오른쪽을 본다. 세로선이 화면이자 가까운 면이다 ----
    const unit = Math.min(d.w / 9, d.h / 7.5)
    const ox = d.w * 0.36
    const toPx = (p: P2): P2 => [ox + p[0] * unit, cy - p[1] * unit] // p = (거리 z, 높이 y)
    const near = 1
    const a: P2 = [4, -1.1]
    grab(d, [sideB], toPx)
    if (dragging === 0) sideB = [Math.max(-2.8, Math.min(4.6, (d.pointer.x - ox) / unit)), Math.max(-2.2, Math.min(2.2, (cy - d.pointer.y) / unit))]
    const b = sideB
    const project = (p: P2): number => (p[1] * near) / p[0] // 화면에서의 높이
    const half = 1.4 // 화면의 절반 높이
    const cam = toPx([0, 0])
    // 시야
    const e0 = toPx([6, 6 * half])
    const e1 = toPx([6, -6 * half])
    d.tri(cam[0], cam[1], e0[0], e0[1], e1[0], e1[1], [1, 1, 1, 0.035])
    const s0 = toPx([near, half])
    const s1 = toPx([near, -half])
    d.line(s0[0], s0[1], s1[0], s1[1], COLORS.text, 2)
    const n0 = toPx([near, 3])
    const n1 = toPx([near, -3])
    d.line(n0[0], n0[1], n1[0], n1[1], COLORS.axis, 1)
    d.label(s0[0], s0[1] - 12 * d.dpr, '화면 (가까운 면)', COLORS.dim)
    d.circle(cam[0], cam[1], 6, COLORS.text)
    d.label(cam[0], cam[1] + 18 * d.dpr, '카메라', COLORS.dim)
    const A = toPx(a)
    const B = toPx(b)
    const crosses = b[0] < near
    const clipped = values.clip === 1
    // 선분 AB 와 가까운 면이 만나는 점
    const cut = clipPolygon([a, b], (p) => p[0]! - near).find((p) => Math.abs(p[0]! - near) < 1e-9)
    const C = cut ? toPx([cut[0]!, cut[1]!]) : null
    if (crosses && C) {
      d.line(A[0], A[1], C[0], C[1], COLORS.blue, 3)
      d.line(C[0], C[1], B[0], B[1], clipped ? fade(COLORS.red, 0.35) : COLORS.blue, 3)
    } else d.line(A[0], A[1], B[0], B[1], COLORS.blue, 3)
    // 화면에 맺힌 자리
    const clampY = (y: number) => Math.max(-3, Math.min(3, y))
    const ya = project(a)
    const yb = project(b)
    const SA = toPx([near, ya])
    d.line(cam[0], cam[1], A[0], A[1], [1, 1, 1, 0.15], 1)
    if (Math.abs(b[0]) > 0.02) {
      // B 에서 카메라를 지나는 선. 카메라 뒤의 점은 이 선이 화면과 만나는 자리가 뒤집힌다.
      const SB = toPx([near, clampY(yb)])
      d.line(B[0], B[1], cam[0], cam[1], [1, 1, 1, 0.15], 1)
      if (b[0] < 0) d.line(cam[0], cam[1], SB[0], SB[1], fade(COLORS.red, 0.5), 1)
      if (!clipped || !crosses) {
        d.line(SA[0] + 6 * d.dpr, SA[1], SB[0] + 6 * d.dpr, SB[1], crosses ? COLORS.red : COLORS.green, 5)
        d.circle(SB[0], SB[1], 4, crosses ? COLORS.red : COLORS.green)
      }
    }
    if (clipped && crosses && C) {
      d.line(SA[0] + 6 * d.dpr, SA[1], C[0] + 6 * d.dpr, Math.max(n0[1], Math.min(n1[1], C[1])), COLORS.green, 5)
      d.circle(C[0], C[1], 5, COLORS.yellow)
    }
    d.circle(SA[0], SA[1], 4, COLORS.green)
    d.circle(A[0], A[1], 5, COLORS.text)
    d.label(A[0], A[1] + 18 * d.dpr, 'A', COLORS.text)
    d.circle(B[0], B[1], 6, COLORS.text)
    d.ring(B[0], B[1], 11, [1, 1, 1, 0.3], 1.5)
    d.label(B[0], B[1] - 18 * d.dpr, 'B', COLORS.text)
    info(0, `B의 거리 w = ${f2(b[0])}` + (b[0] < 0 ? ' (카메라 뒤)' : b[0] < near ? ' (가까운 면 앞)' : ''), b[0] < near ? COLORS.yellow : COLORS.text)
    info(1, `B가 화면에 맺히는 높이 = 높이 ÷ w = ${Math.abs(b[0]) < 0.02 ? '나눌 수 없다' : f2(yb)}`, b[0] < 0 ? COLORS.red : COLORS.dim)
    info(2, !crosses ? '선분 전체가 가까운 면 뒤에 있다: 자를 것이 없다' : clipped ? '가까운 면에서 잘랐다: 초록이 화면에 그려지는 부분' : '자르지 않고 나눴다: 빨강처럼 엉뚱한 곳에 그려진다', !crosses ? COLORS.dim : clipped ? COLORS.green : COLORS.red)
    d.end()
    return
  }

  // ---- 3차원 물체를 돌려 가며 삼각형의 앞뒤를 본다 ----
  const angle = ((values.spin === 1 ? time * 0.6 : (values.angle * Math.PI) / 180) % (Math.PI * 2))
  const tilt = view === 3 ? 0.5 : 0.18
  const unit = Math.min(d.w, d.h) / (view === 3 ? 4.6 : 4.2)
  const project = (p: readonly number[]): [number, number, number] => {
    const c = Math.cos(angle)
    const s = Math.sin(angle)
    const x = p[0]! * c + p[2]! * s
    const z0 = -p[0]! * s + p[2]! * c
    const y = p[1]! * Math.cos(tilt) - z0 * Math.sin(tilt) // 조금 위에서 내려다본다
    const z = p[1]! * Math.sin(tilt) + z0 * Math.cos(tilt)
    const k = 5 / (5 - z) // 가까울수록 크게
    return [x * k, y * k, z]
  }
  const toPx = (p: readonly number[]): P2 => [cx + p[0]! * unit, cy - p[1]! * unit]
  const mode = CULL[values.cull]!

  if (view === 2) {
    const tri = [[-1.1, -0.9, 0], [1.1, -0.9, 0], [0, 1.1, 0]].map(project)
    const [a, b, c] = tri as unknown as [number[], number[], number[]]
    const area = signedArea(a, b, c)
    const front = isFrontFacing(a, b, c)
    const culled = isCulled(a, b, c, mode)
    const pts = tri.flatMap((p) => toPx(p))
    if (!culled) d.fill(pts, fade(front ? COLORS.blue : COLORS.red, 0.7))
    d.polyline(pts, culled ? [1, 1, 1, 0.25] : COLORS.text, 2, true)
    // 변마다 화살표: 꼭짓점 0 → 1 → 2 → 0 의 방향.
    for (let i = 0; i < 3; i++) {
      const p = toPx(tri[i]!)
      const q = toPx(tri[(i + 1) % 3]!)
      const mx = p[0] + (q[0] - p[0]) * 0.62
      const my = p[1] + (q[1] - p[1]) * 0.62
      const mx0 = p[0] + (q[0] - p[0]) * 0.38
      const my0 = p[1] + (q[1] - p[1]) * 0.38
      if (Math.hypot(q[0] - p[0], q[1] - p[1]) > 40 * d.dpr) d.arrow(mx0, my0, mx, my, COLORS.yellow, 2.5)
    }
    tri.forEach((p, i) => {
      const s = toPx(p)
      d.circle(s[0], s[1], 5, COLORS.text)
      const out = toPx([p[0]! * 1.18, p[1]! * 1.18 - 0.02])
      d.label(out[0], out[1], String(i), COLORS.text)
    })
    info(0, front ? '꼭짓점 0 → 1 → 2 가 반시계 방향: 앞면' : '꼭짓점 0 → 1 → 2 가 시계 방향: 뒷면', front ? COLORS.blue : COLORS.red)
    info(1, `화면에서의 부호 있는 넓이 = ${f2(area)}`, COLORS.dim)
    if (culled) info(2, '버려졌다 (테두리만 표시)', COLORS.yellow)
    d.end()
    return
  }

  // 상자: 면 여섯, 면마다 삼각형 둘. 바깥에서 봤을 때 꼭짓점이 반시계 방향으로 놓이게 적었다.
  const V = [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]]
  const FACES: [number, number, number, number, Color][] = [
    [4, 5, 6, 7, [0.45, 0.65, 1, 1]], // 앞 (+z)
    [1, 0, 3, 2, [0.45, 0.65, 1, 1]], // 뒤
    [5, 1, 2, 6, [0.45, 0.85, 0.55, 1]], // 오른쪽
    [0, 4, 7, 3, [0.45, 0.85, 0.55, 1]], // 왼쪽
    [7, 6, 2, 3, [1, 0.82, 0.4, 1]], // 위
    [0, 1, 5, 4, [1, 0.6, 0.45, 1]], // 아래
  ]
  const list: { pts: number[][]; color: Color; z: number; front: boolean }[] = []
  FACES.forEach(([i0, i1, i2, i3, color], f) => {
    if (values.open === 1 && f === 4) return
    const q = [V[i0]!, V[i1]!, V[i2]!, V[i3]!].map(project)
    for (const t of [[q[0]!, q[1]!, q[2]!], [q[0]!, q[2]!, q[3]!]]) {
      list.push({ pts: t, color, z: (t[0]![2]! + t[1]![2]! + t[2]![2]!) / 3, front: isFrontFacing(t[0]!, t[1]!, t[2]!) })
    }
  })
  list.sort((p, q) => p.z - q.z) // 깊이 버퍼가 없으니 먼 것부터 그린다
  let drawn = 0
  for (const t of list) {
    const [a, b, c] = t.pts as [number[], number[], number[]]
    const pts = t.pts.flatMap((p) => toPx(p))
    if (isCulled(a, b, c, mode)) {
      d.polyline(pts, [1, 1, 1, 0.12], 1, true)
      continue
    }
    drawn++
    // 뒷면은 어둡게: 상자의 안쪽을 보고 있다는 뜻이다.
    const shade = t.front ? 1 : 0.45
    d.fill(pts, [t.color[0] * shade, t.color[1] * shade, t.color[2] * shade, 1])
    d.polyline(pts, [0, 0, 0, 0.35], 1, true)
  }
  info(0, ['컬링 없음', '뒷면을 버린다', '앞면을 버린다'][values.cull]!)
  info(1, `삼각형 ${list.length}개 가운데 ${drawn}개를 그렸다`, drawn < list.length ? COLORS.green : COLORS.text)
  if (values.open === 1) info(2, mode === 'back' ? '뚜껑이 없는데 안쪽 면이 보이지 않는다' : '안쪽 면(어두운 색)이 보인다', mode === 'back' ? COLORS.red : COLORS.dim)
  d.end()
}

export function dispose(): void {
  draw?.dispose()
  draw = null
  dragging = -1
}
