// 테셀레이션과 변위 매핑. 큰 조각을 필요한 만큼 잘게 나누고, 높이만큼 진짜로 밀어 올린다.
//   patch.wgsl  조각 나누기, 밀어 올리기, 법선 (글 끝에 실린다)
//   index.ts    조각마다 얼마나 나눌지 정하기
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { cameraMatrix, createSolid, type Solid, type SolidDraw } from '../_shared/solid'
import shaderCode from './patch.wgsl?raw'
import notesHtml from './notes.md'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{shader}}', () => escapeHtml(shaderCode.trim()))

const values = {
  scene: 0, // 0 공, 1 땅
  factor: 5, // 2 의 몇 제곱으로 나누는가
  amount: 1,
  shade: 1,
  wire: 0,
  adapt: 0, // 1 이면 거리에 맞춰
  detail: 24,
  stitch: 1,
  tint: 0,
  move: 1,
}

export const params: readonly ParamDef[] = [
  { key: 'scene', label: '장면 (0 공 · 1 땅)', min: 0, max: 1, step: 1, value: values.scene },
  { key: 'factor', label: '나누는 수 (2의 몇 제곱)', min: 0, max: 5, step: 1, value: values.factor },
  { key: 'amount', label: '밀어 올리는 양', min: 0, max: 1.5, step: 0.05, value: values.amount },
  { key: 'shade', label: '법선 (0 바탕 · 1 높이에서 · 2 삼각형)', min: 0, max: 2, step: 1, value: values.shade },
  { key: 'wire', label: '삼각형 테두리', min: 0, max: 1, step: 1, value: values.wire },
  { key: 'adapt', label: '거리에 맞춰 나누기 (땅)', min: 0, max: 1, step: 1, value: values.adapt },
  { key: 'detail', label: '촘촘함 (땅)', min: 4, max: 80, step: 1, value: values.detail },
  { key: 'stitch', label: '이웃과 변 맞추기', min: 0, max: 1, step: 1, value: values.stitch },
  { key: 'tint', label: '나눈 수를 색으로', min: 0, max: 1, step: 1, value: values.tint },
  { key: 'move', label: '움직이기', min: 0, max: 1, step: 1, value: values.move },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  fake: { amount: 0 }, // 음영만 울퉁불퉁
  real: {}, // 진짜로 밀어 올린다
  coarse: { factor: 1, wire: 1 }, // 꼭짓점이 모자라면
  split: { factor: 3, wire: 1 }, // 나눈다
  normal: { shade: 0 }, // 법선을 잊으면
  ground: { scene: 1, factor: 4 }, // 땅
  waste: { scene: 1, factor: 4, wire: 1 }, // 고르게 나누면 낭비다
  adapt: { scene: 1, adapt: 1, wire: 1 }, // 가까운 곳만 잘게
  crack: { scene: 1, adapt: 1, stitch: 0, detail: 10 }, // 틈
  stitch: { scene: 1, adapt: 1, detail: 10, wire: 1, tint: 1 }, // 변을 맞춘다
  free: { scene: 1, adapt: 1 },
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

const FLOATS = 8 // 자리 3, 나누는 수 1, 이웃 4
const MAX = 2048
const SIDE = 30 // 땅: 카메라 둘레의 한 줄 조각 수
const BALL = 3 // 공: 면마다 한 줄의 조각 수
const TAN = 0.42

let solid: Solid | null = null
let deviceRef: GPUDevice | null = null
let buffer: GPUBuffer | null = null
const data = new Float32Array(MAX * FLOATS)
let clock = 0
let last = 0
let turn = 0
let tilt = 0

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  deviceRef = device
  solid = createSolid(canvas, device, gpu, shaderCode, 28, {
    arrayStride: FLOATS * 4,
    stepMode: 'instance',
    attributes: [
      { shaderLocation: 0, offset: 0, format: 'float32x3' },
      { shaderLocation: 1, offset: 12, format: 'float32' },
      { shaderLocation: 2, offset: 16, format: 'float32x4' },
    ],
  })
  buffer = device.createBuffer({ size: data.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST })
}

/** 거리에 반비례하게 나눈다. 2 의 거듭제곱으로만 나누면 성긴 격자의 꼭짓점이 촘촘한 격자에도 늘 있다. */
function levelAt(x: number, z: number, eye: number[]): number {
  if (values.adapt === 0) return values.factor
  const d = Math.hypot(x + 0.5 - eye[0]!, eye[1]!, z + 0.5 - eye[2]!)
  return Math.max(0, Math.min(5, Math.round(Math.log2(values.detail / d))))
}

export function frame(time: number): void {
  if (!solid || !buffer || !deviceRef) return
  const s = solid
  if (values.move === 1) clock += Math.min(time - last, 0.1)
  last = time
  const m = Math.min(s.w, s.h)
  turn -= (s.pointer.dx / m) * 2
  tilt = Math.max(-0.5, Math.min(0.9, tilt + (s.pointer.dy / m) * 1.5))

  const land = values.scene === 1
  const tan = TAN * Math.max(1, (s.h / s.w) * (land ? 0.8 : 1.05))
  let eye: number[]
  let target: number[]
  const buckets: number[][] = [[], [], [], [], [], []]
  if (land) {
    eye = [clock * 0.35, 2.6, clock * 0.2]
    const a = 0.9 + turn
    const look = [Math.sin(a) * Math.cos(0.38 + tilt), -Math.sin(0.38 + tilt), Math.cos(a) * Math.cos(0.38 + tilt)]
    target = eye.map((v, i) => v + look[i]!)
    const cx = Math.floor(eye[0]!)
    const cz = Math.floor(eye[2]!)
    // 옆을 보아도 빠지지 않게 여유를 두고, 카메라 뒤쪽 조각만 뺀다.
    const wide = Math.atan(tan * Math.max(1, s.w / s.h)) + 0.2
    for (let j = -SIDE / 2; j < SIDE / 2; j++)
      for (let i = -SIDE / 2; i < SIDE / 2; i++) {
        const dx = cx + i + 0.5 - eye[0]!
        const dz = cz + j + 0.5 - eye[2]!
        const d = Math.hypot(dx, dz)
        if (d > SIDE / 2) continue
        if (d > 4 && tilt < 0.5 && (dx * Math.sin(a) + dz * Math.cos(a)) / d < Math.cos(Math.min(1.5, wide))) continue
        const [x, z] = [cx + i, cz + j]
        buckets[levelAt(x, z, eye)]!.push(x, z, 0, levelAt(x - 1, z, eye), levelAt(x + 1, z, eye), levelAt(x, z - 1, eye), levelAt(x, z + 1, eye))
      }
  } else {
    const a = 0.5 + turn + clock * 0.2
    const b = 0.35 + tilt
    eye = [Math.sin(a) * Math.cos(b) * 3.5, Math.sin(b) * 3.5, Math.cos(a) * Math.cos(b) * 3.5]
    target = [0, 0, 0]
    const f = values.factor
    for (let face = 0; face < 6; face++) for (let y = 0; y < BALL; y++) for (let x = 0; x < BALL; x++) buckets[f]!.push(x, y, face, f, f, f, f)
  }

  const list: SolidDraw[] = []
  let count = 0
  let triangles = 0
  buckets.forEach((bucket, level) => {
    const f = 2 ** level
    const first = count
    for (let i = 0; i < bucket.length && count < MAX; i += 7) {
      data.set([bucket[i]!, bucket[i + 1]!, bucket[i + 2]!, f, 2 ** bucket[i + 3]!, 2 ** bucket[i + 4]!, 2 ** bucket[i + 5]!, 2 ** bucket[i + 6]!], count * FLOATS)
      count++
    }
    list.push({ buffer: buffer!, vertices: count > first ? f * f * 6 : 0, instances: count - first, firstInstance: first })
    triangles += (count - first) * f * f * 2
  })
  deviceRef.queue.writeBuffer(buffer, 0, data, 0, count * FLOATS)

  const crack = land && values.stitch === 0
  s.info(0, `조각 ${count.toLocaleString()}개 · 삼각형 ${triangles.toLocaleString()}개`)
  s.info(1, crack ? '틈으로 주황색 배경이 비친다' : land && values.adapt === 1 ? '가까운 조각일수록 잘게' : `조각마다 ${2 ** values.factor} × ${2 ** values.factor}칸`, [0.6, 0.63, 0.72])
  // 안개의 색과 배경의 색을 맞춘다. 틈을 볼 때는 안개를 끄고 배경을 눈에 띄게.
  const sky: [number, number, number] = !land ? [0.05, 0.06, 0.09] : crack ? [1, 0.45, 0.05] : [0.596, 0.696, 0.822]
  s.draw(
    new Float32Array([...cameraMatrix(eye, target, tan, s.w / s.h, 0.05, 40), ...eye, values.scene, values.amount, values.shade, values.wire, values.tint, BALL, values.stitch, land && !crack ? 1 : 0, 0]),
    list,
    sky,
  )
}

export function dispose(): void {
  solid?.dispose()
  buffer?.destroy()
  solid = null
  buffer = null
}
