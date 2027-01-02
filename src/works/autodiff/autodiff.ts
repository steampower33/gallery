// 자동 미분: 셈을 하나씩 따라가며 미분값을 함께 나른다. 앞으로 나르는 법과 거꾸로 되짚는 법.

/** 수를 다루는 방법을 갈아 끼울 수 있게 한 틀. 같은 식을 그냥 수로도, 미분을 함께 나르는 수로도 셈한다. */
export interface Algebra<T> {
  lift(v: number): T
  value(a: T): number
  add(a: T, b: T): T
  sub(a: T, b: T): T
  mul(a: T, b: T): T
  div(a: T, b: T): T
  sqrt(a: T): T
  sin(a: T): T
  cos(a: T): T
  log(a: T): T
}

// ── 그냥 수 ──────────────────────────────────────────────
export const plain: Algebra<number> = {
  lift: (v) => v,
  value: (a) => a,
  add: (a, b) => a + b,
  sub: (a, b) => a - b,
  mul: (a, b) => a * b,
  div: (a, b) => a / b,
  sqrt: Math.sqrt,
  sin: Math.sin,
  cos: Math.cos,
  log: Math.log,
}

// ── 앞으로: 값과 미분을 짝지어 나른다 (이원수) ───────────
/** v 는 값, d 는 고른 입력 하나에 대한 미분. */
export interface Dual {
  v: number
  d: number
}
export const dual: Algebra<Dual> = {
  lift: (v) => ({ v, d: 0 }),
  value: (a) => a.v,
  add: (a, b) => ({ v: a.v + b.v, d: a.d + b.d }),
  sub: (a, b) => ({ v: a.v - b.v, d: a.d - b.d }),
  mul: (a, b) => ({ v: a.v * b.v, d: a.d * b.v + a.v * b.d }), // 곱의 미분
  div: (a, b) => ({ v: a.v / b.v, d: (a.d * b.v - a.v * b.d) / (b.v * b.v) }),
  sqrt: (a) => {
    const r = Math.sqrt(a.v)
    return { v: r, d: a.d / (2 * r) }
  },
  sin: (a) => ({ v: Math.sin(a.v), d: a.d * Math.cos(a.v) }),
  cos: (a) => ({ v: Math.cos(a.v), d: -a.d * Math.sin(a.v) }),
  log: (a) => ({ v: Math.log(a.v), d: a.d / a.v }),
}

// ── 거꾸로: 셈을 적어 두었다가 끝에서부터 되짚는다 ───────
/**
 * 테이프. 셈 하나가 한 줄이다: 값, 재료 둘의 번호, 재료 각각에 대한 이 셈의 미분.
 * 여기서 수는 테이프의 줄 번호다.
 */
export class Tape implements Algebra<number> {
  size = 0
  v = new Float64Array(1024)
  private a = new Int32Array(1024)
  private b = new Int32Array(1024)
  private da = new Float64Array(1024)
  private db = new Float64Array(1024)

  private push(v: number, a: number, da: number, b = -1, db = 0): number {
    if (this.size === this.v.length) {
      const grow = <A extends Float64Array | Int32Array>(old: A): A => {
        const next = new (old.constructor as new (n: number) => A)(old.length * 2)
        next.set(old)
        return next
      }
      ;[this.v, this.a, this.b, this.da, this.db] = [grow(this.v), grow(this.a), grow(this.b), grow(this.da), grow(this.db)]
    }
    const i = this.size++
    this.v[i] = v
    this.a[i] = a
    this.b[i] = b
    this.da[i] = da
    this.db[i] = db
    return i
  }
  lift = (v: number) => this.push(v, -1, 0)
  value = (i: number) => this.v[i]!
  add = (a: number, b: number) => this.push(this.v[a]! + this.v[b]!, a, 1, b, 1)
  sub = (a: number, b: number) => this.push(this.v[a]! - this.v[b]!, a, 1, b, -1)
  mul = (a: number, b: number) => this.push(this.v[a]! * this.v[b]!, a, this.v[b]!, b, this.v[a]!)
  div = (a: number, b: number) => this.push(this.v[a]! / this.v[b]!, a, 1 / this.v[b]!, b, -this.v[a]! / (this.v[b]! * this.v[b]!))
  sqrt = (a: number) => {
    const r = Math.sqrt(this.v[a]!)
    return this.push(r, a, 1 / (2 * r))
  }
  sin = (a: number) => this.push(Math.sin(this.v[a]!), a, Math.cos(this.v[a]!))
  cos = (a: number) => this.push(Math.cos(this.v[a]!), a, -Math.sin(this.v[a]!))
  log = (a: number) => this.push(Math.log(this.v[a]!), a, 1 / this.v[a]!)

  /**
   * 줄 out 의 값을 모든 줄에 대해 미분한 것. 끝에 1을 놓고 거꾸로 훑으며,
   * 줄마다 자기가 받은 것을 재료에게 (이 셈의 미분을 곱해) 넘긴다.
   */
  grad(out: number): Float64Array {
    const bar = new Float64Array(this.size)
    bar[out] = 1
    for (let i = out; i >= 0; i--) {
      const g = bar[i]!
      if (g === 0) continue
      if (this.a[i]! >= 0) bar[this.a[i]!]! += g * this.da[i]!
      if (this.b[i]! >= 0) bar[this.b[i]!]! += g * this.db[i]!
    }
    return bar
  }
  /** 그림에서 쓰려고: 줄 i 의 재료. */
  parents = (i: number) => [this.a[i]!, this.b[i]!] as const
}

// ── 미분해 볼 것들 ───────────────────────────────────────
/** 작은 식: ln(x) + x·y − sin(y) */
export function example<T>(A: Algebra<T>, x: T, y: T): T {
  return A.sub(A.add(A.log(x), A.mul(x, y)), A.sin(y))
}
/** 차분에 쓸 까다로운 함수: e^x / (sin³x + cos³x) */
export function wiggle<T>(A: Algebra<T>, x: T, ex: T): T {
  const [s, c] = [A.sin(x), A.cos(x)]
  return A.div(ex, A.add(A.mul(A.mul(s, s), s), A.mul(A.mul(c, c), c)))
}
export const GRAVITY = 9.8
/**
 * 공을 던진다. 중력과 공기 저항(빠르기의 제곱에 비례)을 받으며 steps 걸음을 간다.
 * push 가 있으면 걸음마다 그만큼 더 민다 (가로, 세로가 번갈아 든 배열).
 */
export function flight<T>(A: Algebra<T>, vx: T, vy: T, steps: number, dt: number, drag: number, push?: readonly T[], path?: number[]): { x: T; y: T } {
  let [x, y] = [A.lift(0), A.lift(0)]
  const [h, k, g] = [A.lift(dt), A.lift(drag * dt), A.lift(GRAVITY * dt)]
  for (let i = 0; i < steps; i++) {
    const slow = A.mul(k, A.sqrt(A.add(A.mul(vx, vx), A.mul(vy, vy)))) // 저항: 빠를수록 세다
    vx = A.sub(vx, A.mul(slow, vx))
    vy = A.sub(A.sub(vy, A.mul(slow, vy)), g)
    if (push) {
      vx = A.add(vx, A.mul(push[2 * i]!, h))
      vy = A.add(vy, A.mul(push[2 * i + 1]!, h))
    }
    x = A.add(x, A.mul(vx, h))
    y = A.add(y, A.mul(vy, h))
    path?.push(A.value(x), A.value(y))
  }
  return { x, y }
}
/** 과녁에서 빗나간 거리의 제곱. */
export function miss<T>(A: Algebra<T>, at: { x: T; y: T }, tx: number, ty: number): T {
  const [dx, dy] = [A.sub(at.x, A.lift(tx)), A.sub(at.y, A.lift(ty))]
  return A.add(A.mul(dx, dx), A.mul(dy, dy))
}
/**
 * 높이 h0 에서 일정한 빠르기로 내려가 바닥에 튀는 공의 마지막 높이.
 * exact 가 false 면 걸음이 끝났을 때 바닥 아래면 빠르기만 뒤집는다. true 면 걸음 안에서 닿는 때를 셈해 그만큼 되돌린다.
 */
export function bounce<T>(A: Algebra<T>, h0: T, speed: number, steps: number, dt: number, exact: boolean): T {
  let y = h0
  let v = -speed
  for (let i = 0; i < steps; i++) {
    y = A.add(y, A.lift(v * dt))
    if (A.value(y) < 0 && v < 0) {
      v = -v
      if (exact) y = A.sub(A.lift(0), y) // 바닥 아래로 간 만큼 위로: 닿은 뒤 남은 시간 동안 올라간 자리
    }
  }
  return y
}
/** 밀어 주는 힘을 받으며 흔들리는 진자의 마지막 각. 처음 각이 조금 달라지면 나중에는 크게 달라진다. */
export function swing<T>(A: Algebra<T>, angle: T, steps: number, dt: number, trace?: (t: number, a: T) => void): T {
  let speed = A.lift(0)
  const [h, damp] = [A.lift(dt), A.lift(0.5 * dt)]
  for (let i = 0; i < steps; i++) {
    const drive = 1.5 * Math.cos((2 / 3) * i * dt)
    speed = A.add(A.sub(speed, A.mul(damp, speed)), A.mul(h, A.sub(A.lift(drive), A.sin(angle))))
    angle = A.add(angle, A.mul(h, speed))
    trace?.((i + 1) * dt, angle)
  }
  return angle
}

// ── 견줄 상대: 차분 ──────────────────────────────────────
/** 앞쪽 차분: 조금 옮겨 보고 달라진 만큼을 나눈다. */
export const forward = (f: (x: number) => number, x: number, h: number) => (f(x + h) - f(x)) / h
/** 가운데 차분: 양쪽으로 옮겨 본다. */
export const central = (f: (x: number) => number, x: number, h: number) => (f(x + h) - f(x - h)) / (2 * h)
