// 피킹 장의 입체 장면을 그리는 곳.
//   보이는 그림: 색과 깊이 (4배 MSAA)
//   번호 그림: 같은 장면을 물체의 번호로 칠한 화면 밖의 그림 (r32uint). 손가락 둘레의 픽셀 몇 개만 읽어 온다
// 그 위에 2D 캔버스를 한 장 얹어 동그라미와 십자 같은 표시를 그린다.

import type { GpuContext } from '../types'

const SHADER = /* wgsl */ `
struct U { camera: mat4x4f, light: vec4f, eye: vec4f, mark: vec4f }
@group(0) @binding(0) var<uniform> u: U;
struct V { @builtin(position) at: vec4f, @location(0) p: vec3f, @location(1) n: vec3f, @location(2) color: vec3f, @location(3) @interpolate(flat) id: u32 }
@vertex fn vs(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) color: vec3f, @location(3) id: f32) -> V {
  return V(u.camera * vec4f(p, 1), p, n, color, u32(id));
}
// 번호마다 서로 다른 색 (번호 그림을 눈으로 보려고)
fn tag(id: u32) -> vec3f {
  let h = f32(id) * 0.618034;
  return 0.55 + 0.45 * cos(6.2832 * (vec3f(h) + vec3f(0.0, 0.33, 0.67)));
}
@fragment fn shade(v: V) -> @location(0) vec4f {
  if (u.mark.z > 0.5) { return vec4f(select(vec3f(0.03), tag(v.id), v.id > 0u), 1); }
  let n = normalize(v.n);
  let d = max(0.0, dot(n, u.light.xyz));
  var c = v.color * (0.28 + 0.78 * d) + vec3f(0.03, 0.05, 0.1) * max(0.0, -n.y);
  let rim = pow(1.0 - max(0.0, dot(n, normalize(u.eye.xyz - v.p))), 2.5);
  if (f32(v.id) == u.mark.x) { c = mix(c, vec3f(1.0, 0.95, 0.75), 0.35) + rim * vec3f(1.0, 0.85, 0.4); }       // 고른 것
  else if (f32(v.id) == u.mark.y) { c = c + rim * vec3f(0.45, 0.6, 0.9); }                                     // 가리키는 것
  return vec4f(pow(c, vec3f(0.92)), 1);
}
// 색 대신 번호를 그대로 적는다
@fragment fn number(v: V) -> @location(0) u32 { return v.id; }
`
const UNIFORM_FLOATS = 28
const STRIDE = 40
const ROW = 256 // 텍스처를 버퍼로 옮길 때 한 줄의 바이트 수는 256의 배수여야 한다

export interface Shot {
  camera: readonly number[]
  eye: readonly number[]
  /** 고른 물체의 번호, 가리키는 물체의 번호 (없으면 0). */
  picked: number
  hover: number
  /** 번호 그림을 보여 줄까. */
  numbers: boolean
}
export interface Stage {
  readonly w: number
  readonly h: number
  readonly dpr: number
  /** 포인터의 자리(캔버스 픽셀), 눌림, 지난 프레임부터 끈 거리. tapped 는 끌지 않고 뗀 그 프레임에만 true. */
  readonly pointer: { x: number; y: number; down: boolean; dx: number; dy: number; tapped: boolean; pressed: boolean }
  /** 표시를 그릴 2D 캔버스. 좌표는 캔버스 픽셀이다. */
  readonly pen: CanvasRenderingContext2D
  /** 꼭짓점마다 자리 셋, 법선 셋, 색 셋, 번호 하나. */
  mesh(data: Float32Array): void
  draw(shot: Shot): void
  /** (x, y) 둘레 reach 픽셀 안의 번호를 읽어 달라고 한다. 답은 조금 뒤에 found 로 온다. */
  ask(shot: Shot, x: number, y: number, reach: number): void
  /** 마지막으로 읽어 온 답: 가장 가까운 픽셀에 적힌 번호와 그 픽셀까지의 거리. 읽은 픽셀 수. */
  readonly found: { id: number; far: number; pixels: number; frames: number } | null
  info(n: number, text: string, color?: readonly number[]): void
  dispose(): void
}

export function createStage(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): Stage {
  const module = device.createShaderModule({ code: SHADER })
  const groupLayout = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: {} }] })
  const layout = device.createPipelineLayout({ bindGroupLayouts: [groupLayout] })
  const vertex: GPUVertexState = {
    module,
    entryPoint: 'vs',
    buffers: [{ arrayStride: STRIDE, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x3' }, { shaderLocation: 2, offset: 24, format: 'float32x3' }, { shaderLocation: 3, offset: 36, format: 'float32' }] }],
  }
  const depthStencil: GPUDepthStencilState = { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less' }
  const seen = device.createRenderPipeline({ layout, vertex, fragment: { module, entryPoint: 'shade', targets: [{ format: gpu.format }] }, depthStencil, multisample: { count: 4 } })
  // 번호는 섞을 수도 여러 표본으로 나눌 수도 없다: 픽셀 하나에 번호 하나
  const numbered = device.createRenderPipeline({ layout, vertex, fragment: { module, entryPoint: 'number', targets: [{ format: 'r32uint' }] }, depthStencil })

  const uniforms = new Float32Array(UNIFORM_FLOATS)
  const uniformBuffer = device.createBuffer({ size: uniforms.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST })
  const group = device.createBindGroup({ layout: groupLayout, entries: [{ binding: 0, resource: { buffer: uniformBuffer } }] })
  let meshBuffer: GPUBuffer | null = null
  let meshCount = 0
  let color: GPUTexture | null = null
  let depth: GPUTexture | null = null
  let ids: GPUTexture | null = null
  let idDepth: GPUTexture | null = null
  const readBuffer = device.createBuffer({ size: ROW * 64, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ })
  let busy = false
  let asked = 0
  let frames = 0
  let found: Stage['found'] = null
  let gone = false

  const holder = canvas.parentElement
  const overlay = document.createElement('div')
  overlay.style.cssText =
    'position:absolute;inset:0;z-index:1;overflow:hidden;pointer-events:none;' +
    'font-size:0.82rem;font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap;' +
    'text-shadow:0 0 4px #0d0f17,0 0 4px #0d0f17,0 0 2px #0d0f17'
  const sheet = document.createElement('canvas')
  sheet.style.cssText = 'position:absolute;inset:0;width:100%;height:100%'
  overlay.appendChild(sheet)
  holder?.appendChild(overlay)
  const pen = sheet.getContext('2d')!
  const lines: HTMLDivElement[] = []

  const pointer = { x: -1e6, y: -1e6, down: false, dx: 0, dy: 0, tapped: false, pressed: false }
  let [lastX, lastY, travel] = [0, 0, 0]
  const scale = () => canvas.width / Math.max(1, canvas.getBoundingClientRect().width)
  const place = (e: PointerEvent) => {
    const rect = canvas.getBoundingClientRect()
    pointer.x = (e.clientX - rect.left) * scale()
    pointer.y = (e.clientY - rect.top) * scale()
  }
  const down = (e: PointerEvent) => {
    place(e)
    pointer.down = pointer.pressed = true
    ;[lastX, lastY, travel] = [e.clientX, e.clientY, 0]
    canvas.setPointerCapture(e.pointerId)
  }
  const move = (e: PointerEvent) => {
    place(e)
    if (!pointer.down) return
    pointer.dx += (e.clientX - lastX) * scale()
    pointer.dy += (e.clientY - lastY) * scale()
    travel += Math.hypot(e.clientX - lastX, e.clientY - lastY)
    ;[lastX, lastY] = [e.clientX, e.clientY]
  }
  const up = () => {
    if (pointer.down && travel < 6) pointer.tapped = true // 거의 움직이지 않고 뗐으면 끌기가 아니라 누르기다
    pointer.down = false
  }
  canvas.style.touchAction = 'none'
  canvas.addEventListener('pointerdown', down)
  canvas.addEventListener('pointermove', move)
  canvas.addEventListener('pointerup', up)
  canvas.addEventListener('pointercancel', up)

  const load = (shot: Shot) => {
    uniforms.set(shot.camera, 0)
    uniforms.set([0.5, 0.75, 0.45, 0], 16)
    uniforms.set([...shot.eye, 0], 20)
    uniforms.set([shot.picked, shot.hover, shot.numbers ? 1 : 0, 0], 24)
    device.queue.writeBuffer(uniformBuffer, 0, uniforms)
  }
  const texture = (format: GPUTextureFormat, sampleCount: number, usage = GPUTextureUsage.RENDER_ATTACHMENT) => device.createTexture({ size: [canvas.width, canvas.height], sampleCount, format, usage })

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
    pointer,
    pen,
    get found() {
      return found
    },
    mesh(data) {
      meshBuffer?.destroy()
      meshBuffer = device.createBuffer({ size: data.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST })
      device.queue.writeBuffer(meshBuffer, 0, data as Float32Array<ArrayBuffer>)
      meshCount = data.byteLength / STRIDE
    },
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
      line.style.top = `${(small ? 49 : 48) + n * (small ? 17 : 22) - 9}px`
      line.style.fontSize = small ? '0.7rem' : ''
      line.style.color = `rgb(${c.map((v) => Math.round(v * 255)).join()})`
      if (line.textContent !== text) line.textContent = text
    },
    draw(shot) {
      frames++
      load(shot)
      if (!color || !depth || color.width !== canvas.width || color.height !== canvas.height) {
        color?.destroy()
        depth?.destroy()
        color = texture(gpu.format, 4)
        depth = texture('depth24plus', 4)
      }
      const encoder = device.createCommandEncoder()
      const pass = encoder.beginRenderPass({
        colorAttachments: [{ view: color.createView(), resolveTarget: gpu.context.getCurrentTexture().createView(), clearValue: { r: 0.05, g: 0.06, b: 0.09, a: 1 }, loadOp: 'clear', storeOp: 'discard' }],
        depthStencilAttachment: { view: depth.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' },
      })
      if (meshBuffer) {
        pass.setPipeline(seen)
        pass.setBindGroup(0, group)
        pass.setVertexBuffer(0, meshBuffer)
        pass.draw(meshCount)
      }
      pass.end()
      device.queue.submit([encoder.finish()])
      pointer.dx = pointer.dy = 0
      pointer.tapped = pointer.pressed = false
    },
    ask(shot, x, y, reach) {
      if (busy || !meshBuffer) return // 앞의 답이 아직 안 왔다
      load(shot)
      if (!ids || !idDepth || ids.width !== canvas.width || ids.height !== canvas.height) {
        ids?.destroy()
        idDepth?.destroy()
        ids = texture('r32uint', 1, GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC)
        idDepth = texture('depth24plus', 1)
      }
      const encoder = device.createCommandEncoder()
      const pass = encoder.beginRenderPass({
        colorAttachments: [{ view: ids.createView(), clearValue: { r: 0, g: 0, b: 0, a: 0 }, loadOp: 'clear', storeOp: 'store' }],
        depthStencilAttachment: { view: idDepth.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' },
      })
      pass.setPipeline(numbered)
      pass.setBindGroup(0, group)
      pass.setVertexBuffer(0, meshBuffer)
      pass.draw(meshCount)
      pass.end()
      // 손가락 둘레의 작은 네모만 버퍼로 옮긴다
      const [cx, cy] = [Math.floor(x), Math.floor(y)]
      const [x0, y0] = [Math.max(0, cx - reach), Math.max(0, cy - reach)]
      const [w, h] = [Math.min(canvas.width, cx + reach + 1) - x0, Math.min(canvas.height, cy + reach + 1) - y0]
      if (w <= 0 || h <= 0 || cx < 0 || cy < 0) return
      encoder.copyTextureToBuffer({ texture: ids, origin: [x0, y0] }, { buffer: readBuffer, bytesPerRow: ROW, rowsPerImage: h }, [w, h])
      device.queue.submit([encoder.finish()])
      busy = true
      asked = frames
      // 답은 바로 오지 않는다. GPU 가 그리기를 끝내고 버퍼를 내줄 때까지 기다린다
      readBuffer.mapAsync(GPUMapMode.READ, 0, ROW * h).then(() => {
        if (gone) return
        const data = new Uint32Array(readBuffer.getMappedRange(0, ROW * h))
        let best = { id: 0, far: Infinity, pixels: w * h, frames: frames - asked }
        for (let j = 0; j < h; j++)
          for (let i = 0; i < w; i++) {
            const id = data[j * (ROW / 4) + i]!
            const far = Math.hypot(x0 + i - cx, y0 + j - cy)
            if (id && far < best.far) best = { ...best, id, far }
          }
        found = best
        readBuffer.unmap()
        busy = false
      }, () => undefined) // 장을 떠나 기기가 사라지면 답은 오지 않는다
    },
    dispose() {
      gone = true
      canvas.removeEventListener('pointerdown', down)
      canvas.removeEventListener('pointermove', move)
      canvas.removeEventListener('pointerup', up)
      canvas.removeEventListener('pointercancel', up)
      overlay.remove()
      for (const t of [color, depth, ids, idDepth]) t?.destroy()
      uniformBuffer.destroy()
      meshBuffer?.destroy()
      if (!busy) readBuffer.destroy()
    },
  }
}
