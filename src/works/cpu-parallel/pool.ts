// 일꾼들에게 그림의 줄을 나눠 준다. 손이 빈 일꾼이 다음 덩이를 받아 간다.

export interface Done {
  wall: number // 처음부터 끝까지 걸린 시간 (밀리초)
  busy: number[] // 일꾼마다 실제로 셈한 시간
  owner: Uint8Array // 줄마다 누가 했는지
  image: Uint16Array
}
export class Pool {
  readonly workers: Worker[]
  constructor(count: number) {
    this.workers = Array.from({ length: count }, () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }))
  }
  /** 앞의 use 명에게 chunk 줄씩 나눠 준다. */
  run(use: number, w: number, h: number, limit: number, chunk: number): Promise<Done> {
    return new Promise((resolve) => {
      const image = new Uint16Array(w * h)
      const owner = new Uint8Array(h)
      const busy = new Array<number>(use).fill(0)
      const t0 = performance.now()
      let [next, out] = [0, 0] // 다음에 줄 줄, 나가 있는 덩이의 수
      const give = (k: number) => {
        if (next >= h) return
        const y0 = next
        next = Math.min(h, next + chunk)
        out++
        this.workers[k]!.postMessage({ y0, y1: next, w, h, limit })
      }
      for (let k = 0; k < use; k++) {
        this.workers[k]!.onmessage = (e: MessageEvent<{ y0: number; y1: number; out: Uint16Array; ms: number }>) => {
          image.set(e.data.out, e.data.y0 * w)
          owner.fill(k, e.data.y0, e.data.y1)
          busy[k]! += e.data.ms
          out--
          give(k)
          if (!out) resolve({ wall: performance.now() - t0, busy, owner, image })
        }
        give(k)
      }
    })
  }
  close(): void {
    for (const w of this.workers) w.terminate()
  }
}
