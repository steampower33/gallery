// 메시 자료구조와 단순화: 삼각형끼리의 이웃 관계를 적고, 변을 접어 줄인다.
//   mesh.ts   반쪽 변, 뒤집기, 접기, 거리 제곱의 합 (글 끝에 실린다)
//   model.ts  줄일 모델
//   index.ts  장면과 그림
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import { escapeHtml, fade, fit, info, mix, rect, under } from '../_shared/figure'
import { cameraMatrix, createSolid, type Solid } from '../_shared/solid'
import { Mesh, next, prev, Quadric, simplify, type Rule, type Story } from './mesh'
import code from './mesh.ts?raw'
import { animal } from './model'
import notesHtml from './notes.md'

export const notes = notesHtml.replace('{{code}}', () => escapeHtml(code.trim()))

const values = { scene: 0, keep: 2.5, auto: 0, rule: 0, wire: 1, walk: 0, tidy: 1, turn: 0.35 }

export const params: readonly ParamDef[] = [
  { key: 'scene', label: '장면 (0 모델 줄이기 · 1 그물 위를 걷기 · 2 뒤집기 · 3 접기 · 4 놓을 자리 · 5 거리 제곱의 합)', min: 0, max: 5, step: 1, value: values.scene },
  { key: 'keep', label: '남길 삼각형 (%)', min: 1, max: 100, step: 0.5, value: values.keep },
  { key: 'auto', label: '저절로 줄여 가기', min: 0, max: 1, step: 1, value: values.auto },
  { key: 'rule', label: '접을 변 고르기 (0 덜 틀리는 것 · 1 짧은 것 · 2 아무거나)', min: 0, max: 2, step: 1, value: values.rule },
  { key: 'wire', label: '삼각형 테두리', min: 0, max: 1, step: 1, value: values.wire },
  { key: 'walk', label: '걷는 법 (0 다음 변 · 1 짝 · 2 점의 둘레 · 3 목록을 다 훑기)', min: 0, max: 3, step: 1, value: values.walk },
  { key: 'tidy', label: '뒤집는 법 (0 아무거나 · 1 가는 삼각형 다듬기)', min: 0, max: 1, step: 1, value: values.tidy },
  { key: 'turn', label: '저절로 돌기', min: 0, max: 1, step: 0.05, value: values.turn },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: { auto: 1 }, // 얼마나 줄일 수 있나
  soup: { scene: 1, walk: 3 }, // 목록만 있으면
  half: { scene: 1 }, // 반쪽 변
  ring: { scene: 1, walk: 2 }, // 점의 둘레
  flip: { scene: 2 }, // 뒤집기
  collapse: { scene: 3 }, // 접기
  rule: { rule: 1 }, // 어느 변부터
  plane: { scene: 5 }, // 평면까지의 거리
  quadric: {}, // 숫자 열 개
  fold: { scene: 4 }, // 접으면 안 되는 변
  story: { auto: 1, keep: 1 }, // 접은 순서 적어 두기
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
  if (key === 'scene' || key === 'tidy') patch = null
}

const SHADER = /* wgsl */ `
struct U { camera: mat4x4f, light: vec4f }
@group(0) @binding(0) var<uniform> u: U;
struct V { @builtin(position) at: vec4f, @location(0) n: vec3f, @location(1) b: vec3f }
@vertex fn vs(@builtin(vertex_index) i: u32, @location(0) p: vec3f, @location(1) n: vec3f) -> V {
  var b = vec3f(0);
  b[i % 3] = 1;
  return V(u.camera * vec4f(p, 1), n, b);
}
@fragment fn fs(v: V) -> @location(0) vec4f {
  let d = max(0.0, dot(v.n, u.light.xyz));
  var c = vec3f(0.96, 0.74, 0.4) * (0.22 + 0.78 * d) + vec3f(0.05, 0.08, 0.16) * max(0.0, -v.n.y);
  // 꼭짓점에서 멀어질수록 0이 되는 값으로 삼각형의 테두리를 찾는다
  let w = fwidth(v.b);
  let e = smoothstep(vec3f(0), w * 1.2, v.b);
  let edge = 1 - min(e.x, min(e.y, e.z));
  c = mix(c, vec3f(0.07, 0.08, 0.13), edge * u.light.w);
  return vec4f(pow(c, vec3f(0.92)), 1);
}`

let canvasRef: HTMLCanvasElement
let deviceRef: GPUDevice
let gpuRef: GpuContext
let flat: Draw | null = null
let solid: Solid | null = null
let last = 0
let clock = 0

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  canvasRef = canvas
  deviceRef = device
  gpuRef = gpu
  last = 0
  patch = null
}

// ---- 모델 줄이기 ----

const RULES: readonly Rule[] = ['quadric', 'short', 'random']
let source: ReturnType<typeof animal> | null = null
const stories: (Story | undefined)[] = []
let shown: Mesh | null = null
let shownRule = -1
let at = 0 // 순서의 어디까지 접었나
let took = 0
let buffer: GPUBuffer | null = null
let vertices = 0
let yaw = 0.5
let pitch = 0.18
let sweep = 0

function reduce(target: number): void {
  source ??= animal(5)
  const rule = values.rule
  if (!stories[rule]) {
    const t = performance.now()
    stories[rule] = simplify(new Mesh(source.points, source.triangles), RULES[rule]!, 200)
    took = performance.now() - t
  }
  const story = stories[rule]!
  const total = source.triangles.length / 3
  const want = Math.min(story.edges.length, Math.round((total - target) / 2))
  if (shown && shownRule === rule && want === at) return
  if (!shown || shownRule !== rule || want < at) {
    shown = new Mesh(source.points, source.triangles)
    shownRule = rule
    at = 0
  }
  for (; at < want; at++) shown.collapse(story.edges[at]!, story.places[at]!)
  const data = new Float32Array(shown.faces * 18)
  let k = 0
  for (let f = 0; f < shown.from.length; f += 3) {
    if (!shown.alive(f)) continue
    const p = [0, 1, 2].map((i) => shown!.at(shown!.from[f + i]!))
    const n = shown.normal(p[0]!, p[1]!, p[2]!)
    const l = Math.hypot(...n) || 1
    for (const q of p) {
      data.set(q, k)
      data.set([n[0] / l, n[1] / l, n[2] / l], k + 3)
      k += 6
    }
  }
  buffer ??= deviceRef.createBuffer({ size: (total * 18 + 18) * 4, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST })
  deviceRef.queue.writeBuffer(buffer, 0, data)
  vertices = shown.faces * 3
}

function drawModel(s: Solid, dt: number): void {
  const total = 20480
  let keep = values.keep / 100
  if (values.auto) {
    sweep = (sweep + dt / 9) % 1.35
    keep = Math.exp(Math.log(keep) * Math.min(1, sweep))
  }
  reduce(Math.max(200, Math.round((total * keep) / 2) * 2))
  yaw += (s.pointer.dx / s.w) * 5
  pitch = Math.max(-1.2, Math.min(1.2, pitch + (s.pointer.dy / s.h) * 4))
  if (!s.pointer.down) yaw += dt * values.turn
  const far = 4.6
  const eye = [Math.sin(yaw) * Math.cos(pitch) * far, 0.25 + Math.sin(pitch) * far, Math.cos(yaw) * Math.cos(pitch) * far]
  const aspect = s.w / s.h
  const tan = 0.335 * Math.max(1, 0.95 / aspect)
  const u = new Float32Array(20)
  u.set(cameraMatrix(eye, [0, 0.3, 0], tan, aspect, 0.5, 20))
  const [a, b] = [yaw - 0.7, 0.8]
  u.set([Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b), values.wire * (shown!.faces > 9000 ? 0.45 : 0.85)], 16)
  s.draw(u, [{ buffer: buffer!, vertices }], [0.05, 0.06, 0.09])
  const F = shown!.faces
  s.info(0, `삼각형 ${F.toLocaleString()} · 처음의 ${((F / total) * 100).toFixed(1)}%`)
  // 닫힌 그물에서는 변이 삼각형의 1.5배이고, 점은 삼각형의 절반보다 둘 많다
  s.info(1, `점 ${(F / 2 + 2).toLocaleString()} − 변 ${((F * 3) / 2).toLocaleString()} + 면 ${F.toLocaleString()} = 2`, [0.62, 0.66, 0.75])
  s.info(2, `${['덜 틀리는 변부터', '짧은 변부터', '아무 변이나'][values.rule]}${took ? ` · 순서를 정하는 데 ${took.toFixed(0)}ms` : ''}`, [0.62, 0.66, 0.75])
}

// ---- 평면의 그물 ----

interface Patch {
  mesh: Mesh
  now: number // 지금 보고 있는 반쪽 변
  t: number // 이 동작을 시작하고 지난 시간
  count: number
  place: [number, number, number]
  trail: number[]
}
let patch: Patch | null = null
let seed = 1
const dice = () => (seed = (seed * 16807) % 2147483647) / 2147483647

function lattice(): Mesh {
  const [nx, ny] = [7, 5]
  const points: number[] = []
  for (let j = 0; j <= ny; j++)
    for (let i = 0; i <= nx; i++) {
      const rim = i === 0 || j === 0 || i === nx || j === ny
      const r = rim ? 0 : 0.2
      points.push(((i + (dice() - 0.5) * r * 2) / nx) * 2 - 1, (((j + (dice() - 0.5) * r * 2) / ny) * 2 - 1) * 0.66, 0)
    }
  const tris: number[] = []
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const [a, b, c, e] = [j * (nx + 1) + i, j * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i, (j + 1) * (nx + 1) + i + 1]
      if ((i + j) % 2) tris.push(a, b, e, a, e, c)
      else tris.push(a, b, c, b, e, c)
    }
  return new Mesh(points, tris)
}
const area = (m: Mesh, a: number, b: number, c: number) => m.normal(m.at(a), m.at(b), m.at(c))[2]
/** 뒤집어도 겹치지 않는 변인가 */
function convex(m: Mesh, h: number): boolean {
  const t = m.twin[h]!
  if (t < 0) return false
  const [a, b, c, e] = [m.from[h]!, m.from[t]!, m.from[prev(h)]!, m.from[prev(t)]!]
  return area(m, e, c, a) > 0.004 && area(m, c, e, b) > 0.004
}
/** 마주 보는 두 각의 합이 180도를 넘으면 뒤집는 편이 덜 가늘다 */
function thin(m: Mesh, h: number): number {
  const t = m.twin[h]!
  if (t < 0) return 0
  const [a, b] = [m.at(m.from[h]!), m.at(m.from[t]!)]
  const angle = (v: number) => {
    const p = m.at(v)
    const [x, y] = [[a[0] - p[0], a[1] - p[1]], [b[0] - p[0], b[1] - p[1]]]
    return Math.acos((x[0]! * y[0]! + x[1]! * y[1]!) / (Math.hypot(...x) * Math.hypot(...y)))
  }
  return angle(m.from[prev(h)]!) + angle(m.from[prev(t)]!) - Math.PI
}
function sharpest(m: Mesh): number {
  let least = Math.PI
  for (let h = 0; h < m.from.length; h++) {
    if (!m.alive(h)) continue
    const [p, q, r] = [m.at(m.from[h]!), m.at(m.to(h)), m.at(m.from[prev(h)]!)]
    const [x, y] = [[q[0] - p[0], q[1] - p[1]], [r[0] - p[0], r[1] - p[1]]]
    least = Math.min(least, Math.acos((x[0]! * y[0]! + x[1]! * y[1]!) / (Math.hypot(...x) * Math.hypot(...y))))
  }
  return (least * 180) / Math.PI
}

function start(): Patch {
  seed = 11 + (Math.floor(clock) % 5)
  const mesh = lattice()
  if (values.scene === 2 && values.tidy) for (let k = 0; k < 160; k++) {
    const h = Math.floor(dice() * mesh.from.length)
    if (convex(mesh, h)) mesh.flip(h)
  }
  const p: Patch = { mesh, now: 48, t: 0, count: 0, place: [0, 0, 0], trail: [] }
  if (values.scene === 1) p.now = inner(mesh, 27)
  if (values.scene === 4) {
    p.now = inner(mesh, 27)
    p.place = middle(mesh, p.now)
  }
  return p
}
/** 꼭짓점 v 에서 떠나는, 두 끝이 모두 안쪽인 반쪽 변 */
const inner = (m: Mesh, v: number) => m.around(v)!.find((h) => m.around(m.to(h))) ?? m.some[v]!
const middle = (m: Mesh, h: number): [number, number, number] => {
  const [p, q] = [m.at(m.from[h]!), m.at(m.to(h))]
  return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, 0]
}

function drawPatch(d: Draw, dt: number): string {
  patch ??= start()
  const s = patch
  const m = s.mesh
  s.t += dt
  const top = under(d, 2)
  const box = fit({ x: 12 * d.dpr, y: top, w: d.w - 24 * d.dpr, h: d.h - top - 12 * d.dpr }, 1 / 0.66)
  const X = (x: number) => box.x + ((x + 1) / 2) * box.w
  const Y = (y: number) => box.y + ((0.66 - y) / 1.32) * box.h
  const p = d.pointer
  const [ux, uy] = [((p.x - box.x) / box.w) * 2 - 1, 0.66 - ((p.y - box.y) / box.h) * 1.32]
  const pos = (v: number) => m.at(v)
  const paint = (f: number, c: Color, move?: (v: number) => readonly number[]) => {
    const q = [0, 1, 2].map((i) => (move ?? pos)(m.from[f * 3 + i]!))
    d.fill(q.flatMap(([x, y]) => [X(x!), Y(y!)]), c)
  }
  const wires = (c: Color, w: number, move: (v: number) => readonly number[] = pos) => {
    for (let h = 0; h < m.from.length; h++) {
      if (!m.alive(h) || m.twin[h]! > h) continue
      const [a, b] = [move(m.from[h]!), move(m.to(h))]
      d.line(X(a[0]!), Y(a[1]!), X(b[0]!), Y(b[1]!), c, w)
    }
  }
  /** 반쪽 변은 자기 삼각형 쪽으로 조금 밀어서 그린다 */
  const half = (h: number, c: Color, w: number) => {
    const [a, b, o] = [pos(m.from[h]!), pos(m.to(h)), pos(m.from[prev(h)]!)]
    const g = [(a[0] + b[0] + o[0]) / 3, (a[1] + b[1] + o[1]) / 3]
    const k = 0.2
    const f = (q: readonly number[]) => [X(q[0]! + (g[0]! - q[0]!) * k), Y(q[1]! + (g[1]! - q[1]!) * k)] as const
    d.arrow(...f(a), ...f(b), c, w)
  }
  const pick = (): number => {
    let best = -1
    let least = 1e9
    for (let h = 0; h < m.from.length; h++) {
      if (!m.alive(h)) continue
      const [a, b, o] = [pos(m.from[h]!), pos(m.to(h)), pos(m.from[prev(h)]!)]
      const l = Math.hypot(ux - (a[0] * 0.44 + b[0] * 0.44 + o[0] * 0.12), uy - (a[1] * 0.44 + b[1] * 0.44 + o[1] * 0.12))
      if (l < least) [best, least] = [h, l]
    }
    return best
  }
  const dark: Color = [0.11, 0.13, 0.19]
  const each = (visit: (f: number) => void) => {
    for (let f = 0; f * 3 < m.from.length; f++) if (m.alive(f * 3)) visit(f)
  }

  if (values.scene === 1) {
    if (p.down) {
      const h = pick()
      if (h >= 0 && h !== s.now && (values.walk < 2 || m.around(m.from[h]!))) [s.now, s.trail, s.t, s.count] = [h, [], 0, 0]
    }
    if (values.walk === 3) {
      // 삼각형 목록을 처음부터 끝까지 훑는다
      const v = m.from[s.now]!
      const n = m.from.length / 3
      const k = Math.floor((s.t * 14) % (n + 14))
      let found = 0
      each((f) => {
        const mine = [0, 1, 2].some((i) => m.from[f * 3 + i] === v)
        if (mine && f <= k) found++
        paint(f, f === k ? [0.75, 0.6, 0.25] : f < k ? (mine ? [0.2, 0.45, 0.3] : [0.15, 0.17, 0.24]) : dark)
      })
      wires(COLORS.axis, 1.2)
      const q = pos(v)
      d.circle(X(q[0]), Y(q[1]), 7, COLORS.red)
      return `삼각형 ${Math.min(n, k + 1)}개를 뒤져 이웃 ${found}개를 찾았다`
    }
    each((f) => paint(f, dark))
    if (s.t > 0.75) {
      s.t = 0
      s.count++
      s.trail.push(s.now)
      const most = values.walk === 0 ? 2 : values.walk === 1 ? 1 : 5
      while (s.trail.length > most) s.trail.shift()
      s.now = values.walk === 0 ? next(s.now) : values.walk === 1 ? (m.twin[s.now]! < 0 ? s.now : m.twin[s.now]!) : m.twin[prev(s.now)]!
      if (s.now < 0) s.now = inner(m, 27)
    }
    paint(Math.floor(s.now / 3), [0.2, 0.24, 0.36])
    wires(fade(COLORS.axis, 0.5), 1)
    for (let h = 0; h < m.from.length; h++) half(h, fade(COLORS.dim, 0.38), 1.3)
    s.trail.forEach((h, i) => half(h, fade(ORANGE, 0.35 + (0.5 * (i + 1)) / s.trail.length), 2.6))
    half(s.now, COLORS.yellow, 4)
    const q = pos(m.from[s.now]!)
    d.circle(X(q[0]), Y(q[1]), values.walk === 2 ? 7 : 4.5, values.walk === 2 ? COLORS.red : COLORS.text)
    return `반쪽 변 ${s.now} · 다음 ${next(s.now)} · 짝 ${m.twin[s.now]! < 0 ? '없음' : m.twin[s.now]} · 누르면 고른다`
  }

  if (values.scene === 2) {
    if (s.t > (values.tidy ? 0.4 : 0.6)) {
      s.t = 0
      let h = -1
      if (values.tidy) {
        let most = 0.01
        for (let x = 0; x < m.from.length; x++) {
          const k = thin(m, x)
          if (k > most && convex(m, x)) [h, most] = [x, k]
        }
      } else for (let k = 0; k < 40 && h < 0; k++) {
        const x = Math.floor(dice() * m.from.length)
        if (convex(m, x)) h = x
      }
      if (h >= 0) {
        m.flip(h)
        s.now = h
        s.count++
      } else s.now = -1
    }
    each((f) => paint(f, dark))
    if (s.now >= 0) for (const h of [s.now, m.twin[s.now]!]) if (h >= 0) paint(Math.floor(h / 3), mix(dark, [0.5, 0.42, 0.2], Math.max(0, 1 - s.t * 2)))
    wires(COLORS.blue, 1.6)
    if (s.now >= 0 && s.count) {
      const [a, b] = [pos(m.from[s.now]!), pos(m.to(s.now))]
      d.line(X(a[0]), Y(a[1]), X(b[0]), Y(b[1]), COLORS.yellow, 3.5)
    }
    return `뒤집은 횟수 ${s.count} · 가장 뾰족한 각 ${sharpest(m).toFixed(0)}°`
  }

  if (values.scene === 3) {
    // 0.5초 고르고, 0.8초 접고, 0.3초 쉰다
    const ready = (h: number) => h >= 0 && m.alive(h) && !m.blocked(h, middle(m, h))
    if (s.count === 0 && s.t < dt * 1.5) s.now = inner(m, 27)
    if (s.t > 1.6) {
      if (ready(s.now)) {
        m.collapse(s.now, middle(m, s.now))
        s.count++
      }
      s.t = 0
      s.now = -1
      let least = 1e9
      for (let h = 0; h < m.from.length; h++) {
        if (!ready(h)) continue
        const [a, b] = [pos(m.from[h]!), pos(m.to(h))]
        const l = Math.hypot(a[0] - b[0], a[1] - b[1])
        if (l < least) [s.now, least] = [h, l]
      }
      if (s.now < 0 || s.count > 18) {
        patch = null
        return '다시'
      }
    }
    const h = s.now
    const k = Math.max(0, Math.min(1, (s.t - 0.5) / 0.8))
    const ease = k * k * (3 - 2 * k)
    const c = middle(m, h)
    const [a, b] = [m.from[h]!, m.to(h)]
    const move = (v: number): readonly number[] => {
      const q = pos(v)
      return v === a || v === b ? [q[0] + (c[0] - q[0]) * ease, q[1] + (c[1] - q[1]) * ease] : q
    }
    each((f) => paint(f, f === Math.floor(h / 3) || f === Math.floor(m.twin[h]! / 3) ? [0.55, 0.24, 0.22] : dark, move))
    wires(COLORS.blue, 1.6, move)
    const [q, r] = [move(a), move(b)]
    d.line(X(q[0]!), Y(q[1]!), X(r[0]!), Y(r[1]!), COLORS.yellow, 4)
    for (const v of [q, r]) d.circle(X(v[0]!), Y(v[1]!), 5.5, COLORS.yellow)
    return `접은 변 ${s.count}개 · 점 −${s.count} · 변 −${s.count * 3} · 삼각형 −${s.count * 2}`
  }

  // 놓을 자리: 접힌 점을 끌고 다닌다
  const h = s.now
  const [a, b] = [m.from[h]!, m.to(h)]
  if (p.down) s.place = [Math.max(-1, Math.min(1, ux)), Math.max(-0.66, Math.min(0.66, uy)), 0]
  else if (s.count === 0) {
    const c = middle(m, h)
    s.place = [c[0] + 0.42 * Math.sin(clock * 0.9), c[1] + 0.3 * Math.sin(clock * 0.63), 0]
  }
  if (p.down) s.count = 1
  const gone = new Set([Math.floor(h / 3), Math.floor(m.twin[h]! / 3)])
  const move = (v: number): readonly number[] => (v === a || v === b ? s.place : pos(v))
  let turned = 0
  const over: number[] = []
  each((f) => {
    if (gone.has(f)) return
    const q = [0, 1, 2].map((i) => move(m.from[f * 3 + i]!))
    const w = (q[1]![0]! - q[0]![0]!) * (q[2]![1]! - q[0]![1]!) - (q[1]![1]! - q[0]![1]!) * (q[2]![0]! - q[0]![0]!)
    if (w < 0) {
      turned++
      over.push(f)
    } else paint(f, dark, move)
  })
  for (const f of over) paint(f, [0.85, 0.25, 0.22, 0.6], move)
  wires(COLORS.blue, 1.6, move)
  const [q, r] = [pos(a), pos(b)]
  d.line(X(q[0]), Y(q[1]), X(r[0]), Y(r[1]), fade(COLORS.yellow, 0.55), 2)
  for (const v of [q, r]) d.ring(X(v[0]), Y(v[1]), 5, fade(COLORS.yellow, 0.7), 2)
  d.circle(X(s.place[0]), Y(s.place[1]), 8, turned ? COLORS.red : COLORS.green)
  return turned ? `뒤집힌 삼각형 ${turned}개 · 여기에는 놓을 수 없다` : '놓아도 된다 · 끌어서 옮긴다'
}

// ---- 거리 제곱의 합 (단면) ----

const ORANGE: Color = [1, 0.66, 0.3]
const chain: [number, number][] = [[-0.95, -0.42], [-0.3, 0.16], [0.24, 0.28], [0.95, -0.4]]
let grabbed = -1

function drawQuadric(d: Draw): string {
  const top = under(d, 2)
  const box = fit({ x: 12 * d.dpr, y: top, w: d.w - 24 * d.dpr, h: d.h - top - 12 * d.dpr }, 1 / 0.62)
  const X = (x: number) => box.x + ((x + 1) / 2) * box.w
  const Y = (y: number) => box.y + ((0.62 - y) / 1.24) * box.h
  const p = d.pointer
  const [ux, uy] = [((p.x - box.x) / box.w) * 2 - 1, 0.62 - ((p.y - box.y) / box.h) * 1.24]
  if (!p.down) grabbed = -1
  else if (grabbed < 0) grabbed = chain.map((q, i) => [Math.hypot(q[0] - ux, q[1] - uy), i] as const).sort((a, b) => a[0] - b[0])[0]![1]
  else {
    const lo = grabbed ? chain[grabbed - 1]![0] + 0.12 : -1
    const hi = grabbed < 3 ? chain[grabbed + 1]![0] - 0.12 : 1
    chain[grabbed] = [Math.max(lo, Math.min(hi, ux)), Math.max(-0.58, Math.min(0.58, uy))]
  }
  // 선분마다 직선 하나. 깊이 방향으로 뻗은 평면이라고 보면 된다
  const line = (i: number) => {
    const [a, b] = [chain[i]!, chain[i + 1]!]
    const l = Math.hypot(b[0] - a[0], b[1] - a[1])
    const n = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l, 0]
    return [n, -(n[0]! * a[0] + n[1]! * a[1]), l] as const
  }
  // 가운데 변의 두 끝이 가진 합을 더한다. 가운데 직선은 두 번 들어간다
  const sum = new Quadric()
  for (const i of [0, 1, 1, 2]) sum.plane(...line(i))
  sum.plane([0, 0, 1], 0, 1)
  const best = sum.best()
  const [nx, ny] = [90, 56]
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const v = Math.sqrt(sum.at([-1 + ((i + 0.5) / nx) * 2, 0.62 - ((j + 0.5) / ny) * 1.24, 0]))
      const k = Math.exp(-(Math.floor(v * 10) / 10) * 3) // 값이 같은 자리가 띠로 보이게 끊는다
      rect(d, { x: box.x + (i * box.w) / nx, y: box.y + (j * box.h) / ny, w: box.w / nx + 0.6, h: box.h / ny + 0.6 }, [0.06 + 0.12 * k, 0.07 + 0.4 * k, 0.11 + 0.6 * k])
    }
  for (const i of [0, 1, 2]) {
    const [n, w] = line(i)
    // 직선을 네모 끝까지 늘인다
    const [px, py] = [-n[0]! * w, -n[1]! * w]
    const ends: number[] = []
    for (let t = -3; t <= 3; t += 0.01) {
      const [x, y] = [px + n[1]! * t, py - n[0]! * t]
      if (Math.abs(x) <= 1 && Math.abs(y) <= 0.62) ends.push(X(x), Y(y))
    }
    if (ends.length > 3) d.line(ends[0]!, ends[1]!, ends.at(-2)!, ends.at(-1)!, fade(COLORS.dim, 0.7), 1.2)
  }
  d.polyline(chain.flatMap(([x, y]) => [X(x), Y(y)]), COLORS.text, 3.5)
  const mid = [(chain[1]![0] + chain[2]![0]) / 2, (chain[1]![1] + chain[2]![1]) / 2, 0]
  const show = (q: readonly number[], c: Color, name: string, up: number) => {
    d.polyline([chain[0]!, q, chain[3]!].flatMap(([x, y]) => [X(x!), Y(y!)]), fade(c, 0.9), 2.2)
    d.circle(X(q[0]!), Y(q[1]!), 7, c)
    d.label(X(q[0]!), Y(q[1]!) + up * 17 * d.dpr, name, c)
  }
  show(mid, ORANGE, '가운데', 1)
  const inside = best && Math.abs(best[0]) < 1.4 && Math.abs(best[1]) < 1
  if (inside) show(best, COLORS.green, '가장 작은 자리', -1)
  chain.forEach(([x, y], i) => d.ring(X(x), Y(y), i === 1 || i === 2 ? 6 : 5, i === 1 || i === 2 ? COLORS.yellow : COLORS.text, 2))
  return `합: 가운데 ${sum.at(mid).toFixed(4)}${inside ? ` · 가장 작은 자리 ${sum.at(best).toFixed(4)}` : ' · 세 선이 거의 나란하다'} · 점을 끌어 보자`
}

export function frame(time: number): void {
  const dt = Math.max(0, Math.min(time - last, 0.05))
  last = time
  clock += dt
  if (values.scene === 0) {
    flat?.dispose()
    flat = null
    solid ??= createSolid(canvasRef, deviceRef, gpuRef, SHADER, 20, {
      arrayStride: 24,
      attributes: [
        { shaderLocation: 0, offset: 0, format: 'float32x3' },
        { shaderLocation: 1, offset: 12, format: 'float32x3' },
      ],
    })
    drawModel(solid, dt)
    return
  }
  solid?.dispose()
  solid = null
  flat ??= createDraw(canvasRef, deviceRef, gpuRef)
  const d = flat
  d.begin()
  const second = values.scene === 5 ? drawQuadric(d) : drawPatch(d, dt)
  const title = ['', ['삼각형 안에서 다음 변으로', '짝을 거쳐 이웃 삼각형으로', '점의 둘레를 한 바퀴', '목록만 있을 때'][values.walk]!, values.tidy ? '가는 삼각형부터 뒤집기' : '아무 변이나 뒤집기', '짧은 변부터 접기', '접은 점을 어디에 놓을까', '세 선까지의 거리 제곱의 합'][values.scene]!
  info(d, 0, title)
  info(d, 1, second)
  d.end()
}

export function dispose(): void {
  flat?.dispose()
  solid?.dispose()
  buffer?.destroy()
  flat = null
  solid = null
  buffer = null
  shown = null
}
