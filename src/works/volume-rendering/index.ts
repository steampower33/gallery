// 볼륨 렌더링과 참여 매질. 구름과 안개처럼 속까지 빛이 스미는 것을 걸어가며 그린다.
//   noise.wgsl   3차원 노이즈를 텍스처에 굽기
//   volume.wgsl  걷기, 구름, 안개 낀 방, 불꽃 (글 끝에 실린다)
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { createFullscreen, type Fullscreen } from '../_shared/fullscreen'
import noiseCode from './noise.wgsl?raw'
import shaderCode from './volume.wgsl?raw'
import notesHtml from './notes.md'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{shader}}', () => escapeHtml(shaderCode.trim()))

const values = {
  view: 1, // 0 빛줄기 하나, 1 구름, 2 방 안의 안개, 3 불꽃
  density: 12,
  steps: 64,
  jitter: 1,
  albedo: 1,
  shadow: 1,
  g: 0.3,
  multi: 1,
  exact: 1,
  sun: 100,
  move: 1,
}

export const params: readonly ParamDef[] = [
  { key: 'view', label: '보기 (0 빛줄기 · 1 구름 · 2 방 · 3 불꽃)', min: 0, max: 3, step: 1, value: values.view },
  { key: 'density', label: '짙기', min: 0, max: 40, step: 0.5, value: values.density },
  { key: 'steps', label: '걸음 수', min: 4, max: 128, step: 1, value: values.steps },
  { key: 'jitter', label: '걸음의 시작 흩뜨리기', min: 0, max: 1, step: 1, value: values.jitter },
  { key: 'albedo', label: '부딪힌 빛이 튀는 비율', min: 0, max: 1, step: 0.01, value: values.albedo },
  { key: 'shadow', label: '매질 속 그림자', min: 0, max: 1, step: 1, value: values.shadow },
  { key: 'g', label: '앞으로 튀는 성질 g', min: -0.8, max: 0.9, step: 0.05, value: values.g },
  { key: 'multi', label: '여러 번 튀는 빛 흉내', min: 0, max: 1, step: 1, value: values.multi },
  { key: 'exact', label: '걸음 안의 흐려짐까지 치기', min: 0, max: 1, step: 1, value: values.exact },
  { key: 'sun', label: '해의 자리 (0 등 뒤 · 180 맞은편)', min: 0, max: 180, step: 5, value: values.sun },
  { key: 'move', label: '움직이기', min: 0, max: 1, step: 1, value: values.move },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 표면이 없는 물체
  beam: { view: 0 }, // 빛줄기 하나
  absorb: { albedo: 0 }, // 빛을 먹기만 하면
  scatter: { shadow: 0, multi: 0, g: 0 }, // 빛이 튄다
  shadow: { multi: 0, g: 0, density: 24 }, // 제 몸의 그림자
  phase: { multi: 0, g: 0.6, sun: 165 }, // 어느 쪽으로 튀는가
  multi: { density: 24 }, // 여러 번 튄다
  room: { view: 2, density: 8, g: 0.2 }, // 빛줄기가 보인다
  march: { view: 2, density: 8, g: 0.2, steps: 10, jitter: 0 }, // 걸음이 성기면
  jitter: { view: 2, density: 8, g: 0.2, steps: 10 }, // 흩뜨리기
  flame: { view: 3 }, // 스스로 빛난다
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

const DIM: [number, number, number] = [0.6, 0.63, 0.72]
const SIZE = 96

let fs: Fullscreen | null = null
let group: GPUBindGroup | null = null
let texture: GPUTexture | null = null
const uniforms = new Float32Array(16)
let clock = 0
let last = 0
let turnX = 0
let turnY = 0

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  texture = device.createTexture({
    size: [SIZE, SIZE, SIZE],
    dimension: '3d',
    format: 'rgba8unorm',
    usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
  })
  const pipeline = device.createComputePipeline({ layout: 'auto', compute: { module: device.createShaderModule({ code: noiseCode }), entryPoint: 'bake' } })
  const encoder = device.createCommandEncoder()
  const pass = encoder.beginComputePass()
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: texture.createView() }] }))
  pass.dispatchWorkgroups(SIZE / 4, SIZE / 4, SIZE / 4)
  pass.end()
  device.queue.submit([encoder.finish()])

  const repeat = { addressModeU: 'repeat', addressModeV: 'repeat', addressModeW: 'repeat' } as const
  fs = createFullscreen(canvas, device, gpu, shaderCode, uniforms.length)
  group = fs.bindGroup([
    { binding: 1, resource: texture.createView() },
    { binding: 2, resource: device.createSampler({ ...repeat, magFilter: 'linear', minFilter: 'linear' }) },
  ])
  clock = last = turnX = turnY = 0
}

export function frame(time: number): void {
  if (!fs || !group) return
  if (values.move === 1) clock += Math.min(time - last, 0.1)
  last = time
  const unit = Math.min(fs.w, fs.h)
  if (fs.pointer.down) {
    turnX -= (fs.pointer.dx / unit) * 2.5
    turnY = Math.max(-0.5, Math.min(0.8, turnY + (fs.pointer.dy / unit) * 1.5))
  }
  let aim = [0.3 + turnX + Math.sin(clock * 0.15) * 0.35, 0.05 + turnY]
  if (values.view === 0) {
    const k = values.density * 0.02
    fs.info(0, `한 칸을 지날 때마다 ${(Math.exp(-k) * 100).toFixed(0)}% 가 남는다`)
    for (let i = 0; i < 10; i++) {
      if (fs.w / fs.dpr < 520 && i % 3 !== 0) continue
      const left = Math.exp(-k * (i + 1)) * 100
      fs.label(fs.w * (0.14 + 0.072 * (i + 0.5)), fs.h * 0.91, `${left.toFixed(left < 10 ? 1 : 0)}%`)
    }
    fs.label(fs.w * 0.13, fs.h * 0.38, '빛', [1, 0.82, 0.4], 'r')
    fs.label(fs.w * 0.87, fs.h * 0.38, '눈', [0.9, 0.91, 0.94], 'l')
  } else if (values.view === 1) {
    fs.info(0, `걸음 ${values.steps} · 짙기 ${values.density}`)
    fs.info(1, `튀는 비율 ${values.albedo.toFixed(2)} · g ${values.g.toFixed(2)}`, DIM)
  } else if (values.view === 2) {
    aim = [0.72 + turnX * 0.6 + Math.sin(clock * 0.15) * 0.08, 0.02 + turnY * 0.6]
    fs.info(0, values.density === 0 ? '먼지 없는 방' : `먼지의 짙기 ${values.density}`)
  } else {
    aim = [turnX + clock * 0.1, 0.08 + turnY]
    fs.info(0, '스스로 빛나는 매질')
  }
  uniforms.set([fs.w, fs.h, clock, values.view, values.density, values.steps, values.jitter, values.albedo, values.shadow, values.g, values.multi, values.exact, values.sun, fs.dpr, aim[0]!, aim[1]!])
  fs.draw(uniforms, group)
}

export function dispose(): void {
  fs?.dispose()
  texture?.destroy()
  fs = null
  group = null
  texture = null
}
