// 도형 그림을 그리는 장들이 함께 쓰는 작은 그리기 도구.
// 선, 화살표, 원, 삼각형을 매 프레임 CPU 에서 삼각형으로 만들어 한 번에 그린다 (WebGPU 의 선은 1픽셀이라 두꺼운 선은 사각형으로 만든다).
// 글자는 캔버스 위에 얹은 HTML 로 보여 준다. 좌표는 모두 캔버스 픽셀이고 왼쪽 위가 (0, 0) 이다.

import type { GpuContext } from '../types'

export type Color = readonly [number, number, number, number?]

/** 장들이 함께 쓰는 색. */
export const COLORS = {
  bg: [0.05, 0.06, 0.09, 1],
  grid: [0.16, 0.18, 0.24, 1],
  axis: [0.32, 0.35, 0.44, 1],
  dim: [0.5, 0.53, 0.62, 1],
  text: [0.9, 0.91, 0.94, 1],
  red: [1.0, 0.45, 0.38, 1],
  green: [0.45, 0.85, 0.5, 1],
  blue: [0.4, 0.65, 1.0, 1],
  yellow: [1.0, 0.82, 0.4, 1],
  purple: [0.75, 0.55, 1.0, 1],
} as const satisfies Record<string, Color>

const SHADER = /* wgsl */ `
struct V { @builtin(position) pos: vec4f, @location(0) color: vec4f }
@vertex fn vs(@location(0) pos: vec2f, @location(1) color: vec4f) -> V { return V(vec4f(pos, 0.0, 1.0), color); }
@fragment fn fs(v: V) -> @location(0) vec4f { return vec4f(v.color.rgb * v.color.a, v.color.a); }
`
// 사진용: 색 자리에 (가로, 세로, _, 진하기)를 실어 보내고, 픽셀을 뭉개지 않고 네모 그대로 보여 준다
const IMAGE_SHADER = /* wgsl */ `
struct V { @builtin(position) pos: vec4f, @location(0) at: vec4f }
@group(0) @binding(0) var image: texture_2d<f32>;
@vertex fn vs(@location(0) pos: vec2f, @location(1) at: vec4f) -> V { return V(vec4f(pos, 0.0, 1.0), at); }
@fragment fn fs(v: V) -> @location(0) vec4f {
  let size = vec2f(textureDimensions(image));
  let c = textureLoad(image, vec2i(clamp(v.at.xy * size, vec2f(0.0), size - 1.0)), 0);
  let a = c.a * v.at.w;
  return vec4f(c.rgb * a, a);
}
`
const FLOATS_PER_VERTEX = 6

export interface Draw {
  /** 캔버스의 픽셀 크기. */
  readonly w: number
  readonly h: number
  /** CSS 픽셀 하나가 캔버스 픽셀 몇 개인가. 굵기와 반지름은 CSS 픽셀로 받는다. */
  readonly dpr: number
  /** 그림 칸이 낮을 때 (휴대폰의 세로 화면) true. 글자를 작게, 줄 간격을 좁게 쓴다. */
  readonly compact: boolean
  /** 포인터의 위치(캔버스 픽셀)와 눌림 상태. */
  readonly pointer: { x: number; y: number; down: boolean }
  begin(): void
  tri(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, c0: Color, c1?: Color, c2?: Color): void
  line(x0: number, y0: number, x1: number, y1: number, color: Color, width?: number): void
  /** points 는 [x0, y0, x1, y1, ...]. */
  polyline(points: readonly number[], color: Color, width?: number, closed?: boolean): void
  /** 꼭짓점들을 부채꼴로 이어 채운다 (볼록한 도형만). */
  fill(points: readonly number[], color: Color): void
  circle(x: number, y: number, radius: number, color: Color): void
  ring(x: number, y: number, radius: number, color: Color, width?: number): void
  arrow(x0: number, y0: number, x1: number, y1: number, color: Color, width?: number): void
  /** 글자. align 은 글자가 놓일 쪽: 'c' 가운데, 'l' 점의 오른쪽으로, 'r' 점의 왼쪽으로. */
  label(x: number, y: number, text: string, color?: Color, align?: 'c' | 'l' | 'r', size?: number): void
  /** 사진 한 장을 네모에 맞춰 그린다. rgba 는 픽셀마다 네 수(0~255). 같은 key 에 같은 배열을 주면 다시 올리지 않으니, 내용이 바뀌면 새 배열을 준다. */
  image(key: string, rgba: Uint8ClampedArray<ArrayBuffer>, w: number, h: number, box: { x: number; y: number; w: number; h: number }, alpha?: number): void
  end(): void
  dispose(): void
}

const css = (c: Color) => `rgb(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)})`

export function createDraw(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): Draw {
  const module = device.createShaderModule({ code: SHADER })
  const describe = (module: GPUShaderModule): GPURenderPipelineDescriptor => ({
    layout: 'auto',
    vertex: {
      module,
      entryPoint: 'vs',
      buffers: [
        {
          arrayStride: FLOATS_PER_VERTEX * 4,
          attributes: [
            { shaderLocation: 0, offset: 0, format: 'float32x2' },
            { shaderLocation: 1, offset: 8, format: 'float32x4' },
          ],
        },
      ],
    },
    fragment: {
      module,
      entryPoint: 'fs',
      targets: [
        {
          format: gpu.format,
          // 반투명한 면을 겹쳐 그릴 수 있게 섞는다 (색에 알파를 미리 곱해 둔 방식).
          blend: {
            color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
            alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
          },
        },
      ],
    },
    multisample: { count: 4 }, // 비스듬한 선의 계단을 줄인다
  })
  const pipeline = device.createRenderPipeline(describe(module))
  // 사진을 쓰는 장에서만 만든다
  let imagePipeline: GPURenderPipeline | null = null
  const images = new Map<string, { data: Uint8ClampedArray; texture: GPUTexture; group: GPUBindGroup }>()
  let shots: { first: number; group: GPUBindGroup }[] = [] // 이번 프레임에 그릴 사진과 그 자리 (몇 번째 꼭짓점부터인가)

  let data = new Float32Array(FLOATS_PER_VERTEX * 6000)
  let count = 0 // 지금까지 쌓은 float 수
  let buffer = device.createBuffer({ size: data.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST })
  let msaa: GPUTexture | null = null

  // 글자용 HTML. 프레임마다 필요한 만큼 꺼내 쓰고 남는 것은 숨긴다.
  const overlay = document.createElement('div')
  overlay.style.cssText =
    'position:absolute;inset:0;z-index:1;overflow:hidden;pointer-events:none;' +
    'font-size:0.82rem;font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap;' +
    'text-shadow:0 0 4px #0d0f17,0 0 4px #0d0f17'
  canvas.parentElement?.appendChild(overlay)
  const labels: HTMLDivElement[] = []
  let used = 0

  const pointer = { x: -1e6, y: -1e6, down: false }
  const move = (e: PointerEvent) => {
    const rect = canvas.getBoundingClientRect()
    pointer.x = ((e.clientX - rect.left) * canvas.width) / Math.max(1, rect.width)
    pointer.y = ((e.clientY - rect.top) * canvas.height) / Math.max(1, rect.height)
  }
  const down = (e: PointerEvent) => {
    move(e)
    pointer.down = true
    canvas.setPointerCapture(e.pointerId)
  }
  const up = () => {
    pointer.down = false
  }
  canvas.style.touchAction = 'none'
  canvas.addEventListener('pointerdown', down)
  canvas.addEventListener('pointermove', move)
  canvas.addEventListener('pointerup', up)
  canvas.addEventListener('pointercancel', up)

  const vertex = (x: number, y: number, c: Color) => {
    if (count + FLOATS_PER_VERTEX > data.length) {
      const bigger = new Float32Array(data.length * 2)
      bigger.set(data)
      data = bigger
    }
    data[count++] = (x / canvas.width) * 2 - 1
    data[count++] = 1 - (y / canvas.height) * 2
    data[count++] = c[0]
    data[count++] = c[1]
    data[count++] = c[2]
    data[count++] = c[3] ?? 1
  }

  const draw: Draw = {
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
    begin() {
      count = 0
      used = 0
      shots = []
      overlay.style.fontSize = draw.compact ? '0.66rem' : '0.82rem'
    },
    tri(x0, y0, x1, y1, x2, y2, c0, c1 = c0, c2 = c0) {
      vertex(x0, y0, c0)
      vertex(x1, y1, c1)
      vertex(x2, y2, c2)
    },
    line(x0, y0, x1, y1, color, width = 2) {
      const dx = x1 - x0
      const dy = y1 - y0
      const len = Math.hypot(dx, dy)
      if (len < 1e-6) return
      const half = (width * draw.dpr) / 2
      const nx = (-dy / len) * half
      const ny = (dx / len) * half
      draw.tri(x0 + nx, y0 + ny, x0 - nx, y0 - ny, x1 + nx, y1 + ny, color)
      draw.tri(x1 + nx, y1 + ny, x0 - nx, y0 - ny, x1 - nx, y1 - ny, color)
    },
    polyline(points, color, width = 2, closed = false) {
      const n = points.length / 2
      for (let i = 0; i + 1 < n; i++) draw.line(points[i * 2]!, points[i * 2 + 1]!, points[i * 2 + 2]!, points[i * 2 + 3]!, color, width)
      if (closed && n > 2) draw.line(points[n * 2 - 2]!, points[n * 2 - 1]!, points[0]!, points[1]!, color, width)
    },
    fill(points, color) {
      for (let i = 1; i + 1 < points.length / 2; i++) {
        draw.tri(points[0]!, points[1]!, points[i * 2]!, points[i * 2 + 1]!, points[i * 2 + 2]!, points[i * 2 + 3]!, color)
      }
    },
    circle(x, y, radius, color) {
      const r = radius * draw.dpr
      const steps = 24
      for (let i = 0; i < steps; i++) {
        const a0 = (i / steps) * Math.PI * 2
        const a1 = ((i + 1) / steps) * Math.PI * 2
        draw.tri(x, y, x + Math.cos(a0) * r, y + Math.sin(a0) * r, x + Math.cos(a1) * r, y + Math.sin(a1) * r, color)
      }
    },
    ring(x, y, radius, color, width = 2) {
      const r = radius * draw.dpr
      const steps = 48
      for (let i = 0; i < steps; i++) {
        const a0 = (i / steps) * Math.PI * 2
        const a1 = ((i + 1) / steps) * Math.PI * 2
        draw.line(x + Math.cos(a0) * r, y + Math.sin(a0) * r, x + Math.cos(a1) * r, y + Math.sin(a1) * r, color, width)
      }
    },
    arrow(x0, y0, x1, y1, color, width = 3) {
      const dx = x1 - x0
      const dy = y1 - y0
      const len = Math.hypot(dx, dy)
      if (len < 1e-6) return
      const ux = dx / len
      const uy = dy / len
      const head = Math.min(len, width * 4 * draw.dpr) // 화살촉의 길이
      const bx = x1 - ux * head
      const by = y1 - uy * head
      draw.line(x0, y0, bx, by, color, width)
      const side = head * 0.5
      draw.tri(x1, y1, bx - uy * side, by + ux * side, bx + uy * side, by - ux * side, color)
    },
    label(x, y, text, color = COLORS.text, align = 'c', size = 1) {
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
      el.style.fontSize = size === 1 ? '' : `${size}em`
      const shift = align === 'c' ? '-50%' : align === 'r' ? '-100%' : '0'
      el.style.transform = `translate(${x / draw.dpr}px, ${y / draw.dpr}px) translate(${shift}, -50%)`
    },
    image(key, rgba, w, h, b, alpha = 1) {
      imagePipeline ??= device.createRenderPipeline(describe(device.createShaderModule({ code: IMAGE_SHADER })))
      let kept = images.get(key)
      if (!kept || kept.texture.width !== w || kept.texture.height !== h) {
        kept?.texture.destroy()
        const texture = device.createTexture({ size: [w, h], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST })
        const group = device.createBindGroup({ layout: imagePipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: texture.createView() }] })
        kept = { data: new Uint8ClampedArray(), texture, group }
        images.set(key, kept)
      }
      if (kept.data !== rgba) {
        device.queue.writeTexture({ texture: kept.texture }, rgba, { bytesPerRow: w * 4 }, [w, h])
        kept.data = rgba
      }
      shots.push({ first: count / FLOATS_PER_VERTEX, group: kept.group })
      const [x1, y1] = [b.x + b.w, b.y + b.h]
      const corner = (u: number, v: number): Color => [u, v, 0, alpha]
      draw.tri(b.x, b.y, x1, b.y, x1, y1, corner(0, 0), corner(1, 0), corner(1, 1))
      draw.tri(b.x, b.y, x1, y1, b.x, y1, corner(0, 0), corner(1, 1), corner(0, 1))
    },
    end() {
      for (let i = used; i < labels.length; i++) labels[i]!.style.display = 'none'

      if (buffer.size < count * 4) {
        buffer.destroy()
        buffer = device.createBuffer({ size: data.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST })
      }
      device.queue.writeBuffer(buffer, 0, data, 0, count)
      if (!msaa || msaa.width !== canvas.width || msaa.height !== canvas.height) {
        msaa?.destroy()
        msaa = device.createTexture({
          size: [canvas.width, canvas.height],
          sampleCount: 4,
          format: gpu.format,
          usage: GPUTextureUsage.RENDER_ATTACHMENT,
        })
      }
      const encoder = device.createCommandEncoder()
      const bg = COLORS.bg
      const pass = encoder.beginRenderPass({
        colorAttachments: [
          {
            view: msaa.createView(),
            resolveTarget: gpu.context.getCurrentTexture().createView(),
            clearValue: { r: bg[0], g: bg[1], b: bg[2], a: 1 },
            loadOp: 'clear',
            storeOp: 'discard',
          },
        ],
      })
      pass.setPipeline(pipeline)
      pass.setVertexBuffer(0, buffer)
      // 그린 차례대로: 사진을 만날 때마다 파이프라인을 바꿨다가 돌아온다
      let from = 0
      for (const shot of shots) {
        if (shot.first > from) pass.draw(shot.first - from, 1, from)
        pass.setPipeline(imagePipeline!)
        pass.setBindGroup(0, shot.group)
        pass.draw(6, 1, shot.first)
        pass.setPipeline(pipeline)
        from = shot.first + 6
      }
      pass.draw(count / FLOATS_PER_VERTEX - from, 1, from)
      pass.end()
      device.queue.submit([encoder.finish()])
    },
    dispose() {
      canvas.removeEventListener('pointerdown', down)
      canvas.removeEventListener('pointermove', move)
      canvas.removeEventListener('pointerup', up)
      canvas.removeEventListener('pointercancel', up)
      overlay.remove()
      msaa?.destroy()
      buffer.destroy()
      for (const kept of images.values()) kept.texture.destroy()
    },
  }
  return draw
}
