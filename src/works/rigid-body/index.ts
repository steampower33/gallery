// 강체 물리: 나무토막을 쌓고, 굴리고, 무너뜨린다.
//   world.ts   닿은 자리 찾기와 충격량 (글 끝에 실린다)
//   toys.wgsl  나무토막 그리기
//   index.ts   장면 꾸미기, 표시, 집어 들기
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { cameraMatrix, createSolid, type Solid } from '../_shared/solid'
import shader from './toys.wgsl?raw'
import { advance, make, separate, type Body, type Contact, type Rules } from './world'
import code from './world.ts?raw'
import notesHtml from './notes.md'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{code}}', () => escapeHtml(code.trim()))

const values = { scene: 0, turns: 8, parts: 4, warm: 1, clamp: 1, push: 0.2, look: 1, mu: 0.5, bounce: 0.5, slope: 20, tall: 10, heavy: 1, gravity: 9.8, marks: 0, slow: 1, spin: 0.5, again: 0 }

export const params: readonly ParamDef[] = [
  { key: 'scene', label: '장면 (0 성 · 1 던진 토막 · 2 두 상자의 틈 · 3 닿은 점 · 4 튀는 공 · 5 비탈 · 6 탑 · 7 총알)', min: 0, max: 7, step: 1, value: values.scene },
  { key: 'turns', label: '몇 바퀴 고치나', min: 1, max: 40, step: 1, value: values.turns },
  { key: 'parts', label: '한 프레임을 몇 조각으로', min: 1, max: 16, step: 1, value: values.parts },
  { key: 'warm', label: '지난번 답에서 시작', min: 0, max: 1, step: 1, value: values.warm },
  { key: 'clamp', label: '모아 둔 충격량으로 자르기', min: 0, max: 1, step: 1, value: values.clamp },
  { key: 'push', label: '파고든 만큼 밀어내기', min: 0, max: 0.9, step: 0.05, value: values.push },
  { key: 'look', label: '닿기 전에 미리 보기', min: 0, max: 1, step: 1, value: values.look },
  { key: 'mu', label: '마찰', min: 0, max: 1, step: 0.05, value: values.mu },
  { key: 'bounce', label: '튀는 정도', min: 0, max: 1, step: 0.05, value: values.bounce },
  { key: 'slope', label: '비탈의 각도 (도)', min: 0, max: 50, step: 1, value: values.slope },
  { key: 'tall', label: '탑의 층수', min: 2, max: 16, step: 1, value: values.tall },
  { key: 'heavy', label: '맨 위 토막의 무게 (배)', min: 1, max: 100, step: 1, value: values.heavy },
  { key: 'spin', label: '던질 때 맞는 자리 (0 한가운데 · 1 모서리)', min: -1, max: 1, step: 0.1, value: values.spin },
  { key: 'gravity', label: '중력', min: 0, max: 20, step: 0.2, value: values.gravity },
  { key: 'marks', label: '닿은 점과 충격량 보기', min: 0, max: 1, step: 1, value: values.marks },
  { key: 'slow', label: '시간의 빠르기 (배)', min: 0, max: 1, step: 0.05, value: values.slow },
  { key: 'again', label: '다시 (바꿀 때마다)', min: 0, max: 1, step: 1, value: values.again },
]

const ROUGH = { parts: 1, warm: 0 }
// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 성을 무너뜨리다
  motion: { scene: 1 }, // 옮기기와 돌기
  gap: { scene: 2 }, // 닿았는지 묻기
  points: { scene: 3, marks: 1 }, // 닿은 점과 법선
  impulse: { scene: 4 }, // 충격량
  friction: { scene: 5 }, // 마찰
  turns: { scene: 6, ...ROUGH, turns: 1, marks: 1 }, // 여러 바퀴
  warm: { scene: 6, parts: 1, turns: 16, warm: 0, tall: 12 }, // 지난번 답에서
  push: { scene: 6, push: 0, parts: 1, turns: 8 }, // 파고든 만큼
  parts: { scene: 6, turns: 16, parts: 1, heavy: 60 }, // 바퀴 대신 조각
  bullet: { scene: 7, look: 0, parts: 1, slow: 0.25 }, // 벽을 뚫는 총알
  free: {},
}

let dirty = true
export function setParam(key: string, value: number): void {
  if (!(key in values)) return
  const k = key as keyof typeof values
  if (values[k] !== value && !['marks', 'slow', 'gravity'].includes(key)) dirty = true
  values[k] = value
}

const WOOD: readonly (readonly [number, number, number])[] = [
  [0.86, 0.68, 0.46], [0.86, 0.36, 0.3], [0.95, 0.72, 0.27], [0.36, 0.62, 0.5], [0.32, 0.52, 0.76], [0.6, 0.45, 0.72], [0.55, 0.55, 0.6], [0.24, 0.26, 0.33],
]
const FLOATS = 12
const MOST = 700
let solid: Solid | null = null
let deviceRef: GPUDevice | null = null
let instances: GPUBuffer | null = null
let bodies: Body[] = []
let contacts: Contact[] = []
let trail: [number, number][] = []
let last = 0
let left = 0
let age = 0
let kicked = false
let turned = 0
let held: { body: Body; x: number; y: number } | null = null
let pressed = false
let cost = 0
let deepest = 0

const SPAN = [9, 3.2, 4.5, 3.4, 6, 8, 5, 11] // 화면에 담을 반쪽 너비 (미터)
const MIDDLE = [3.4, 2.6, 2.3, 1.5, 2.9, 2.6, 4.2, 2.4]

function build(): void {
  const list: Body[] = [make(0, -5, 60, 5, 6, { density: 0, mu: 0.6 })]
  const add = (...a: Parameters<typeof make>) => {
    const b = make(...a)
    list.push(b)
    return b
  }
  const M = { mu: values.mu }
  if (values.scene === 0) {
    // 기둥 위에 들보, 그 위에 또 기둥
    let y = 0
    for (let f = 0; f < 4; f++) {
      const wide = 4 - f
      for (let i = 0; i <= wide; i++) add((i - wide / 2) * 1.5, y + 0.55, 0.17, 0.55, 1 + ((f + i) % 5), M)
      for (let i = 0; i < wide; i++) add((i - (wide - 1) / 2) * 1.5, y + 1.24, 0.74, 0.14, 0, M)
      if (f < 3) for (let i = 0; i < wide - 1; i++) add((i - (wide - 2) / 2) * 1.5, y + 1.38 + 0.24, 0.24, 0.24, 2 + ((i + f) % 4), { ...M, round: true, a: 0.4 * i })
      y += 1.38
    }
    add(0, y + 0.3, 0.3, 0.3, 1, M)
    add(-9.5, 2.2, 0.6, 0.6, 7, { round: true, density: 5, vx: 0, mu: 0.5 })
  } else if (values.scene === 1) add(-2.3, 0.62, 0.55, 0.28, 2, { e: 0.2 })
  else if (values.scene === 2) list.push(make(-0.7, 2.2, 1.1, 0.7, 4, { a: 0.35, density: 0 }), make(1.6, 2.3, 0.8, 0.8, 1, { density: 0 }))
  else if (values.scene === 3) {
    add(0, 0.45, 1.5, 0.45, 0, M)
    add(-0.35, 1.9, 0.75, 0.4, 3, { ...M, a: 0.5 })
    add(1.05, 3.4, 0.34, 0.34, 1, { ...M, round: true })
  } else if (values.scene === 4) {
    ;[0, 0.5, 1].forEach((e, i) => add(-4.4 + i * 1.5, 4.6, 0.42, 0.42, [4, 3, 1][i]!, { round: true, e: e === 0.5 ? values.bounce : e * 0.9 }))
    add(2.2, 0.2, 1.7, 0.2, 0, { mu: 0.6 })
    add(3.5, 5, 0.45, 0.45, 5, { round: true, density: 3, e: 0.1 })
  } else if (values.scene === 5) {
    const s = (values.slope / 180) * Math.PI
    const at = (d: number, up: number): [number, number] => [-0.6 + d * Math.cos(s) - up * Math.sin(s), 2.4 + d * Math.sin(s) + up * Math.cos(s)]
    const [x, y] = at(0, -0.15)
    add(x, y, 6, 0.15, 6, { density: 0, a: s, mu: 1 })
    ;[0.1, 0.3, 0.5, 0.8].forEach((mu, i) => add(...at(-0.5 + i * 1.7, 0.36), 0.5, 0.35, 1 + i, { mu: mu * mu, a: s }))
  } else if (values.scene === 6) {
    for (let i = 0; i < values.tall; i++) add(((i * 37) % 5) * 0.012 - 0.024, 0.35 + i * 0.7, i === values.tall - 1 && values.heavy > 1 ? 0.6 : 0.55, 0.35, i === values.tall - 1 && values.heavy > 1 ? 7 : i % 6, { mu: 0.6, density: i === values.tall - 1 ? values.heavy : 1 })
  } else {
    for (let i = 0; i < 6; i++) add(2.5, 0.35 + i * 0.7, 0.07, 0.35, 1 + (i % 5), { mu: 0.6 })
    add(-9, 2.2, 0.16, 0.16, 7, { round: true, density: 12, vx: 60 })
  }
  bodies = list
  contacts = []
  trail = []
  held = null
  age = left = 0
  kicked = false
  dirty = false
}

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  deviceRef = device
  const f = (shaderLocation: number) => ({ shaderLocation, offset: shaderLocation * 16, format: 'float32x4' as const })
  solid = createSolid(canvas, device, gpu, shader, 20, { arrayStride: FLOATS * 4, stepMode: 'instance', attributes: [f(0), f(1), f(2)] })
  instances = device.createBuffer({ size: MOST * FLOATS * 4, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST })
  last = turned = cost = 0
  pressed = false
  dirty = true
}

export function frame(time: number): void {
  if (!solid || !instances || !deviceRef) return
  if (dirty) build()
  const dt = Math.max(0, Math.min(time - last, 0.05)) * values.slow
  last = time
  const scene = values.scene

  // 카메라
  const wide = solid.w / solid.h
  const tan = 0.28
  const need = Math.max(SPAN[scene]! / wide, scene === 6 ? values.tall * 0.42 + 0.9 : SPAN[scene]! * 0.5) * 1.05
  const far = need / tan
  const middle = scene === 6 ? values.tall * 0.35 : MIDDLE[scene]!
  const target = [0, middle, 0]
  const dip = 0.13
  const eye = [Math.sin(turned) * Math.cos(dip) * far, middle + Math.sin(dip) * far, Math.cos(turned) * Math.cos(dip) * far]
  const ahead = eye.map((v, i) => (target[i]! - v) / far)
  const right = [Math.cos(turned), 0, -Math.sin(turned)]
  const up = [right[1]! * ahead[2]! - right[2]! * ahead[1]!, right[2]! * ahead[0]! - right[0]! * ahead[2]!, right[0]! * ahead[1]! - right[1]! * ahead[0]!]
  // 손가락이 가리키는 곳을 토막들이 서 있는 평면에서 찾는다
  const [sx, sy] = [((solid.pointer.x / solid.w) * 2 - 1) * tan * wide, (1 - (solid.pointer.y / solid.h) * 2) * tan]
  const ray = ahead.map((v, i) => v + right[i]! * sx + up[i]! * sy)
  const reach = -eye[2]! / ray[2]!
  const [px, py] = [eye[0]! + ray[0]! * reach, eye[1]! + ray[1]! * reach]
  if (solid.pointer.down && !pressed) {
    held = null
    for (const b of bodies) {
      if (!b.im) continue
      const [c, s] = [Math.cos(b.a), Math.sin(b.a)]
      const [x, y] = [(px - b.x) * c + (py - b.y) * s, -(px - b.x) * s + (py - b.y) * c]
      if (b.round ? Math.hypot(x, y) < b.hx + 0.1 : Math.abs(x) < b.hx + 0.1 && Math.abs(y) < b.hy + 0.1) held = { body: b, x, y }
    }
  }
  pressed = solid.pointer.down
  if (!pressed) held = null
  if (pressed && !held) turned = Math.max(-0.7, Math.min(0.7, turned - (solid.pointer.dx / Math.min(solid.w, solid.h)) * 1.5))
  solid.pointer.dx = solid.pointer.dy = 0

  // 물리
  const rules: Rules = { gravity: values.gravity, turns: values.turns, parts: values.parts, warm: values.warm === 1, clamp: values.clamp === 1, push: values.push, look: values.look === 1 }
  const grip = () => {
    if (!held) return
    const b = held.body
    const [c, s] = [Math.cos(b.a), Math.sin(b.a)]
    const [rx, ry] = [held.x * c - held.y * s, held.x * s + held.y * c]
    const [vx, vy] = [b.vx - b.w * ry, b.vy + b.w * rx]
    const m = 0.35 / (b.im + b.ii * (rx * rx + ry * ry))
    const [jx, jy] = [((px - b.x - rx) * 14 - vx) * m, ((py - b.y - ry) * 14 - vy) * m]
    b.vx += jx * b.im
    b.vy += jy * b.im
    b.w += (rx * jy - ry * jx) * b.ii
  }
  left += dt
  const STEP = 1 / 60
  while (left >= STEP) {
    left -= STEP
    age += STEP
    if (scene === 2) {
      const b = bodies[2]!
      b.a = age * 0.45
      if (!held) b.x = 1.35 + Math.sin(age * 0.6) * 0.95
      else [b.x, b.y] = [px, Math.max(1, py)]
      continue
    }
    const ball = bodies[bodies.length - 1]!
    if (!kicked && age > (scene === 0 ? 1.2 : 0.4)) {
      kicked = true
      if (scene === 0) [ball.vx, ball.vy] = [15, 5]
      if (scene === 1) {
        // 충격량 하나를 한 점에 준다. 가운데를 비껴갈수록 많이 돈다
        const [jx, jy] = [2.6 / ball.im, 6.4 / ball.im]
        ball.vx += jx * ball.im
        ball.vy += jy * ball.im
        ball.w += (values.spin * 0.55 * jy + 0.28 * jx * values.spin) * ball.ii
      }
    }
    const t0 = performance.now()
    contacts = advance(bodies, contacts, STEP, rules, grip)
    cost += (performance.now() - t0 - cost) * 0.05
    deepest = contacts.reduce((m, c) => Math.max(m, -c.gap), 0)
    if (scene === 1 && ball.y > 0.3 && trail.length < 200 && kicked) trail.push([ball.x, ball.y])
    if (age > [13, 3.2, 1e9, 1e9, 7, 7, 1e9, 1.6][scene]! && !held) {
      build()
      break
    }
  }

  // 그릴 것들
  const data: number[][] = []
  const spheres: number[][] = []
  const Z = 0.36
  const put = (b: Body, shadow: boolean) => {
    const c = WOOD[b.color]!
    const thick = b.round ? b.hx : scene === 5 && b.im === 0 ? 0.6 : Z
    ;(b.round ? spheres : data).push([b.x, b.y, scene === 2 && b === bodies[2] ? 0.02 : 0, b.a, b.hx, b.hy, thick, b.round ? 1 : 0, ...c, shadow ? 1 : 0])
  }
  data.push([0, -1, 0, 0, 80, 1, 60, 2, 1, 1, 1, 0])
  for (const b of bodies.slice(1)) {
    put(b, false)
    put(b, true)
  }
  const FRONT = 0.62
  const px1 = (need * 2) / solid.h * solid.dpr // 화면 1픽셀의 크기
  const line = (x: number, y: number, x2: number, y2: number, color: readonly [number, number, number], w = 2.2, z = FRONT) => {
    const l = Math.hypot(x2 - x, y2 - y)
    if (l > 1e-4) data.push([(x + x2) / 2, (y + y2) / 2, z, Math.atan2(y2 - y, x2 - x), l / 2, (px1 * w) / 2, 0.002, 3, ...color, 0])
  }
  const arrow = (x: number, y: number, dx: number, dy: number, color: readonly [number, number, number]) => {
    const l = Math.hypot(dx, dy)
    if (l < 0.03) return
    line(x, y, x + dx, y + dy, color, 3)
    const s = Math.min(l * 0.4, px1 * 11) / l
    line(x + dx, y + dy, x + dx - (dx + dy * 0.6) * s, y + dy - (dy - dx * 0.6) * s, color, 3)
    line(x + dx, y + dy, x + dx - (dx - dy * 0.6) * s, y + dy - (dy + dx * 0.6) * s, color, 3)
  }
  const dot = (x: number, y: number, color: readonly [number, number, number], r = 4) => spheres.push([x, y, FRONT, 0, px1 * r, 0, 0, 1, ...color, 0])
  const RED = [0.9, 0.16, 0.2] as const
  const BLUE = [0.12, 0.36, 0.85] as const
  const INK = [0.16, 0.17, 0.24] as const
  if (values.marks === 1 && scene !== 2)
    for (const c of contacts) {
      if (data.length > MOST - 300) break
      const k = (c.pn * values.parts) / STEP / 9.8 // 이 자리가 떠받치는 무게
      dot(c.x, c.y, RED)
      const l = Math.min(1.4, k * (scene === 6 ? 0.16 : 0.5))
      arrow(c.x, c.y, c.nx * l, c.ny * l, RED)
      const f = (c.pt * values.parts) / STEP / 9.8
      arrow(c.x, c.y, -c.ny * f * 0.5, c.nx * f * 0.5, BLUE)
    }
  if (scene === 1) {
    trail.forEach(([x, y], i) => i % 4 === 0 && dot(x, y, BLUE, 2.6))
    const b = bodies[1]!
    dot(b.x, b.y, INK)
    arrow(b.x, b.y, b.vx * 0.16, b.vy * 0.16, RED)
  }
  if (scene === 2) {
    const [a, b] = [bodies[1]!, bodies[2]!]
    const { gap, axis, all } = separate(a, b)
    const p = axis < 2 ? a : b
    const t = p.a + (axis % 2) * (Math.PI / 2)
    let [nx, ny] = [Math.cos(t), Math.sin(t)]
    if (nx < 0) [nx, ny] = [-nx, -ny]
    // 두 상자를 그 방향의 자에 비춘 그림자
    const base = [0.4 + ny * 2.9, 2.2 - Math.abs(nx) * 2.9 + 1.15]
    const spread = (q: Body) => {
      const m = q.x * nx + q.y * ny
      const r = Math.abs(Math.cos(q.a) * nx + Math.sin(q.a) * ny) * q.hx + Math.abs(-Math.sin(q.a) * nx + Math.cos(q.a) * ny) * q.hy
      return [m - r, m + r] as const
    }
    const off = base[0]! * nx + base[1]! * ny
    const on = (m: number, lift: number): [number, number] => [base[0]! + (m - off) * nx + ny * lift, base[1]! + (m - off) * ny - nx * lift]
    const bar = (m0: number, m1: number, lift: number, c: readonly [number, number, number], w: number) => line(...on(m0, lift), ...on(m1, lift), c, w)
    const [A, B] = [spread(a), spread(b)]
    bar(Math.min(A[0], B[0]) - 0.5, Math.max(A[1], B[1]) + 0.5, 0, INK, 1.4)
    bar(A[0], A[1], -0.07, WOOD[4]!, 7)
    bar(B[0], B[1], 0.07, WOOD[1]!, 7)
    const [lo, hi] = A[0] + A[1] < B[0] + B[1] ? [A[1], B[0]] : [B[1], A[0]]
    bar(Math.min(lo, hi), Math.max(lo, hi), 0, gap > 0 ? [0.1, 0.62, 0.35] : RED, 12)
    solid.info(0, gap > 0 ? `떨어져 있다: 틈 ${gap.toFixed(2)}m` : `겹쳤다: 깊이 ${(-gap).toFixed(2)}m`)
    solid.info(1, `네 방향의 틈 ${all.map((v) => v.toFixed(2)).join(' · ')}`)
  } else {
    solid.info(0, scene === 1 ? `빠르기 초속 ${Math.hypot(bodies[1]!.vx, bodies[1]!.vy).toFixed(1)}m · 회전 초당 ${(bodies[1]!.w / 6.2832).toFixed(1)}바퀴`
      : scene === 5 ? `마찰 0.1 · 0.3 · 0.5 · 0.8 (빨강, 노랑, 초록, 파랑) · 비탈 ${values.slope}도`
      : `토막 ${bodies.length - 1}개 · 닿은 점 ${contacts.length}개`)
    solid.info(1, scene === 6 || scene === 0 ? `${values.parts}조각 × ${values.turns}바퀴 · 가장 깊이 파고든 곳 ${(deepest * 1000).toFixed(0)}mm · ${cost.toFixed(2)}ms`
      : scene === 7 ? `총알 초속 60m · 한 프레임에 1m` : scene === 4 ? `튀는 정도 0 · ${values.bounce} · 0.9` : '')
  }
  const boxes = data.slice(0, MOST - spheres.length)
  deviceRef.queue.writeBuffer(instances, 0, new Float32Array([...boxes, ...spheres].flat()))
  solid.draw(
    new Float32Array([...cameraMatrix(eye, target, tan, wide, 1, 200), ...eye, 0]),
    [{ buffer: instances, vertices: 36, instances: boxes.length }, { buffer: instances, vertices: 28 * 14 * 6, instances: spheres.length, firstInstance: boxes.length }],
    [0.8, 0.85, 0.89],
  )
}

export function dispose(): void {
  solid?.dispose()
  instances?.destroy()
  solid = null
  instances = null
  deviceRef = null
  bodies = []
  contacts = []
}
