// 천 시뮬레이션. 점을 격자로 놓고 이웃과의 거리를 지키게 한다. 셈은 CPU 가 한다.
//   cloth.ts    용수철, 거리 맞추기, 바람, 부딪히기 (글 끝에 실린다)
//   cloth.wgsl  음영
//   index.ts    그리기와 잡아당기기
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { cameraMatrix, createSolid, type Solid } from '../_shared/solid'
import { advance, createCloth, stretched, type Cloth, type Options } from './cloth'
import clothCode from './cloth.ts?raw'
import shaderCode from './cloth.wgsl?raw'
import notesHtml from './notes.md'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{code}}', () => escapeHtml(clothCode.trim()))

const values = {
  scene: 0, // 0 걸린 천, 1 깃발, 2 공 위로
  cells: 24,
  links: 0, // 1 이면 이음을 그린다
  solver: 2,
  stiffness: 4,
  k: 1,
  compliance: -7,
  shear: 1,
  bending: 1,
  bend: -2,
  iterations: 1,
  substeps: 10,
  gravity: 9.8,
  wind: 3,
  self: 0,
  move: 1,
}

export const params: readonly ParamDef[] = [
  { key: 'scene', label: '장면 (0 걸린 천 · 1 깃발 · 2 공 위로)', min: 0, max: 2, step: 1, value: values.scene },
  { key: 'cells', label: '한 줄의 칸 수', min: 6, max: 40, step: 2, value: values.cells },
  { key: 'links', label: '이음 보기', min: 0, max: 1, step: 1, value: values.links },
  { key: 'solver', label: '풀이 (0 용수철 · 1 거리 맞추기 · 2 무름을 정해)', min: 0, max: 2, step: 1, value: values.solver },
  { key: 'stiffness', label: '용수철의 세기 (10의 몇 제곱)', min: 2, max: 6, step: 0.1, value: values.stiffness },
  { key: 'k', label: '거리 맞추기: 한 번에 고치는 비율', min: 0.01, max: 1, step: 0.01, value: values.k },
  { key: 'compliance', label: '무름 (10의 몇 제곱)', min: -8, max: -3, step: 0.1, value: values.compliance },
  { key: 'shear', label: '대각선 이음', min: 0, max: 1, step: 1, value: values.shear },
  { key: 'bending', label: '하나 건너 이음', min: 0, max: 1, step: 1, value: values.bending },
  { key: 'bend', label: '굽힘의 무름 (10의 몇 제곱)', min: -6, max: 0, step: 0.1, value: values.bend },
  { key: 'iterations', label: '걸음마다 되풀이', min: 1, max: 60, step: 1, value: values.iterations },
  { key: 'substeps', label: '한 프레임을 나누는 수', min: 1, max: 30, step: 1, value: values.substeps },
  { key: 'gravity', label: '중력', min: 0, max: 20, step: 0.2, value: values.gravity },
  { key: 'wind', label: '바람', min: 0, max: 15, step: 0.5, value: values.wind },
  { key: 'self', label: '제 몸과 부딪히기', min: 0, max: 1, step: 1, value: values.self },
  { key: 'move', label: '움직이기', min: 0, max: 1, step: 1, value: values.move },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 잡아당겨 보기
  links: { cells: 8, links: 1, wind: 0 }, // 점과 이음
  net: { cells: 14, links: 1, wind: 0, shear: 0, bending: 0 }, // 가로세로만 있으면
  spring: { solver: 0, stiffness: 4, wind: 0 }, // 용수철
  explode: { solver: 0, stiffness: 5.4, wind: 0 }, // 터진다
  project: { solver: 1, cells: 14, links: 1, wind: 0, substeps: 1, iterations: 10 }, // 자리를 바로 고친다
  repeat: { solver: 1, wind: 0, substeps: 1, iterations: 1 }, // 되풀이가 단단함을 정한다
  soft: { compliance: -4, wind: 0, substeps: 2, iterations: 20 }, // 무름을 정한다
  small: { wind: 0, substeps: 20, iterations: 1 }, // 잘게 나누기
  flag: { scene: 1, wind: 9 }, // 바람
  ball: { scene: 2, wind: 0 }, // 부딪히기
  self: { scene: 2, wind: 0, self: 1 }, // 제 몸과 부딪히기
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

const DIM: [number, number, number] = [0.6, 0.63, 0.72]
const BG: [number, number, number] = [0.05, 0.06, 0.09]
const STRIDE = 10 // 자리 3, 법선 3, 색 4
const TAN = 0.42

let solid: Solid | null = null
let deviceRef: GPUDevice | null = null
let buffer: GPUBuffer | null = null
let data = new Float32Array(0)
let used = 0
let cloth: Cloth | null = null
let seen = ''
let last = 0
let owed = 0
let blown = 0 // 터진 뒤 지난 프레임
let turnX = 0
let turnY = 0
let grab: { i: number; weight: number; depth: number } | null = null
let wasDown = false

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  deviceRef = device
  solid = createSolid(canvas, device, gpu, shaderCode, 20, {
    arrayStride: STRIDE * 4,
    attributes: [
      { shaderLocation: 0, offset: 0, format: 'float32x3' },
      { shaderLocation: 1, offset: 12, format: 'float32x3' },
      { shaderLocation: 2, offset: 24, format: 'float32x4' },
    ],
  })
  data = new Float32Array(120000 * STRIDE)
  buffer = device.createBuffer({ size: data.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST })
  seen = ''
  last = owed = blown = turnX = turnY = 0
  grab = null
  wasDown = false
}

type Vec = readonly number[]
const vertex = (p: Vec, n: Vec, c: Vec) => {
  if (used + STRIDE > data.length) return
  data[used] = p[0]!
  data[used + 1] = p[1]!
  data[used + 2] = p[2]!
  data[used + 3] = n[0]!
  data[used + 4] = n[1]!
  data[used + 5] = n[2]!
  data[used + 6] = c[0]!
  data[used + 7] = c[1]!
  data[used + 8] = c[2]!
  data[used + 9] = c[3]!
  used += STRIDE
}

/** 눈을 마주 보는 가는 띠로 선을 그린다. */
function ribbon(a: Vec, b: Vec, eye: Vec, width: number, color: Vec): void {
  const d = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!]
  const v = [eye[0]! - a[0]!, eye[1]! - a[1]!, eye[2]! - a[2]!]
  const s = [d[1]! * v[2]! - d[2]! * v[1]!, d[2]! * v[0]! - d[0]! * v[2]!, d[0]! * v[1]! - d[1]! * v[0]!]
  const k = width / (Math.hypot(...s) || 1)
  const at = (p: Vec, m: number) => p.map((q, i) => q + s[i]! * k * m)
  const [p0, p1, p2, p3] = [at(a, 1), at(a, -1), at(b, 1), at(b, -1)]
  for (const p of [p0, p1, p2, p2, p1, p3]) vertex(p!, [0, 1, 0], color)
}

function drawCloth(c: Cloth, eye: Vec): void {
  const { n, pos } = c
  const side = n + 1
  const at = (i: number) => [pos[i * 3]!, pos[i * 3 + 1]!, pos[i * 3 + 2]!]
  if (values.links === 1) {
    const colors = [[0.95, 0.92, 0.82, 0], [0.35, 0.62, 1, 0], [1, 0.5, 0.25, 0]]
    for (const l of c.links) {
      if ((l.kind === 1 && values.shear === 0) || (l.kind === 2 && values.bending === 0)) continue
      const [a, b] = [at(l.i), at(l.j)]
      // 하나 건너 이음은 가로세로 이음과 겹치므로 조금 비켜 그린다.
      if (l.kind === 2) for (const p of [a, b]) p[2]! += 0.02
      ribbon(a, b, eye, l.kind === 0 ? 0.006 : 0.0035, colors[l.kind]!)
    }
    for (let i = 0; i < c.weight.length; i++) {
      const p = at(i)
      const r = c.weight[i] === 0 ? 0.03 : 0.016
      ribbon([p[0]!, p[1]! - r, p[2]!], [p[0]!, p[1]! + r, p[2]!], eye, r, c.weight[i] === 0 ? [1, 0.3, 0.25, 0] : [1, 1, 1, 0])
    }
    return
  }
  // 점마다 둘레 이웃의 차이로 법선을 구한다
  const normals: number[][] = []
  for (let y = 0; y < side; y++)
    for (let x = 0; x < side; x++) {
      const l = at(y * side + Math.max(0, x - 1))
      const r = at(y * side + Math.min(n, x + 1))
      const t = at(Math.max(0, y - 1) * side + x)
      const b = at(Math.min(n, y + 1) * side + x)
      const e = r.map((v, i) => v - l[i]!)
      const f = b.map((v, i) => v - t[i]!)
      normals.push([e[1]! * f[2]! - e[2]! * f[1]!, e[2]! * f[0]! - e[0]! * f[2]!, e[0]! * f[1]! - e[1]! * f[0]!].map((v) => v * 1000))
    }
  const shadow = [0.028, 0.032, 0.045, 0]
  const flat = (p: Vec) => [p[0]! - (p[1]! * 0.45) / 0.9, 0.004, p[2]! - (p[1]! * 0.55) / 0.9]
  const stripe = Math.max(1, Math.round(n / 7))
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const i = y * side + x
      const on = (Math.floor(x / stripe) + Math.floor(y / stripe)) & 1
      const color = on ? [0.72, 0.16, 0.12, 1] : [0.85, 0.8, 0.7, 1]
      for (const q of [i, i + side, i + 1, i + 1, i + side, i + side + 1]) vertex(at(q), normals[q]!, color)
      for (const q of [i, i + side, i + 1, i + 1, i + side, i + side + 1]) vertex(flat(at(q)), [0, 1, 0], shadow)
    }
}

function drawPlace(c: Cloth, eye: Vec): void {
  // 바닥: 눈에서 멀수록 배경에 녹아드는 격자
  const R = 7
  for (let z = -R; z < R; z++)
    for (let x = -R; x < R; x++) {
      const shade = (px: number, pz: number) => {
        const k = Math.exp(-Math.hypot(px, pz) * 0.45)
        const tone = (x + z) & 1 ? 0.13 : 0.1
        return [BG[0] + tone * k * 0.9, BG[1] + tone * k * 0.95, BG[2] + tone * k, 0]
      }
      const s = 0.7
      const p = [[x, z], [x + 1, z], [x, z + 1], [x, z + 1], [x + 1, z], [x + 1, z + 1]]
      for (const [px, pz] of p) vertex([px! * s, 0, pz! * s], [0, 1, 0], shade(px! * s, pz! * s))
    }
  if (c.ball) {
    const { x, y, z, r } = c.ball
    const point = (i: number, j: number) => {
      const [a, b] = [(i / 20) * Math.PI, (j / 32) * Math.PI * 2]
      return [Math.sin(a) * Math.cos(b), Math.cos(a), Math.sin(a) * Math.sin(b)]
    }
    for (let i = 0; i < 20; i++)
      for (let j = 0; j < 32; j++)
        for (const [di, dj] of [[0, 0], [1, 0], [0, 1], [0, 1], [1, 0], [1, 1]]) {
          const d = point(i + di!, j + dj!)
          vertex([x + d[0]! * r, y + d[1]! * r, z + d[2]! * r], d, [0.2, 0.32, 0.5, 1])
        }
  }
  if (values.scene === 1) ribbon([-0.87, 0, 0], [-0.87, 2.2, 0], eye, 0.018, [0.5, 0.53, 0.6, 0])
}

export function frame(time: number): void {
  if (!solid || !buffer || !deviceRef) return
  const s = solid
  const elapsed = Math.min(time - last, 0.05)
  last = time

  const key = [values.scene, values.cells, values.solver, values.shear, values.bending, values.self].join()
  if (key !== seen || !cloth || blown > 100) {
    seen = key
    cloth = createCloth(values.scene, values.cells)
    grab = null
    blown = owed = 0
  }
  const c = cloth

  // 카메라
  const m = Math.min(s.w, s.h)
  if (!grab) {
    turnX -= (s.pointer.dx / m) * 2.5
    turnY = Math.max(-0.35, Math.min(1, turnY + (s.pointer.dy / m) * 1.5))
  }
  const tan = TAN * Math.max(1, (s.h / s.w) * 0.95)
  const a = (values.scene === 2 ? 0.6 : 0.35) + turnX
  const b = (values.scene === 2 ? 0.42 : 0.12) + turnY
  const target = [0, values.scene === 1 ? 1.35 : values.scene === 2 ? 0.75 : 1.1, 0]
  const far = 3.7
  const eye = [target[0]! + Math.sin(a) * Math.cos(b) * far, target[1]! + Math.sin(b) * far, target[2]! + Math.cos(a) * Math.cos(b) * far]
  const camera = cameraMatrix(eye, target, tan, s.w / s.h, 0.05, 30)

  // 누른 곳에서 가까운 점이 있으면 그 점을 잡는다. 없으면 카메라를 돌린다.
  if (s.pointer.down && !wasDown) {
    let best = 45 * s.dpr
    for (let i = 0; i < c.weight.length; i++) {
      const p = [c.pos[i * 3]!, c.pos[i * 3 + 1]!, c.pos[i * 3 + 2]!, 1]
      const [x, y, , w] = [0, 1, 2, 3].map((r) => p.reduce((sum, v, col) => sum + v * camera[col * 4 + r]!, 0))
      const d = Math.hypot(((x! / w!) * 0.5 + 0.5) * s.w - s.pointer.x, (0.5 - (y! / w!) * 0.5) * s.h - s.pointer.y)
      if (d < best) {
        best = d
        grab = { i, weight: c.weight[i]!, depth: w! }
      }
    }
  }
  if (!s.pointer.down && grab) {
    c.weight[grab.i] = grab.weight
    grab = null
  }
  wasDown = s.pointer.down
  if (grab) {
    const f = target.map((v, i) => (v - eye[i]!) / far)
    const right = [Math.cos(a), 0, -Math.sin(a)]
    const up = [right[1]! * f[2]! - right[2]! * f[1]!, right[2]! * f[0]! - right[0]! * f[2]!, right[0]! * f[1]! - right[1]! * f[0]!]
    const x = ((s.pointer.x / s.w) * 2 - 1) * tan * (s.w / s.h) * grab.depth
    const y = (1 - (s.pointer.y / s.h) * 2) * tan * grab.depth
    c.weight[grab.i] = 0
    for (let q = 0; q < 3; q++) c.pos[grab.i * 3 + q] = eye[q]! + f[q]! * grab.depth + right[q]! * x + up[q]! * y
    c.pos[grab.i * 3 + 1] = Math.max(0.02, c.pos[grab.i * 3 + 1]!)
  }

  const options: Options = {
    solver: values.solver, stiffness: values.stiffness, k: values.k, compliance: values.compliance, bend: values.bend,
    shear: values.shear === 1, bending: values.bending === 1, iterations: values.iterations, substeps: values.substeps,
    gravity: values.gravity, wind: values.wind, drag: 0.6, self: values.self === 1,
  }
  if (values.move === 1 && blown === 0) {
    owed = Math.min(owed + elapsed, 3 / 60)
    while (owed >= 1 / 60) {
      advance(c, options)
      owed -= 1 / 60
    }
  }
  if (blown > 0 || c.pos.some((v) => !(Math.abs(v) < 6))) blown++

  used = 0
  drawPlace(c, eye)
  if (blown === 0) drawCloth(c, eye)
  deviceRef.queue.writeBuffer(buffer, 0, data, 0, used)
  const name = [`용수철 · 세기 10의 ${values.stiffness}제곱`, `거리 맞추기 · 되풀이 ${values.iterations}번`, `무름 10의 ${values.compliance}제곱 · 되풀이 ${values.iterations}번`][values.solver]!
  s.info(0, blown > 0 ? '터졌다!' : `이음의 길이: 원래의 ${(100 + stretched(c)).toFixed(1)}%`, blown > 0 ? [1, 0.45, 0.38] : undefined)
  s.info(1, s.compact ? name : `${name} · 한 프레임을 ${values.substeps}번에`, DIM)
  s.draw(new Float32Array([...camera, ...eye, 0]), [{ buffer, vertices: used / STRIDE }], BG)
}

export function dispose(): void {
  solid?.dispose()
  buffer?.destroy()
  solid = null
  buffer = null
  cloth = null
}
