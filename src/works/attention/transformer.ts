// 작은 트랜스포머. 앞으로 가는 셈과 되짚어 오는 셈을 직접 적었다.
// 낱말 T 개가 저마다 숫자 d 개짜리 줄(벡터)로 들어와, 층을 지날 때마다 조금씩 고쳐진다.

/** 배우는 숫자 한 묶음과 그 기울기 */
export interface Knobs { v: Float64Array; g: Float64Array }
export interface Shape { vocab: number; length: number; d: number; heads: number; layers: number; hidden: number; order: boolean }
type Row = Float64Array

/** 표 곱하기: 줄마다 a 개인 x 를 줄마다 b 개로 바꾼다. 되짚기에서는 x 의 기울기를 돌려준다. */
function linear(w: Knobs, a: number, b: number) {
  let x: Row = new Float64Array(0)
  return {
    forward(input: Row): Row {
      x = input
      const rows = x.length / a
      const out = new Float64Array(rows * b)
      for (let t = 0; t < rows; t++) for (let i = 0; i < a; i++) {
        const v = x[t * a + i]!
        if (v) for (let j = 0; j < b; j++) out[t * b + j]! += v * w.v[i * b + j]!
      }
      return out
    },
    backward(d: Row): Row {
      const back = new Float64Array(x.length)
      for (let t = 0; t < x.length / a; t++) for (let i = 0; i < a; i++) {
        const v = x[t * a + i]!
        let sum = 0
        for (let j = 0; j < b; j++) {
          sum += d[t * b + j]! * w.v[i * b + j]!
          w.g[i * b + j]! += v * d[t * b + j]!
        }
        back[t * a + i] = sum
      }
      return back
    },
  }
}

/** 줄마다 크기를 1 언저리로 맞춘다 (RMS 정규화) */
function level(w: Knobs, d: number) {
  let x: Row = new Float64Array(0)
  let size: number[] = []
  return {
    forward(input: Row): Row {
      x = input
      size = Array.from({ length: x.length / d }, (_, t) => Math.sqrt(x.subarray(t * d, t * d + d).reduce((a, v) => a + v * v, 0) / d + 1e-6))
      return x.map((v, i) => (v / size[Math.floor(i / d)]!) * w.v[i % d]!)
    },
    backward(g: Row): Row {
      const back = new Float64Array(x.length)
      size.forEach((r, t) => {
        let along = 0
        for (let i = 0; i < d; i++) {
          const k = t * d + i
          w.g[i]! += (g[k]! * x[k]!) / r
          along += g[k]! * w.v[i]! * x[k]!
        }
        for (let i = 0; i < d; i++) back[t * d + i] = (g[t * d + i]! * w.v[i]! - (x[t * d + i]! * along) / (d * r * r)) / r
      })
      return back
    },
  }
}

/** 어텐션: 낱말마다 앞의 낱말들을 얼마나 볼지 정하고, 그만큼씩 섞어 가져온다 */
function attention(q: Knobs, k: Knobs, v: Knobs, o: Knobs, d: number, heads: number) {
  const [toQ, toK, toV, toO] = [linear(q, d, d), linear(k, d, d), linear(v, d, d), linear(o, d, d)]
  const s = d / heads
  const root = 1 / Math.sqrt(s)
  let [Q, K, V]: Row[] = [new Float64Array(0), new Float64Array(0), new Float64Array(0)] as Row[]
  const self = {
    /** look[머리 * T * T + 보는 낱말 * T + 보이는 낱말] */
    look: new Float64Array(0) as Row,
    forward(x: Row): Row {
      ;[Q, K, V] = [toQ.forward(x), toK.forward(x), toV.forward(x)]
      const T = x.length / d
      const out = new Float64Array(x.length)
      self.look = new Float64Array(heads * T * T)
      for (let h = 0; h < heads; h++) for (let t = 0; t < T; t++) {
        const row = self.look.subarray((h * T + t) * T, (h * T + t + 1) * T)
        // 묻는 말과 이름표가 얼마나 맞는지. 뒤에 올 낱말은 보지 않는다.
        let top = -Infinity
        for (let u = 0; u <= t; u++) {
          let dot = 0
          for (let i = h * s; i < (h + 1) * s; i++) dot += Q![t * d + i]! * K![u * d + i]!
          row[u] = dot * root
          top = Math.max(top, row[u]!)
        }
        let sum = 0
        for (let u = 0; u <= t; u++) sum += row[u] = Math.exp(row[u]! - top)
        for (let u = 0; u <= t; u++) {
          row[u]! /= sum
          for (let i = h * s; i < (h + 1) * s; i++) out[t * d + i]! += row[u]! * V![u * d + i]!
        }
      }
      return toO.forward(out)
    },
    backward(g: Row): Row {
      const dOut = toO.backward(g)
      const [dQ, dK, dV] = [new Float64Array(g.length), new Float64Array(g.length), new Float64Array(g.length)]
      const T = g.length / d
      const gain = new Float64Array(T)
      for (let h = 0; h < heads; h++) for (let t = 0; t < T; t++) {
        const row = self.look.subarray((h * T + t) * T, (h * T + t + 1) * T)
        let mean = 0
        for (let u = 0; u <= t; u++) {
          let sum = 0
          for (let i = h * s; i < (h + 1) * s; i++) {
            dV[u * d + i]! += row[u]! * dOut[t * d + i]!
            sum += V![u * d + i]! * dOut[t * d + i]!
          }
          gain[u] = sum
          mean += row[u]! * sum
        }
        for (let u = 0; u <= t; u++) {
          const e = row[u]! * (gain[u]! - mean) * root
          for (let i = h * s; i < (h + 1) * s; i++) {
            dQ[t * d + i]! += e * K![u * d + i]!
            dK[u * d + i]! += e * Q![t * d + i]!
          }
        }
      }
      const back = toQ.backward(dQ)
      const [b, c] = [toK.backward(dK), toV.backward(dV)]
      return back.map((v, i) => v + b[i]! + c[i]!)
    },
  }
  return self
}

export interface Model {
  shape: Shape
  knobs: Knobs[]
  /** 낱말 번호들을 받아, 자리마다 다음 낱말의 점수를 낸다 (T × vocab) */
  forward(tokens: readonly number[]): Row
  backward(d: Row): void
  /** 층마다의 어텐션 */
  looks(): Row[]
  /** 층을 지날 때마다의 줄들 (들머리, 어텐션 뒤, MLP 뒤, …) */
  trail: Row[]
  /** 아무 줄이나 마지막 층에 바로 넣어 본 점수 */
  read(x: Row): Row
}

export function transformer(shape: Shape, dice: () => number): Model {
  const { vocab, length, d, heads, layers, hidden } = shape
  const bell = () => Math.sqrt(-2 * Math.log(dice() + 1e-12)) * Math.cos(2 * Math.PI * dice())
  const knobs: Knobs[] = []
  const make = (count: number, size: number, fixed = 0): Knobs => {
    const k = { v: Float64Array.from({ length: count }, () => fixed || bell() * size), g: new Float64Array(count) }
    knobs.push(k)
    return k
  }
  const word = make(vocab * d, 0.3)
  const place = make(length * d, 0.3)
  const small = 1 / Math.sqrt(d)
  const blocks = Array.from({ length: layers }, () => {
    const n1 = level(make(d, 0, 1), d)
    const att = attention(make(d * d, small), make(d * d, small), make(d * d, small), make(d * d, small / Math.sqrt(2 * layers)), d, heads)
    const n2 = level(make(d, 0, 1), d)
    const up = linear(make(d * hidden, small), d, hidden)
    const down = linear(make(hidden * d, 1 / Math.sqrt(hidden * layers)), hidden, d)
    let on: Row = new Float64Array(0)
    return {
      att,
      forward(x: Row, trail: Row[]): Row {
        const a = att.forward(n1.forward(x))
        const y = x.map((v, i) => v + a[i]!) // 원래 줄에 더한다
        on = up.forward(n2.forward(y))
        const m = down.forward(on.map((v) => (v > 0 ? v : 0)))
        const z = y.map((v, i) => v + m[i]!)
        trail.push(y, z)
        return z
      },
      backward(g: Row): Row {
        const m = n2.backward(up.backward(down.backward(g).map((v, i) => (on[i]! > 0 ? v : 0))))
        const y = g.map((v, i) => v + m[i]!)
        const a = n1.backward(att.backward(y))
        return y.map((v, i) => v + a[i]!)
      },
    }
  })
  const last = level(make(d, 0, 1), d)
  const out = linear(make(d * vocab, small), d, vocab)
  let seen: readonly number[] = []
  const model: Model = {
    shape,
    knobs,
    trail: [],
    looks: () => blocks.map((b) => b.att.look),
    read: (x) => out.forward(last.forward(x)),
    forward(tokens) {
      seen = tokens
      let x: Row = new Float64Array(tokens.length * d)
      tokens.forEach((w, t) => {
        for (let i = 0; i < d; i++) x[t * d + i] = word.v[w * d + i]! + (shape.order ? place.v[t * d + i]! : 0)
      })
      model.trail = [x]
      for (const b of blocks) x = b.forward(x, model.trail)
      return model.read(x)
    },
    backward(g) {
      let x = last.backward(out.backward(g))
      for (let i = blocks.length - 1; i >= 0; i--) x = blocks[i]!.backward(x)
      seen.forEach((w, t) => {
        for (let i = 0; i < d; i++) {
          word.g[w * d + i]! += x[t * d + i]!
          if (shape.order) place.g[t * d + i]! += x[t * d + i]!
        }
      })
    },
  }
  return model
}

export function softmax(z: ArrayLike<number>, heat = 1): number[] {
  const list = Array.from(z)
  const top = Math.max(...list)
  const e = list.map((v) => Math.exp((v - top) / heat))
  const sum = e.reduce((a, v) => a + v, 0)
  return e.map((v) => v / sum)
}
/** 자리마다 맞는 다음 낱말(target, 없으면 -1)을 알려 주고 기울기를 쌓는다. 돌려주는 값은 손실의 합 */
export function study(m: Model, tokens: readonly number[], target: readonly number[], share: number): number {
  const V = m.shape.vocab
  const z = m.forward(tokens)
  const g = new Float64Array(z.length)
  let sum = 0
  target.forEach((want, t) => {
    if (want < 0) return
    softmax(z.subarray(t * V, t * V + V)).forEach((p, i) => (g[t * V + i] = (p - (i === want ? 1 : 0)) * share))
    sum -= Math.log(Math.max(1e-12, (g[t * V + want]! / share) + 1))
  })
  m.backward(g)
  return sum
}
