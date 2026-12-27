// 이미지 기반 조명과 구면 조화. 풍경을 광원 삼아 공을 비춘다. 미리 계산한 것 셋으로 확산과 반사광을 구한다.
//   math.ts   풍경, 구면 조화 계수, 거칠기마다 흐린 풍경, BRDF 표를 미리 계산한다 (글 끝에 실린다)
//   ibl.wgsl  그것들을 읽어서 공을 그리는 셰이더 (글 끝에 실린다)
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { createFullscreen, type Fullscreen } from '../_shared/fullscreen'
import mathCode from './math.ts?raw'
import shaderCode from './ibl.wgsl?raw'
import notesHtml from './notes.md'
import { environment, integrateBRDF, prefilter, projectSH, renderFace, SH_COSINE, toHalf } from './math'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{code}}', () => escapeHtml(mathCode.trim())).replace('{{shader}}', () => escapeHtml(shaderCode.trim()))

const values = {
  show: 0, // 0 결과, 1 확산만, 2 반사광만, 3 BRDF 표
  rough: 0.25,
  metal: 1,
  tint: 1, // 0 빨강, 1 금, 2 은, 3 흰색
  back: 0, // 배경: 0 풍경, 1 흐린 풍경, 2 쌓인 빛
  bands: 3, // 구면 조화 차수
  spin: 1,
}

export const params: readonly ParamDef[] = [
  { key: 'show', label: '보기 (0 결과 · 1 확산 · 2 반사광 · 3 BRDF 표)', min: 0, max: 3, step: 1, value: values.show },
  { key: 'rough', label: '거칠기', min: 0, max: 1, step: 0.01, value: values.rough },
  { key: 'metal', label: '금속성', min: 0, max: 1, step: 0.01, value: values.metal },
  { key: 'tint', label: '바탕색 (0 빨강 · 1 금 · 2 은 · 3 흰색)', min: 0, max: 3, step: 1, value: values.tint },
  { key: 'back', label: '배경 (0 풍경 · 1 흐린 풍경 · 2 쌓인 빛)', min: 0, max: 2, step: 1, value: values.back },
  { key: 'bands', label: '구면 조화 (1 → 계수 1개 · 2 → 4개 · 3 → 9개)', min: 1, max: 3, step: 1, value: values.bands },
  { key: 'spin', label: '저절로 돌기', min: 0, max: 1, step: 1, value: values.spin },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  mirror: { rough: 0, metal: 1, tint: 2 }, // 풍경이 곧 조명
  problem: { rough: 0.5, metal: 0, tint: 0 }, // 방향이 너무 많다
  diffuse: { show: 1, metal: 0, tint: 3, back: 2 }, // 쌓인 빛
  sh: { show: 1, metal: 0, tint: 3, back: 2, bands: 2 }, // 구면 조화
  prefilter: { show: 2, back: 1, rough: 0.4, tint: 2 }, // 미리 흐린 풍경
  lut: { show: 3 }, // BRDF 표
  combine: { metal: 0, tint: 0, rough: 0.3 }, // 합친다
  metal: { metal: 1, tint: 1, rough: 0.3 }, // 금속
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

const SIZE = 128
const LEVELS = 6 // 128, 64, 32, 16, 8, 4: 거칠기 0, 0.2, ..., 1
const LUT = 32

let fs: Fullscreen | null = null
let group: GPUBindGroup | null = null
const uniforms = new Float32Array(48)
let yaw = 0.9
let pitch = 0.12
let last = 0
/** 아직 계산하지 않은 흐린 단계들. */
let jobs: (() => void)[] = []

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  fs = createFullscreen(canvas, device, gpu, shaderCode, uniforms.length)

  // 흐린 풍경: 밉 단계마다 거칠기를 달리해서 미리 평균해 둔다.
  const cube = device.createTexture({
    size: [SIZE, SIZE, 6],
    format: 'rgba16float',
    mipLevelCount: LEVELS,
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  })
  const writeFace = (level: number, face: number, rough: boolean) => {
    const size = SIZE >> level
    const roughness = level / (LEVELS - 1)
    const data = renderFace(face, size, level === 0 || rough ? environment : (d) => prefilter(environment, d, roughness, level === 1 ? 64 : 128))
    device.queue.writeTexture({ texture: cube, mipLevel: level, origin: [0, 0, face] }, data.buffer, { bytesPerRow: size * 8 }, [size, size])
  }
  // 또렷한 풍경은 바로 올리고, 흐린 단계들은 프레임마다 조금씩 계산한다 (한꺼번에 하면 화면이 잠깐 멈춘다).
  // 그동안은 풍경을 작게 줄여 그린 것으로 대신하고, 작은 단계부터 제대로 계산한 것으로 바꿔 넣는다.
  for (let level = 0; level < LEVELS; level++) for (let face = 0; face < 6; face++) writeFace(level, face, true)
  jobs = []
  for (let level = LEVELS - 1; level >= 1; level--) for (let face = 0; face < 6; face++) jobs.push(() => writeFace(level, face, false))

  // BRDF 표.
  const table = new Uint16Array(LUT * LUT * 4)
  for (let j = 0; j < LUT; j++) {
    for (let i = 0; i < LUT; i++) {
      const [scale, bias] = integrateBRDF(Math.max((i + 0.5) / LUT, 0.02), Math.max((j + 0.5) / LUT, 0.03), 64)
      table.set([toHalf(scale), toHalf(bias), 0, toHalf(1)], (j * LUT + i) * 4)
    }
  }
  const lut = device.createTexture({ size: [LUT, LUT], format: 'rgba16float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST })
  device.queue.writeTexture({ texture: lut }, table.buffer, { bytesPerRow: LUT * 8 }, [LUT, LUT])

  // 구면 조화 계수 9개. 코사인을 곱해 반구로 더하는 일까지 미리 해 둔다.
  const sh = projectSH(environment, 4096)
  sh.forEach((c, k) => uniforms.set([c[0] * SH_COSINE[k]!, c[1] * SH_COSINE[k]!, c[2] * SH_COSINE[k]!, 0], 12 + k * 4))

  group = fs.bindGroup([
    { binding: 1, resource: cube.createView({ dimension: 'cube' }) },
    { binding: 2, resource: lut.createView() },
    { binding: 3, resource: device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' }) },
  ])
  yaw = 0.9
  pitch = 0.12
  last = 0
}

const DIM: [number, number, number] = [0.5, 0.53, 0.62]
const SHOW = ['', '확산만: 구면 조화 계수로 구한 쌓인 빛', '반사광만: 흐린 풍경 × BRDF 표']
const BACK = ['', ' · 배경: 지금 거칠기로 흐린 풍경', ' · 배경: 방향마다 쌓인 빛']

export function frame(time: number): void {
  if (!fs || !group) return
  // 밀린 계산을 한 프레임에 조금씩.
  const started = performance.now()
  while (jobs.length > 0 && performance.now() - started < 10) jobs.shift()!()
  const dt = Math.min(0.1, Math.max(0, time - last))
  last = time
  if (fs.pointer.down) {
    yaw -= (fs.pointer.dx / fs.w) * 5
    pitch = Math.max(-1.3, Math.min(1.3, pitch + (fs.pointer.dy / fs.h) * 4))
  } else if (values.spin === 1 && values.show !== 3) yaw += dt * 0.2

  if (values.show === 3) {
    fs.info(0, 'BRDF 표: 가로는 보는 각도, 세로는 거칠기')
    fs.info(1, '빨강 = 정면 반사율에 곱할 값 · 초록 = 더할 값', DIM)
    const size = Math.min(fs.w, fs.h) * 0.62
    fs.label(fs.w / 2 - size / 2, fs.h / 2 + size / 2 + 16 * fs.dpr, '스치듯 봄', DIM, 'l')
    fs.label(fs.w / 2 + size / 2, fs.h / 2 + size / 2 + 16 * fs.dpr, '정면', DIM, 'r')
    fs.label(fs.w / 2 - size / 2 - 8 * fs.dpr, fs.h / 2 - size / 2 + 8 * fs.dpr, '거침', DIM, 'r')
    fs.label(fs.w / 2 - size / 2 - 8 * fs.dpr, fs.h / 2 + size / 2 - 8 * fs.dpr, '매끈', DIM, 'r')
  } else {
    fs.info(0, values.show === 0 ? `거칠기 ${values.rough.toFixed(2)} · 금속성 ${values.metal.toFixed(2)}` : SHOW[values.show]!)
    fs.info(1, (values.show === 1 ? `계수 ${[1, 4, 9][values.bands - 1]}개` : `거칠기 ${values.rough.toFixed(2)}`) + BACK[values.back]!, DIM)
  }
  uniforms.set([fs.w, fs.h, time, values.show, values.rough, values.metal, values.tint, values.back, values.bands, yaw, pitch, LEVELS])
  fs.draw(uniforms, group)
}

export function dispose(): void {
  jobs = []
  fs?.dispose()
  fs = null
  group = null
}
