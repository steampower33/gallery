// 칸마다 적은 값의 차이로 열과 물결과 흐름을 셈한다. r 과 c 는 걸음의 크기를 칸에 견준 수다.

type Row = Float64Array

/** 기울기 세 가지. 가운데 것은 오차가 h 의 제곱으로 준다. */
export const ahead = (f: (x: number) => number, x: number, h: number) => (f(x + h) - f(x)) / h
export const behind = (f: (x: number) => number, x: number, h: number) => (f(x) - f(x - h)) / h
export const central = (f: (x: number) => number, x: number, h: number) => (f(x + h) - f(x - h)) / (2 * h)

/** 굽은 정도: 이웃 둘의 합에서 나의 두 배를 뺀 것. 끝 칸은 이웃이 나와 같다고 본다 (열이 새지 않는 벽). */
const bend = (u: Row, i: number) => (u[i - 1] ?? u[i]!) + (u[i + 1] ?? u[i]!) - 2 * u[i]!

/** 열: 이웃의 평균 쪽으로 다가간다. r = 퍼지는 빠르기 × dt / dx². 반을 넘으면 터진다. */
export const heat = (u: Row, r: number): Row => u.map((v, i) => v + r * bend(u, i))

/** 열을 한꺼번에 풀기. share 가 1이면 새 값의 굽은 정도만, 0.5면 옛 값과 새 값을 반씩 쓴다 (크랭크-니컬슨). */
export function heatSolve(u: Row, r: number, share: number): Row {
  const n = u.length
  const k = r * share
  // 칸마다 식 하나: -k·왼쪽 + (1 + 2k)·나 - k·오른쪽 = 아는 값. 세 줄짜리 식이라 한 번 내려갔다 올라오면 풀린다
  const right = u.map((v, i) => v + r * (1 - share) * bend(u, i))
  const above = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    const own = 1 + k * ((i > 0 ? 1 : 0) + (i < n - 1 ? 1 : 0)) + (i > 0 ? k * above[i - 1]! : 0)
    above[i] = i < n - 1 ? -k / own : 0
    right[i] = (right[i]! + (i > 0 ? k * right[i - 1]! : 0)) / own
  }
  for (let i = n - 2; i >= 0; i--) right[i]! -= above[i]! * right[i + 1]!
  return right
}

export type Edge = 'fixed' | 'free' | 'open'
/** 물결: 굽은 정도가 가속도다. c 는 한 걸음에 물결이 가는 칸 수. 1을 넘으면 터진다. */
export function wave(u: Row, old: Row, c: number, edge: Edge): Row {
  const n = u.length
  const next = u.map((v, i) => 2 * v - old[i]! + c * c * bend(u, i))
  if (edge === 'fixed') next[0] = next[n - 1] = 0
  if (edge === 'open') {
    // 끝 칸은 바깥으로 나가는 물결만 있다고 본다
    const k = (c - 1) / (c + 1)
    next[0] = u[1]! + k * (next[1]! - u[0]!)
    next[n - 1] = u[n - 2]! + k * (next[n - 2]! - u[n - 1]!)
  }
  return next
}

/** 나르기: 모양이 오른쪽으로 c 칸 간다. 양 끝은 이어져 있다. */
export function carry(u: Row, c: number, way: 'central' | 'upwind' | 'second'): Row {
  const n = u.length
  return u.map((v, i) => {
    const [l, r] = [u[(i + n - 1) % n]!, u[(i + 1) % n]!]
    if (way === 'upwind') return v - c * (v - l) // 흘러오는 쪽만 본다
    const straight = v - (c / 2) * (r - l)
    return way === 'central' ? straight : straight + ((c * c) / 2) * (l + r - 2 * v) // 락스-벤드로프
  })
}

/** 이웃한 칸마다 angle 만큼 돌아가는 물결 무늬가 한 걸음 뒤 몇 배가 되는가. angle 이 π 면 톱니다. */
export function growth(angle: number, r: number, share: number): number {
  const s = 4 * r * Math.sin(angle / 2) ** 2
  return (1 - (1 - share) * s) / (1 + share * s)
}

/** 평면의 물결. 벽은 막혀 있고, keep 은 걸음마다 남는 비율이다. */
export function pool(u: Float32Array, old: Float32Array, nx: number, ny: number, c: number, keep: number): void {
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i
      const v = u[k]!
      const sum = u[i > 0 ? k - 1 : k]! + u[i < nx - 1 ? k + 1 : k]! + u[j > 0 ? k - nx : k]! + u[j < ny - 1 ? k + nx : k]!
      old[k] = v + (v - old[k]!) * keep + c * c * (sum - 4 * v) // 옛 값 위에 새 값을 덮어쓴다
    }
}
