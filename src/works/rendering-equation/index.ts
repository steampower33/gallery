// 렌더링 방정식과 BRDF. 표면의 한 점을 옆에서 본 그림: 반구에서 들어오는 빛, 코사인, BRDF 의 모양, 표본으로 어림한 적분.
//   math.ts  들어오는 빛, BRDF, 적분과 몬테카를로 추정 (글 끝에 실린다)
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import mathCode from './math.ts?raw'
import notesHtml from './notes.md'
import { brdf, incoming, inPlane, reference, sampleDirections, seeded, type Material, type Sample, type Scene } from './math'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{code}}', () => escapeHtml(mathCode.trim()))

const values = {
  stage: 2, // 0 들어오는 빛, 1 코사인을 곱한 것, 2 BRDF 와 나가는 빛, 3 표본으로 어림
  view: 40, // 눈의 방향 (법선에서 기운 각도)
  lamp: -35, // 광원의 방향
  size: 20, // 광원의 각 반지름 (도)
  kind: 0, // 0 확산, 1 반사광, 2 둘 다
  gloss: 24, // 반사광의 지수
  samples: 32, // 표본의 수
  method: 0, // 0 고르게, 1 코사인에 비례하게
  redraw: 1, // 표본을 계속 다시 뽑는가
}

export const params: readonly ParamDef[] = [
  { key: 'stage', label: '그림 (0 들어오는 빛 · 1 코사인 · 2 BRDF · 3 표본)', min: 0, max: 3, step: 1, value: values.stage },
  { key: 'view', label: '눈의 방향 (도)', min: -85, max: 85, step: 1, value: values.view },
  { key: 'lamp', label: '광원의 방향 (도)', min: -85, max: 85, step: 1, value: values.lamp },
  { key: 'size', label: '광원의 크기 (도)', min: 1, max: 40, step: 1, value: values.size },
  { key: 'kind', label: '표면 (0 확산 · 1 반사광 · 2 둘 다)', min: 0, max: 2, step: 1, value: values.kind },
  { key: 'gloss', label: '반사광의 지수', min: 1, max: 200, step: 1, value: values.gloss },
  { key: 'samples', label: '표본의 수', min: 1, max: 4096, step: 1, value: values.samples },
  { key: 'method', label: '뽑는 법 (0 고르게 · 1 코사인에 비례)', min: 0, max: 1, step: 1, value: values.method },
  { key: 'redraw', label: '표본 다시 뽑기', min: 0, max: 1, step: 1, value: values.redraw },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  incoming: { stage: 0 }, // 사방에서 들어오는 빛
  cosine: { stage: 1 }, // 비스듬한 빛은 약하다
  diffuse: { stage: 2, kind: 0 }, // 확산 BRDF
  glossy: { stage: 2, kind: 1, view: 35 }, // 반사광 BRDF
  equation: { stage: 2, kind: 2 }, // 방정식 전체
  point: { stage: 2, kind: 2, size: 1 }, // 점 광원
  sample: { stage: 3, kind: 0, samples: 16 }, // 표본으로 어림
  converge: { stage: 3, kind: 0, samples: 2048 }, // 표본을 늘리면
  importance: { stage: 3, kind: 0, samples: 32, method: 1 }, // 잘 뽑기
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

let draw: Draw | null = null
let samples: Sample[] = []
let sampleKey = ''
let seed = 1
let lastDraw = 0

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  draw = createDraw(canvas, device, gpu)
  sampleKey = ''
}

const rad = (deg: number) => (deg * Math.PI) / 180
const f3 = (v: number) => v.toFixed(3)
const MATERIALS: Material[] = [
  { diffuse: 0.7, specular: 0, gloss: 1 },
  { diffuse: 0, specular: 0.6, gloss: 1 },
  { diffuse: 0.5, specular: 0.3, gloss: 1 },
]
const KIND = ['확산 표면', '반사광 표면', '확산 + 반사광']
/** 값이 커도 화면 밖으로 나가지 않게 눌러 준다. */
const squash = (v: number) => 1 - Math.exp(-v * 1.6)

export function frame(time: number): void {
  const d = draw
  if (!d) return
  const scene: Scene = { lamp: inPlane(rad(values.lamp)), lampSize: rad(values.size), lampPower: 2, sky: 0.12 }
  const material: Material = { ...MATERIALS[values.kind]!, gloss: values.gloss }

  const top = (d.compact ? 44 : 58) * d.dpr
  const row = (d.compact ? 14 : 22) * d.dpr
  const info = (n: number, s: string, color: Color = COLORS.text) => d.label(14 * d.dpr, top + n * row, s, color, 'l')
  // 표면의 점 P 와 반구의 반지름.
  const px = d.w / 2
  const py = d.h - (d.compact ? 34 : 60) * d.dpr
  const R = Math.min(d.w * 0.44, py - top - row * 3.2)
  const at = (angle: number, r: number): [number, number] => [px + Math.sin(angle) * r, py - Math.cos(angle) * r]

  // 끌면 눈의 방향을 옮긴다.
  if (d.pointer.down && d.pointer.y < py) {
    const a = Math.atan2(d.pointer.x - px, py - d.pointer.y)
    values.view = Math.max(-85, Math.min(85, Math.round((a * 180) / Math.PI)))
  }
  const wo = inPlane(rad(values.view))

  d.begin()
  // 표면
  d.fill([px - R * 1.15, py, px + R * 1.15, py, px + R * 1.15, py + 10 * d.dpr, px - R * 1.15, py + 10 * d.dpr], [0.22, 0.24, 0.3, 1])
  d.line(px - R * 1.15, py, px + R * 1.15, py, COLORS.axis, 2)
  d.line(px, py, px, py - R * 0.32, COLORS.dim, 1)
  d.label(px + 12 * d.dpr, py - R * 0.32, '법선', COLORS.dim, 'l')

  // 반구의 테두리: 방향마다 들어오는 빛의 세기를 색으로.
  const N = 120
  for (let i = 0; i < N; i++) {
    const a0 = -Math.PI / 2 + (i / N) * Math.PI
    const a1 = -Math.PI / 2 + ((i + 1) / N) * Math.PI
    const li = incoming(scene, inPlane((a0 + a1) / 2))
    const t = squash(li * 0.6)
    const [x0, y0] = at(a0, R)
    const [x1, y1] = at(a1, R)
    d.line(x0, y0, x1, y1, li > scene.sky ? COLORS.yellow : [0.25 + 0.3 * t, 0.4 + 0.3 * t, 0.7 + 0.2 * t, 1], li > scene.sky ? 6 : 3)
  }
  const [lx, ly] = at(rad(values.lamp), R + 18 * d.dpr)
  d.label(lx, ly, '광원', COLORS.yellow)

  if (values.stage <= 1) {
    // 들어오는 빛을 화살표로. 길이가 세기다. stage 1 에서는 코사인을 곱한다.
    const K = 25
    for (let i = 0; i < K; i++) {
      const a = -Math.PI / 2 + ((i + 0.5) / K) * Math.PI
      const w = inPlane(a)
      const li = incoming(scene, w)
      const v = values.stage === 1 ? li * Math.max(w[1], 0) : li
      const len = R * 0.8 * squash(v * 0.5)
      const [x0, y0] = at(a, R * 0.92)
      const [x1, y1] = at(a, R * 0.92 - len)
      d.arrow(x0, y0, x1, y1, li > scene.sky ? COLORS.yellow : COLORS.blue, li > scene.sky ? 2.5 : 1.5)
    }
    info(0, values.stage === 0 ? '들어오는 빛: 반구의 모든 방향에서 온다' : '코사인을 곱했다: 비스듬히 오는 빛은 덜 쌓인다')
    info(1, '화살표의 길이가 그 방향에서 오는 빛의 세기', COLORS.dim)
  } else {
    // BRDF 의 모양: 광원에서 온 빛이 나가는 방향마다 얼마나 가는가.
    const wi = scene.lamp
    const M = 90
    let peak = 1e-6
    const fs: number[] = []
    for (let i = 0; i <= M; i++) {
      const f = brdf(material, wi, inPlane(-Math.PI / 2 + (i / M) * Math.PI))
      fs.push(f)
      peak = Math.max(peak, f)
    }
    const lobe: number[] = [px, py]
    for (let i = 0; i <= M; i++) lobe.push(...at(-Math.PI / 2 + (i / M) * Math.PI, (fs[i]! / peak) * R * 0.62))
    for (let i = 1; i + 1 < lobe.length / 2; i++) d.tri(px, py, lobe[i * 2]!, lobe[i * 2 + 1]!, lobe[i * 2 + 2]!, lobe[i * 2 + 3]!, [0.75, 0.55, 1, 0.22])
    d.polyline(lobe.slice(2), COLORS.purple, 2)
    // 광원에서 오는 빛
    const [sx, sy] = at(rad(values.lamp), R * 0.92)
    const [ex, ey] = at(rad(values.lamp), 14 * d.dpr)
    d.arrow(sx, sy, ex, ey, COLORS.yellow, 2.5)
    if (values.stage === 2) {
      const f = brdf(material, wi, wo)
      const [fx, fy] = at(rad(values.view), (f / peak) * R * 0.62)
      d.circle(fx, fy, 5, COLORS.purple)
    }
  }

  if (values.stage === 3) {
    // 표본: 무작위로 뽑은 방향들. 광원에 닿은 것은 노랗게.
    const key = [values.samples, values.method, values.lamp, values.size, values.kind, values.gloss, values.view].join()
    if (key !== sampleKey || (values.redraw === 1 && time - lastDraw > 0.7)) {
      if (key === sampleKey) seed++
      sampleKey = key
      lastDraw = time
      samples = sampleDirections(scene, material, wo, values.samples, values.method === 1, seeded(seed * 7919))
    }
    const shown = Math.min(samples.length, 256)
    for (let i = 0; i < shown; i++) {
      const s = samples[i]!
      const hit = incoming(scene, s.w) > scene.sky
      // 3차원 방향을 그림의 평면에 내려 그린다.
      d.line(px, py, px + s.w[0] * R * 0.9, py - s.w[1] * R * 0.9, hit ? [1, 0.82, 0.4, 0.9] : [0.4, 0.65, 1, shown > 64 ? 0.18 : 0.4], hit ? 2 : 1)
    }
  }

  // 눈 쪽으로 나가는 빛
  const exact = reference(scene, material, wo)
  if (values.stage >= 2) {
    const [vx, vy] = at(rad(values.view), R * 1.0)
    const [v0x, v0y] = at(rad(values.view), 14 * d.dpr)
    d.arrow(v0x, v0y, vx, vy, COLORS.green, 2.5)
    const [ox, oy] = at(rad(values.view), R + 20 * d.dpr)
    d.label(ox, oy, '눈', COLORS.green)
    info(0, `${KIND[values.kind]}${values.kind > 0 ? ` · 지수 ${values.gloss}` : ''}`)
    info(1, `눈으로 나가는 빛 ${f3(exact)}`, COLORS.green)
    if (values.stage === 3) {
      const mean = samples.reduce((sum, s) => sum + s.value, 0) / Math.max(1, samples.length)
      const off = Math.abs(mean - exact) / Math.max(exact, 1e-6)
      info(2, `표본 ${samples.length}개로 어림한 값 ${f3(mean)} (${Math.round(off * 100)}% 어긋남)`, off < 0.1 ? COLORS.green : COLORS.red)
    } else {
      info(2, '보라색: 광원의 빛이 방향마다 나가는 정도 (BRDF)', COLORS.purple)
    }
  }
  d.circle(px, py, 5, COLORS.text)
  d.end()
}

export function dispose(): void {
  draw?.dispose()
  draw = null
}
