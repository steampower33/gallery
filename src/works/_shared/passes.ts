// 여러 패스를 거치는 후처리 장들이 함께 쓰는 도구.
// 장의 셰이더는 uniform 구조체 U 를 정하고 `@group(0) @binding(0) var<uniform> u: U;` 로 받는다.
// 표본기 smp 와 텍스처 t0 ~ t3 은 아래 머리말이 선언하므로 바로 쓰면 된다. 패스마다 uniform 값이 달라도 된다.

import type { GpuContext } from '../types'

type Color = readonly [number, number, number]

const PRELUDE = /* wgsl */ `
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var t0: texture_2d<f32>;
@group(0) @binding(3) var t1: texture_2d<f32>;
@group(0) @binding(4) var t2: texture_2d<f32>;
@group(0) @binding(5) var t3: texture_2d<f32>;
@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return vec4f(p * 2.0 - 1.0, 0.0, 1.0);
}
`
const FORMAT: GPUTextureFormat = 'rgba16float'
const STRIDE = 256
const MAX_PASSES = 64

export interface Passes {
  readonly w: number
  readonly h: number
  readonly dpr: number
  readonly compact: boolean
  /** 이름으로 찾는 그림(rgba16float). 크기가 달라지면 새로 만든다. */
  image(name: string, w: number, h: number): GPUTexture
  /** 패스 하나. target 이 null 이면 화면에 그린다. add 면 이미 있는 값에 더한다. */
  run(entry: string, inputs: readonly GPUTexture[], target: GPUTexture | null, uniforms: ArrayLike<number>, add?: boolean): void
  /** 지금까지 부른 패스들을 실행한다. */
  submit(): void
  info(n: number, text: string, color?: Color): void
  dispose(): void
}

export function createPasses(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext, code: string): Passes {
  const module = device.createShaderModule({ code: PRELUDE + code })
  const texture = (binding: number): GPUBindGroupLayoutEntry => ({ binding, visibility: GPUShaderStage.FRAGMENT, texture: {} })
  const layout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { hasDynamicOffset: true } },
      { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
      texture(2),
      texture(3),
      texture(4),
      texture(5),
    ],
  })
  const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] })
  const sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' })
  const buffer = device.createBuffer({ size: STRIDE * MAX_PASSES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST })
  const data = new Float32Array((STRIDE / 4) * MAX_PASSES)
  const empty = device.createTexture({ size: [1, 1], format: FORMAT, usage: GPUTextureUsage.TEXTURE_BINDING })
  const pipelines = new Map<string, GPURenderPipeline>()
  const images = new Map<string, GPUTexture>()
  let encoder: GPUCommandEncoder | null = null
  let count = 0

  const overlay = document.createElement('div')
  overlay.style.cssText = 'position:absolute;inset:0;z-index:1;overflow:hidden;pointer-events:none;font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap'
  canvas.parentElement?.appendChild(overlay)
  const lines: HTMLDivElement[] = []

  const pipeline = (entryPoint: string, format: GPUTextureFormat, add: boolean) => {
    const key = `${entryPoint}|${format}|${add}`
    let p = pipelines.get(key)
    if (!p) {
      const one: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one', operation: 'add' }
      p = device.createRenderPipeline({
        layout: pipelineLayout,
        vertex: { module, entryPoint: 'vs' },
        fragment: { module, entryPoint, targets: [{ format, ...(add ? { blend: { color: one, alpha: one } } : {}) }] },
      })
      pipelines.set(key, p)
    }
    return p
  }

  const self: Passes = {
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
    image(name, w, h) {
      const iw = Math.max(1, Math.ceil(w))
      const ih = Math.max(1, Math.ceil(h))
      let t = images.get(name)
      if (!t || t.width !== iw || t.height !== ih) {
        t?.destroy()
        t = device.createTexture({ size: [iw, ih], format: FORMAT, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING })
        images.set(name, t)
      }
      return t
    },
    run(entry, inputs, target, uniforms, add = false) {
      if (count >= MAX_PASSES) throw new Error('한 프레임의 패스가 너무 많다')
      encoder ??= device.createCommandEncoder()
      const offset = count++ * STRIDE
      data.set(uniforms, offset / 4)
      const pass = encoder.beginRenderPass({
        colorAttachments: [{ view: (target ?? gpu.context.getCurrentTexture()).createView(), loadOp: add ? 'load' : 'clear', storeOp: 'store' }],
      })
      pass.setPipeline(pipeline(entry, target ? FORMAT : gpu.format, add))
      pass.setBindGroup(
        0,
        device.createBindGroup({
          layout,
          entries: [
            { binding: 0, resource: { buffer, size: STRIDE } },
            { binding: 1, resource: sampler },
            ...[0, 1, 2, 3].map((i) => ({ binding: 2 + i, resource: (inputs[i] ?? empty).createView() })),
          ],
        }),
        [offset],
      )
      pass.draw(3)
      pass.end()
    },
    submit() {
      if (!encoder) return
      device.queue.writeBuffer(buffer, 0, data, 0, (count * STRIDE) / 4)
      device.queue.submit([encoder.finish()])
      encoder = null
      count = 0
    },
    info(n, text, color = [0.9, 0.91, 0.94]) {
      let el = lines[n]
      if (!el) {
        el = document.createElement('div')
        overlay.appendChild(el)
        lines[n] = el
      }
      if (el.textContent !== text) el.textContent = text
      el.style.cssText =
        `position:absolute;left:10px;top:${(self.compact ? 42 : 48) + n * (self.compact ? 15 : 23)}px;padding:1px 6px;border-radius:4px;background:rgba(13,15,23,0.72);` +
        `font-size:${self.compact ? '0.66rem' : '0.82rem'};color:rgb(${color.map((c) => Math.round(c * 255)).join(',')});display:${text ? 'block' : 'none'}`
    },
    dispose() {
      overlay.remove()
      for (const t of images.values()) t.destroy()
      images.clear()
    },
  }
  return self
}
