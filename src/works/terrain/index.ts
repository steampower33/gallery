// 지형: 노이즈로 산을 세우고, 물로 깎고, 가까운 곳만 촘촘하게 그린다.
//   erode.wgsl  처음의 땅과 물 침식 (글 끝에 실린다)
//   store.wgsl, half.wgsl  깎은 땅을 그림으로, 그 그림을 반씩 줄이기
//   land.wgsl   고리 모양 격자, 색칠, 안개
//   index.ts    패스의 순서, 카메라
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { cameraMatrix } from '../_shared/solid'
import erodeCode from './erode.wgsl?raw'
import halfCode from './half.wgsl?raw'
import landCode from './land.wgsl?raw'
import storeCode from './store.wgsl?raw'
import notesHtml from './notes.md'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{shader}}', () => escapeHtml(erodeCode.trim()))

const values = {
  octaves: 9, ridge: 0.75, warp: 1, tall: 1, age: 2400, speed: 60, paint: 1, tri: 1, fog: 1, view: 0, morph: 1, coarse: 0, shadow: 1, snow: 0.62, block: 0, fly: 1, height: 260, sun: 28,
}

export const params: readonly ParamDef[] = [
  { key: 'octaves', label: '겹치는 노이즈의 수', min: 1, max: 9, step: 1, value: values.octaves },
  { key: 'ridge', label: '능선 세우기', min: 0, max: 1, step: 0.05, value: values.ridge },
  { key: 'warp', label: '구불구불하게 비틀기', min: 0, max: 2, step: 0.1, value: values.warp },
  { key: 'tall', label: '산의 높이 (배)', min: 0.2, max: 3, step: 0.1, value: values.tall },
  { key: 'age', label: '깎은 걸음 수', min: 0, max: 4000, step: 100, value: values.age },
  { key: 'speed', label: '한 프레임에 깎는 걸음', min: 1, max: 60, step: 1, value: values.speed },
  { key: 'paint', label: '색 (-1 바위 그림만 · 0 찰흙 · 1 바위, 풀, 눈)', min: -1, max: 1, step: 1, value: values.paint },
  { key: 'snow', label: '눈이 시작되는 높이', min: 0.2, max: 1, step: 0.02, value: values.snow },
  { key: 'tri', label: '바위 그림을 세 방향에서', min: 0, max: 1, step: 1, value: values.tri },
  { key: 'shadow', label: '산 그림자', min: 0, max: 1, step: 1, value: values.shadow },
  { key: 'fog', label: '안개', min: 0, max: 3, step: 0.1, value: values.fog },
  { key: 'view', label: '보기 (0 그림 · 1 고리의 색과 삼각형 · 2 삼각형)', min: 0, max: 2, step: 1, value: values.view },
  { key: 'coarse', label: '칸 키우기 (두 배씩)', min: 0, max: 4, step: 1, value: values.coarse },
  { key: 'morph', label: '고리 사이를 스르르 잇기', min: 0, max: 1, step: 1, value: values.morph },
  { key: 'block', label: '땅덩이만 잘라 보기', min: 0, max: 1, step: 1, value: values.block },
  { key: 'height', label: '땅에서의 높이 (미터)', min: 30, max: 2000, step: 10, value: values.height },
  { key: 'fly', label: '날아가기', min: 0, max: 1, step: 1, value: values.fly },
  { key: 'sun', label: '해의 높이 (도)', min: 8, max: 70, step: 1, value: values.sun },
]

const SLAB = { block: 1, sun: 35 }
// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: { height: 480, tall: 1.4, snow: 0.5 }, // 산 위를 날다
  grid: { ...SLAB, view: 2, coarse: 3, paint: 0 }, // 높이를 적은 지도
  octaves: { ...SLAB, octaves: 1, ridge: 0, warp: 0, age: 0, paint: 0 }, // 노이즈를 겹친다
  ridge: { ...SLAB, ridge: 0, age: 0, paint: 0 }, // 능선
  erosion: { ...SLAB, age: 4000, speed: 4, paint: 0 }, // 물이 깎는다
  paint: { ...SLAB }, // 가파르기와 높이로 색칠
  stretch: { tri: 0, paint: -1, fly: 0, height: 60, shadow: 0, tall: 2.6 }, // 늘어난 바위
  rings: { view: 1, height: 420, fly: 1, shadow: 0 }, // 고리 모양 격자
  cracks: { view: 1, morph: 0, height: 200, fly: 1, shadow: 0 }, // 벌어진 틈
  morph: { view: 2, height: 200, paint: 0, shadow: 0 }, // 스르르 잇기
  air: { fog: 0, sun: 16, height: 480, tall: 1.4, snow: 0.5 }, // 안개와 그림자
  free: {},
}

export function setParam(key: string, value: number): void {
  if (!(key in values)) return
  const k = key as keyof typeof values
  if (values[k] !== value && ['octaves', 'ridge', 'warp'].includes(key)) done = -1
  if (key === 'age' && value < done) done = -1
  values[k] = value
}

const EXTENT = 6144 // 지도 한 변 (미터)
const RING = 64
let N = 512
let done = -1 // 지금까지 깎은 걸음 수. -1 이면 땅부터 새로 만든다

let deviceRef: GPUDevice | null = null
let gpuRef: GpuContext | null = null
let canvasRef: HTMLCanvasElement | null = null
let erode: Record<'seed' | 'dig' | 'settle', GPUComputePipeline> | null = null
let storing: GPUComputePipeline | null = null
let halving: GPUComputePipeline | null = null
let render: Record<'rings' | 'slab' | 'side' | 'above', GPURenderPipeline> | null = null
let buffers: GPUBuffer[] = []
let uniform: GPUBuffer | null = null
let settings: GPUBuffer | null = null
let read: GPUBuffer | null = null
let textures: GPUTexture[] = []
let groups: { erode: GPUBindGroup; store: GPUBindGroup; halves: GPUBindGroup[]; render: GPUBindGroup } | null = null
let sized: { w: number; h: number; color: GPUTexture; depth: GPUTexture } | null = null
let ground: Float32Array | null = null
let busy = false
let overlay: HTMLDivElement | null = null
let release: (() => void) | null = null
let yaw = 0
let pitch = 0
let last = 0
let gone = 0
let turned = 0
let level = 0
const PEEK = 3 // 카메라의 높이를 정하려고 읽어 오는 줄인 지도

/** 이음매 없이 이어지는 바위 그림. */
function rockImage(size: number): Uint8Array<ArrayBuffer> {
  const hash = (x: number, y: number, s: number) => {
    let h = (x * 374761393 + y * 668265263 + s * 1274126177) | 0
    h = Math.imul(h ^ (h >>> 13), 1274126177)
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296
  }
  const noise = (x: number, y: number, p: number, s: number) => {
    const [i, j] = [Math.floor(x), Math.floor(y)]
    const f = (t: number) => t * t * (3 - 2 * t)
    const [u, v] = [f(x - i), f(y - j)]
    const g = (a: number, b: number) => hash(((a % p) + p) % p, ((b % p) + p) % p, s)
    return (g(i, j) * (1 - u) + g(i + 1, j) * u) * (1 - v) + (g(i, j + 1) * (1 - u) + g(i + 1, j + 1) * u) * v
  }
  const out = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const [u, v] = [x / size, y / size]
      let n = 0
      for (let o = 0, a = 0.5, p = 5; o < 6; o++, a *= 0.5, p *= 2) n += a * noise(u * p, v * p, p, o)
      // 두 노이즈의 경계를 따라가는 금
      let crack = 1
      for (const [p, s] of [[7, 20], [13, 30]] as const) {
        const w = noise(u * p, v * p, p, s) * 0.65 + noise(u * p * 3, v * p * 3, p * 3, s + 1) * 0.35
        crack = Math.min(crack, Math.abs(w - 0.5) * 22)
      }
      const k = (0.25 + n * 0.75) * (0.6 + 0.4 * Math.min(1, crack))
      out.set([Math.min(255, k * 262), Math.min(255, k * 252), Math.min(255, k * 238), 255], (y * size + x) * 4)
    }
  return out
}

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  deviceRef = device
  gpuRef = gpu
  canvasRef = canvas
  N = Math.min(window.innerWidth, window.innerHeight) < 600 ? 256 : 512
  const levels = Math.log2(N) - 1
  const B = GPUBufferUsage
  const T = GPUTextureUsage
  buffers = [0, 1].map(() => device.createBuffer({ size: N * N * 16, usage: B.STORAGE }))
  uniform = device.createBuffer({ size: 64 + 16 * 9, usage: B.UNIFORM | B.COPY_DST })
  settings = device.createBuffer({ size: 32, usage: B.UNIFORM | B.COPY_DST })
  const map = (format: GPUTextureFormat, extra = 0) => device.createTexture({ size: [N, N], format, mipLevelCount: levels, usage: T.TEXTURE_BINDING | T.STORAGE_BINDING | extra })
  const S = 256
  const stone = device.createTexture({ size: [S, S], format: 'rgba8unorm', mipLevelCount: 9, usage: T.TEXTURE_BINDING | T.COPY_DST })
  let image = rockImage(S)
  for (let l = 0, s = S; l < 9; l++, s >>= 1) {
    device.queue.writeTexture({ texture: stone, mipLevel: l }, image, { bytesPerRow: s * 4 }, [s, s])
    if (s === 1) break
    const n = s >> 1
    const next = new Uint8Array(n * n * 4)
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) for (let c = 0; c < 4; c++) {
      const at = (i: number, j: number) => image[((y * 2 + j) * s + x * 2 + i) * 4 + c]!
      next[(y * n + x) * 4 + c] = (at(0, 0) + at(1, 0) + at(0, 1) + at(1, 1)) / 4
    }
    image = next
  }
  textures = [map('r32float', T.COPY_SRC), map('rgba16float'), stone]
  const peek = N >> PEEK
  read = device.createBuffer({ size: Math.max(256, peek * 4) * peek, usage: B.MAP_READ | B.COPY_DST })

  const module = (code: string) => device.createShaderModule({ code: code.replaceAll('__N__', String(N)).replaceAll('__TALL__', (N * 0.19).toFixed(3)) })
  const C = GPUShaderStage.COMPUTE
  const erodeLayout = device.createBindGroupLayout({
    entries: [{ binding: 0, visibility: C, buffer: {} }, ...[1, 2].map((binding) => ({ binding, visibility: C, buffer: { type: 'storage' as const } }))],
  })
  const erodeModule = module(erodeCode)
  const layout = device.createPipelineLayout({ bindGroupLayouts: [erodeLayout] })
  const pipe = (entryPoint: string) => device.createComputePipeline({ layout, compute: { module: erodeModule, entryPoint } })
  erode = { seed: pipe('seed'), dig: pipe('dig'), settle: pipe('settle') }
  storing = device.createComputePipeline({ layout: 'auto', compute: { module: module(storeCode), entryPoint: 'main' } })
  halving = device.createComputePipeline({ layout: 'auto', compute: { module: module(halfCode), entryPoint: 'main' } })
  const VF = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT
  const drawLayout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: VF, buffer: {} },
      { binding: 1, visibility: VF, sampler: {} },
      { binding: 2, visibility: VF, texture: { sampleType: 'unfilterable-float' } },
      { binding: 3, visibility: VF, texture: {} },
      { binding: 4, visibility: VF, texture: {} },
    ],
  })
  const drawModule = module(landCode)
  const draw = (vs: string, fs: string, write = true) =>
    device.createRenderPipeline({
      layout: device.createPipelineLayout({ bindGroupLayouts: [drawLayout] }),
      vertex: { module: drawModule, entryPoint: vs },
      fragment: { module: drawModule, entryPoint: fs, targets: [{ format: gpu.format }] },
      depthStencil: { format: 'depth24plus', depthWriteEnabled: write, depthCompare: write ? 'less' : 'less-equal' },
      multisample: { count: 4 },
    })
  render = { rings: draw('rings', 'ground'), slab: draw('slab', 'ground'), side: draw('side', 'wall'), above: draw('full', 'above', false) }
  const bind = (l: GPUBindGroupLayout, list: GPUBindingResource[]) => device.createBindGroup({ layout: l, entries: list.map((resource, binding) => ({ binding, resource })) })
  const at = (t: GPUTexture, l: number) => t.createView({ baseMipLevel: l, mipLevelCount: 1 })
  const [heights, shapes] = textures as [GPUTexture, GPUTexture, GPUTexture]
  groups = {
    erode: bind(erodeLayout, [{ buffer: settings }, ...buffers.map((buffer) => ({ buffer }))]),
    store: bind(storing.getBindGroupLayout(0), [{ buffer: buffers[0]! }, at(heights, 0), at(shapes, 0)]),
    halves: Array.from({ length: levels - 1 }, (_, i) => bind(halving!.getBindGroupLayout(0), [at(heights, i), at(shapes, i), at(heights, i + 1), at(shapes, i + 1)])),
    render: bind(drawLayout, [
      { buffer: uniform },
      device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', addressModeU: 'repeat', addressModeV: 'repeat', maxAnisotropy: 8 }),
      ...textures.map((t) => t.createView()),
    ]),
  }

  overlay = document.createElement('div')
  overlay.style.cssText = 'position:absolute;left:14px;top:42px;z-index:1;pointer-events:none;font-size:0.8rem;font-weight:600;line-height:1.6;color:#fff;text-shadow:0 0 4px #14202c,0 0 4px #14202c,0 0 2px #14202c;white-space:pre'
  canvas.parentElement?.appendChild(overlay)
  let held = { x: 0, y: 0 }
  const move = (e: PointerEvent) => {
    if (e.type === 'pointermove' && e.buttons !== 0) {
      const r = canvas.getBoundingClientRect()
      const m = Math.min(r.width, r.height)
      yaw += ((e.clientX - held.x) / m) * (values.block ? -3 : -1.4)
      pitch = Math.max(-0.5, Math.min(0.8, pitch + ((e.clientY - held.y) / m) * (values.block ? 2 : -1)))
    }
    held = { x: e.clientX, y: e.clientY }
  }
  canvas.style.touchAction = 'none'
  canvas.addEventListener('pointerdown', move)
  canvas.addEventListener('pointermove', move)
  release = () => {
    canvas.removeEventListener('pointerdown', move)
    canvas.removeEventListener('pointermove', move)
  }
  done = -1
  sized = null
  ground = null
  busy = false
  yaw = pitch = last = gone = turned = level = 0
}

function groundAt(x: number, z: number): number {
  if (!ground) return 500
  const n = N >> PEEK
  const row = Math.max(64, n)
  const wrap = (v: number) => ((Math.floor((v / EXTENT) * n) % n) + n) % n
  let high = 0
  for (const [i, j] of [[0, 0], [1, 0], [0, 1], [-1, 0], [0, -1]] as const) high = Math.max(high, ground[((wrap(z) + j + n) % n) * row + ((wrap(x) + i + n) % n)]!)
  return high * (EXTENT / N) * values.tall
}

export function frame(time: number): void {
  if (!deviceRef || !gpuRef || !canvasRef || !erode || !storing || !halving || !render || !groups || !uniform || !settings || !read) return
  const device = deviceRef
  const dt = Math.max(0, Math.min(time - last, 0.05))
  last = time
  if (values.fly === 1) gone += dt * 55
  turned += dt
  const { width: w, height: h } = canvasRef
  if (!sized || sized.w !== w || sized.h !== h) {
    sized?.color.destroy()
    sized?.depth.destroy()
    const t = (format: GPUTextureFormat) => device.createTexture({ size: [w, h], format, sampleCount: 4, usage: GPUTextureUsage.RENDER_ATTACHMENT })
    sized = { w, h, color: t(gpuRef.format), depth: t('depth24plus') }
  }
  const encoder = device.createCommandEncoder()
  const before = done
  const cells = N / 8
  if (done < values.age) {
    device.queue.writeBuffer(settings, 0, new Float32Array([values.octaves, values.ridge, values.warp, N * 0.19, 0.02, 0.003, 0.08, 0]))
    const pass = encoder.beginComputePass()
    pass.setBindGroup(0, groups.erode)
    const run = (p: GPUComputePipeline, x = cells) => {
      pass.setPipeline(p)
      pass.dispatchWorkgroups(x, x)
    }
    if (done < 0) {
      run(erode.seed)
      done = 0
    }
    for (let i = 0; i < values.speed && done < values.age; i++, done++) {
      run(erode.dig)
      run(erode.settle)
    }
    pass.setBindGroup(0, groups.store)
    run(storing)
    groups.halves.forEach((g, i) => {
      pass.setBindGroup(0, g)
      run(halving!, Math.max(1, Math.ceil((N >> (i + 1)) / 8)))
    })
    pass.end()
  }
  const peek = !busy && (before !== done || !ground)
  const n = N >> PEEK
  if (peek) encoder.copyTextureToBuffer({ texture: textures[0]!, mipLevel: PEEK }, { buffer: read, bytesPerRow: Math.max(256, n * 4) }, [n, n])

  const wide = w / h
  const block = values.block === 1
  const tan = block ? 0.3 : 0.5
  let eye: number[]
  let target: number[]
  const near = block ? 500 : 8
  if (block) {
    const far = 11000 * Math.max(1, 1.25 / wide)
    const a = yaw + 0.55 + turned * 0.05
    const b = pitch + 0.52
    target = [0, 100, 0]
    eye = [Math.sin(a) * Math.cos(b) * far, Math.sin(b) * far + 100, Math.cos(a) * Math.cos(b) * far]
  } else {
    const [x, z] = [1500 + gone * 0.35, 900 + gone]
    let want = 0
    for (const s of [0, 200, 450]) want = Math.max(want, groundAt(x + s * 0.33, z + s) - s * 0.25)
    want += values.height
    level = level === 0 || Math.abs(level - want) > 900 ? want : level + (want - level) * Math.min(1, dt * 0.8)
    const a = yaw + 0.34
    const b = pitch - 0.2 - Math.min(0.5, values.height / 3000)
    eye = [x, level, z]
    target = [x + Math.sin(a) * Math.cos(b), level + Math.sin(b), z + Math.cos(a) * Math.cos(b)]
  }
  const sub = target.map((v, i) => v - eye[i]!)
  const len = Math.hypot(...sub)
  const ahead = sub.map((v) => v / len)
  const flat = Math.hypot(ahead[0]!, ahead[2]!)
  const right = [-ahead[2]! / flat, 0, ahead[0]! / flat]
  const up = [right[1]! * ahead[2]! - right[2]! * ahead[1]!, right[2]! * ahead[0]! - right[0]! * ahead[2]!, right[0]! * ahead[1]! - right[1]! * ahead[0]!]
  const s = (values.sun / 180) * Math.PI
  const sunTurn = block ? 2 : -1.1
  const sun = [Math.sin(sunTurn) * Math.cos(s), Math.sin(s), Math.cos(sunTurn) * Math.cos(s)]
  const levels = 6 - values.coarse
  const cut = block ? (N / 2) >> Math.max(0, values.coarse - 1) : 0
  device.queue.writeBuffer(uniform, 0, new Float32Array([
    ...cameraMatrix(eye, target, tan, wide, near, block ? 60000 : 26000), ...eye, EXTENT / N, ...sun, cut, ...right, wide, ...up, tan, ...ahead, values.morph,
    w, h, RING, levels, values.paint, values.tri, values.fog, values.view, values.shadow, block ? Math.max(1, values.coarse) : values.coarse, values.snow, EXTENT,
    (EXTENT / N) * values.tall, values.tall, 0, 0,
  ]))
  const pass = encoder.beginRenderPass({
    colorAttachments: [{ view: sized.color.createView(), resolveTarget: gpuRef.context.getCurrentTexture().createView(), loadOp: 'clear', clearValue: [0, 0, 0, 1], storeOp: 'discard' }],
    depthStencilAttachment: { view: sized.depth.createView(), depthLoadOp: 'clear', depthClearValue: 1, depthStoreOp: 'discard' },
  })
  pass.setBindGroup(0, groups.render)
  if (block) {
    pass.setPipeline(render.slab)
    pass.draw(cut * cut * 6)
    pass.setPipeline(render.side)
    pass.draw(cut * 4 * 6)
  } else {
    pass.setPipeline(render.rings)
    pass.draw(RING * RING * 6, levels)
  }
  pass.setPipeline(render.above)
  pass.draw(3)
  pass.end()
  device.queue.submit([encoder.finish()])
  if (peek) {
    busy = true
    const from = read
    from.mapAsync(GPUMapMode.READ).then(
      () => {
        ground = new Float32Array(from.getMappedRange().slice(0))
        from.unmap()
        busy = false
      },
      () => {
        busy = false
      },
    )
  }

  const triangles = block ? cut * cut * 2 : RING * RING * 2 * (1 + (levels - 1) * 0.75)
  const full = ((2 * (RING / 2) * 2 ** (levels - 1)) ** 2) * 2
  let text = `깎은 걸음 ${Math.max(0, done).toLocaleString()}\n삼각형 ${triangles.toLocaleString()}개`
  if (!block && values.view > 0) text += `\n모두 촘촘했다면 ${Math.round(full / 1e4).toLocaleString()}만 개`
  if (overlay && overlay.textContent !== text) overlay.textContent = text
}

export function dispose(): void {
  release?.()
  overlay?.remove()
  sized?.color.destroy()
  sized?.depth.destroy()
  textures.forEach((t) => t.destroy())
  buffers.forEach((b) => b.destroy())
  uniform?.destroy()
  settings?.destroy()
  if (!busy) read?.destroy()
  sized = null
  textures = []
  buffers = []
  uniform = settings = read = null
  groups = null
  erode = null
  render = null
  storing = halving = null
  deviceRef = null
  gpuRef = null
  canvasRef = null
}
