// 전체 화면을 프래그먼트 셰이더 하나로 칠하는 장들이 함께 쓰는 도구.
// 셰이더는 group(0) binding(0) 에 uniform 구조체 하나를 받고, 텍스처와 샘플러는 그 뒤 번호에 받는다.
// 포인터 끌기와, 캔버스 위에 얹는 HTML 글자도 여기서 맡는다 (글자는 draw.ts 와 같은 모양이다).

import type { GpuContext } from '../types'

type Color = readonly [number, number, number, number?]

/** 전체 화면을 덮는 삼각형 하나를 그리는 정점 셰이더. 장의 셰이더 앞에 붙여 쓴다. */
export const FULLSCREEN_VS = /* wgsl */ `
@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return vec4f(p * 2.0 - 1.0, 0.0, 1.0);
}
`

export interface Fullscreen {
  /** 캔버스의 픽셀 크기. */
  readonly w: number
  readonly h: number
  readonly dpr: number
  /** 그림 칸이 낮을 때 (휴대폰의 세로 화면) true. */
  readonly compact: boolean
  /** 포인터의 위치(캔버스 픽셀), 눌림 상태, 누른 채로 지난 프레임부터 움직인 거리. */
  readonly pointer: { x: number; y: number; down: boolean; dx: number; dy: number }
  /** uniform 뒤에 붙일 텍스처와 샘플러로 바인드 그룹을 만든다. entries 의 binding 은 1 부터. */
  bindGroup(entries?: GPUBindGroupEntry[]): GPUBindGroup
  /** uniform 을 올리고 한 프레임을 그린다. after 가 있으면 바탕 위에 더 그릴 것을 같은 패스에서 그린다. */
  draw(uniforms: Float32Array, group: GPUBindGroup, after?: (pass: GPURenderPassEncoder) => void): void
  /** 글자. 프레임마다 draw 앞에서 필요한 만큼 부른다. */
  label(x: number, y: number, text: string, color?: Color, align?: 'c' | 'l' | 'r'): void
  /** 왼쪽 위에 줄을 맞춰 적는 설명 글자. n 은 몇째 줄인가. */
  info(n: number, text: string, color?: Color): void
  dispose(): void
}

const css = (c: Color) => `rgb(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)})`

export function createFullscreen(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext, code: string, uniformFloats: number): Fullscreen {
  const module = device.createShaderModule({ code: FULLSCREEN_VS + code })
  const pipeline = device.createRenderPipeline({
    layout: 'auto',
    vertex: { module, entryPoint: 'vs' },
    fragment: { module, entryPoint: 'fs', targets: [{ format: gpu.format }] },
  })
  const uniformBuffer = device.createBuffer({ size: uniformFloats * 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST })

  const overlay = document.createElement('div')
  overlay.style.cssText =
    'position:absolute;inset:0;z-index:1;overflow:hidden;pointer-events:none;' +
    'font-size:0.82rem;font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap;' +
    'text-shadow:0 0 4px #0d0f17,0 0 4px #0d0f17,0 0 2px #0d0f17'
  canvas.parentElement?.appendChild(overlay)
  const labels: HTMLDivElement[] = []
  let used = 0

  const pointer = { x: -1e6, y: -1e6, down: false, dx: 0, dy: 0 }
  let lastX = 0
  let lastY = 0
  const place = (e: PointerEvent) => {
    const rect = canvas.getBoundingClientRect()
    pointer.x = ((e.clientX - rect.left) * canvas.width) / Math.max(1, rect.width)
    pointer.y = ((e.clientY - rect.top) * canvas.height) / Math.max(1, rect.height)
  }
  const move = (e: PointerEvent) => {
    place(e)
    if (pointer.down) {
      pointer.dx += pointer.x - lastX
      pointer.dy += pointer.y - lastY
    }
    lastX = pointer.x
    lastY = pointer.y
  }
  const down = (e: PointerEvent) => {
    place(e)
    lastX = pointer.x
    lastY = pointer.y
    pointer.down = true
    canvas.setPointerCapture(e.pointerId)
  }
  const up = () => {
    pointer.down = false
  }
  canvas.style.touchAction = 'none'
  canvas.style.cursor = 'grab'
  canvas.addEventListener('pointerdown', down)
  canvas.addEventListener('pointermove', move)
  canvas.addEventListener('pointerup', up)
  canvas.addEventListener('pointercancel', up)

  const fs: Fullscreen = {
    get w() {
      return canvas.width
    },
    get h() {
      return canvas.height
    },
    get dpr() {
      return canvas.width / Math.max(1, canvas.clientWidth)
    },
    get compact() {
      return canvas.clientHeight < 300
    },
    pointer,
    bindGroup(entries = []) {
      return device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [{ binding: 0, resource: { buffer: uniformBuffer } }, ...entries],
      })
    },
    label(x, y, text, color = [0.9, 0.91, 0.94, 1], align = 'c') {
      let el = labels[used]
      if (!el) {
        el = document.createElement('div')
        el.style.cssText = 'position:absolute;left:0;top:0;will-change:transform'
        overlay.appendChild(el)
        labels.push(el)
      }
      used++
      if (el.textContent !== text) el.textContent = text
      el.style.display = ''
      el.style.color = css(color)
      const shift = align === 'c' ? '-50%' : align === 'r' ? '-100%' : '0'
      el.style.transform = `translate(${x / fs.dpr}px, ${y / fs.dpr}px) translate(${shift}, -50%)`
      el.style.background = ''
      el.style.padding = ''
    },
    info(n, text, color) {
      fs.label(10 * fs.dpr, ((fs.compact ? 44 : 58) + n * (fs.compact ? 15 : 23)) * fs.dpr, text, color, 'l')
      // 밝은 그림 위에서도 읽히게 어두운 바탕을 깐다.
      const el = labels[used - 1]!
      el.style.background = 'rgba(13,15,23,0.72)'
      el.style.padding = '1px 6px'
      el.style.borderRadius = '4px'
    },
    draw(uniforms, group, after) {
      overlay.style.fontSize = fs.compact ? '0.66rem' : '0.82rem'
      for (let i = used; i < labels.length; i++) labels[i]!.style.display = 'none'
      used = 0
      pointer.dx = 0
      pointer.dy = 0
      device.queue.writeBuffer(uniformBuffer, 0, uniforms)
      const encoder = device.createCommandEncoder()
      const pass = encoder.beginRenderPass({
        colorAttachments: [
          { view: gpu.context.getCurrentTexture().createView(), clearValue: { r: 0, g: 0, b: 0, a: 1 }, loadOp: 'clear', storeOp: 'store' },
        ],
      })
      pass.setPipeline(pipeline)
      pass.setBindGroup(0, group)
      pass.draw(3)
      after?.(pass)
      pass.end()
      device.queue.submit([encoder.finish()])
    },
    dispose() {
      canvas.removeEventListener('pointerdown', down)
      canvas.removeEventListener('pointermove', move)
      canvas.removeEventListener('pointerup', up)
      canvas.removeEventListener('pointercancel', up)
      overlay.remove()
    },
  }
  return fs
}
