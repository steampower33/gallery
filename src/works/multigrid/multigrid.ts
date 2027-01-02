// 다중격자: 촘촘한 격자에서는 거친 오차만 지우고, 매끈한 오차는 성긴 격자로 내려보내 지운다.
// 푸는 식은 -∇²u = f, 네모 판의 가장자리에서 u = 0.

// ── 한 줄짜리 (1차원): 오차가 줄어드는 모습을 보기 위한 것 ──
/** 가중 야코비 한 번. 점마다 두 이웃의 평균 쪽으로 omega 만큼 간다. u 의 양 끝은 0. */
export function relax1(u: Float64Array, f: Float64Array, omega: number): void {
  const n = u.length - 1
  const h2 = 1 / (n * n)
  const old = u.slice()
  for (let i = 1; i < n; i++) u[i] = (1 - omega) * old[i]! + omega * 0.5 * (old[i - 1]! + old[i + 1]! + h2 * f[i]!)
}
/** 남은 것: r = f - Au */
export function residual1(u: Float64Array, f: Float64Array): Float64Array {
  const n = u.length - 1
  const r = new Float64Array(n + 1)
  for (let i = 1; i < n; i++) r[i] = f[i]! - (2 * u[i]! - u[i - 1]! - u[i + 1]!) * n * n
  return r
}
/** 성긴 격자로 내려보낸다: 자기와 두 이웃을 1, 2, 1 로 섞는다. */
export function restrict1(fine: Float64Array): Float64Array {
  const n = (fine.length - 1) / 2
  const coarse = new Float64Array(n + 1)
  for (let i = 1; i < n; i++) coarse[i] = 0.25 * fine[2 * i - 1]! + 0.5 * fine[2 * i]! + 0.25 * fine[2 * i + 1]!
  return coarse
}
/** 촘촘한 격자로 올린다: 겹치는 점은 그대로, 사이 점은 두 이웃의 평균. */
export function prolong1(coarse: Float64Array): Float64Array {
  const n = (coarse.length - 1) * 2
  const fine = new Float64Array(n + 1)
  for (let i = 0; i <= n; i++) fine[i] = i % 2 ? 0.5 * (coarse[(i - 1) / 2]! + coarse[(i + 1) / 2]!) : coarse[i / 2]!
  return fine
}
/** V 사이클 한 번 (1차원). 가장 성긴 격자에는 미지수가 하나뿐이라 바로 푼다. */
export function vcycle1(u: Float64Array, f: Float64Array, omega = 2 / 3, pre = 2, post = 1): void {
  const n = u.length - 1
  if (n === 2) {
    u[1] = f[1]! / 8
    return
  }
  for (let k = 0; k < pre; k++) relax1(u, f, omega)
  const rc = restrict1(residual1(u, f))
  const ec = new Float64Array(rc.length)
  vcycle1(ec, rc, omega, pre, post)
  const e = prolong1(ec)
  for (let i = 1; i < n; i++) u[i]! += e[i]!
  for (let k = 0; k < post; k++) relax1(u, f, omega)
}
/** 가중 야코비가 k 번째 물결을 한 번에 몇 배로 줄이나 (n 칸짜리 격자). */
export const damping = (k: number, n: number, omega: number) => 1 - 2 * omega * Math.sin((k * Math.PI) / (2 * n)) ** 2

// ── 판 (2차원) ───────────────────────────────────────────
/** 격자 한 층. 한 변이 n 칸이고 점은 (n+1)×(n+1) 개다. */
export interface Level {
  n: number
  u: Float64Array
  f: Float64Array
  r: Float64Array
}
const make = (n: number): Level => ({ n, u: new Float64Array((n + 1) * (n + 1)), f: new Float64Array((n + 1) * (n + 1)), r: new Float64Array((n + 1) * (n + 1)) })
/** 가장 촘촘한 n 칸부터 반씩 줄여 2칸까지. */
export function levels(n: number): Level[] {
  const out: Level[] = []
  for (let m = n; m >= 2; m /= 2) out.push(make(m))
  return out
}
/** 가우스-자이델 한 번 훑기. 점마다 네 이웃의 평균(과 f)으로 바꾸되, 이미 바꾼 이웃을 바로 쓴다. */
export function relax(L: Level, times = 1): void {
  const { n, u, f } = L
  const [w, h2] = [n + 1, 1 / (n * n)]
  for (let t = 0; t < times; t++)
    for (let j = 1; j < n; j++)
      for (let i = 1; i < n; i++) {
        const c = j * w + i
        u[c] = 0.25 * (u[c - 1]! + u[c + 1]! + u[c - w]! + u[c + w]! + h2 * f[c]!)
      }
}
/** 남은 것 r = f - Au 를 채우고, 그 가운데 가장 큰 크기를 돌려준다. */
export function residual(L: Level): number {
  const { n, u, f, r } = L
  const [w, k] = [n + 1, n * n]
  let top = 0
  for (let j = 1; j < n; j++)
    for (let i = 1; i < n; i++) {
      const c = j * w + i
      r[c] = f[c]! - k * (4 * u[c]! - u[c - 1]! - u[c + 1]! - u[c - w]! - u[c + w]!)
      top = Math.max(top, Math.abs(r[c]!))
    }
  return top
}
/** 촘촘한 층의 값 src 를 성긴 층의 dst 로: 자기 4, 옆 2, 모서리 1 로 섞어 16으로 나눈다. */
export function restrict(src: Float64Array, n: number, dst: Float64Array): void {
  const [w, m, v] = [n + 1, n / 2, n / 2 + 1]
  for (let j = 1; j < m; j++)
    for (let i = 1; i < m; i++) {
      const c = 2 * j * w + 2 * i
      dst[j * v + i] = (4 * src[c]! + 2 * (src[c - 1]! + src[c + 1]! + src[c - w]! + src[c + w]!) + src[c - w - 1]! + src[c - w + 1]! + src[c + w - 1]! + src[c + w + 1]!) / 16
    }
}
/** 성긴 층의 값을 촘촘한 층에 더한다 (add 가 false 면 덮어쓴다). 사이 점은 이웃의 평균. */
export function prolong(coarse: Float64Array, m: number, fine: Float64Array, add = true): void {
  const [n, v] = [2 * m, m + 1]
  const w = n + 1
  for (let j = 1; j < n; j++)
    for (let i = 1; i < n; i++) {
      const [a, b] = [i >> 1, j >> 1]
      const [x, y] = [i & 1, j & 1]
      const c = b * v + a
      const value = x && y ? 0.25 * (coarse[c]! + coarse[c + 1]! + coarse[c + v]! + coarse[c + v + 1]!) : x ? 0.5 * (coarse[c]! + coarse[c + 1]!) : y ? 0.5 * (coarse[c]! + coarse[c + v]!) : coarse[c]!
      fine[j * w + i] = add ? fine[j * w + i]! + value : value
    }
}
/**
 * V 사이클 한 번. 층 at 에서 시작한다.
 * 훑고, 남은 것을 내려보내고, 아래층에서 그것을 (같은 방법으로) 풀고, 올려서 더하고, 다시 훑는다.
 */
export function vcycle(ls: readonly Level[], at = 0, pre = 2, post = 1): void {
  const L = ls[at]!
  if (L.n === 2) {
    L.u[4] = L.f[4]! / 16 // 미지수 하나: 4u·n² = f
    return
  }
  relax(L, pre)
  residual(L)
  const below = ls[at + 1]!
  restrict(L.r, L.n, below.f)
  below.u.fill(0)
  vcycle(ls, at + 1, pre, post)
  prolong(below.u, below.n, L.u)
  relax(L, post)
}
/** 완전 다중격자: 가장 성긴 층에서 풀고, 올려서 첫 어림으로 삼고, 층마다 V 사이클을 한 번씩 돈다. */
export function full(ls: readonly Level[]): void {
  const rhs: Float64Array[] = [ls[0]!.f.slice()]
  for (let l = 1; l < ls.length; l++) {
    rhs.push(new Float64Array(ls[l]!.f.length))
    restrict(rhs[l - 1]!, ls[l - 1]!.n, rhs[l]!)
  }
  for (let l = ls.length - 1; l >= 0; l--) {
    const L = ls[l]!
    L.f.set(rhs[l]!)
    if (l === ls.length - 1) L.u.fill(0)
    else prolong(ls[l + 1]!.u, ls[l + 1]!.n, L.u, false)
    vcycle(ls, l)
    L.f.set(rhs[l]!) // V 사이클이 아래층의 f 를 남은 것으로 덮어썼으니 되돌려 둔다
  }
}
/** 견줄 상대: 켤레기울기. 남은 것이 처음의 tol 배가 될 때까지 돈 횟수. */
export function conjugate(L: Level, tol: number, most = 100000): number {
  const { n, u } = L
  const [w, k] = [n + 1, n * n]
  const apply = (x: Float64Array, out: Float64Array) => {
    for (let j = 1; j < n; j++)
      for (let i = 1; i < n; i++) {
        const c = j * w + i
        out[c] = k * (4 * x[c]! - x[c - 1]! - x[c + 1]! - x[c - w]! - x[c + w]!)
      }
  }
  const dot = (a: Float64Array, b: Float64Array) => {
    let s = 0
    for (let c = 0; c < a.length; c++) s += a[c]! * b[c]!
    return s
  }
  residual(L)
  const r = L.r.slice()
  const p = r.slice()
  const q = new Float64Array(r.length)
  let rr = dot(r, r)
  const stop = rr * tol * tol
  let it = 0
  while (rr > stop && it < most) {
    apply(p, q)
    const alpha = rr / dot(p, q)
    for (let c = 0; c < u.length; c++) {
      u[c]! += alpha * p[c]!
      r[c]! -= alpha * q[c]!
    }
    const next = dot(r, r)
    for (let c = 0; c < u.length; c++) p[c] = r[c]! + (next / rr) * p[c]!
    rr = next
    it++
  }
  return it
}
