// 실수의 눈금, 그리고 오차를 줄이는 셈법. f() 는 32비트 실수로 반올림한다.

export const f = Math.fround

/** 32비트를 부호 1, 지수 8, 가수 23 으로 가른다. */
export function split32(value: number): { bits: number; sign: number; exponent: number; fraction: number } {
  const view = new DataView(new ArrayBuffer(4))
  view.setFloat32(0, value)
  const bits = view.getUint32(0)
  return { bits, sign: bits >>> 31, exponent: (bits >>> 23) & 255, fraction: bits & 0x7fffff }
}
export function join32(bits: number): number {
  const view = new DataView(new ArrayBuffer(4))
  view.setUint32(0, bits >>> 0)
  return view.getFloat32(0)
}

/** 이 크기에서 이웃한 두 실수 사이의 간격. digits 는 가수의 비트 수 (32비트 실수는 23). */
export function gap(value: number, digits = 23, least = -126): number {
  const e = Math.max(least, Math.floor(Math.log2(Math.abs(value))))
  return 2 ** (e - digits)
}
/** 가수가 digits 비트뿐인 실수로 반올림한다. */
export const snap = (value: number, digits: number, least = -126): number => (value === 0 ? 0 : Math.round(value / gap(value, digits, least)) * gap(value, digits, least))

/** 차례로 더하기. 합이 커질수록 작은 것의 아래 자리가 잘려 나간다. */
export function plain(list: ArrayLike<number>): number {
  let sum = 0
  for (let i = 0; i < list.length; i++) sum = f(sum + list[i]!)
  return sum
}
/** 잘려 나간 만큼을 따로 들고 있다가 다음에 돌려준다 (카한 합). */
export function kahan(list: ArrayLike<number>): number {
  let sum = 0
  let lost = 0
  for (let i = 0; i < list.length; i++) {
    const x = f(list[i]! - lost)
    const next = f(sum + x)
    lost = f(f(next - sum) - x) // 실제로 늘어난 만큼에서 늘리려던 만큼을 뺀다
    sum = next
  }
  return sum
}
/** 반씩 나눠 더하기. 비슷한 크기끼리 만나게 된다. */
export function halves(list: ArrayLike<number>, from = 0, to = list.length): number {
  if (to - from === 1) return f(list[from]!)
  const middle = (from + to) >> 1
  return f(halves(list, from, middle) + halves(list, middle, to))
}

/** (1 - cos x) / x² 은 x 가 작으면 1/2 이어야 한다. 비슷한 두 수를 빼는 쪽과, 빼지 않게 고친 쪽. */
export const subtracting = (x: number): number => f(f(1 - f(Math.cos(f(x)))) / f(f(x) * f(x)))
export const rewritten = (x: number): number => {
  const s = f(Math.sin(f(f(x) / 2)))
  return f(f(2 * f(s * s)) / f(f(x) * f(x)))
}

/** 멀리 있는 물체의 점을 화면으로 옮기는 두 가지 순서. 셈은 모두 32비트다. */
export const worldFirst = (local: number, place: number, camera: number): number => f(f(f(place) + f(local)) - f(camera))
/** 물체와 카메라의 차이를 64비트로 먼저 구한다. 남은 수가 작으므로 32비트로도 촘촘하다. */
export const cameraFirst = (local: number, place: number, camera: number): number => f(f(local) + f(place - camera))

/** 거의 같은가. 크기에 견준 차이와, 0 근처를 위한 절대적인 차이를 함께 본다. */
export const near = (a: number, b: number, relative = 1e-5, absolute = 1e-8): boolean =>
  Math.abs(a - b) <= Math.max(absolute, relative * Math.max(Math.abs(a), Math.abs(b)))
