// 한 장면을 그린다: 파도(FFT) → 잔물결 → 물에 비칠 빛 → 바다와 모든 것 → 번짐 → 화면.

import { cameraMatrix } from '../works/_shared/solid'
import halfCode from '../works/ocean/half.wgsl?raw'
import wavesCode from '../works/ocean/waves.wgsl?raw'
import type { GpuSession } from '../gpu/device'
import { MODELS, VERTEX, build } from './models'
import postCode from './post.wgsl?raw'
import rippleCode from './ripple.wgsl?raw'
import sceneCode from './scene.wgsl?raw'
import { AREA } from './sim'

export const PLANE = 0.45 // 탄이 떠 있는 높이
const N = 128
const BITS = 7
const LENGTHS = [47, 13]
const REGION = [9, 12, 0, 0.6] as const
const RIPPLE = [192, 256] as const
const MAX_SPRITES = 4000
const HDR: GPUTextureFormat = 'rgba16float'
type V3 = [number, number, number]

export interface Look { deep: V3; glow: V3; swell: number }
export interface Toy { model: number; x: number; y: number; z: number; size: V3; yaw: number; pitch: number; roll: number; tint: V3 }
export interface Drop { x: number; z: number; r: number; power: number }
export interface Scene {
  time: number
  dt: number
  look: Look
  toys: Toy[]
  drops: Drop[]
  shake: [number, number, number] // 옆, 위아래, 기울기
  zoom: number
  flash: number; punch: number; gray: number; dim: number; arena: number
  center: { x: number; z: number }
}

/** 화질의 단계. 느리면 스스로 내려간다. */
const LEVELS = [
  { ratio: 1, bloom: 0, grid: 90 },
  { ratio: 1.3, bloom: 3, grid: 130 },
  { ratio: 2, bloom: 4, grid: 180 },
]

function spectrum(): Float32Array<ArrayBuffer> {
  let s = 11
  const next = () => {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const random = () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(6.283185 * next())
  const out = new Float32Array(3 * N * N * 4)
  const wind = 7
  const [wx, wz] = [0.45, 0.893]
  LENGTHS.forEach((L, layer) => {
    const dk = (2 * Math.PI) / L
    const low = layer === 0 ? 0 : (6 * 2 * Math.PI) / L
    const after = LENGTHS[layer + 1]
    const high = after ? (6 * 2 * Math.PI) / after : Infinity
    const at = (i: number, j: number) => ((layer * N + j) * N + i) * 4
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const [r, m] = [random(), random()]
        const [kx, kz] = [(i < N / 2 ? i : i - N) * dk, (j < N / 2 ? j : j - N) * dk]
        const k = Math.hypot(kx, kz)
        if (k === 0 || k < low || k >= high || i === N / 2 || j === N / 2) continue
        const toward = (kx * wx + kz * wz) / k
        const power = ((0.0081 / Math.PI) * Math.exp(-1 / ((k * wind * wind) / 9.81) ** 2) * toward * toward * (toward < 0 ? 0.2 : 1) * Math.exp(-((k * 0.04) ** 2))) / k ** 4
        const size = (Math.sqrt(power) * dk) / 2
        out[at(i, j)] = r * size
        out[at(i, j) + 1] = m * size
      }
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const o = at((N - i) % N, (N - j) % N)
        out[at(i, j) + 2] = out[o]!
        out[at(i, j) + 3] = -out[o + 1]!
      }
  })
  return out
}

export class Renderer {
  level: number
  /** 그릴 스프라이트: 자리 3, 크기 | 색 3, 종류 | 각도, 길이, 세기, 비치는 빛 */
  readonly sprites = new Float32Array(MAX_SPRITES * 12)
  count = 0
  private gpu: GpuSession
  private canvas: HTMLCanvasElement
  private cam = { eye: [0, 10, 10], ahead: [0, -1, 0], right: [1, 0, 0], up: [0, 0, -1], tan: 0.3, wide: 1, far: 20, cz: 0 }
  private size = { w: 0, h: 0, level: -1 }
  private targets: { msaa: GPUTexture; depth: GPUTexture; color: GPUTexture; mips: GPUTexture[]; chain: { pipe: GPURenderPipeline; group: GPUBindGroup; view: GPUTextureView; load: GPULoadOp }[]; final: GPUBindGroup } | null = null
  private compute!: Record<'evolve' | 'rows' | 'columns' | 'finish' | 'half' | 'ripple', GPUComputePipeline>
  private pipes!: Record<'sea' | 'toy' | 'sprite' | 'lamp', GPURenderPipeline>
  private post!: Record<'bright' | 'down' | 'rise' | 'show', GPURenderPipeline>
  private postLayout!: GPUBindGroupLayout
  private buffers!: Record<'wave' | 'start' | 'cells' | 'foam' | 'uniform' | 'sprites' | 'toys' | 'post' | 'drops' | 'still', GPUBuffer>
  private groups!: { waves: GPUBindGroup; halves: GPUBindGroup[]; ripple: GPUBindGroup[][]; scene: GPUBindGroup[]; lamp: GPUBindGroup }
  private grids: { index: GPUBuffer; count: number }[] = []
  private models: { buffer: GPUBuffer; count: number }[] = []
  private lampView!: GPUTextureView
  private smooth!: GPUSampler
  private flip = 0
  private owed = 0

  constructor(gpu: GpuSession, canvas: HTMLCanvasElement) {
    this.gpu = gpu
    this.canvas = canvas
    this.level = Math.min(innerWidth, innerHeight) < 600 ? 1 : 2
  }

  /** 모양을 빚는 동안 화면이 멎지 않게 하나씩 나눠 만든다. */
  async init(progress: (part: number) => void): Promise<void> {
    const { device, format } = this.gpu
    const U = GPUBufferUsage
    const T = GPUTextureUsage
    const make = (size: number, usage: number) => device.createBuffer({ size, usage: usage | U.COPY_DST })
    this.buffers = {
      wave: make(32, U.UNIFORM), start: make(3 * N * N * 16, U.STORAGE), cells: make(3 * N * N * 32, U.STORAGE), foam: make(3 * N * N * 4, U.STORAGE),
      uniform: make(256, U.UNIFORM), sprites: make(this.sprites.byteLength, U.VERTEX), toys: make(80 * 8, U.VERTEX), post: make(32, U.UNIFORM),
      drops: make(32 + 24 * 16, U.UNIFORM), still: make(32 + 24 * 16, U.UNIFORM),
    }
    device.queue.writeBuffer(this.buffers.start, 0, spectrum())
    this.smooth = device.createSampler({ magFilter: 'linear', minFilter: 'linear' })
    const wrap = device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', addressModeU: 'repeat', addressModeV: 'repeat', maxAnisotropy: 4 })
    const bind = (layout: GPUBindGroupLayout, list: GPUBindingResource[]) => device.createBindGroup({ layout, entries: list.map((resource, binding) => ({ binding, resource })) })

    // 파도
    const fft = [0, 1].map(() => device.createTexture({ size: [N, N, 3], format: HDR, mipLevelCount: BITS, usage: T.STORAGE_BINDING | T.TEXTURE_BINDING }))
    const layer = (t: GPUTexture, baseMipLevel: number) => t.createView({ dimension: '2d-array', baseMipLevel, mipLevelCount: 1 })
    const C = GPUShaderStage.COMPUTE
    const store = (binding: number): GPUBindGroupLayoutEntry => ({ binding, visibility: C, storageTexture: { format: HDR, viewDimension: '2d-array' } })
    const waveLayout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: C, buffer: {} }, { binding: 1, visibility: C, buffer: { type: 'read-only-storage' } },
        { binding: 2, visibility: C, buffer: { type: 'storage' } }, { binding: 3, visibility: C, buffer: { type: 'storage' } }, store(4), store(5),
      ],
    })
    const waves = device.createShaderModule({ code: wavesCode.replace('__N__', String(N)).replace('__BITS__', String(BITS)) })
    const step = (entryPoint: string) => device.createComputePipeline({ layout: device.createPipelineLayout({ bindGroupLayouts: [waveLayout] }), compute: { module: waves, entryPoint } })
    const auto = (code: string) => device.createComputePipeline({ layout: 'auto', compute: { module: device.createShaderModule({ code }), entryPoint: 'main' } })
    this.compute = { evolve: step('evolve'), rows: step('rows'), columns: step('columns'), finish: step('finish'), half: auto(halfCode), ripple: auto(rippleCode) }
    const halves: GPUBindGroup[] = []
    for (const t of fft) for (let i = 1; i < BITS; i++) halves.push(bind(this.compute.half.getBindGroupLayout(0), [layer(t, i - 1), layer(t, i)]))

    // 잔물결과 빛의 그림
    const pools = [0, 1].map(() => device.createTexture({ size: [...RIPPLE], format: HDR, usage: T.STORAGE_BINDING | T.TEXTURE_BINDING }).createView())
    const lamps = device.createTexture({ size: [144, 192], format: HDR, usage: T.RENDER_ATTACHMENT | T.TEXTURE_BINDING }).createView()
    this.lampView = lamps
    const VF = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT
    const sceneLayout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: VF, buffer: {} }, { binding: 1, visibility: VF, sampler: {} }, { binding: 2, visibility: VF, sampler: {} },
        { binding: 3, visibility: VF, texture: { viewDimension: '2d-array' } }, { binding: 4, visibility: VF, texture: { viewDimension: '2d-array' } },
        { binding: 5, visibility: VF, texture: {} }, { binding: 6, visibility: VF, texture: {} },
      ],
    })
    const blank = device.createTexture({ size: [1, 1], format: HDR, usage: T.TEXTURE_BINDING }).createView()
    const scene = (pool: GPUTextureView, lamp: GPUTextureView) =>
      bind(sceneLayout, [{ buffer: this.buffers.uniform }, wrap, this.smooth, ...fft.map((t) => t.createView({ dimension: '2d-array' })), pool, lamp])
    const ripples = (b: GPUBuffer) => [0, 1].map((i) => bind(this.compute.ripple.getBindGroupLayout(0), [{ buffer: b }, pools[i]!, pools[1 - i]!]))
    this.groups = {
      waves: bind(waveLayout, [{ buffer: this.buffers.wave }, { buffer: this.buffers.start }, { buffer: this.buffers.cells }, { buffer: this.buffers.foam }, layer(fft[0]!, 0), layer(fft[1]!, 0)]),
      halves, ripple: [ripples(this.buffers.drops), ripples(this.buffers.still)],
      scene: pools.map((p) => scene(p, lamps)), lamp: scene(blank, blank),
    }

    // 그리기
    const module = device.createShaderModule({ code: sceneCode })
    const layout = device.createPipelineLayout({ bindGroupLayouts: [sceneLayout] })
    const floats = (stepMode: GPUVertexStepMode, first: number, sizes: number[]): GPUVertexBufferLayout => {
      let offset = 0
      const attributes = sizes.map((n, i) => {
        const a: GPUVertexAttribute = { shaderLocation: first + i, offset, format: n === 1 ? 'float32' : (`float32x${n}` as GPUVertexFormat) }
        offset += n * 4
        return a
      })
      return { arrayStride: offset, stepMode, attributes }
    }
    const over: GPUBlendState = { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } }
    const add: GPUBlendState = { color: { srcFactor: 'one', dstFactor: 'one' }, alpha: { srcFactor: 'one', dstFactor: 'one' } }
    const draw = (vs: string, fs: string, buffers: GPUVertexBufferLayout[], solid: boolean) =>
      device.createRenderPipeline({
        layout, vertex: { module, entryPoint: vs, buffers }, fragment: { module, entryPoint: fs, targets: [{ format: HDR, ...(!solid && { blend: over }) }] },
        depthStencil: { format: 'depth24plus', depthWriteEnabled: solid, depthCompare: solid ? 'less' : 'always' }, multisample: { count: 4 },
      })
    const sprite = [floats('instance', 0, [4, 4, 4])]
    this.pipes = {
      sea: draw('sea', 'water', [], true),
      toy: draw('toy', 'paint', [floats('vertex', 0, [3, 3, 4, 1]), floats('instance', 4, [4, 4, 4, 4, 4])], true),
      sprite: draw('sprite', 'shine', sprite, false),
      lamp: device.createRenderPipeline({ layout, vertex: { module, entryPoint: 'lamp', buffers: sprite }, fragment: { module, entryPoint: 'cast_light', targets: [{ format: HDR, blend: add }] } }),
    }
    const F = GPUShaderStage.FRAGMENT
    this.postLayout = device.createBindGroupLayout({
      entries: [{ binding: 0, visibility: F, sampler: {} }, { binding: 1, visibility: F, texture: {} }, { binding: 2, visibility: F, texture: {} }, { binding: 3, visibility: F, buffer: {} }],
    })
    const postModule = device.createShaderModule({ code: postCode })
    const screen = (entryPoint: string, target: GPUTextureFormat, blend?: GPUBlendState) =>
      device.createRenderPipeline({
        layout: device.createPipelineLayout({ bindGroupLayouts: [this.postLayout] }),
        vertex: { module: postModule, entryPoint: 'full' }, fragment: { module: postModule, entryPoint, targets: [{ format: target, ...(blend && { blend }) }] },
      })
    this.post = { bright: screen('bright', HDR), down: screen('down', HDR), rise: screen('rise', HDR, add), show: screen('show', format) }

    for (const { grid } of LEVELS) {
      const data = new Uint32Array((grid - 1) ** 2 * 6)
      let o = 0
      for (let j = 0; j + 1 < grid; j++)
        for (let i = 0; i + 1 < grid; i++) {
          const a = j * grid + i
          data.set([a, a + 1, a + grid + 1, a, a + grid + 1, a + grid], o)
          o += 6
        }
      const index = make(data.byteLength, U.INDEX)
      device.queue.writeBuffer(index, 0, data)
      this.grids.push({ index, count: data.length })
    }
    for (const [i, model] of MODELS.entries()) {
      progress(i / MODELS.length)
      await new Promise((r) => setTimeout(r))
      const data = build(model, i === 0 ? 0.05 : 0.062)
      const buffer = make(data.byteLength, U.VERTEX)
      device.queue.writeBuffer(buffer, 0, data)
      this.models.push({ buffer, count: data.length / VERTEX })
    }
    progress(1)
  }

  push(x: number, y: number, z: number, size: number, r: number, g: number, b: number, kind: number, angle = 0, long = 1, power = 1, lamp = 0): void {
    if (this.count >= MAX_SPRITES) return
    this.sprites.set([x, y, z, size, r, g, b, kind, angle, long, power, lamp], this.count++ * 12)
  }

  /** 화면의 자리(0~1)에서 탄이 떠 있는 판으로. */
  pick(sx: number, sy: number): { x: number; z: number } {
    const { eye, ahead, right, up, tan, wide } = this.cam
    const [a, b] = [(sx * 2 - 1) * tan * wide, (1 - sy * 2) * tan]
    const d = [0, 1, 2].map((i) => ahead[i]! + right[i]! * a + up[i]! * b)
    const t = (PLANE - eye[1]!) / Math.min(d[1]!, -0.02)
    return { x: eye[0]! + d[0]! * t, z: eye[2]! + d[2]! * t }
  }
  /** 판 위의 자리를 화면(0~1)으로. */
  project(x: number, z: number, y = PLANE): { x: number; y: number } {
    const { eye, ahead, right, up, tan, wide } = this.cam
    const d = [x - eye[0]!, y - eye[1]!, z - eye[2]!]
    const dot = (a: number[]) => a[0]! * d[0]! + a[1]! * d[1]! + a[2]! * d[2]!
    const w = dot(ahead)
    return { x: dot(right) / (w * tan * wide) * 0.5 + 0.5, y: 0.5 - (dot(up) / (w * tan)) * 0.5 }
  }

  private place(far: number, cz: number, wide: number, shake: Scene['shake'] = [0, 0, 0]): void {
    const pitch = 1.08
    const target = [shake[0], 0, cz + shake[1]]
    const eye = [target[0]!, Math.sin(pitch) * far, target[2]! + Math.cos(pitch) * far]
    const ahead = [0, -Math.sin(pitch), -Math.cos(pitch)]
    const [c, s] = [Math.cos(shake[2]), Math.sin(shake[2])]
    const up0 = [0, Math.cos(pitch), -Math.sin(pitch)]
    this.cam = { eye, ahead, right: [c, up0[1]! * s, up0[2]! * s], up: [-s, up0[1]! * c, up0[2]! * c], tan: 0.27, wide, far, cz }
  }
  /** 다닐 수 있는 곳과 보스가 모두 화면에 들어오는 가장 가까운 자리를 찾는다. */
  private fit(wide: number, css: number): void {
    const topPad = Math.min(0.14, 70 / css)
    const lowPad = 0.02
    let [lo, hi] = [8, 90]
    let cz = 0
    for (let i = 0; i < 22; i++) {
      const far = (lo + hi) / 2
      let [a, b] = [-12, 14]
      for (let k = 0; k < 18; k++) {
        cz = (a + b) / 2
        this.place(far, cz, wide)
        const [top, low] = [this.project(0, -6.3, 1).y - topPad, 1 - lowPad - this.project(0, AREA.bottom + 0.3).y]
        // 세로로 남는 화면에서는 아래를 더 비워 손가락 놓을 자리를 준다
        if (top * 2.2 < low) b = cz
        else a = cz
      }
      const ok = this.project(0, -6.3, 1).y >= topPad - 0.002 && this.project(0, AREA.bottom + 0.3).y <= 1 - lowPad + 0.002 && this.project(AREA.x + 0.25, AREA.bottom).x < 0.995
      if (ok) hi = far
      else lo = far
    }
    this.place(hi, cz, wide)
  }

  private resize(): void {
    const { device } = this.gpu
    const L = LEVELS[this.level]!
    const ratio = Math.min(devicePixelRatio, L.ratio)
    const max = device.limits.maxTextureDimension2D
    const w = Math.max(16, Math.min(max, Math.round(this.canvas.clientWidth * ratio)))
    const h = Math.max(16, Math.min(max, Math.round(this.canvas.clientHeight * ratio)))
    if (this.targets && w === this.size.w && h === this.size.h && this.level === this.size.level) return
    if (this.targets) for (const t of [this.targets.msaa, this.targets.depth, this.targets.color, ...this.targets.mips]) t.destroy()
    this.size = { w, h, level: this.level }
    this.canvas.width = w
    this.canvas.height = h
    this.fit(w / h, Math.max(1, this.canvas.clientHeight))
    const T = GPUTextureUsage
    const tex = (format: GPUTextureFormat, tw: number, th: number, sampleCount = 1) =>
      device.createTexture({ size: [Math.max(1, tw), Math.max(1, th)], format, sampleCount, usage: T.RENDER_ATTACHMENT | (sampleCount === 1 ? T.TEXTURE_BINDING : 0) })
    const color = tex(HDR, w, h)
    const mips = Array.from({ length: L.bloom }, (_, i) => tex(HDR, w >> (i + 1), h >> (i + 1)))
    const views = mips.map((m) => m.createView())
    const cv = color.createView()
    const group = (a: GPUTextureView, b: GPUTextureView) =>
      device.createBindGroup({ layout: this.postLayout, entries: [{ binding: 0, resource: this.smooth }, { binding: 1, resource: a }, { binding: 2, resource: b }, { binding: 3, resource: { buffer: this.buffers.post } }] })
    type Link = NonNullable<Renderer['targets']>['chain'][number]
    const chain: Link[] = views.map((view, i) => ({ pipe: i === 0 ? this.post.bright : this.post.down, group: group(i === 0 ? cv : views[i - 1]!, i === 0 ? cv : views[i - 1]!), view, load: 'clear' as const }))
    for (let i = views.length - 1; i > 0; i--) chain.push({ pipe: this.post.rise, group: group(views[i]!, views[i]!), view: views[i - 1]!, load: 'load' })
    this.targets = { msaa: tex(HDR, w, h, 4), depth: tex('depth24plus', w, h, 4), color, mips, chain, final: group(cv, views[0] ?? cv) }
  }

  draw(s: Scene): void {
    const { device, context } = this.gpu
    this.resize()
    const t = this.targets!
    const { w, h } = this.size
    const base = this.cam
    this.place(base.far, base.cz, w / h, s.shake)
    // 당겨 보기: 거리는 두고 화각만
    this.cam.tan = 0.27 * s.zoom
    const { eye, ahead, right, up, tan } = this.cam
    const look = s.look
    const L = LEVELS[this.level]!
    const q = device.queue
    q.writeBuffer(this.buffers.uniform, 0, new Float32Array([
      ...cameraMatrix(eye, eye.map((v, i) => v + ahead[i]!), tan, w / h, 1, 200), ...eye, s.time, ...right, w / h, ...up, tan, ...ahead, look.swell,
      0.28, 0.86, -0.42, s.flash, ...look.deep, L.grid, ...look.glow, LENGTHS.length, ...LENGTHS, 1, 1, ...REGION, AREA.x + 0.12, AREA.top - 0.12, AREA.bottom + 0.12, s.arena,
    ]))
    // 흔들리는 화면은 아래 행렬에 기울기가 빠지므로 다시 만든다
    if (s.shake[2] !== 0) q.writeBuffer(this.buffers.uniform, 0, this.rolled(w / h))
    const at = this.project(s.center.x, s.center.z)
    q.writeBuffer(this.buffers.post, 0, new Float32Array([L.bloom ? 0.36 : 0, s.punch, s.gray, s.time, at.x, at.y, s.dim, 0]))
    q.writeBuffer(this.buffers.wave, 0, new Float32Array([s.time + 20, 1.1, LENGTHS.length, s.dt, ...LENGTHS, 1, 1]))
    q.writeBuffer(this.buffers.sprites, 0, this.sprites, 0, this.count * 12)
    const toys = new Float32Array(20 * s.toys.length)
    s.toys.forEach((o, i) => toys.set([...turn(o), o.x, o.y, o.z, 0, ...o.tint, 0], i * 20))
    q.writeBuffer(this.buffers.toys, 0, toys)

    const encoder = device.createCommandEncoder()
    const pass = encoder.beginComputePass()
    const run = (p: GPUComputePipeline, x: number, y: number, z: number) => {
      pass.setPipeline(p)
      pass.dispatchWorkgroups(x, y, z)
    }
    pass.setBindGroup(0, this.groups.waves)
    run(this.compute.evolve, N / 8, N / 8, LENGTHS.length)
    run(this.compute.rows, N, LENGTHS.length, 1)
    run(this.compute.columns, N, LENGTHS.length, 1)
    run(this.compute.finish, N / 8, N / 8, LENGTHS.length)
    this.groups.halves.forEach((g, i) => {
      const n = Math.max(1, Math.ceil((N >> ((i % (BITS - 1)) + 1)) / 8))
      pass.setBindGroup(0, g)
      run(this.compute.half, n, n, LENGTHS.length)
    })
    // 잔물결은 1/120 초씩: 더 크게 나아가면 터진다
    this.owed = Math.min(this.owed + s.dt, 5 / 120)
    const drops = s.drops.slice(0, 24)
    let first = true
    while (this.owed >= 1 / 120) {
      this.owed -= 1 / 120
      pass.setBindGroup(0, this.groups.ripple[first ? 0 : 1]![this.flip]!)
      run(this.compute.ripple, RIPPLE[0] / 8, RIPPLE[1] / 8, 1)
      this.flip = 1 - this.flip
      if (first) s.drops.length = 0
      first = false
    }
    pass.end()
    if (!first) {
      const head = [...REGION, 1 / 120]
      q.writeBuffer(this.buffers.drops, 0, new Float32Array([...head, drops.length, 0, 0, ...drops.flatMap((d) => [d.x, d.z, d.r, d.power])]))
      q.writeBuffer(this.buffers.still, 0, new Float32Array([...head, 0, 0, 0]))
    }

    const glow = encoder.beginRenderPass({ colorAttachments: [{ view: this.lampView, loadOp: 'clear', clearValue: [0, 0, 0, 1], storeOp: 'store' }] })
    glow.setPipeline(this.pipes.lamp)
    glow.setBindGroup(0, this.groups.lamp)
    glow.setVertexBuffer(0, this.buffers.sprites)
    if (this.count) glow.draw(6, this.count)
    glow.end()

    const main = encoder.beginRenderPass({
      colorAttachments: [{ view: t.msaa.createView(), resolveTarget: t.color.createView(), loadOp: 'clear', clearValue: [0, 0, 0, 1], storeOp: 'discard' }],
      depthStencilAttachment: { view: t.depth.createView(), depthLoadOp: 'clear', depthClearValue: 1, depthStoreOp: 'discard' },
    })
    main.setBindGroup(0, this.groups.scene[this.flip]!)
    main.setPipeline(this.pipes.toy)
    main.setVertexBuffer(1, this.buffers.toys)
    s.toys.forEach((o, i) => {
      const m = this.models[o.model]!
      main.setVertexBuffer(0, m.buffer)
      main.draw(m.count, 1, 0, i)
    })
    main.setPipeline(this.pipes.sea)
    const grid = this.grids[this.level]!
    main.setIndexBuffer(grid.index, 'uint32')
    main.drawIndexed(grid.count)
    main.setPipeline(this.pipes.sprite)
    main.setVertexBuffer(0, this.buffers.sprites)
    if (this.count) main.draw(6, this.count)
    main.end()

    const screen = (pipe: GPURenderPipeline, group: GPUBindGroup, view: GPUTextureView, loadOp: GPULoadOp) => {
      const p = encoder.beginRenderPass({ colorAttachments: [{ view, loadOp, clearValue: [0, 0, 0, 1], storeOp: 'store' }] })
      p.setPipeline(pipe)
      p.setBindGroup(0, group)
      p.draw(3)
      p.end()
    }
    for (const c of t.chain) screen(c.pipe, c.group, c.view, c.load)
    screen(this.post.show, t.final, context.getCurrentTexture().createView(), 'clear')
    q.submit([encoder.finish()])
    this.count = 0
    this.place(base.far, base.cz, w / h)
  }

  /** 기울어진 카메라의 행렬 (cameraMatrix 는 늘 하늘을 위로 둔다). */
  private rolled(wide: number): Float32Array<ArrayBuffer> {
    const { eye, ahead, right, up, tan } = this.cam
    const dot = (a: number[]) => a[0]! * eye[0]! + a[1]! * eye[1]! + a[2]! * eye[2]!
    const k = 200 / 199
    const rows = [
      [...right.map((v) => v / (tan * wide)), -dot(right) / (tan * wide)], [...up.map((v) => v / tan), -dot(up) / tan],
      [...ahead.map((v) => v * k), (-dot(ahead) - 1) * k], [...ahead, -dot(ahead)],
    ]
    return new Float32Array([0, 1, 2, 3].flatMap((c) => rows.map((r) => r[c]!)))
  }
}

/** 크기와 회전을 담은 세 기둥 (yaw → pitch → roll 의 차례로 안쪽부터). */
function turn(o: Toy): number[] {
  const [cy, sy, cp, sp, cr, sr] = [Math.cos(o.yaw), Math.sin(o.yaw), Math.cos(o.pitch), Math.sin(o.pitch), Math.cos(o.roll), Math.sin(o.roll)]
  return [[1, 0, 0], [0, 1, 0], [0, 0, 1]].flatMap((e, i) => {
    let [x, y, z] = e as V3
    ;[x, y] = [x * cr - y * sr, x * sr + y * cr]
    ;[y, z] = [y * cp - z * sp, y * sp + z * cp]
    ;[x, z] = [x * cy + z * sy, -x * sy + z * cy]
    return [x * o.size[i]!, y * o.size[i]!, z * o.size[i]!, 0]
  })
}
