// 큐브맵과 환경 매핑. 풍경을 큐브맵 여섯 면에 그려 올리고, 그것으로 하늘과 반사와 굴절을 그린다.
//   env.wgsl  큐브맵을 방향으로 읽는 셰이더 (글 끝에 실린다)
//   math.ts   큐브맵의 면과 방향을 오가는 식 (글 끝에 실린다)
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { createFullscreen, type Fullscreen } from '../_shared/fullscreen'
import mathCode from './math.ts?raw'
import shaderCode from './env.wgsl?raw'
import notesHtml from './notes.md'
import { FACES, halve, renderFace, type Vec3 } from './math'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{code}}', () => escapeHtml(mathCode.trim())).replace('{{shader}}', () => escapeHtml(shaderCode.trim()))

const values = {
  mode: 1, // 0 하늘만, 1 반사, 2 굴절, 3 프레넬
  shape: 0, // 0 공, 1 상자
  eta: 1.33, // 굴절률
  rough: 0, // 거칠기
  faces: 0, // 면마다 색을 칠한 큐브맵
  view: 0, // 0 장면, 1 펼친 그림
  spin: 1, // 카메라가 저절로 도는가
}

export const params: readonly ParamDef[] = [
  { key: 'mode', label: '물체 (0 없음 · 1 반사 · 2 굴절 · 3 반사 + 굴절)', min: 0, max: 3, step: 1, value: values.mode },
  { key: 'shape', label: '모양 (0 공 · 1 상자)', min: 0, max: 1, step: 1, value: values.shape },
  { key: 'eta', label: '굴절률', min: 1, max: 2.4, step: 0.01, value: values.eta },
  { key: 'rough', label: '거칠기', min: 0, max: 1, step: 0.05, value: values.rough },
  { key: 'faces', label: '면에 색 칠하기', min: 0, max: 1, step: 1, value: values.faces },
  { key: 'view', label: '보기 (0 장면 · 1 펼친 그림)', min: 0, max: 1, step: 1, value: values.view },
  { key: 'spin', label: '저절로 돌기', min: 0, max: 1, step: 1, value: values.spin },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  sky: { mode: 0 }, // 하늘 상자
  cube: { view: 1 }, // 여섯 장의 그림
  lookup: { mode: 0, faces: 1 }, // 방향으로 읽는다
  reflect: { mode: 1 }, // 반사
  box: { mode: 1, shape: 1 }, // 평평한 면
  refract: { mode: 2 }, // 굴절
  fresnel: { mode: 3 }, // 둘을 섞는다
  rough: { mode: 1, rough: 0.5 }, // 흐린 반사
  limits: { mode: 3, shape: 1 }, // 한계
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

const SIZE = 256
const SUN: Vec3 = [0.45, 0.6, -0.66]
const mix = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]

/** 풍경: 방향 하나에 색 하나. 하늘, 해, 바닥의 체크무늬, 지평선의 색 기둥 셋. */
function landscape(d: Vec3): Vec3 {
  const len = Math.hypot(d[0], d[1], d[2])
  const x = d[0] / len
  const y = d[1] / len
  const z = d[2] / len
  const azimuth = Math.atan2(x, z)
  // 지평선에 선 기둥들: 방향을 알아보기 쉽게 색을 다르게.
  const pillars: [number, number, Vec3][] = [[0, 0.42, [0.95, 0.3, 0.25]], [2.1, 0.3, [0.25, 0.45, 0.95]], [-2.1, 0.36, [0.98, 0.8, 0.25]]]
  for (const [at, top, color] of pillars) {
    let diff = Math.abs(azimuth - at)
    if (diff > Math.PI) diff = Math.PI * 2 - diff
    if (diff < 0.13 && y > -0.02 && y < top) return mix(color, [0.1, 0.1, 0.12], diff > 0.1 ? 0.5 : 0)
  }
  if (y < 0) {
    // 바닥: y = -1 인 평면에 체크무늬.
    const px = x / -y
    const pz = z / -y
    const check = (Math.floor(px * 1.5) + Math.floor(pz * 1.5)) % 2 === 0
    const ground: Vec3 = check ? [0.32, 0.4, 0.3] : [0.2, 0.27, 0.22]
    return mix(ground, [0.62, 0.68, 0.72], Math.exp(y * 9)) // 지평선 가까이는 뿌옇게
  }
  const sky = mix([0.72, 0.82, 0.93], [0.16, 0.36, 0.72], Math.pow(y, 0.55))
  const sun = x * SUN[0] + y * SUN[1] + z * SUN[2]
  if (sun > 0.995) return [1, 0.97, 0.85]
  return mix(sky, [1, 0.95, 0.8], Math.pow(Math.max(sun, 0), 40) * 0.6)
}

const FACE_TINT: Vec3[] = [[0.95, 0.35, 0.3], [0.5, 0.18, 0.16], [0.4, 0.85, 0.45], [0.18, 0.42, 0.22], [0.35, 0.55, 1], [0.16, 0.25, 0.5]]

let fs: Fullscreen | null = null
let group: GPUBindGroup | null = null
const uniforms = new Float32Array(12)
let yaw = 0.6
let pitch = 0.18
let last = 0

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  fs = createFullscreen(canvas, device, gpu, shaderCode, uniforms.length)
  const levels = Math.log2(SIZE) + 1
  // 큐브맵 하나: 여섯 층짜리 2D 텍스처로 만들고, "cube" 로 보는 뷰를 붙인다.
  const upload = (face: (n: number) => Uint8Array): GPUTextureView => {
    const texture = device.createTexture({
      size: [SIZE, SIZE, 6],
      format: 'rgba8unorm',
      mipLevelCount: levels,
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    })
    for (let n = 0; n < 6; n++) {
      let data = face(n)
      let size = SIZE
      for (let level = 0; level < levels; level++) {
        device.queue.writeTexture({ texture, mipLevel: level, origin: [0, 0, n] }, data, { bytesPerRow: size * 4 }, [size, size])
        if (size > 1) {
          data = halve(data, size)
          size >>= 1
        }
      }
    }
    return texture.createView({ dimension: 'cube' })
  }
  group = fs.bindGroup([
    { binding: 1, resource: upload((n) => renderFace(n, SIZE, landscape)) },
    {
      binding: 2,
      resource: upload((n) =>
        renderFace(n, SIZE, (d) => {
          // 면마다 한 가지 색. 가장자리로 갈수록 조금 어둡게 해서 면의 경계가 보이게 한다.
          const m = Math.max(Math.abs(d[0]), Math.abs(d[1]), Math.abs(d[2]))
          const others = [Math.abs(d[0]), Math.abs(d[1]), Math.abs(d[2])].sort((a, b) => a - b)
          const edge = others[1]! / m
          return mix(FACE_TINT[n]!, [0.05, 0.06, 0.09], edge > 0.96 ? 0.7 : edge * 0.25)
        }),
      ),
    },
    { binding: 3, resource: device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' }) },
  ])
  yaw = 0.6
  pitch = 0.18
  last = 0
}

const MODES = ['하늘 상자만', '반사', '굴절', '반사와 굴절을 섞음']
const DIM: [number, number, number] = [0.5, 0.53, 0.62]

export function frame(time: number): void {
  if (!fs || !group) return
  const dt = Math.min(0.1, Math.max(0, time - last))
  last = time
  if (fs.pointer.down) {
    yaw -= (fs.pointer.dx / fs.w) * 5
    pitch = Math.max(-1.3, Math.min(1.3, pitch + (fs.pointer.dy / fs.h) * 4))
  } else if (values.spin === 1 && values.view === 0) yaw += dt * 0.2

  if (values.view === 1) {
    // 펼친 그림의 칸마다 면의 이름. 셰이더와 같은 배치다.
    const cell = Math.min(fs.w / 4.2, (fs.h * 0.8) / 3)
    const ox = (fs.w - cell * 4) / 2
    const oy = (fs.h - cell * 3) / 2 + fs.h * 0.05
    const at: [number, number, number][] = [[2, 1, 0], [0, 1, 1], [1, 0, 2], [1, 2, 3], [1, 1, 4], [3, 1, 5]]
    for (const [cx, cy, face] of at) fs.label(ox + (cx + 0.5) * cell, oy + (cy + 0.5) * cell, FACES[face]!)
    fs.info(0, '큐브맵: 정육면체의 여섯 면을 펼친 그림')
    fs.info(1, '가운데(+Z)를 앞에 두고 접으면 상자가 된다', DIM)
  } else {
    fs.info(0, MODES[values.mode]! + (values.mode >= 2 ? ` · 굴절률 ${values.eta.toFixed(2)}` : '') + (values.mode >= 1 && values.rough > 0 ? ` · 거칠기 ${values.rough.toFixed(2)}` : ''))
    fs.info(1, '끌어서 둘러보기', DIM)
  }
  uniforms.set([fs.w, fs.h, time, values.mode, values.shape, values.eta, values.rough, values.faces, yaw, pitch, values.view])
  fs.draw(uniforms, group)
}

export function dispose(): void {
  fs?.dispose()
  fs = null
  group = null
}
