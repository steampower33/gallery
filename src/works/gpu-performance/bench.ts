// GPU 가 일한 시간을 잰다. 기기가 허락하면 GPU 안의 시계로, 아니면 끝났다는 알림이 올 때까지의 시간으로.

import code from './bench.wgsl?raw'

export type Test = 'walk' | 'uneven' | 'chew' | 'small'
export interface Knobs {
  reads?: number
  mask?: number
  stride?: number
  work?: number
  block?: number
  /** 몇 명에게 시키나. 64 의 배수. */
  people: number
  /** 같은 일을 몇 번으로 나눠 시키나. */
  calls?: number
}
export interface Bench {
  /** GPU 안의 시계를 쓰는가. */
  readonly precise: boolean
  /** 걸린 시간 (ms). 장을 떠났으면 null. */
  time(test: Test, knobs: Knobs): Promise<number | null>
}

export const WORDS = 2 ** 24 // 64MB

export function createBench(device: GPUDevice): Bench {
  const module = device.createShaderModule({ code })
  const layout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
      { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
      { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
    ],
  })
  const pipelines = new Map<Test, GPUComputePipeline>()
  const pipeline = (entryPoint: Test) => {
    let p = pipelines.get(entryPoint)
    if (!p) pipelines.set(entryPoint, (p = device.createComputePipeline({ layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }), compute: { module, entryPoint } })))
    return p
  }
  const knobBuffer = device.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST })
  const big = device.createBuffer({ size: WORDS * 4, usage: GPUBufferUsage.STORAGE })
  const out = device.createBuffer({ size: 256, usage: GPUBufferUsage.STORAGE })
  const group = device.createBindGroup({ layout, entries: [knobBuffer, big, out].map((buffer, binding) => ({ binding, resource: { buffer } })) })
  const precise = device.features.has('timestamp-query')
  const clock = precise ? device.createQuerySet({ type: 'timestamp', count: 2 }) : null
  const marks = device.createBuffer({ size: 16, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC })
  const view = device.createBuffer({ size: 16, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST })

  return {
    precise,
    async time(test, { reads = 1, mask = WORDS - 1, stride = 1, work = 0, block = 1, people, calls = 1 }) {
      device.queue.writeBuffer(knobBuffer, 0, new Uint32Array([reads, mask, stride, work, block, people, 0, 0]))
      const encoder = device.createCommandEncoder()
      const pass = encoder.beginComputePass(clock ? { timestampWrites: { querySet: clock, beginningOfPassWriteIndex: 0, endOfPassWriteIndex: 1 } } : {})
      pass.setPipeline(pipeline(test))
      pass.setBindGroup(0, group)
      for (let n = 0; n < calls; n++) pass.dispatchWorkgroups(people / 64 / calls)
      pass.end()
      if (clock) {
        encoder.resolveQuerySet(clock, 0, 2, marks, 0)
        encoder.copyBufferToBuffer(marks, 0, view, 0, 16)
      }
      try {
        const start = performance.now()
        device.queue.submit([encoder.finish()])
        if (!clock) {
          await device.queue.onSubmittedWorkDone()
          return performance.now() - start
        }
        await view.mapAsync(GPUMapMode.READ)
        const [from, to] = new BigInt64Array(view.getMappedRange())
        view.unmap()
        return Number(to! - from!) / 1e6 // 나노초를 밀리초로
      } catch {
        return null // 장을 떠나 디바이스가 사라졌다
      }
    },
  }
}
