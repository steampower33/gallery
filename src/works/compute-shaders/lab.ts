// 컴퓨트 셰이더를 돌리고 결과를 CPU 로 가져오는 작은 도구.

import code from './compute.wgsl?raw'

export type Entry = 'react' | 'order' | 'tally' | 'shiftSame' | 'shiftTwo' | 'together'

export interface Lab {
  /** 셰이더가 읽고 쓰는 버퍼. 처음 내용을 줄 수 있다. */
  buffer(data: Uint32Array<ArrayBuffer> | Float32Array<ArrayBuffer>, uniform?: boolean): GPUBuffer
  write(buffer: GPUBuffer, data: Uint32Array<ArrayBuffer> | Float32Array<ArrayBuffer>): void
  /** 셰이더의 자리 번호(binding)에 버퍼를 꽂은 묶음. */
  bind(entry: Entry, slots: Record<number, GPUBuffer>): GPUBindGroup
  /** 일감을 적어 GPU 에 보낸다. 끝나기를 기다리지 않는다. */
  run(jobs: readonly { entry: Entry; group: GPUBindGroup; size: readonly [number, number?] }[]): void
  /** 버퍼의 내용을 가져온다. GPU 가 앞의 일을 다 끝낸 뒤에야 온다. */
  read(buffer: GPUBuffer): Promise<Uint32Array<ArrayBuffer> | null>
}

export function createLab(device: GPUDevice): Lab {
  const module = device.createShaderModule({ code })
  const pipelines = new Map<Entry, GPUComputePipeline>()
  const pipeline = (entryPoint: Entry) => {
    let p = pipelines.get(entryPoint)
    if (!p) pipelines.set(entryPoint, (p = device.createComputePipeline({ layout: 'auto', compute: { module, entryPoint } })))
    return p
  }
  return {
    buffer(data, uniform = false) {
      const b = device.createBuffer({ size: data.byteLength, usage: (uniform ? GPUBufferUsage.UNIFORM : GPUBufferUsage.STORAGE) | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST })
      device.queue.writeBuffer(b, 0, data)
      return b
    },
    write: (b, data) => device.queue.writeBuffer(b, 0, data),
    bind: (entry, slots) =>
      device.createBindGroup({
        layout: pipeline(entry).getBindGroupLayout(0),
        entries: Object.entries(slots).map(([binding, buffer]) => ({ binding: Number(binding), resource: { buffer } })),
      }),
    run(jobs) {
      const encoder = device.createCommandEncoder()
      const pass = encoder.beginComputePass()
      for (const { entry, group, size } of jobs) {
        pass.setPipeline(pipeline(entry))
        pass.setBindGroup(0, group)
        pass.dispatchWorkgroups(size[0], size[1] ?? 1)
      }
      pass.end()
      device.queue.submit([encoder.finish()])
    },
    async read(from) {
      // 셰이더가 쓰는 버퍼는 CPU 가 바로 볼 수 없다. 볼 수 있는 버퍼로 옮겨 적고 기다린다
      const to = device.createBuffer({ size: from.size, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST })
      const encoder = device.createCommandEncoder()
      encoder.copyBufferToBuffer(from, 0, to, 0, from.size)
      device.queue.submit([encoder.finish()])
      try {
        await to.mapAsync(GPUMapMode.READ)
        const copy = new Uint32Array(to.getMappedRange().slice(0))
        to.destroy()
        return copy
      } catch {
        return null // 장을 떠나 디바이스가 사라졌다
      }
    },
  }
}
