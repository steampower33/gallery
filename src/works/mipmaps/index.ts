// 밉맵과 비등방성 필터링. 진짜 텍스처와 밉 사슬, 샘플러 넷을 만들고, 같은 바닥을 샘플러만 바꿔 가며 그린다.
//   mips.wgsl  바닥과 밉 사슬을 그리는 셰이더 (글 끝에 실린다)
//   math.ts    밉 사슬을 만드는 함수 (글 끝에 실린다)
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { createFullscreen, type Fullscreen } from '../_shared/fullscreen'
import mathCode from './math.ts?raw'
import shaderCode from './mips.wgsl?raw'
import notesHtml from './notes.md'
import { mipChain, type Level } from './math'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{code}}', () => escapeHtml(mathCode.trim())).replace('{{shader}}', () => escapeHtml(shaderCode.trim()))

const values = {
  view: 0, // 0 바닥, 1 밉 사슬
  filter: 2, // 0 밉맵 없음, 1 가장 가까운 단계, 2 삼중 선형, 3 비등방성
  tint: 0, // 단계마다 색을 입혀서 보여 주는가
  bias: 0, // 단계에 더할 값
  split: 0, // 화면을 반으로 갈라 견주는가
  move: 1, // 카메라가 앞으로 가는가
}

export const params: readonly ParamDef[] = [
  { key: 'view', label: '보기 (0 바닥 · 1 밉 사슬)', min: 0, max: 1, step: 1, value: values.view },
  { key: 'filter', label: '필터 (0 밉맵 없음 · 1 가까운 단계 · 2 삼중 선형 · 3 비등방성)', min: 0, max: 3, step: 1, value: values.filter },
  { key: 'tint', label: '단계에 색 입히기', min: 0, max: 1, step: 1, value: values.tint },
  { key: 'bias', label: '단계 바이어스', min: -3, max: 3, step: 0.5, value: values.bias },
  { key: 'split', label: '반으로 갈라 견주기', min: 0, max: 1, step: 1, value: values.split },
  { key: 'move', label: '앞으로 가기', min: 0, max: 1, step: 1, value: values.move },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  alias: { filter: 0 }, // 멀리서 무늬가 깨진다
  why: { filter: 0, move: 0 }, // 픽셀 하나에 텍셀 여럿
  chain: { view: 1 }, // 밉 사슬
  levels: { filter: 1, tint: 1 }, // 어느 단계를 쓰는가
  nearest: { filter: 1, move: 0 }, // 단계 사이의 경계
  trilinear: { filter: 2, split: 1 }, // 두 단계를 섞는다
  aniso: { filter: 3, split: 1 }, // 비스듬한 면
  bias: { filter: 2, bias: 0 }, // 바이어스
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

const SIZE = 256
const FILTERS = ['밉맵 없음 (0 단계만)', '가장 가까운 단계 하나', '삼중 선형 (두 단계를 섞는다)', '비등방성 16배']
// 단계마다 입힐 색: 0 단계는 그대로, 뒤로 갈수록 빨강에서 보라로.
const TINTS: [number, number, number][] = [[1, 1, 1], [1, 0.35, 0.3], [1, 0.65, 0.25], [1, 0.9, 0.3], [0.4, 0.85, 0.4], [0.3, 0.8, 0.85], [0.35, 0.5, 1], [0.65, 0.4, 1], [1, 0.4, 0.8]]

/** 0 단계: 체크무늬. 칸 하나가 텍셀 16개고, 칸 안에 가는 줄을 넣어 축소에 더 약하게 만들었다. */
function baseLevel(): Level {
  const data = new Uint8Array(SIZE * SIZE * 4)
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const light = ((x >> 4) + (y >> 4)) % 2 === 0
      const line = x % 16 === 0 || y % 16 === 0
      const v = line ? 40 : light ? 235 : 70
      data.set([v, v, light && !line ? 245 : v + 25, 255], (y * SIZE + x) * 4)
    }
  }
  return { width: SIZE, height: SIZE, data }
}

let fs: Fullscreen | null = null
let group: GPUBindGroup | null = null
let travel = 0
let last = 0
const uniforms = new Float32Array(12)

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  fs = createFullscreen(canvas, device, gpu, shaderCode, uniforms.length)
  const levels = mipChain(baseLevel())

  // 같은 밉 사슬을 두 벌 올린다: 그대로인 것과, 단계마다 색을 입힌 것.
  const upload = (tint: boolean): GPUTexture => {
    const texture = device.createTexture({
      size: [SIZE, SIZE],
      format: 'rgba8unorm',
      mipLevelCount: levels.length,
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    })
    levels.forEach((level, n) => {
      let data = level.data
      if (tint) {
        const c = TINTS[Math.min(n, TINTS.length - 1)]!
        data = new Uint8Array(level.data.length)
        for (let i = 0; i < data.length; i += 4) {
          data[i] = level.data[i]! * c[0]
          data[i + 1] = level.data[i + 1]! * c[1]
          data[i + 2] = level.data[i + 2]! * c[2]
          data[i + 3] = 255
        }
      }
      device.queue.writeTexture({ texture, mipLevel: n }, data, { bytesPerRow: level.width * 4 }, [level.width, level.height])
    })
    return texture
  }
  const common: GPUSamplerDescriptor = { addressModeU: 'repeat', addressModeV: 'repeat', magFilter: 'linear', minFilter: 'linear' }
  group = fs.bindGroup([
    { binding: 1, resource: upload(false).createView() },
    { binding: 2, resource: upload(true).createView() },
    { binding: 3, resource: device.createSampler({ ...common, mipmapFilter: 'nearest', lodMaxClamp: 0 }) },
    { binding: 4, resource: device.createSampler({ ...common, mipmapFilter: 'nearest' }) },
    { binding: 5, resource: device.createSampler({ ...common, mipmapFilter: 'linear' }) },
    { binding: 6, resource: device.createSampler({ ...common, mipmapFilter: 'linear', maxAnisotropy: 16 }) },
  ])
  travel = 0
  last = 0
}

export function frame(time: number): void {
  if (!fs || !group) return
  const dt = Math.min(0.1, Math.max(0, time - last))
  last = time
  if (values.move === 1 && values.view === 0) travel += dt * 0.35
  // 누른 채 위아래로 끌면 앞뒤로 움직인다.
  if (fs.pointer.down) travel += (fs.pointer.dy / fs.h) * 6

  if (values.view === 1) {
    fs.info(0, `밉 사슬: ${SIZE} × ${SIZE} 에서 1 × 1 까지 아홉 단계`)
    fs.info(1, values.tint === 1 ? '단계마다 다른 색을 입혔다' : '단계마다 가로세로가 절반이다', [0.5, 0.53, 0.62])
  } else {
    const mode = values.filter
    if (values.split === 1) {
      fs.label(fs.w * 0.25, fs.h - 22 * fs.dpr, mode === 3 ? FILTERS[2]! : FILTERS[0]!, [1, 0.82, 0.4])
      fs.label(fs.w * 0.75, fs.h - 22 * fs.dpr, FILTERS[mode]!, [1, 0.82, 0.4])
    }
    fs.info(0, FILTERS[mode]!)
    fs.info(1, values.tint === 1 ? '색이 쓰인 밉 단계다: 흰색 0 · 빨강 1 · 주황 2 · 노랑 3 · 초록 4 · 청록 5 · 파랑 6' : `단계 바이어스 ${values.bias > 0 ? '+' : ''}${values.bias}`, [0.5, 0.53, 0.62])
  }
  uniforms.set([fs.w, fs.h, time, values.view, values.filter, values.tint, values.bias, values.split, travel])
  fs.draw(uniforms, group)
}

export function dispose(): void {
  fs?.dispose()
  fs = null
  group = null
}
