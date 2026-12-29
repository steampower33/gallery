// 시간을 한 걸음씩 가는 여러 방법. 상태는 숫자의 줄이고, f(t, y) 는 지금 얼마나 빨리 변하는지를 돌려준다.

export type State = readonly number[]
export type Slope = (t: number, y: State) => State

/** y + h·k */
const go = (y: State, k: State, h: number): number[] => y.map((v, i) => v + h * k[i]!)

/** 앞으로 오일러: 지금의 기울기를 믿고 끝까지 간다. */
export const euler = (f: Slope, t: number, y: State, h: number): State => go(y, f(t, y), h)

/** 가운데 점: 반만 가 보고, 거기서 본 기울기로 처음부터 다시 간다. */
export function midpoint(f: Slope, t: number, y: State, h: number): State {
  const half = go(y, f(t, y), h / 2)
  return go(y, f(t + h / 2, half), h)
}

/** 룽게-쿠타 4차: 처음에서 한 번, 가운데에서 두 번, 끝에서 한 번 보고 1:2:2:1 로 섞는다. */
export function rk4(f: Slope, t: number, y: State, h: number): State {
  const a = f(t, y)
  const b = f(t + h / 2, go(y, a, h / 2))
  const c = f(t + h / 2, go(y, b, h / 2))
  const d = f(t + h, go(y, c, h))
  return y.map((v, i) => v + (h / 6) * (a[i]! + 2 * b[i]! + 2 * c[i]! + d[i]!))
}

/** 뒤로 오일러: 도착한 자리의 기울기로 간다. 도착할 자리를 아직 모르니 방정식을 풀어야 한다 (뉴턴 방법). */
export function backward(f: Slope, t: number, y: State, h: number): State {
  const n = y.length
  let x = [...y]
  for (let turn = 0; turn < 8; turn++) {
    // 0 이 되어야 하는 값: x - y - h·f(x)
    const fx = f(t + h, x)
    const wrong = x.map((v, i) => v - y[i]! - h * fx[i]!)
    if (Math.max(...wrong.map(Math.abs)) < 1e-12) break
    // x 를 조금 흔들어 보고 기울기 행렬을 만든다
    const rows = wrong.map((w) => [...new Array<number>(n).fill(0), -w])
    for (let j = 0; j < n; j++) {
      const e = 1e-6 * Math.max(1, Math.abs(x[j]!))
      const moved = f(t + h, x.map((v, i) => (i === j ? v + e : v)))
      for (let i = 0; i < n; i++) rows[i]![j] = (i === j ? 1 : 0) - (h * (moved[i]! - fx[i]!)) / e
    }
    x = go(x, solve(rows), 1)
  }
  return x
}
/** 가우스 소거. 줄마다 끝에 오른쪽 값이 붙어 있다. */
function solve(rows: number[][]): number[] {
  const n = rows.length
  for (let c = 0; c < n; c++) {
    let best = c
    for (let r = c + 1; r < n; r++) if (Math.abs(rows[r]![c]!) > Math.abs(rows[best]![c]!)) best = r
    ;[rows[c], rows[best]] = [rows[best]!, rows[c]!]
    for (let r = 0; r < n; r++) {
      if (r === c) continue
      const k = rows[r]![c]! / rows[c]![c]!
      for (let j = c; j <= n; j++) rows[r]![j]! -= k * rows[c]![j]!
    }
  }
  return rows.map((row, i) => row[n]! / row[i]!)
}

/** 심플렉틱 오일러: 속도를 먼저 고치고, 고친 속도로 자리를 옮긴다. 앞 절반이 자리, 뒤 절반이 속도인 상태에 쓴다. */
export function symplectic(f: Slope, t: number, y: State, h: number): State {
  const n = y.length / 2
  const k = f(t, y)
  const v = y.slice(n).map((s, i) => s + h * k[n + i]!)
  return [...y.slice(0, n).map((p, i) => p + h * v[i]!), ...v]
}
/** 도약 (속도 베를레): 속도를 반, 자리를 하나, 속도를 다시 반. */
export function leapfrog(f: Slope, t: number, y: State, h: number): State {
  const n = y.length / 2
  const a = f(t, y).slice(n)
  const v = y.slice(n).map((s, i) => s + (h / 2) * a[i]!)
  const x = y.slice(0, n).map((p, i) => p + h * v[i]!)
  const b = f(t + h, [...x, ...v]).slice(n)
  return [...x, ...v.map((s, i) => s + (h / 2) * b[i]!)]
}

/** 걸음을 스스로 정한다: 한 번에 간 것과 반씩 두 번 간 것이 얼마나 다른지 보고 다음 걸음을 고른다. */
export function adaptive(f: Slope, t: number, y: State, h: number, allow: number): { y: State; t: number; next: number; tries: number } {
  for (let tries = 1; ; tries++) {
    const once = rk4(f, t, y, h)
    const twice = rk4(f, t + h / 2, rk4(f, t, y, h / 2), h / 2)
    const wrong = Math.max(...once.map((v, i) => Math.abs(v - twice[i]!))) / 15
    // 4차 방법의 한 걸음 오차는 h 의 5제곱을 따라 준다
    const grow = Math.max(0.2, Math.min(3, 0.9 * (allow / Math.max(wrong, 1e-16)) ** 0.2))
    if (wrong <= allow || h < 1e-6) return { y: twice, t: t + h, next: h * grow, tries }
    h *= grow
  }
}

/** 해 둘레를 도는 행성: 자리 둘, 속도 둘. 당기는 힘은 거리의 제곱에 반비례한다. */
export const orbit: Slope = (_, [x, y, u, v]) => {
  const r3 = Math.hypot(x!, y!) ** 3
  return [u!, v!, -x! / r3, -y! / r3]
}
/** 용수철: 자리와 속도 */
export const spring: Slope = (_, [x, v]) => [v!, -x!]

/** y' = z·y 를 한 걸음 갔을 때 몇 배가 되는가 (z 는 복소수). 1보다 크면 걸음마다 커진다. */
export function growth(method: 'euler' | 'midpoint' | 'rk4' | 'backward', re: number, im: number): number {
  const mul = (a: number, b: number): [number, number] => [a * re - b * im, a * im + b * re]
  if (method === 'backward') return 1 / Math.hypot(1 - re, im)
  const many = method === 'euler' ? 1 : method === 'midpoint' ? 2 : 4
  // 1 + z + z²/2 + z³/6 + z⁴/24 를 필요한 데까지
  let [p, q] = [1, 0]
  let [sr, si] = [1, 0]
  for (let k = 1; k <= many; k++) {
    ;[p, q] = mul(p, q)
    p /= k
    q /= k
    sr += p
    si += q
  }
  return Math.hypot(sr, si)
}
