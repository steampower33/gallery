// 선형 색 공간, HDR, 톤 매핑. 감마를 무시하면 무엇이 틀리는지, 1 을 넘는 밝기를 화면에 어떻게 담는지를 본다.
//   color.wgsl  sRGB 변환과 톤 매핑 식들 (글 끝에 실린다)
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { createFullscreen, type Fullscreen } from '../_shared/fullscreen'
import shaderCode from './color.wgsl?raw'
import notesHtml from './notes.md'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{shader}}', () => escapeHtml(shaderCode.trim()))

const values = {
  view: 3, // 0 띠와 무늬, 1 조명 비교, 2 섞기 비교, 3 밝은 장면, 4 곡선
  op: 4, // 톤 매핑
  exposure: 0, // 노출 (스톱)
  split: 0, // 왼쪽 절반을 견줄 대상으로
  wrong: 0, // 조명 비교에서 감마를 무시
}

export const params: readonly ParamDef[] = [
  { key: 'view', label: '그림 (0 띠 · 1 조명 · 2 섞기 · 3 밝은 장면 · 4 곡선)', min: 0, max: 4, step: 1, value: values.view },
  { key: 'op', label: '톤 매핑 (0 자르기 · 1 Reinhard · 2 흰 점 Reinhard · 3 Hable · 4 ACES 근사 · 5 PBR Neutral)', min: 0, max: 5, step: 1, value: values.op },
  { key: 'exposure', label: '노출 (스톱)', min: -6, max: 6, step: 0.25, value: values.exposure },
  { key: 'split', label: '좌우 비교', min: 0, max: 1, step: 1, value: values.split },
  { key: 'wrong', label: '감마 무시 (조명 비교)', min: 0, max: 1, step: 1, value: values.wrong },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  gamma: { view: 0 }, // 숫자와 빛의 양
  lighting: { view: 1, split: 1 }, // 조명 계산
  blend: { view: 2 }, // 섞기
  clip: { view: 3, op: 0 }, // 1 을 넘는 값
  exposure: { view: 3, op: 0, exposure: -3 }, // 노출
  reinhard: { view: 3, op: 1, split: 1 }, // 눌러 담기
  curves: { view: 4, op: 1 }, // 곡선
  filmic: { view: 3, op: 4, split: 1 }, // 필름 같은 곡선
  neutral: { view: 3, op: 5 }, // 색을 지키는 곡선
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

const OPS = ['자르기 (톤 매핑 없음)', 'Reinhard', '흰 점이 있는 Reinhard', 'Hable (언차티드 2)', 'ACES 근사 (Narkowicz)', 'Khronos PBR Neutral']
const DIM: [number, number, number] = [0.5, 0.53, 0.62]

let fs: Fullscreen | null = null
let group: GPUBindGroup | null = null
const uniforms = new Float32Array(8)

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  fs = createFullscreen(canvas, device, gpu, shaderCode, uniforms.length)
  group = fs.bindGroup()
}

export function frame(time: number): void {
  if (!fs || !group) return
  const f = fs
  const small = f.compact
  if (values.view === 0) {
    f.info(0, '같은 0에서 1까지인데 두 띠가 다르다')
    f.label(f.w * 0.08, f.h * 0.21, small ? '빛의 양이 고르게' : '빛의 양이 고르게 느는 띠', DIM, 'l')
    f.label(f.w * 0.08, f.h * 0.41, small ? '숫자가 고르게' : '숫자가 고르게 느는 띠', DIM, 'l')
    f.label(f.w * 0.22, f.h * 0.94, small ? '숫자 0.5' : '숫자로 절반 (0.5)', DIM)
    f.label(f.w * 0.5, f.h * 0.94, small ? '줄무늬' : '검은 줄 + 흰 줄', DIM)
    f.label(f.w * 0.78, f.h * 0.94, small ? '빛 0.5' : '빛으로 절반 (숫자 0.735)', DIM)
  } else if (values.view === 1) {
    f.info(0, '같은 색, 같은 조명')
    if (values.split === 1) {
      const y = f.h - (small ? 18 : 26) * f.dpr
      f.label(f.w * 0.25, y, '저장된 값 그대로 계산', [1, 0.45, 0.38])
      f.label(f.w * 0.75, y, '선형으로 풀어서 계산', [0.45, 0.85, 0.5])
    } else f.info(1, values.wrong === 1 ? '저장된 값 그대로 계산 (틀림)' : '선형으로 풀어서 계산', DIM)
  } else if (values.view === 2) {
    f.info(0, '두 색을 서서히 섞은 띠')
    for (let i = 0; i < 2; i++) {
      f.label(f.w * 0.93, f.h * (0.2 + 0.36 * i + 0.36 * 0.215), small ? '값' : '값으로', [1, 0.45, 0.38], 'l')
      f.label(f.w * 0.93, f.h * (0.2 + 0.36 * i + 0.36 * 0.66), small ? '선형' : '선형으로', [0.45, 0.85, 0.5], 'l')
    }
  } else if (values.view === 3) {
    f.info(0, OPS[values.op]!)
    f.info(1, `노출 ${values.exposure > 0 ? '+' : ''}${values.exposure} 스톱`, DIM)
    if (values.split === 1) {
      f.label(f.w * 0.25, f.h * 0.695, '자르기')
      f.label(f.w * 0.75, f.h * 0.695, OPS[values.op]!.split(' (')[0]!)
    }
    // 사다리 칸의 밝기.
    if (!small && values.split === 0) for (let c = 0; c < 10; c++) f.label(f.w * ((c + 0.5) / 10), f.h * 0.695, c < 3 ? `1/${2 ** (3 - c)}` : `${2 ** (c - 3)}`, DIM)
  } else {
    f.info(0, `${OPS[values.op]} (노란 선)`)
    f.label(f.w * 0.5, f.h * 0.93, '들어온 밝기 (오른쪽으로 한 칸에 두 배)', DIM)
    f.label(f.w * (0.1 + (0.8 * 7) / 12), f.h * 0.9, '1', DIM)
    f.label(f.w * 0.09, f.h * 0.22, '화면의 흰색', DIM, 'l')
  }
  uniforms.set([f.w, f.h, time, values.view, values.op, values.exposure, values.split, values.wrong])
  f.draw(uniforms, group)
}

export function dispose(): void {
  fs?.dispose()
  fs = null
  group = null
}
