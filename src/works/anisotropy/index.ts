// 이방성 반사와 머리카락: 결을 따라 길게 늘어난 반짝임.
//   shine.wgsl  솔질한 금속과 머리카락 (글 끝에 실린다)
//   index.ts    머리카락 가닥을 빗어 내리기, 단면 그림
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import { cameraMatrix, createSolid, type Solid } from '../_shared/solid'
import shader from './shine.wgsl?raw'
import notesHtml from './notes.md'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{shader}}', () => escapeHtml(shader.trim()))

const values = { picture: 0, method: 3, color: 0, sun: 40, high: 45, shift: 0.09, shade: 1, thin: 1, rough: 0.45, stretch: 0.9, turn: 0, scratch: 1, view: 0, spin: 0 }

export const params: readonly ParamDef[] = [
  { key: 'picture', label: '그림 (0 머리카락 · 1 뚜껑 · 2 공 · 3 셋 다 · 4 홈의 단면 · 5 머리카락의 단면)', min: 0, max: 5, step: 1, value: values.picture },
  { key: 'method', label: '머리카락 (0 면처럼 · 1 결로 · 2 하이라이트 둘 · 3 뚫고 온 빛까지)', min: 0, max: 3, step: 1, value: values.method },
  { key: 'color', label: '빛깔 (0 밤색 · 1 검정 · 2 금발 · 3 붉은색)', min: 0, max: 3, step: 1, value: values.color },
  { key: 'shift', label: '비늘의 기울기', min: 0, max: 0.3, step: 0.01, value: values.shift },
  { key: 'shade', label: '머리카락끼리의 그늘', min: 0, max: 1, step: 0.1, value: values.shade },
  { key: 'thin', label: '머리카락의 굵기 (배)', min: 0.5, max: 4, step: 0.1, value: values.thin },
  { key: 'rough', label: '금속의 거칠기', min: 0.1, max: 0.9, step: 0.05, value: values.rough },
  { key: 'stretch', label: '한쪽으로 늘어난 정도', min: 0, max: 1, step: 0.05, value: values.stretch },
  { key: 'turn', label: '결의 방향 (도)', min: 0, max: 90, step: 5, value: values.turn },
  { key: 'scratch', label: '눈에 보이는 흠집', min: 0, max: 2, step: 0.1, value: values.scratch },
  { key: 'sun', label: '빛의 방향 (도)', min: -180, max: 180, step: 5, value: values.sun },
  { key: 'high', label: '빛의 높이 (도)', min: -10, max: 85, step: 5, value: values.high },
  { key: 'view', label: '결의 방향을 색으로', min: 0, max: 1, step: 1, value: values.view },
  { key: 'spin', label: '빙글 돌리기', min: 0, max: 1, step: 1, value: values.spin },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 머리카락
  lid: { picture: 1 }, // 냄비 뚜껑의 나비
  groove: { picture: 4 }, // 홈의 단면
  ellipse: { picture: 2, scratch: 0 }, // 두 개의 거칠기
  tangent: { picture: 1, view: 1 }, // 결의 방향
  things: { picture: 3, spin: 1 }, // 솔질한 것들
  thread: { method: 0 }, // 면이 없는 것
  kajiya: { method: 1 }, // 결로 셈하기
  scales: { picture: 5 }, // 비늘
  two: { method: 2 }, // 하이라이트 둘
  through: { sun: 180, high: 15 }, // 뚫고 온 빛
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

const STRIDE = 14 * 3 + 4
const POINTS = 14
const HAIRS = [[0.15, 0.06, 0.027], [0.022, 0.018, 0.02], [0.62, 0.4, 0.19], [0.42, 0.09, 0.03]]
const NAMES = ['밤색', '검정', '금발', '붉은색']
const DIM: Color = [0.6, 0.63, 0.72, 1]
const RAD = Math.PI / 180

let solid: Solid | null = null
let d: Draw | null = null
let buffer: GPUBuffer | null = null
let strands = 0
let yaw = 0
let pitch = 0
let last = 0
let spun = 0
let clock = 0

/** 가르마에서 빗어 내린 머리카락. 뿌리에서 한 걸음씩 내려가며 머리통 밖으로 밀어낸다. */
function comb(count: number): Float32Array<ArrayBuffer> {
  const out = new Float32Array((count + 5) * STRIDE)
  let s = 77
  const r = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    let v = s ^ (s >>> 15)
    v = Math.imul(v, 0x2c1b3c6d) >>> 0
    return ((v ^ (v >>> 13)) >>> 0) / 2 ** 32
  }
  const clumps = Array.from({ length: 420 }, () => ({
    side: r() < 0.5 ? -1 : 1,
    out: Math.pow(r(), 1.3) * 1.15, // 가르마에서 옆으로 얼마나 (라디안)
    back: -1.75 + r() * 2.45, // 앞머리선(+)에서 뒤통수(-)까지
    phase: r() * 6.28,
    long: r(),
    wave: 0.6 + r() * 0.8,
  }))
  for (let i = 0; i < count; i++) {
    const c = clumps[i % clumps.length]!
    const depth = r()
    const grow = 1.03 + 0.15 * (1 - depth)
    const R = [0.76 * grow, 0.97 * grow, 0.85 * grow]
    const a = c.out + (r() - 0.5) * 0.16 + 0.02
    const b = c.back + (r() - 0.5) * 0.16
    const root = [c.side * Math.sin(a) * R[0]!, Math.cos(a) * Math.cos(b) * R[1]!, Math.cos(a) * Math.sin(b) * R[2]!]
    const [ox, oz] = [(r() - 0.5) * 0.09, (r() - 0.5) * 0.09]
    const end = -1.32 - 0.1 * c.long + r() * 0.05 // 끝을 가지런히 자른다
    let step = 0.18
    let q: number[][] = []
    for (let again = 0; again < 4; again++) {
      q = []
      let p = [...root]
      // 가르마에서는 옆으로, 뒤통수에서는 곧장 아래로
      let v = [c.side * 0.9 * Math.max(0.05, Math.min(1, 1.5 + b * 0.9)), 0.25, b * 0.25]
      for (let k = 0; k < POINTS; k++) {
        const t = k / (POINTS - 1)
        const fall = Math.max(0, t - 0.3)
        const w = Math.sin(t * 9 * c.wave + c.phase) * 0.06 * fall
        const w2 = Math.cos(t * 8 * c.wave + c.phase * 1.7) * 0.05 * fall
        q.push([p[0]! + w + ox * (1 - t * 0.6), p[1]!, p[2]! + w2 + oz * (1 - t * 0.6)])
        v = [v[0]! * 0.62, v[1]! * 0.62 - 0.5, v[2]! * 0.62]
        // 얼굴 앞은 비켜 내려간다
        if (p[2]! > 0.15 && p[1]! < 0.75) {
          v[0]! += c.side * 0.35
          v[2]! -= 0.3
        }
        const n = Math.hypot(v[0]!, v[1]!, v[2]!)
        v = v.map((x) => x / n)
        p = p.map((x, j) => x + v[j]! * step)
        const e = Math.hypot(p[0]! / R[0]!, p[1]! / R[1]!, p[2]! / R[2]!)
        if (e < 1) p = p.map((x) => x / e)
        if (p[1]! < -0.5) { // 목덜미에서 조금 모인다
          const m = Math.hypot(p[0]!, p[2]!)
          const want = Math.max(0.56 * grow, m * 0.95)
          p = [(p[0]! / m) * want, p[1]!, (p[2]! / m) * want]
        }
      }
      step *= Math.max(0.5, Math.min(2, (root[1]! - end) / Math.max(0.2, root[1]! - q[POINTS - 1]![1]!)))
    }
    out.set(q.flat(), i * STRIDE)
    out.set([0, i + 1, depth, 1], i * STRIDE + 42)
  }
  // 뒤에 붙인 다섯: 머리 모형, 뚜껑, 공, 통, 작은 공
  const extra: [number, number, number, number, number, number][] = [
    [1, 0, 0, 0, 0, 1],
    [2, 0, -0.05, 0, 0.95, 1.12],
    [3, 0, 0, 0, 0.35, 1.2],
    [4, -1.15, -0.2, 0, 0.3, 0.95],
    [3, 0.55, -0.62, 0.8, 0.3, 0.42],
  ]
  extra.forEach(([kind, x, y, z, tilt, size], i) => {
    const at = (count + i) * STRIDE
    out.set([x, y, z, tilt], at)
    out.set([kind, 0, 0, size], at + 42)
  })
  return out
}

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  const attributes: GPUVertexAttribute[] = Array.from({ length: POINTS }, (_, i) => ({ shaderLocation: i, offset: i * 12, format: 'float32x3' as const }))
  attributes.push({ shaderLocation: 14, offset: 42 * 4, format: 'float32x4' })
  solid = createSolid(canvas, device, gpu, shader, 40, { arrayStride: STRIDE * 4, stepMode: 'instance', attributes })
  d = createDraw(canvas, device, gpu)
  strands = solid.compact ? 12000 : 30000
  const data = comb(strands)
  buffer = device.createBuffer({ size: data.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST })
  device.queue.writeBuffer(buffer, 0, data)
  yaw = pitch = last = spun = clock = 0
}

export function frame(time: number): void {
  if (!solid || !d || !buffer) return
  const dt = Math.max(0, Math.min(time - last, 0.05))
  last = time
  clock += dt
  if (values.picture >= 4) {
    solid.draw(new Float32Array(40), [], COLORS.bg)
    if (values.picture === 4) drawGrooves()
    else drawFiber()
    return
  }
  d.begin()
  d.end()
  if (values.spin === 1) spun += dt
  const m = Math.min(solid.w, solid.h)
  yaw -= (solid.pointer.dx / m) * 3
  pitch = Math.max(-0.7, Math.min(0.9, pitch + (solid.pointer.dy / m) * 2))
  const hair = values.picture === 0
  const wide = solid.w / solid.h
  const a = yaw + (hair ? 2.35 : 0)
  const b = pitch + (hair ? 0.1 : 0.28)
  const far = (hair ? 6.4 : values.picture === 3 ? 5.8 : 5.6) * Math.max(1, (values.picture === 3 ? 1.25 : 0.86) / wide)
  const target = hair ? [0, -0.42, 0] : values.picture === 3 ? [-0.35, -0.1, 0] : [0, 0, 0]
  const eye = [Math.sin(a) * Math.cos(b) * far, Math.sin(b) * far, Math.cos(a) * Math.cos(b) * far].map((v, i) => v + target[i]!)
  // 빛은 처음 보는 방향을 기준으로 둔다. 돌려 보면 반짝임이 옮겨 간다
  const s = values.sun * RAD + (hair ? 2.35 : 0) + Math.sin(spun * 0.8) * 1.3
  const h = values.high * RAD
  const sun = [Math.sin(s) * Math.cos(h), Math.sin(h), Math.cos(s) * Math.cos(h)]
  const tint = hair ? HAIRS[values.color]! : [0.86, 0.84, 0.82]
  const u = new Float32Array([
    ...cameraMatrix(eye, target, 0.36, wide, 0.5, 40), ...eye, values.method, ...sun, values.thin, solid.w, solid.h, values.rough, values.stretch,
    values.turn * RAD, values.view, values.shift, values.shade, ...tint, values.scratch,
  ])
  const surface = (i: number) => ({ buffer: buffer!, vertices: 96 * 96 * 6, instances: 1, firstInstance: strands + i })
  const list = hair ? [{ buffer, vertices: 26 * 6, instances: strands }, surface(0)] : values.picture === 1 ? [surface(1)] : values.picture === 2 ? [surface(2)] : [surface(3), surface(4)]
  if (hair) {
    solid.info(0, `${NAMES[values.color]} 머리카락 ${strands.toLocaleString()}가닥`)
    solid.info(1, values.view ? '가닥의 방향을 색으로' : ['둥근 막대로 셈하기', '결로 셈하기', '하이라이트 둘', '하이라이트 둘과 뚫고 온 빛'][values.method]!, DIM)
  } else {
    const aspect = Math.sqrt(1 - 0.9 * values.stretch)
    const r = values.rough ** 2
    solid.info(0, values.view ? '결의 방향' : `결을 따라 ${(r * aspect).toFixed(2)} · 가로질러 ${Math.min(1, r / aspect).toFixed(2)}`)
    solid.info(1, `거칠기 ${values.rough.toFixed(2)} · 늘어난 정도 ${values.stretch.toFixed(2)}`, DIM)
  }
  solid.draw(u, list, hair ? [0.36, 0.38, 0.43, 1] : [0.1, 0.105, 0.125, 1])
}

/** 홈의 두 단면. 가로질러 자르면 면이 온갖 쪽을 보고, 따라 자르면 모두 위를 본다. */
function drawGrooves(): void {
  const q = d!
  q.begin()
  const k = q.dpr
  const row = (y: number, across: boolean, title: string) => {
    const x0 = q.w * 0.06
    const x1 = q.w * 0.94
    const n = 9
    const w = (x1 - x0) / n
    const depth = across ? Math.min(w * 0.2, q.h * 0.045) * Math.max(0.05, values.stretch) : q.h * 0.004
    const top: number[] = []
    const height = (x: number) => y - (across ? Math.abs(Math.sin(((x - x0) / w) * Math.PI)) * depth : Math.sin(x * 0.05) * depth * 0.4)
    for (let x = x0; x <= x1 + 0.5; x += 3 * k) top.push(x, height(x))
    for (let i = 0; i + 3 < top.length; i += 2) q.fill([top[i]!, top[i + 1]!, top[i + 2]!, top[i + 3]!, top[i + 2]!, y + q.h * 0.06, top[i]!, y + q.h * 0.06], [0.25, 0.27, 0.33, 1])
    q.polyline(top, [0.75, 0.78, 0.85, 1], 2 * k)
    // 같은 쪽에서 온 나란한 빛이 튀는 방향
    const len = q.h * 0.15
    const flow = (clock * 0.25) % 1
    const count = 17
    for (let i = 0; i < count; i++) {
      const x = x0 + ((i + 0.5) / count) * (x1 - x0)
      const slope = (height(x + 0.5) - height(x - 0.5)) / 1
      const l = Math.hypot(slope, 1)
      const [nx, ny] = [slope / l, -1 / l]
      const [ix, iy] = [0, 1]
      const dot = ix * nx + iy * ny
      const [rx, ry] = [ix - 2 * dot * nx, iy - 2 * dot * ny]
      const yy = height(x)
      q.line(x, yy - len, x, yy, [1, 0.85, 0.45, 0.35], 1.3 * k)
      q.circle(x, yy - len * (1 - flow), 2 * k, COLORS.yellow)
      q.arrow(x, yy, x + rx * len * 0.85, yy + ry * len * 0.85, [0.5, 0.75, 1, 0.9], 2 * k)
    }
    q.label(q.w / 2, y + q.h * 0.06 + 16 * k, title, COLORS.text)
  }
  row(q.h * 0.44, true, '결을 가로질러 자르면: 부채처럼 퍼진다')
  row(q.h * 0.82, false, '결을 따라 자르면: 한쪽으로 가지런하다')
  q.label(18 * k, (q.compact ? 26 : 58) * k, '솔질한 금속의 겉을 크게 본 것', COLORS.text, 'l')
  q.end()
}

/** 머리카락 한 가닥의 옆모습: 겉에서 튄 빛, 뚫고 간 빛, 안에서 튕겨 나온 빛. */
function drawFiber(): void {
  const q = d!
  q.begin()
  const k = q.dpr
  const cx = q.w / 2
  const cy = q.h * 0.55
  const r = Math.min(q.h * 0.12, q.w * 0.14)
  const [x0, x1] = [q.w * 0.04, q.w * 0.96]
  const tilt = values.shift
  q.fill([x0, cy - r, x1, cy - r, x1, cy + r, x0, cy + r], [0.4, 0.23, 0.13, 1])
  q.fill([x0, cy - r * 0.45, x1, cy - r * 0.45, x1, cy + r * 0.45, x0, cy + r * 0.45], [0.33, 0.18, 0.1, 1])
  // 기왓장처럼 겹친 비늘. 뿌리는 왼쪽, 끝은 오른쪽
  const w = r * 0.95
  for (let x = x0; x < x1 - w; x += w) {
    const lift = w * Math.tan(tilt)
    q.fill([x, cy - r, x + w, cy - r - lift, x + w, cy - r], [0.62, 0.42, 0.28, 1])
    q.fill([x, cy + r, x + w, cy + r, x + w, cy + r + lift], [0.62, 0.42, 0.28, 1])
  }
  // 빛은 왼쪽 위에서 온다. 비늘의 기울기만큼 법선이 뿌리 쪽으로 기울어, 튄 빛도 뿌리 쪽으로 돌아간다
  const inc = 0.5
  const hit = [cx - r * 0.7, cy - r]
  const L = Math.min(q.h * 0.36, q.w * 0.4)
  const seg = (x: number, y: number, a: number, len: number, c: Color, wdt: number, head = true) => {
    const [ex, ey] = [x + Math.sin(a) * len, y - Math.cos(a) * len]
    if (head) q.arrow(x, y, ex, ey, c, wdt * k)
    else q.line(x, y, ex, ey, c, wdt * k)
    return [ex, ey]
  }
  const from = [hit[0]! - Math.sin(inc) * L, hit[1]! - Math.cos(inc) * L]
  q.arrow(from[0]!, from[1]!, hit[0]!, hit[1]!, COLORS.yellow, 3 * k)
  seg(hit[0]!, hit[1]!, inc, L * 0.95, [1, 1, 1, 0.18], 1.5, false) // 비늘이 없었다면
  const top = inc - 2 * tilt
  const a1 = seg(hit[0]!, hit[1]!, top, L * 0.95, [0.95, 0.96, 1, 1], 3)
  // 안으로 꺾여 들어간다 (굴절률 1.55)
  const inner = Math.asin(Math.sin(inc - tilt) / 1.55) + tilt
  const low = [hit[0]! + Math.tan(inner) * 2 * r, cy + r]
  q.line(hit[0]!, hit[1]!, low[0]!, low[1]!, [1, 0.72, 0.4, 0.9], 2.5 * k)
  const tt = Math.asin(Math.min(1, Math.sin(inner + tilt) * 1.55)) - tilt
  const b1 = [low[0]! + Math.sin(tt) * L * 0.62, low[1]! + Math.cos(tt) * L * 0.62]
  q.arrow(low[0]!, low[1]!, b1[0]!, b1[1]!, COLORS.green, 3 * k)
  const back = inner + 2 * tilt // 아래쪽 비늘은 반대로 기울어 있다
  const up = [low[0]! + Math.tan(back) * 2 * r, cy - r]
  q.line(low[0]!, low[1]!, up[0]!, up[1]!, [1, 0.6, 0.35, 0.9], 2.2 * k)
  const trt = Math.asin(Math.max(-1, Math.min(1, Math.sin(back + tilt) * 1.55))) - tilt
  const c1 = seg(up[0]!, up[1]!, trt, L * 0.95, COLORS.red, 3)
  q.label(a1[0]!, a1[1]! - 12 * k, '겉에서 튄 빛', [0.95, 0.96, 1, 1])
  q.label(b1[0]!, b1[1]! + 14 * k, '뚫고 간 빛', COLORS.green)
  q.label(Math.min(c1[0]!, q.w - 70 * k), c1[1]! - 12 * k, '안에서 튕긴 빛', COLORS.red)
  q.label(x0 + 6 * k, cy, '뿌리', COLORS.text, 'l')
  q.label(x1 - 6 * k, cy, '끝', COLORS.text, 'r')
  q.label(18 * k, q.h - 20 * k, `머리카락 한 가닥. 비늘은 ${((tilt * 180) / Math.PI).toFixed(0)}도 섰다`, COLORS.text, 'l')
  q.end()
}

export function dispose(): void {
  solid?.dispose()
  d?.dispose()
  buffer?.destroy()
  solid = null
  d = null
  buffer = null
}
