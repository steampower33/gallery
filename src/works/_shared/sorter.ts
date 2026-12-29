// GPU 기수 정렬 (sorter.wgsl). 열쇠와 거기 딸린 번호를 함께 옮긴다. 최대 2^20 개.

import code from './sorter.wgsl?raw'

export const SORTER_CODE = code

export interface Sorter {
  /** 0 번에 넣고, 정렬한 결과는 encode 가 돌려주는 번호에 있다. */
  readonly keys: readonly [GPUBuffer, GPUBuffer]
  readonly values: readonly [GPUBuffer, GPUBuffer]
  /** 낮은 자리부터 4비트씩 passes 번. 한 제출(submit)에 한 번만 부른다. */
  encode(encoder: GPUCommandEncoder, count: number, passes: number): 0 | 1
  dispose(): void
}

export function createSorter(device: GPUDevice, max: number): Sorter {
  const module = device.createShaderModule({ code })
  const storage = (binding: number, type: GPUBufferBindingType): GPUBindGroupLayoutEntry => ({ binding, visibility: GPUShaderStage.COMPUTE, buffer: { type } })
  const layout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { hasDynamicOffset: true } },
      storage(1, 'read-only-storage'),
      storage(2, 'read-only-storage'),
      storage(3, 'storage'),
      storage(4, 'storage'),
      storage(5, 'storage'),
      storage(6, 'storage'),
    ],
  })
  const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] })
  const pipe = (entryPoint: string) => device.createComputePipeline({ layout: pipelineLayout, compute: { module, entryPoint } })
  const [count, reduce, top, spread, scatter] = ['count', 'reduce', 'top', 'spread', 'scatter'].map(pipe) as [GPUComputePipeline, GPUComputePipeline, GPUComputePipeline, GPUComputePipeline, GPUComputePipeline]

  const buffer = (words: number) => device.createBuffer({ size: words * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC })
  const keys = [buffer(max), buffer(max)] as const
  const values = [buffer(max), buffer(max)] as const
  const table = buffer(Math.ceil(max / 256) * 16)
  const sums = buffer(256)
  const uniform = device.createBuffer({ size: 256 * 8, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST })
  const groups = [0, 1].map((from) =>
    device.createBindGroup({
      layout,
      entries: [{ buffer: uniform, size: 16 }, ...[keys[from]!, values[from]!, keys[1 - from]!, values[1 - from]!, table, sums].map((b) => ({ buffer: b }))].map((resource, binding) => ({ binding, resource })),
    }),
  )

  return {
    keys,
    values,
    encode(encoder, n, passes) {
      const blocks = Math.ceil(n / 256)
      const data = new Uint32Array(64 * 8)
      for (let i = 0; i < passes; i++) data.set([n, i * 4, blocks], i * 64)
      device.queue.writeBuffer(uniform, 0, data)
      const pass = encoder.beginComputePass()
      const rows = Math.ceil((blocks * 16) / 256)
      for (let i = 0; i < passes; i++) {
        pass.setBindGroup(0, groups[i % 2]!, [i * 256])
        for (const [p, size] of [[count, blocks], [reduce, rows], [top, 1], [spread, rows], [scatter, blocks]] as const) {
          pass.setPipeline(p)
          pass.dispatchWorkgroups(size)
        }
      }
      pass.end()
      return (passes % 2) as 0 | 1
    },
    dispose() {
      for (const b of [...keys, ...values, table, sums, uniform]) b.destroy()
    },
  }
}
