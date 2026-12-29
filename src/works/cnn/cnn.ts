// 작은 합성곱 신경망. 앞으로 가는 셈과 되짚어 오는 셈을 직접 적었다.
// 사진 여러 장(갈래)은 v[c * n * n + y * n + x] 로 담는다. n 은 한 변의 픽셀 수다.

/** 배우는 숫자 한 묶음과 그 기울기 */
export interface Knobs { v: Float64Array; g: Float64Array }
export const knobs = (count: number, size: number, bell: () => number): Knobs => ({ v: Float64Array.from({ length: count }, () => bell() * size), g: new Float64Array(count) })

/** 층 하나: 받아서 내보내고, 되짚어 올 때는 받은 기울기를 앞 층에 넘긴다 */
export interface Stage { knobs: Knobs[]; out: Float64Array; forward(x: Float64Array): Float64Array; backward(d: Float64Array): Float64Array }

/** 합성곱: 커널(k × k)을 사진 어디서나 똑같이 쓴다. 가장자리 밖은 0 으로 친다. */
export function conv(n: number, from: number, to: number, k: number, bell: () => number): Stage {
  const w = knobs(to * from * k * k, Math.sqrt(2 / (from * k * k)), bell)
  const b = knobs(to, 0, bell)
  const out = new Float64Array(to * n * n)
  const back = new Float64Array(from * n * n)
  const h = k >> 1
  let x: Float64Array = back
  /** 커널의 한 칸마다, 사진에서 겹치는 자리를 모두 돈다 */
  const each = (f: (weight: number, a: number, p: number, width: number) => void) => {
    for (let t = 0; t < to; t++) for (let s = 0; s < from; s++) for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) {
      const [dx, dy] = [i - h, j - h]
      const [x0, x1] = [Math.max(0, -dx), Math.min(n, n - dx)]
      for (let y = Math.max(0, -dy); y < Math.min(n, n - dy); y++) f(((t * from + s) * k + j) * k + i, (t * n + y) * n + x0, (s * n + y + dy) * n + x0 + dx, x1 - x0)
    }
  }
  return {
    knobs: [w, b],
    out,
    forward(input) {
      x = input
      for (let t = 0; t < to; t++) out.fill(b.v[t]!, t * n * n, (t + 1) * n * n)
      each((c, a, p, width) => {
        const v = w.v[c]!
        for (let q = 0; q < width; q++) out[a + q]! += v * x[p + q]!
      })
      return out
    },
    backward(d) {
      back.fill(0)
      for (let t = 0; t < to; t++) for (let q = t * n * n; q < (t + 1) * n * n; q++) b.g[t]! += d[q]!
      each((c, a, p, width) => {
        const v = w.v[c]!
        let sum = 0
        for (let q = 0; q < width; q++) {
          sum += d[a + q]! * x[p + q]! // 이 칸이 쓰인 모든 자리의 몫을 더한다
          back[p + q]! += d[a + q]! * v
        }
        w.g[c]! += sum
      })
      return back
    },
  }
}

export function relu(count: number): Stage {
  const [out, back] = [new Float64Array(count), new Float64Array(count)]
  return {
    knobs: [],
    out,
    forward(x) {
      for (let i = 0; i < count; i++) out[i] = x[i]! > 0 ? x[i]! : 0
      return out
    },
    backward(d) {
      for (let i = 0; i < count; i++) back[i] = out[i]! > 0 ? d[i]! : 0
      return back
    },
  }
}

/** 2 × 2 마다 가장 큰 것만 남긴다. 기울기는 뽑힌 자리로만 돌아간다. */
export function pool(n: number, many: number): Stage {
  const m = n >> 1
  const out = new Float64Array(many * m * m)
  const back = new Float64Array(many * n * n)
  const from = new Int32Array(out.length)
  return {
    knobs: [],
    out,
    forward(x) {
      for (let c = 0; c < many; c++) for (let y = 0; y < m; y++) for (let i = 0; i < m; i++) {
        const a = (c * n + y * 2) * n + i * 2
        let best = a
        for (const q of [a + 1, a + n, a + n + 1]) if (x[q]! > x[best]!) best = q
        const o = (c * m + y) * m + i
        from[o] = best
        out[o] = x[best]!
      }
      return out
    },
    backward(d) {
      back.fill(0)
      from.forEach((q, o) => (back[q] = d[o]!))
      return back
    },
  }
}

/** 모두 잇는 층 */
export function full(from: number, to: number, bell: () => number): Stage {
  const w = knobs(from * to, Math.sqrt(2 / from), bell)
  const b = knobs(to, 0, bell)
  const [out, back] = [new Float64Array(to), new Float64Array(from)]
  let x: Float64Array = back
  return {
    knobs: [w, b],
    out,
    forward(input) {
      x = input
      for (let t = 0; t < to; t++) {
        let sum = b.v[t]!
        for (let i = 0; i < from; i++) sum += w.v[t * from + i]! * x[i]!
        out[t] = sum
      }
      return out
    },
    backward(d) {
      back.fill(0)
      for (let t = 0; t < to; t++) {
        b.g[t]! += d[t]!
        for (let i = 0; i < from; i++) {
          w.g[t * from + i]! += d[t]! * x[i]!
          back[i]! += d[t]! * w.v[t * from + i]!
        }
      }
      return back
    },
  }
}

/** 점수를 확률로: 큰 점수일수록 훨씬 크게, 모두 더하면 1 */
export function softmax(z: ArrayLike<number>): number[] {
  const list = Array.from(z)
  const top = Math.max(...list)
  const e = list.map((v) => Math.exp(v - top))
  const sum = e.reduce((a, v) => a + v, 0)
  return e.map((v) => v / sum)
}

export const run = (stages: readonly Stage[], x: Float64Array): number[] => softmax(stages.reduce((v, s) => s.forward(v), x))
/** 한 장을 보고 기울기를 쌓는다. 돌려주는 값은 손실: 맞는 답의 확률이 낮을수록 크다 */
export function study(stages: readonly Stage[], x: Float64Array, answer: number, share: number): number {
  const p = run(stages, x)
  const d = Float64Array.from(p, (v, i) => (v - (i === answer ? 1 : 0)) * share)
  let g: Float64Array = d
  for (let i = stages.length - 1; i >= 0; i--) g = stages[i]!.backward(g)
  return -Math.log(Math.max(1e-12, p[answer]!))
}
