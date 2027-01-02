// 일꾼 (Web Worker): 다른 스레드에서 돈다. 화면도 메모리도 함께 쓰지 않고, 쪽지만 주고받는다.
import { rows } from './parallel'

self.onmessage = (e: MessageEvent<{ y0: number; y1: number; w: number; h: number; limit: number }>) => {
  const { y0, y1, w, h, limit } = e.data
  const t0 = performance.now()
  const out = rows(y0, y1, w, h, limit)
  // 둘째 인자에 적은 버퍼는 베끼지 않고 통째로 넘어간다. 넘긴 쪽에서는 더 쓸 수 없다
  postMessage({ y0, y1, out, ms: performance.now() - t0 }, { transfer: [out.buffer] })
}
