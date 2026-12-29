// 입체를 그리는 장들이 함께 쓰는 도구. 깊이 버퍼와 4배 MSAA 를 켜고 삼각형을 그린다.
// 셰이더의 group(0) binding(0) 에 uniform 구조체를 받는다. 정점 버퍼는 장이 정한 대로 받거나, 아예 쓰지 않는다.
// 포인터 끌기와 글자는 fullscreen.ts 와 같은 모양이다.

import type { GpuContext } from '../types'

type Color = readonly [number, number, number, number?]

export interface SolidDraw {
  buffer?: GPUBuffer
  vertices: number
  instances?: number
  firstInstance?: number
}

export interface Solid {
  readonly w: number
  readonly h: number
  readonly dpr: number
  /** 그림 칸이 낮을 때 (휴대폰의 세로 화면) true. */
  readonly compact: boolean
  /** 포인터의 눌림, 지난 프레임부터 끈 거리, 자리 (캔버스 픽셀). */
  readonly pointer: { down: boolean; dx: number; dy: number; x: number; y: number }
  draw(uniforms: Float32Array, list: SolidDraw[], clear: Color): void
  info(n: number, text: string, color?: Color): void
  dispose(): void
}

export function createSolid(
  canvas: HTMLCanvasElement,
  device: GPUDevice,
  gpu: GpuContext,
  code: string,
  uniformFloats: number,
  layout?: GPUVertexBufferLayout,
): Solid {
  const module = device.createShaderModule({ code })
  const pipeline = device.createRenderPipeline({
    layout: 'auto',
    vertex: { module, entryPoint: 'vs', buffers: layout ? [layout] : [] },
    fragment: { module, entryPoint: 'fs', targets: [{ format: gpu.format }] },
    depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less' },
    multisample: { count: 4 },
  })
  const uniformBuffer = device.createBuffer({ size: uniformFloats * 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST })
  const group = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: uniformBuffer } }] })
  let color: GPUTexture | null = null
  let depth: GPUTexture | null = null

  const overlay = document.createElement('div')
  overlay.style.cssText =
    'position:absolute;inset:0;z-index:1;overflow:hidden;pointer-events:none;' +
    'font-size:0.82rem;font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap;' +
    'text-shadow:0 0 4px #0d0f17,0 0 4px #0d0f17,0 0 2px #0d0f17'
  canvas.parentElement?.appendChild(overlay)
  const lines: HTMLDivElement[] = []

  const pointer = { down: false, dx: 0, dy: 0, x: 0, y: 0 }
  let x = 0
  let y = 0
  const scale = () => canvas.width / Math.max(1, canvas.getBoundingClientRect().width)
  const place = (e: PointerEvent) => {
    const rect = canvas.getBoundingClientRect()
    pointer.x = (e.clientX - rect.left) * scale()
    pointer.y = (e.clientY - rect.top) * scale()
  }
  const down = (e: PointerEvent) => {
    place(e)
    pointer.down = true
    x = e.clientX
    y = e.clientY
    canvas.setPointerCapture(e.pointerId)
  }
  const move = (e: PointerEvent) => {
    place(e)
    if (!pointer.down) return
    pointer.dx += (e.clientX - x) * scale()
    pointer.dy += (e.clientY - y) * scale()
    x = e.clientX
    y = e.clientY
  }
  const up = () => {
    pointer.down = false
  }
  canvas.style.touchAction = 'none'
  canvas.addEventListener('pointerdown', down)
  canvas.addEventListener('pointermove', move)
  canvas.addEventListener('pointerup', up)
  canvas.addEventListener('pointercancel', up)

  return {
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
      return canvas.clientHeight < 420
    },
    pointer,
    info(n, text, c = [0.9, 0.91, 0.94]) {
      let line = lines[n]
      if (!line) {
        line = document.createElement('div')
        line.style.position = 'absolute'
        overlay.appendChild(line)
        lines[n] = line
      }
      const small = canvas.clientHeight < 420
      line.style.left = '14px'
      line.style.top = `${(small ? 42 : 48) + n * (small ? 17 : 22) - 9}px`
      line.style.fontSize = small ? '0.7rem' : ''
      line.style.color = `rgb(${c.slice(0, 3).map((v) => Math.round(v! * 255)).join()})`
      if (line.textContent !== text) line.textContent = text
    },
    draw(uniforms, list, clear) {
      device.queue.writeBuffer(uniformBuffer, 0, uniforms as Float32Array<ArrayBuffer>)
      if (!color || !depth || color.width !== canvas.width || color.height !== canvas.height) {
        color?.destroy()
        depth?.destroy()
        const make = (format: GPUTextureFormat) =>
          device.createTexture({ size: [canvas.width, canvas.height], sampleCount: 4, format, usage: GPUTextureUsage.RENDER_ATTACHMENT })
        color = make(gpu.format)
        depth = make('depth24plus')
      }
      const encoder = device.createCommandEncoder()
      const pass = encoder.beginRenderPass({
        colorAttachments: [
          {
            view: color.createView(),
            resolveTarget: gpu.context.getCurrentTexture().createView(),
            clearValue: { r: clear[0], g: clear[1], b: clear[2], a: 1 },
            loadOp: 'clear',
            storeOp: 'discard',
          },
        ],
        depthStencilAttachment: { view: depth.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' },
      })
      pass.setPipeline(pipeline)
      pass.setBindGroup(0, group)
      for (const d of list) {
        if (d.vertices === 0) continue
        if (d.buffer) pass.setVertexBuffer(0, d.buffer)
        pass.draw(d.vertices, d.instances ?? 1, 0, d.firstInstance ?? 0)
      }
      pass.end()
      device.queue.submit([encoder.finish()])
      pointer.dx = 0
      pointer.dy = 0
    },
    dispose() {
      canvas.removeEventListener('pointerdown', down)
      canvas.removeEventListener('pointermove', move)
      canvas.removeEventListener('pointerup', up)
      canvas.removeEventListener('pointercancel', up)
      overlay.remove()
      color?.destroy()
      depth?.destroy()
      uniformBuffer.destroy()
    },
  }
}

/** 카메라 행렬 (열 우선). eye 에서 target 을 보고, 세로 시야의 절반의 탄젠트가 tan 이다. */
export function cameraMatrix(eye: readonly number[], target: readonly number[], tan: number, aspect: number, near: number, far: number): number[] {
  const sub = (a: readonly number[], b: readonly number[]) => [a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!]
  const cross = (a: number[], b: number[]) => [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!]
  const unit = (a: number[]) => a.map((v) => v / Math.hypot(...a))
  const dot = (a: number[], b: readonly number[]) => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!
  const f = unit(sub(target, eye))
  const r = unit(cross(f, [0, 1, 0]))
  const u = cross(r, f)
  const sx = 1 / (tan * aspect)
  const sy = 1 / tan
  const k = far / (far - near)
  // 줄마다: 화면 x, 화면 y, 깊이, w
  const rows = [
    [...r.map((v) => v * sx), -dot(r, eye) * sx],
    [...u.map((v) => v * sy), -dot(u, eye) * sy],
    [...f.map((v) => v * k), (-dot(f, eye) - near) * k],
    [...f, -dot(f, eye)],
  ]
  return [0, 1, 2, 3].flatMap((c) => rows.map((row) => row[c]!))
}
