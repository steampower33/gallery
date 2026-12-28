// 마칭 큐브. 공간에 퍼진 값에서 표면을 뽑아 삼각형으로 만드는 법.
//   cubes.ts  경우의 표와 표면 만들기 (글 끝에 실린다)
//   index.ts  그림
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import { cameraMatrix, createSolid, type Solid } from '../_shared/solid'
import { corner, EDGES, polygonize, TABLE, type V } from './cubes'
import code from './cubes.ts?raw'
import notesHtml from './notes.md'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{code}}', () => escapeHtml(code.trim()))

const values = {
  view: 3, // 0 평면, 1 두 가지 잇기, 2 칸 하나, 3 입체
  stage: 3, // 평면: 0 값, 1 안과 밖, 2 가운데로 잇기, 3 비례로 잇기
  n: 24,
  interpolate: 1,
  shape: 0, // 0 방울, 1 상자, 2 땅과 굴
  smooth: 1,
  wire: 0,
  case: 0,
  play: 1,
}

export const params: readonly ParamDef[] = [
  { key: 'view', label: '보기 (0 평면 · 1 두 가지 잇기 · 2 칸 하나 · 3 입체)', min: 0, max: 3, step: 1, value: values.view },
  { key: 'stage', label: '평면의 단계 (0 값 · 1 안팎 · 2 가운데로 · 3 비례로)', min: 0, max: 3, step: 1, value: values.stage },
  { key: 'n', label: '한 줄의 칸 수', min: 4, max: 56, step: 1, value: values.n },
  { key: 'interpolate', label: '비례로 옮기기 (입체)', min: 0, max: 1, step: 1, value: values.interpolate },
  { key: 'shape', label: '모양 (0 방울 · 1 상자 · 2 땅과 굴)', min: 0, max: 2, step: 1, value: values.shape },
  { key: 'smooth', label: '법선 (0 면마다 · 1 값의 기울기)', min: 0, max: 1, step: 1, value: values.smooth },
  { key: 'wire', label: '삼각형 테두리', min: 0, max: 1, step: 1, value: values.wire },
  { key: 'case', label: '칸 하나의 경우', min: 0, max: 255, step: 1, value: values.case },
  { key: 'play', label: '움직이기', min: 0, max: 1, step: 1, value: values.play },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  field: { view: 0, stage: 0, n: 12 }, // 값이 퍼져 있다
  inside: { view: 0, stage: 1, n: 12 }, // 안과 밖
  cross: { view: 0, stage: 2, n: 12 }, // 경계가 지나는 칸
  slide: { view: 0, stage: 3, n: 12 }, // 비례로 옮긴다
  saddle: { view: 1 }, // 두 가지로 이을 수 있을 때
  cube: { view: 2 }, // 여덟 모서리, 256 가지
  surface: { wire: 1, smooth: 0, n: 14 }, // 입체
  normals: { n: 14 }, // 법선
  fine: { n: 40 }, // 칸을 잘게
  blocky: { n: 20, interpolate: 0, smooth: 0 }, // 옮기지 않으면
  terrain: { shape: 2, n: 44 }, // 땅과 굴
  sharp: { shape: 1, n: 14, smooth: 0, wire: 1 }, // 모서리가 깎인다
  free: { n: 32 },
}

let dirty = true
export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
  dirty = true
}

// ---- 값을 퍼뜨리는 함수들. 0 보다 작으면 안쪽이다.
let clock = 0
const balls = (t: number): [number, number, number, number][] => [
  [0.52 * Math.sin(t * 0.7), 0.3 * Math.cos(t * 0.9), 0.3 * Math.sin(t * 0.5), 0.24],
  [-0.52 * Math.cos(t * 0.6), -0.25 * Math.sin(t * 0.8), 0.3 * Math.cos(t * 0.7), 0.25],
  [0.3 * Math.cos(t * 0.5), 0.42 * Math.sin(t * 0.55), -0.35 * Math.cos(t * 0.4), 0.24],
  [-0.2 * Math.sin(t * 0.9), -0.4, -0.2, 0.2],
]
function blobs(): (x: number, y: number, z: number) => number {
  const list = balls(clock + 2)
  // 공마다 거리의 제곱에 반비례하는 값을 더한다 (메타볼).
  return (x, y, z) => {
    let s = 0
    for (const [a, b, c, r] of list) s += (r * r) / ((x - a) ** 2 + (y - b) ** 2 + (z - c) ** 2 + 1e-4)
    return 1 - s
  }
}
function box(x0: number, y0: number, z0: number): number {
  const c = Math.cos(0.45)
  const s = Math.sin(0.45)
  const x = x0 * c + z0 * s
  const z = -x0 * s + z0 * c
  const y = y0 * 0.955 + z * 0.296
  const w = -y0 * 0.296 + z * 0.955
  const d = [Math.abs(x) - 0.55, Math.abs(y) - 0.45, Math.abs(w) - 0.55]
  const out = Math.hypot(Math.max(d[0]!, 0), Math.max(d[1]!, 0), Math.max(d[2]!, 0)) + Math.min(Math.max(d[0]!, d[1]!, d[2]!), 0)
  return Math.max(out, 0.3 - Math.hypot(x, w)) // 둥근 구멍
}
const hash = (x: number, y: number, z: number) => {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1274126177)) | 0
  h = Math.imul(h ^ (h >>> 13), 1103515245)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295
}
function noise(x: number, y: number, z: number): number {
  const i = Math.floor(x)
  const j = Math.floor(y)
  const k = Math.floor(z)
  const e = (t: number) => t * t * t * (t * (t * 6 - 15) + 10)
  const [u, v, w] = [e(x - i), e(y - j), e(z - k)]
  const m = (a: number, b: number, t: number) => a + (b - a) * t
  const row = (b: number, c: number) => m(hash(i, j + b, k + c), hash(i + 1, j + b, k + c), u)
  return m(m(row(0, 0), row(1, 0), v), m(row(0, 1), row(1, 1), v), w) * 2 - 1
}
const layered = (x: number, y: number, z: number) => noise(x, y, z) + noise(x * 2 + 9, y * 2, z * 2) * 0.5 + noise(x * 4, y * 4 + 5, z * 4) * 0.25
function ground(x: number, y: number, z: number): number {
  const density = y + 0.1 + 0.5 * layered(x * 1.7 + 3, y * 1.9, z * 1.7 + 8)
  // 격자의 가장자리에서는 바깥으로 쳐서 잘린 면을 막는다.
  return Math.max(density, Math.abs(x) - 0.97, Math.abs(z) - 0.97, -0.9 - y)
}

// ---- 입체 그리기
const FLOATS = 10 // 자리 3, 법선 3, 색 3, 테두리 1
const SHADER = /* wgsl */ `
struct U { view: mat4x4f, eye: vec3f, pad: f32 }
@group(0) @binding(0) var<uniform> u: U;
struct V {
  @builtin(position) pos: vec4f,
  @location(0) world: vec3f,
  @location(1) normal: vec3f,
  @location(2) color: vec3f,
  @location(3) bary: vec3f,
  @location(4) wire: f32,
}
@vertex fn vs(@builtin(vertex_index) i: u32, @location(0) p: vec3f, @location(1) n: vec3f, @location(2) c: vec3f, @location(3) wire: f32) -> V {
  let b = vec3f(f32(i % 3u == 0u), f32(i % 3u == 1u), f32(i % 3u == 2u));
  return V(u.view * vec4f(p, 1.0), p, n, c, b, wire);
}
@fragment fn fs(v: V) -> @location(0) vec4f {
  var n = normalize(v.normal);
  let e = normalize(u.eye - v.world);
  if (dot(n, e) < 0.0) { n = -n; }
  let l = normalize(vec3f(0.5, 0.8, 0.45));
  let shine = pow(max(dot(n, normalize(l + e)), 0.0), 40.0) * 0.25;
  var c = v.color * (vec3f(0.2, 0.23, 0.3) * (0.7 + 0.3 * n.y) + 0.85 * max(dot(n, l), 0.0)) + shine;
  let w = fwidth(v.bary);
  let edge = min(min(v.bary.x / w.x, v.bary.y / w.y), v.bary.z / w.z);
  c = mix(c, vec3f(0.01, 0.015, 0.03), v.wire * (1.0 - smoothstep(0.6, 1.6, edge)) * 0.85);
  return vec4f(pow(c, vec3f(1.0 / 2.2)), 1.0);
}`

let canvasRef: HTMLCanvasElement | null = null
let deviceRef: GPUDevice | null = null
let gpuRef: GpuContext | null = null
let flat: Draw | null = null
let solid: Solid | null = null
let buffer: GPUBuffer | null = null
let data = new Float32Array(FLOATS * 3 * 4096)
let used = 0
let stats = ''
let turn = 0
let tilt = 0

function put(p: V, n: V, c: readonly number[], wire: number): void {
  if (used + FLOATS > data.length) {
    const bigger = new Float32Array(data.length * 2)
    bigger.set(data)
    data = bigger
  }
  data.set([p[0], p[1], p[2], n[0], n[1], n[2], c[0]!, c[1]!, c[2]!, wire], used)
  used += FLOATS
}
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (a: V): V => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}
/** 두 점을 잇는 가는 막대. */
function rod(a: V, b: V, r: number, c: readonly number[]): void {
  const d = unit(sub(b, a))
  const u = unit(cross(d, Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]))
  const v = cross(d, u)
  const sides = 8
  const rim = (k: number): V => {
    const t = (k / sides) * 2 * Math.PI
    return [0, 1, 2].map((i) => u[i]! * Math.cos(t) + v[i]! * Math.sin(t)) as V
  }
  const add = (p: V, n: V): V => [p[0] + n[0] * r, p[1] + n[1] * r, p[2] + n[2] * r]
  for (let k = 0; k < sides; k++) {
    const m = rim(k)
    const n = rim(k + 1)
    for (const [p, q] of [[a, m], [b, m], [b, n], [a, m], [b, n], [a, n]] as [V, V][]) put(add(p, q), q, c, 0)
  }
}
function globe(o: V, r: number, c: readonly number[]): void {
  const at = (i: number, j: number): V => {
    const a = (i / 8) * Math.PI
    const b = (j / 14) * 2 * Math.PI
    return [Math.sin(a) * Math.cos(b), Math.cos(a), Math.sin(a) * Math.sin(b)]
  }
  for (let i = 0; i < 8; i++)
    for (let j = 0; j < 14; j++)
      for (const [p, q] of [[i, j], [i + 1, j], [i + 1, j + 1], [i, j], [i + 1, j + 1], [i, j + 1]]) {
        const n = at(p!, q!)
        put([o[0] + n[0] * r, o[1] + n[1] * r, o[2] + n[2] * r], n, c, 0)
      }
}

function surface(): void {
  const f = values.shape === 0 ? blobs() : values.shape === 1 ? box : ground
  const s = polygonize(f, values.n, 1, values.interpolate === 1)
  const point = (i: number): V => [s.points[i * 3]!, s.points[i * 3 + 1]!, s.points[i * 3 + 2]!]
  const base = values.shape === 0 ? [0.75, 0.2, 0.09] : [0.12, 0.32, 0.7]
  const e = 0.004
  const gradient = (p: V): V => unit([f(p[0] + e, p[1], p[2]) - f(p[0] - e, p[1], p[2]), f(p[0], p[1] + e, p[2]) - f(p[0], p[1] - e, p[2]), f(p[0], p[1], p[2] + e) - f(p[0], p[1], p[2] - e)])
  for (let t = 0; t < s.triangles; t++) {
    const p = [point(t * 3), point(t * 3 + 1), point(t * 3 + 2)]
    const face = unit(cross(sub(p[1]!, p[0]!), sub(p[2]!, p[0]!)))
    for (const q of p) {
      const n = values.smooth === 1 ? gradient(q) : face
      let c = base
      if (values.shape === 2) c = Math.abs(q[0]) > 0.965 || Math.abs(q[2]) > 0.965 || q[1] < -0.89 ? [0.2, 0.14, 0.1] : n[1] > 0.55 ? [0.22, 0.48, 0.12] : [0.42, 0.33, 0.25]
      put(q, n, c, values.wire)
    }
  }
  stats = `한 줄에 ${values.n}칸 · 표면이 지나는 칸 ${s.cells.toLocaleString()}개 · 삼각형 ${s.triangles.toLocaleString()}개`
}

function oneCell(): void {
  // 볼만한 경우들을 돌아가며 보여 준다. 직접 고르면 그 경우에 머문다.
  const tour = [128, 192, 144, 224, 240, 129, 232, 150, 216, 164, 104, 90, 127, 151]
  const bits = values.case > 0 ? values.case : tour[Math.floor(clock / 2.2) % tour.length]!
  const s = 0.62
  const place = (c: V): V => [(c[0] * 2 - 1) * s, (c[1] * 2 - 1) * s, (c[2] * 2 - 1) * s]
  for (const [a, b] of EDGES) rod(place(corner(a)), place(corner(b)), 0.009, [0.35, 0.4, 0.5])
  for (let i = 0; i < 8; i++) globe(place(corner(i)), 0.06, (bits >> i) & 1 ? [1, 0.5, 0.12] : [0.13, 0.17, 0.26])
  const list = TABLE[bits]!
  for (let i = 0; i < list.length; i += 3) {
    const p = [0, 1, 2].map((k) => {
      const [a, b] = EDGES[list[i + k]!]!
      const u = corner(a)
      const v = corner(b)
      return place([(u[0] + v[0]) / 2, (u[1] + v[1]) / 2, (u[2] + v[2]) / 2])
    })
    const n = unit(cross(sub(p[1]!, p[0]!), sub(p[2]!, p[0]!)))
    for (const q of p) put(q, n, [0.1, 0.35, 0.85], 1)
  }
  stats = `경우 ${bits} · 안쪽 모서리 ${[0, 1, 2, 3, 4, 5, 6, 7].filter((i) => (bits >> i) & 1).length}개 · 삼각형 ${list.length / 3}개`
}

function drawSolid(s: Solid): void {
  if (values.play === 1 || dirty) {
    if (dirty || values.view === 2 || values.shape === 0) {
      used = 0
      if (values.view === 2) oneCell()
      else surface()
      if (!buffer || buffer.size < used * 4) {
        buffer?.destroy()
        buffer = deviceRef!.createBuffer({ size: data.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST })
      }
      deviceRef!.queue.writeBuffer(buffer, 0, data, 0, used)
    }
    dirty = false
  }
  const m = Math.min(s.w, s.h)
  turn -= (s.pointer.dx / m) * 3
  tilt = Math.max(-1.2, Math.min(0.85, tilt + (s.pointer.dy / m) * 2))
  const a = 0.6 + turn + (values.play === 1 ? clock * (values.view === 2 ? 0.15 : 0.22) : 0)
  const b = 0.45 + tilt
  const far = values.view === 2 ? 3.9 : 3.6
  const eye = [Math.sin(a) * Math.cos(b) * far, Math.sin(b) * far, Math.cos(a) * Math.cos(b) * far]
  const tan = 0.36 * Math.max(1, s.h / s.w)
  const target = values.shape === 2 && values.view === 3 ? [0, -0.2, 0] : [0, 0, 0]
  s.info(0, values.view === 2 ? '칸 하나 · 주황은 안쪽 모서리' : values.interpolate === 1 ? '비례로 옮긴 꼭짓점' : '변의 한가운데에 둔 꼭짓점')
  s.info(1, stats, [0.6, 0.63, 0.72])
  s.draw(new Float32Array([...cameraMatrix(eye, target, tan, s.w / s.h, 0.1, 20), ...eye, 0]), [{ buffer: buffer!, vertices: used / FLOATS }], [0.05, 0.06, 0.09])
}

// ---- 평면 그리기 (마칭 스퀘어)
type Seg = [number, number, number, number]
/** 네 모서리 값에서 칸 안의 선을 구한다. 자리는 칸 안의 0..1. together 면 대각선의 안쪽끼리 잇는다. */
function squares(v: readonly number[], proportional: boolean, together = false): Seg[] {
  const corners = [[0, 0], [1, 0], [1, 1], [0, 1]]
  const cut = (k: number) => {
    const a = corners[k]!
    const b = corners[(k + 1) % 4]!
    const p = v[k]!
    const q = v[(k + 1) % 4]!
    const t = proportional ? p / (p - q) : 0.5
    return [a[0]! + (b[0]! - a[0]!) * t, a[1]! + (b[1]! - a[1]!) * t]
  }
  const crossed = [0, 1, 2, 3].filter((k) => v[k]! < 0 !== v[(k + 1) % 4]! < 0)
  if (crossed.length === 2) return [[...cut(crossed[0]!), ...cut(crossed[1]!)] as Seg]
  if (crossed.length === 4) {
    const first = v[0]! < 0 !== together // 모서리 0 과 2 를 따로 감싼다
    return first ? [[...cut(3), ...cut(0)] as Seg, [...cut(1), ...cut(2)] as Seg] : [[...cut(0), ...cut(1)] as Seg, [...cut(2), ...cut(3)] as Seg]
  }
  return []
}

function drawFlat(d: Draw): void {
  const f3 = blobs()
  const f = (x: number, y: number) => f3(x, y, 0.05)
  const size = Math.min(d.w * 0.94, d.h * 0.86)
  const x0 = (d.w - size) / 2
  const y0 = d.h * 0.54 - size / 2
  const X = (x: number) => x0 + ((x + 1) / 2) * size
  const Y = (y: number) => y0 + ((y + 1) / 2) * size
  const n = values.n
  const at = (i: number) => -1 + (2 * i) / n
  const px = d.dpr
  for (let i = 0; i <= n; i++) {
    d.line(X(at(i)), Y(-1), X(at(i)), Y(1), COLORS.grid, 1)
    d.line(X(-1), Y(at(i)), X(1), Y(at(i)), COLORS.grid, 1)
  }
  const outline = (m: number, color: Color, width: number, proportional: boolean, fill: boolean) => {
    const g = (i: number) => -1 + (2 * i) / m
    for (let j = 0; j < m; j++)
      for (let i = 0; i < m; i++) {
        const v = [f(g(i), g(j)), f(g(i + 1), g(j)), f(g(i + 1), g(j + 1)), f(g(i), g(j + 1))]
        const list = squares(v, proportional)
        const s = 2 / m
        if (fill && list.length) d.fill([X(g(i)), Y(g(j)), X(g(i + 1)), Y(g(j)), X(g(i + 1)), Y(g(j + 1)), X(g(i)), Y(g(j + 1))], [0.3, 0.5, 1, 0.16])
        for (const [a, b, c, e] of list) d.line(X(g(i) + a * s), Y(g(j) + b * s), X(g(i) + c * s), Y(g(j) + e * s), color, width)
      }
  }
  if (values.stage >= 1) outline(110, [0.5, 0.55, 0.65, 0.55], 1.5, true, false)
  if (values.stage >= 2) outline(n, COLORS.blue, 3.5, values.stage === 3, true)
  const r = Math.min(7 * px, (size / n) * 0.3) / px
  for (let j = 0; j <= n; j++)
    for (let i = 0; i <= n; i++) {
      const v = f(at(i), at(j))
      const near = Math.max(0, Math.min(1, 0.62 - 0.45 * v))
      const color: Color = values.stage === 0 ? [near, near, near] : v < 0 ? [1, 0.6, 0.25] : [0.22, 0.27, 0.38]
      d.circle(X(at(i)), Y(at(j)), r, color)
    }
  const line = (k: number, text: string, color: Color) => d.label(14 * px, (d.compact ? 42 : 48) * px + k * (d.compact ? 17 : 22) * px, text, color, 'l')
  line(0, ['격자점에서 잰 값 (밝을수록 크다)', '주황은 안쪽, 남색은 바깥쪽', '변의 한가운데로 잇기', '값에 비례하는 자리로 잇기'][values.stage]!, COLORS.text)
  if (values.stage >= 1) line(1, '회색 선은 진짜 테두리', COLORS.dim)
}

function drawTwo(d: Draw): void {
  const wide = d.w > d.h * 1.1
  const size = wide ? Math.min(d.w * 0.34, d.h * 0.55) : Math.min(d.w * 0.6, d.h * 0.3)
  const v = [-1, 0.8, -0.7, 0.9]
  for (const k of [0, 1]) {
    const cx = wide ? d.w * (k ? 0.73 : 0.27) : d.w / 2
    const cy = wide ? d.h * 0.52 : d.h * (k ? 0.76 : 0.34)
    const x = (t: number) => cx + (t - 0.5) * size
    const y = (t: number) => cy + (t - 0.5) * size
    const segments = squares(v, true, k === 1)
    // 안쪽을 칠한다. 따로이면 모서리의 삼각형 둘, 함께이면 가운데로 이어진 육각형.
    const inside: Color = [1, 0.6, 0.25, 0.3]
    const all = squares(v, true).flat()
    if (k === 0) {
      d.fill([x(0), y(0), x(all[2]!), y(all[3]!), x(all[0]!), y(all[1]!)], inside)
      d.fill([x(1), y(1), x(all[6]!), y(all[7]!), x(all[4]!), y(all[5]!)], inside)
    } else d.fill([x(0), y(0), x(all[2]!), y(all[3]!), x(all[4]!), y(all[5]!), x(1), y(1), x(all[6]!), y(all[7]!), x(all[0]!), y(all[1]!)], inside)
    d.polyline([x(0), y(0), x(1), y(0), x(1), y(1), x(0), y(1)], COLORS.axis, 2, true)
    for (const [a, b, c, e] of segments) d.line(x(a), y(b), x(c), y(e), COLORS.blue, 4)
    ;[[0, 0], [1, 0], [1, 1], [0, 1]].forEach(([a, b], i) => d.circle(x(a!), y(b!), 9, v[i]! < 0 ? [1, 0.6, 0.25] : [0.22, 0.27, 0.38]))
    d.label(cx, cy + size / 2 + 24 * d.dpr, k ? '안쪽을 이어 주기' : '안쪽을 따로 두기', COLORS.text, 'c')
  }
  d.label(14 * d.dpr, (d.compact ? 42 : 48) * d.dpr, '모서리의 값은 똑같다', COLORS.text, 'l')
}

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  canvasRef = canvas
  deviceRef = device
  gpuRef = gpu
  dirty = true
}

let last = 0
export function frame(time: number): void {
  if (!canvasRef || !deviceRef || !gpuRef) return
  if (values.play === 1) clock += Math.min(time - last, 0.1)
  last = time
  // 평면과 입체는 그리는 도구가 다르다. 보기가 바뀔 때 갈아 끼운다.
  if (values.view < 2) {
    solid?.dispose()
    solid = null
    flat ??= createDraw(canvasRef, deviceRef, gpuRef)
    flat.begin()
    if (values.view === 0) drawFlat(flat)
    else drawTwo(flat)
    flat.end()
  } else {
    flat?.dispose()
    flat = null
    solid ??= createSolid(canvasRef, deviceRef, gpuRef, SHADER, 20, {
      arrayStride: FLOATS * 4,
      attributes: [
        { shaderLocation: 0, offset: 0, format: 'float32x3' },
        { shaderLocation: 1, offset: 12, format: 'float32x3' },
        { shaderLocation: 2, offset: 24, format: 'float32x3' },
        { shaderLocation: 3, offset: 36, format: 'float32' },
      ],
    })
    drawSolid(solid)
  }
}

export function dispose(): void {
  flat?.dispose()
  solid?.dispose()
  buffer?.destroy()
  flat = null
  solid = null
  buffer = null
  canvasRef = null
}
