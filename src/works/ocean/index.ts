// 바다: 파도 하나에서 시작해, 수십만 개를 푸리에 변환으로 한꺼번에 더한다.
//   waves.wgsl  스펙트럼, 푸리에 변환, 거품 (글 끝에 실린다)
//   half.wgsl   멀리서 볼 작은 그림
//   water.wgsl  바다와 물덩이, 오리, 하늘
//   index.ts    처음의 스펙트럼, 패스의 순서
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { cameraMatrix } from '../_shared/solid'
import { egg, join, limb, skin } from '../toon/cat'
import halfCode from './half.wgsl?raw'
import wavesCode from './waves.wgsl?raw'
import waterCode from './water.wgsl?raw'
import notesHtml from './notes.md'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{shader}}', () => escapeHtml(wavesCode.trim()))

const values = { mode: 1, count: 1, wind: 10, angle: 25, chop: 1.1, tiles: 3, foam: 1, mirror: 1, block: 0, split: 0, view: 0, height: 5, sun: 7, slow: 1 }

export const params: readonly ParamDef[] = [
  { key: 'mode', label: '파도 (0 몇 개를 그대로 더하기 · 1 푸리에 변환)', min: 0, max: 1, step: 1, value: values.mode },
  { key: 'count', label: '그대로 더하는 파도의 수', min: 1, max: 24, step: 1, value: values.count },
  { key: 'chop', label: '옆으로 미는 정도', min: 0, max: 2.6, step: 0.1, value: values.chop },
  { key: 'wind', label: '바람의 빠르기 (초속 미터)', min: 2, max: 18, step: 1, value: values.wind },
  { key: 'angle', label: '바람의 방향 (도)', min: -180, max: 180, step: 5, value: values.angle },
  { key: 'tiles', label: '크기가 다른 조각의 수', min: 1, max: 3, step: 1, value: values.tiles },
  { key: 'foam', label: '거품', min: 0, max: 1, step: 1, value: values.foam },
  { key: 'mirror', label: '하늘 비추기', min: 0, max: 1, step: 1, value: values.mirror },
  { key: 'block', label: '물덩이만 잘라 보기', min: 0, max: 1, step: 1, value: values.block },
  { key: 'split', label: '긴 파도와 짧은 파도 나란히', min: 0, max: 1, step: 1, value: values.split },
  { key: 'view', label: '보기 (0 바다 · 1 스펙트럼과 높이 · 3 조각의 경계)', min: 0, max: 3, step: 1, value: values.view },
  { key: 'height', label: '카메라의 높이 (미터)', min: 2, max: 150, step: 1, value: values.height },
  { key: 'sun', label: '해의 높이 (도)', min: 2, max: 70, step: 1, value: values.sun },
  { key: 'slow', label: '시간의 빠르기 (배)', min: 0, max: 2, step: 0.1, value: values.slow },
]

const TANK = { mode: 0, block: 1, sun: 50, foam: 0 }
// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 저녁 바다
  sine: { ...TANK, chop: 0 }, // 파도 하나
  gerstner: { ...TANK, chop: 1 }, // 뾰족한 마루
  speed: { ...TANK, chop: 1, split: 1, count: 2 }, // 긴 파도가 빠르다
  sum: { ...TANK, count: 6, chop: 1 }, // 여러 개 더하기
  spectrum: { view: 1, tiles: 1, sun: 40 }, // 스펙트럼
  fft: { view: 1, tiles: 1, wind: 7 }, // 푸리에 변환
  chop: { chop: 0, foam: 0 }, // 옆으로 밀기
  foam: { wind: 14, chop: 1.4, sun: 35, height: 9 }, // 거품
  mirror: { mirror: 0, foam: 0 }, // 거울과 물빛
  repeat: { tiles: 1, height: 110, sun: 35, view: 3 }, // 되풀이
  free: {},
}

export function setParam(key: string, value: number): void {
  if (!(key in values)) return
  const k = key as keyof typeof values
  if (values[k] !== value && (key === 'wind' || key === 'angle' || key === 'tiles')) stale = true
  values[k] = value
}

// 조각의 한 변 (미터). 서로 나누어떨어지지 않게 골라야 되풀이가 눈에 띄지 않는다
const LENGTHS = [[100], [260, 37], [400, 61, 9.3]]

/** 되풀이해도 같은 값이 나오는 정규분포 난수. */
function gaussian(seed: number): () => number {
  let s = seed
  const next = () => {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(6.283185 * next())
}

/** 필립스 스펙트럼: 이 물결수의 파도가 얼마나 센가. */
function strength(kx: number, kz: number, wind: number, wx: number, wz: number): number {
  const k = Math.hypot(kx, kz)
  if (k === 0) return 0
  const L = (wind * wind) / 9.81
  const toward = (kx * wx + kz * wz) / k
  const small = 0.02
  return ((0.0081 / Math.PI) * Math.exp(-1 / (k * L) ** 2) * toward * toward * (toward < 0 ? 0.04 : 1) * Math.exp(-((k * small) ** 2))) / k ** 4
}

let N = 256
let stale = true
let spread = 0
let amount = 0
function spectrum(): Float32Array<ArrayBuffer> {
  const lengths = LENGTHS[values.tiles - 1]!
  const out = new Float32Array(3 * N * N * 4)
  const a = (values.angle / 180) * Math.PI
  const [wx, wz] = [Math.sin(a), Math.cos(a)]
  let total = 0
  amount = 0
  lengths.forEach((L, layer) => {
    const random = gaussian(11 + layer)
    const dk = (2 * Math.PI) / L
    const low = layer === 0 ? 0 : (6 * 2 * Math.PI) / L
    const next = lengths[layer + 1]
    const high = next ? (6 * 2 * Math.PI) / next : Infinity
    const at = (i: number, j: number) => ((layer * N + j) * N + i) * 4
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const [r, m] = [random(), random()]
        const [kx, kz] = [(i < N / 2 ? i : i - N) * dk, (j < N / 2 ? j : j - N) * dk]
        const k = Math.hypot(kx, kz)
        if (k < low || k >= high || i === N / 2 || j === N / 2) continue
        const size = (Math.sqrt(strength(kx, kz, values.wind, wx, wz)) * dk) / 2
        amount++
        out[at(i, j)] = r * size
        out[at(i, j) + 1] = m * size
        total += 2 * (r * r + m * m) * size * size
      }
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const from = at((N - i) % N, (N - j) % N)
        out[at(i, j) + 2] = out[from]!
        out[at(i, j) + 3] = -out[from + 1]!
      }
  })
  spread = Math.sqrt(total)
  return out
}

/** 그대로 더할 파도들. */
function chosen(): number[] {
  const out: number[] = []
  if (values.split === 1) for (const L of [14, 3.5]) out.push(1, 0, (2 * Math.PI) / L, (0.3 * L) / (2 * Math.PI))
  else
    for (let i = 0; i < values.count; i++) {
      const L = i === 0 ? 11 : 11 * [0.62, 1.35, 0.41, 0.83, 0.29, 0.5, 0.2][(i - 1) % 7]! * 0.86 ** Math.floor((i - 1) / 7)
      const a = i === 0 ? 0 : Math.sin(i * 2.4) * 0.95
      out.push(Math.cos(a), Math.sin(a), (2 * Math.PI) / L, ((0.42 / values.count ** 0.62) * L) / (2 * Math.PI))
    }
  while (out.length < 96) out.push(0)
  return out
}

let deviceRef: GPUDevice | null = null
let gpuRef: GpuContext | null = null
let canvasRef: HTMLCanvasElement | null = null
let compute: { evolve: GPUComputePipeline; rows: GPUComputePipeline; columns: GPUComputePipeline; finish: GPUComputePipeline; half: GPUComputePipeline } | null = null
let render: Record<'sea' | 'side' | 'duck' | 'above' | 'maps', GPURenderPipeline> | null = null
let buffers: { wave: GPUBuffer; uniform: GPUBuffer; start: GPUBuffer; cells: GPUBuffer; foam: GPUBuffer; index: GPUBuffer; duck: GPUBuffer } | null = null
let textures: GPUTexture[] = []
let groups: { compute: GPUBindGroup; render: GPUBindGroup; halves: GPUBindGroup[] } | null = null
let sized: { w: number; h: number; color: GPUTexture; depth: GPUTexture } | null = null
let grid = 260
let duckCount = 0
let overlay: HTMLDivElement | null = null
let release: (() => void) | null = null
let yaw = 0
let pitch = 0
let last = 0
let clock = 0

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  deviceRef = device
  gpuRef = gpu
  canvasRef = canvas
  const small = Math.min(window.innerWidth, window.innerHeight) < 600
  N = small ? 128 : 256
  grid = small ? 180 : 300
  const bits = Math.log2(N)
  const usage = GPUBufferUsage
  const make = (size: number, flags: number) => device.createBuffer({ size, usage: flags | usage.COPY_DST })
  const mesh = skin(
    (x, y, z) => {
      let d = egg(x, y - 0.35, z, 0.5, 0.36, 0.68)
      d = join(d, limb([x, y, z], [0, 0.45, -0.45], [0, 0.78, -0.82], 0.24, 0.05), 0.15)
      d = join(d, egg(Math.abs(x) - 0.44, y - 0.43, z + 0.08, 0.1, 0.19, 0.38), 0.04)
      d = join(d, Math.hypot(x, y - 0.96, z - 0.36) - 0.33, 0.12)
      return join(d, egg(x, y - 0.88, z - 0.7, 0.17, 0.065, 0.19), 0.03)
    },
    [-0.7, -0.1, -1], [0.7, 1.45, 1.05], 0.05,
  )
  duckCount = mesh.length / 13
  const index = new Uint32Array((grid - 1) ** 2 * 6)
  let o = 0
  for (let j = 0; j + 1 < grid; j++)
    for (let i = 0; i + 1 < grid; i++) {
      const a = j * grid + i
      index.set([a, a + 1, a + grid + 1, a, a + grid + 1, a + grid], o)
      o += 6
    }
  buffers = {
    wave: make(32, usage.UNIFORM),
    uniform: make(64 + 16 * 10 + 24 * 16, usage.UNIFORM),
    start: make(3 * N * N * 16, usage.STORAGE),
    cells: make(3 * N * N * 32, usage.STORAGE),
    foam: make(3 * N * N * 4, usage.STORAGE),
    index: make(index.byteLength, usage.INDEX),
    duck: make(mesh.length * 4, usage.VERTEX),
  }
  device.queue.writeBuffer(buffers.index, 0, index)
  device.queue.writeBuffer(buffers.duck, 0, new Float32Array(mesh))
  textures = [0, 1].map(() =>
    device.createTexture({ size: [N, N, 3], format: 'rgba16float', mipLevelCount: bits, usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING }),
  )
  const layer = (t: GPUTexture, level: number) => t.createView({ dimension: '2d-array', baseMipLevel: level, mipLevelCount: 1 })

  const waves = device.createShaderModule({ code: wavesCode.replace('__N__', String(N)).replace('__BITS__', String(bits)) })
  const C = GPUShaderStage.COMPUTE
  const store = (binding: number): GPUBindGroupLayoutEntry => ({ binding, visibility: C, storageTexture: { format: 'rgba16float', viewDimension: '2d-array' } })
  const waveLayout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: C, buffer: {} },
      { binding: 1, visibility: C, buffer: { type: 'read-only-storage' } },
      { binding: 2, visibility: C, buffer: { type: 'storage' } },
      { binding: 3, visibility: C, buffer: { type: 'storage' } },
      store(4), store(5),
    ],
  })
  const layout = device.createPipelineLayout({ bindGroupLayouts: [waveLayout] })
  const pipe = (entryPoint: string) => device.createComputePipeline({ layout, compute: { module: waves, entryPoint } })
  const half = device.createComputePipeline({ layout: 'auto', compute: { module: device.createShaderModule({ code: halfCode }), entryPoint: 'main' } })
  compute = { evolve: pipe('evolve'), rows: pipe('rows'), columns: pipe('columns'), finish: pipe('finish'), half }

  const VF = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT
  const drawLayout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: VF, buffer: {} },
      { binding: 1, visibility: VF, sampler: {} },
      { binding: 2, visibility: VF, texture: { viewDimension: '2d-array' } },
      { binding: 3, visibility: VF, texture: { viewDimension: '2d-array' } },
      { binding: 4, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' } },
    ],
  })
  const module = device.createShaderModule({ code: waterCode.replaceAll('__INV__', (1 / N).toString()) })
  const draw = (vs: string, fs: string, write: boolean, vertex?: GPUVertexBufferLayout) =>
    device.createRenderPipeline({
      layout: device.createPipelineLayout({ bindGroupLayouts: [drawLayout] }),
      vertex: { module, entryPoint: vs, buffers: vertex ? [vertex] : [] },
      fragment: { module, entryPoint: fs, targets: [{ format: gpu.format }] },
      depthStencil: { format: 'depth24plus', depthWriteEnabled: write, depthCompare: write ? 'less' : 'less-equal' },
      multisample: { count: 4 },
    })
  render = {
    sea: draw('sea', 'water', true),
    side: draw('side', 'wall', true),
    duck: draw('duck', 'rubber', true, { arrayStride: 52, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x3' }] }),
    above: draw('full', 'above', false),
    maps: draw('full', 'maps', false),
  }
  const bind = (l: GPUBindGroupLayout, list: GPUBindingResource[]) => device.createBindGroup({ layout: l, entries: list.map((resource, binding) => ({ binding, resource })) })
  const sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', addressModeU: 'repeat', addressModeV: 'repeat', maxAnisotropy: 8 })
  const halves: GPUBindGroup[] = []
  for (const t of textures) for (let i = 1; i < bits; i++) halves.push(bind(half.getBindGroupLayout(0), [layer(t, i - 1), layer(t, i)]))
  groups = {
    compute: bind(waveLayout, [{ buffer: buffers.wave }, { buffer: buffers.start }, { buffer: buffers.cells }, { buffer: buffers.foam }, layer(textures[0]!, 0), layer(textures[1]!, 0)]),
    render: bind(drawLayout, [{ buffer: buffers.uniform }, sampler, ...textures.map((t) => t.createView({ dimension: '2d-array' })), { buffer: buffers.start }]),
    halves,
  }

  overlay = document.createElement('div')
  overlay.style.cssText = 'position:absolute;left:14px;top:42px;z-index:1;pointer-events:none;font-size:0.8rem;font-weight:600;line-height:1.6;color:#fff;text-shadow:0 0 4px #14202c,0 0 4px #14202c,0 0 2px #14202c;white-space:pre'
  canvas.parentElement?.appendChild(overlay)
  let held = { x: 0, y: 0 }
  const move = (e: PointerEvent) => {
    if (e.type === 'pointermove' && e.buttons !== 0) {
      const r = canvas.getBoundingClientRect()
      const m = Math.min(r.width, r.height)
      yaw += ((e.clientX - held.x) / m) * (values.block ? -3 : -1.2)
      pitch = Math.max(-0.35, Math.min(0.6, pitch + ((e.clientY - held.y) / m) * (values.block ? 2 : -0.8)))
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
  stale = true
  sized = null
  yaw = pitch = last = 0
  clock = 20
}

export function frame(time: number): void {
  if (!deviceRef || !gpuRef || !canvasRef || !compute || !render || !buffers || !groups) return
  const device = deviceRef
  const dt = Math.max(0, Math.min(time - last, 0.05)) * values.slow
  last = time
  clock += dt
  const { width: w, height: h } = canvasRef
  if (!sized || sized.w !== w || sized.h !== h) {
    sized?.color.destroy()
    sized?.depth.destroy()
    const t = (format: GPUTextureFormat) => device.createTexture({ size: [w, h], format, sampleCount: 4, usage: GPUTextureUsage.RENDER_ATTACHMENT })
    sized = { w, h, color: t(gpuRef.format), depth: t('depth24plus') }
  }
  const encoder = device.createCommandEncoder()
  const lengths = LENGTHS[values.tiles - 1]!
  const four = [...lengths, 1, 1, 1].slice(0, 4)
  const waves = values.mode === 0 ? (values.split ? 2 : values.count) : 0
  if (waves === 0) {
    if (stale) {
      device.queue.writeBuffer(buffers.start, 0, spectrum())
      encoder.clearBuffer(buffers.foam)
      stale = false
    }
    device.queue.writeBuffer(buffers.wave, 0, new Float32Array([clock, values.chop, lengths.length, dt, ...four]))
    const pass = encoder.beginComputePass()
    pass.setBindGroup(0, groups.compute)
    const run = (p: GPUComputePipeline, ...size: [number, number, number]) => {
      pass.setPipeline(p)
      pass.dispatchWorkgroups(...size)
    }
    run(compute.evolve, N / 8, N / 8, lengths.length)
    run(compute.rows, N, lengths.length, 1)
    run(compute.columns, N, lengths.length, 1)
    run(compute.finish, N / 8, N / 8, lengths.length)
    const levels = groups.halves.length / 2
    groups.halves.forEach((g, i) => {
      const size = Math.max(1, Math.ceil((N >> ((i % levels) + 1)) / 8))
      pass.setBindGroup(0, g)
      run(compute!.half, size, size, lengths.length)
    })
    pass.end()
  }

  const wide = w / h
  const HALF = 9
  const block = values.block === 1
  const tan = block ? 0.3 : 0.42
  const a = block ? yaw + 0.5 : yaw
  const b = block ? pitch + 0.36 : pitch
  let eye: number[]
  let target: number[]
  if (block) {
    const far = 40 * Math.max(1, 1.25 / wide)
    target = [0, -1.6, 0]
    eye = [Math.sin(a) * Math.cos(b) * far, Math.sin(b) * far - 1.6, Math.cos(a) * Math.cos(b) * far]
  } else {
    // 멀리 수평선이 화면 위쪽에 걸리게 내려다본다
    const down = -0.1 - Math.min(0.34, values.height / 260) + b
    eye = [0, values.height, 0]
    target = [Math.sin(a) * Math.cos(down), values.height + Math.sin(down), Math.cos(a) * Math.cos(down)]
  }
  const sub = target.map((v, i) => v - eye[i]!)
  const len = Math.hypot(...sub)
  const ahead = sub.map((v) => v / len)
  const flat = Math.hypot(ahead[0]!, ahead[2]!)
  const right = [-ahead[2]! / flat, 0, ahead[0]! / flat]
  const up = [right[1]! * ahead[2]! - right[2]! * ahead[1]!, right[2]! * ahead[0]! - right[0]! * ahead[2]!, right[0]! * ahead[1]! - right[1]! * ahead[0]!]
  // 부채꼴의 벌림: 화면 아래 구석까지 덮어야 한다
  const reach = flat - tan * Math.abs(ahead[1]!)
  const span = reach > 0.05 ? Math.min(6.4, 2 * Math.atan2(tan * wide, reach) * 1.12 + 0.25) : 6.4
  const s = (values.sun / 180) * Math.PI
  const sunTurn = block ? 0.9 : 0.12
  const sun = [Math.sin(sunTurn) * Math.cos(s), Math.sin(s), Math.cos(sunTurn) * Math.cos(s)]
  const duck = block ? [0, values.split ? 4.5 : 1.5, 1.5, values.split ? 2 : 1] : [-1.6 * Math.min(1, wide), 10 + values.height * 1.7, 1.5, values.height < 30 ? 1 : 0]
  device.queue.writeBuffer(buffers.uniform, 0, new Float32Array([
    ...cameraMatrix(eye, target, tan, wide, block ? 5 : 0.5, block ? 200 : 9000), ...eye, clock, ...sun, values.chop, ...right, wide, ...up, tan, ...ahead, block ? HALF : 0,
    w, h, lengths.length, waves, Math.log(9000) / (grid - 1), grid, span, a, values.foam, values.mirror, values.view, values.split, ...four, ...duck, ...chosen(),
  ]))
  const pass = encoder.beginRenderPass({
    colorAttachments: [{ view: sized.color.createView(), resolveTarget: gpuRef.context.getCurrentTexture().createView(), loadOp: 'clear', clearValue: [0, 0, 0, 1], storeOp: 'discard' }],
    depthStencilAttachment: { view: sized.depth.createView(), depthLoadOp: 'clear', depthClearValue: 1, depthStoreOp: 'discard' },
  })
  pass.setBindGroup(0, groups.render)
  if (values.view === 1 && waves === 0) {
    pass.setPipeline(render.maps)
    pass.draw(3)
  } else {
    if (duck[3]! > 0) {
      pass.setPipeline(render.duck)
      pass.setVertexBuffer(0, buffers.duck)
      pass.draw(duckCount, duck[3]!)
    }
    if (block) {
      pass.setPipeline(render.side)
      pass.draw((grid - 1) * 4 * 6)
    }
    pass.setPipeline(render.sea)
    pass.setIndexBuffer(buffers.index, 'uint32')
    pass.drawIndexed((grid - 1) ** 2 * 6)
    pass.setPipeline(render.above)
    pass.draw(3)
  }
  pass.end()
  device.queue.submit([encoder.finish()])

  let text: string
  if (waves === 0) {
    text = values.view === 1
      ? `왼쪽(위): 스펙트럼 · 오른쪽(아래): 높이\n파도 ${amount.toLocaleString()}개 · 한 변 ${lengths[0]}m`
      : `파도 ${amount.toLocaleString()}개 · 바람 초속 ${values.wind}m\n파도의 높이 약 ${(spread * 4).toFixed(1)}m`
  } else if (values.split) text = '앞: 물결 길이 14m, 초속 4.7m\n뒤: 물결 길이 3.5m, 초속 2.3m'
  else text = `파도 ${waves}개`
  if (overlay && overlay.textContent !== text) overlay.textContent = text
}

export function dispose(): void {
  release?.()
  overlay?.remove()
  sized?.color.destroy()
  sized?.depth.destroy()
  textures.forEach((t) => t.destroy())
  if (buffers) for (const b of Object.values(buffers)) b.destroy()
  sized = null
  textures = []
  buffers = null
  groups = null
  compute = null
  render = null
  deviceRef = null
  gpuRef = null
  canvasRef = null
}
