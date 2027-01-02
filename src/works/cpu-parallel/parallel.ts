// CPU 병렬: 한 명령으로 넷을 셈하는 SIMD, 가지를 없애는 마스크, 일을 나누는 법, 같이 만질 때의 사고.
// 브라우저에서 SIMD 를 직접 쓰려면 WebAssembly 가 있어야 한다. 컴파일러 없이 바이트를 손으로 이어 모듈을 만든다.

// ── WebAssembly 를 손으로 짓는다 ─────────────────────────
type Bytes = readonly number[]
/** 부호 없는 수를 7비트씩 끊어 적는다 (LEB128). */
const leb = (n: number): number[] => (n < 128 ? [n] : [(n & 127) | 128, ...leb(n >>> 7)])
const section = (id: number, body: Bytes) => [id, ...leb(body.length), ...body]
const list = (items: readonly Bytes[]) => [...leb(items.length), ...items.flat()]
const name = (s: string) => [s.length, ...[...s].map((c) => c.charCodeAt(0))]
const [I32, F32, V128] = [0x7f, 0x7d, 0x7b]
// 명령. 이름은 WebAssembly 글의 것 그대로다.
const get = (i: number) => [0x20, i]
const set = (i: number) => [0x21, i]
const tee = (i: number) => [0x22, i]
const i32 = (v: number) => [0x41, ...leb(v)]
const ADD = [0x6a]
const GE = [0x4f] // i32.ge_u
const LOAD = [0x2a, 2, 0] // f32.load
const STORE = [0x38, 2, 0] // f32.store
const [FADD, FMUL, FSQRT, FGT, TOFLOAT] = [[0x92], [0x94], [0x91], [0x5e], [0xb2]] // TOFLOAT: 정수 0, 1 을 실수 0.0, 1.0 으로
const simd = (op: number, ...more: number[]) => [0xfd, ...leb(op), ...more] // SIMD 명령은 모두 0xFD 로 시작한다
const VLOAD = simd(0x00, 2, 0) // v128.load: 16바이트를 한 번에
const VSTORE = simd(0x0b, 2, 0)
const [VADD, VMUL, VSQRT, VGT, VAND, SPLAT] = [simd(0xe4), simd(0xe6), simd(0xe3), simd(0x44), simd(0x4e), simd(0x13)]
const lane = (k: number) => simd(0x1f, k) // f32x4.extract_lane
/** i 를 step 씩 올리며 n 이 될 때까지 body 를 돈다. i 와 n 은 지역 변수의 번호다. */
const loop = (i: number, n: number, step: number, body: Bytes) => [0x02, 0x40, 0x03, 0x40, ...get(i), ...get(n), ...GE, 0x0d, 1, ...body, ...get(i), ...i32(step), ...ADD, ...set(i), 0x0c, 0, 0x0b, 0x0b]
const at = (base: number, i: number) => [...get(base), ...get(i), ...ADD] // 주소 = 밑 + i
const func = (locals: readonly [number, number][], body: Bytes) => {
  const inner = [...list(locals.map(([count, type]) => [count, type])), ...body, 0x0b]
  return [...leb(inner.length), ...inner]
}

// 길이: c[i] = sqrt(a[i]² + b[i]²). 인자 0 a, 1 b, 2 c, 3 바이트 수 · 지역 4 i, 5 x, 6 y
const lengthOne = func([[1, I32], [2, F32]], loop(4, 3, 4, [...at(2, 4), ...at(0, 4), ...LOAD, ...tee(5), ...get(5), ...FMUL, ...at(1, 4), ...LOAD, ...tee(6), ...get(6), ...FMUL, ...FADD, ...FSQRT, ...STORE]))
// 같은 일을 넷씩. 달라진 것은 명령의 이름과 걸음(16바이트)뿐이다
const lengthFour = func([[1, I32], [2, V128]], loop(4, 3, 16, [...at(2, 4), ...at(0, 4), ...VLOAD, ...tee(5), ...get(5), ...VMUL, ...at(1, 4), ...VLOAD, ...tee(6), ...get(6), ...VMUL, ...VADD, ...VSQRT, ...VSTORE]))

// 골라 더하기: 문턱 t 보다 큰 값만 더한다. 인자 0 a, 1 바이트 수, 2 t · 지역 3 i, 4 합, 5 x
// (1) 가지: 값마다 "크면 더한다"를 묻는다
const keepBranch = func([[1, I32], [2, F32]], [...loop(3, 1, 4, [...at(0, 3), ...LOAD, ...tee(5), ...get(2), ...FGT, 0x04, 0x40, ...get(4), ...get(5), ...FADD, ...set(4), 0x0b]), ...get(4)])
// (2) 곱해서 고르기: 묻지 않는다. 견준 결과는 0 아니면 1 이다. 그것을 곱해서 언제나 더한다
const keepTimes = func([[1, I32], [2, F32]], [...loop(3, 1, 4, [...get(4), ...at(0, 3), ...LOAD, ...tee(5), ...get(5), ...get(2), ...FGT, ...TOFLOAT, ...FMUL, ...FADD, ...set(4)]), ...get(4)])
// (3) 넷씩 고르기: 견준 결과가 칸마다 모두 1 이거나 모두 0 인 마스크다. 값과 AND 하면 작은 칸이 0 이 된다
//     지역 3 i, 4 합(넷), 5 x(넷), 6 t(넷)
const keepFour = func(
  [[1, I32], [3, V128]],
  [...get(2), ...SPLAT, ...set(6), ...loop(3, 1, 16, [...get(4), ...at(0, 3), ...VLOAD, ...tee(5), ...get(5), ...get(6), ...VGT, ...VAND, ...VADD, ...set(4)]), ...get(4), ...lane(0), ...get(4), ...lane(1), ...FADD, ...get(4), ...lane(2), ...FADD, ...get(4), ...lane(3), ...FADD],
)

const NAMES = ['lengthOne', 'lengthFour', 'keepBranch', 'keepTimes', 'keepFour'] as const
/** 모듈 전체. pages 는 메모리 크기 (한 쪽이 64KB). */
export function assemble(pages: number): Uint8Array<ArrayBuffer> {
  const types = list([
    [0x60, 4, I32, I32, I32, I32, 0], // (a, b, c, 바이트 수)
    [0x60, 3, I32, I32, F32, 1, F32], // (a, 바이트 수, t) → 합
  ])
  return new Uint8Array([
    ...[0x00, 0x61, 0x73, 0x6d, 1, 0, 0, 0], // "\0asm" 과 판 번호
    ...section(1, types),
    ...section(3, list([[0], [0], [1], [1], [1]])), // 함수마다 어느 꼴인지
    ...section(5, list([[0, ...leb(pages)]])), // 메모리
    ...section(7, list([[...name('memory'), 2, 0], ...NAMES.map((n, k) => [...name(n), 0, k])])), // 밖에 내놓는 것
    ...section(10, list([lengthOne, lengthFour, keepBranch, keepTimes, keepFour])), // 함수의 몸
  ])
}
export interface Kernels {
  memory: WebAssembly.Memory
  lengthOne(a: number, b: number, c: number, bytes: number): void
  lengthFour(a: number, b: number, c: number, bytes: number): void
  keepBranch(a: number, bytes: number, t: number): number
  keepTimes(a: number, bytes: number, t: number): number
  keepFour(a: number, bytes: number, t: number): number
}
/** 모듈을 만들어 돌릴 수 있게 한다. SIMD 를 모르는 브라우저에서는 여기서 실패한다. */
export const kernels = (pages: number) => new WebAssembly.Instance(new WebAssembly.Module(assemble(pages))).exports as unknown as Kernels

// ── 자료의 놓임 ──────────────────────────────────────────
export const FIELDS = 8 // 입자 하나: x y z, vx vy vz, 질량, 빈칸
/** 한 덩어리씩 (AoS): 입자의 모든 값이 붙어 있다. x 만 쓰려 해도 여덟 칸마다 하나를 집어야 한다. */
export function stepTogether(all: Float32Array, dt: number): void {
  for (let i = 0; i < all.length; i += FIELDS) all[i] = all[i]! + all[i + 3]! * dt
}
/** 갈래별로 (SoA): x 끼리, vx 끼리 붙어 있다. 쓰는 것만 읽는다. */
export function stepApart(x: Float32Array, vx: Float32Array, dt: number): void {
  for (let i = 0; i < x.length; i++) x[i] = x[i]! + vx[i]! * dt
}

// ── 스레드에게 맡길 일 ───────────────────────────────────
/**
 * 망델브로 그림의 y0 줄부터 y1 줄 앞까지. 점마다 밖으로 튕겨 나갈 때까지 돈 횟수를 적는다.
 * 줄마다 드는 일이 크게 다르다: 검은 곳은 limit 번을 다 돌고, 바깥은 몇 번에 끝난다.
 */
export function rows(y0: number, y1: number, w: number, h: number, limit: number): Uint16Array<ArrayBuffer> {
  const out = new Uint16Array((y1 - y0) * w)
  const scale = 3.2 / w
  for (let y = y0; y < y1; y++)
    for (let x = 0; x < w; x++) {
      const [cx, cy] = [-2.3 + x * scale, (y - h / 2) * scale]
      let [zx, zy, n] = [0, 0, 0]
      while (n < limit && zx * zx + zy * zy < 4) {
        const t = zx * zx - zy * zy + cx
        zy = 2 * zx * zy + cy
        zx = t
        n++
      }
      out[(y - y0) * w + x] = n
    }
  return out
}

// ── 코어를 늘리면 ────────────────────────────────────────
/** 암달: 일의 양이 그대로일 때. 나눌 수 있는 몫 p 만 빨라지고 나머지는 그대로 남는다. */
export const amdahl = (p: number, cores: number) => 1 / (1 - p + p / cores)
/** 구스타프슨: 코어가 느는 만큼 일을 키울 때. 같은 시간에 해내는 일의 양이다. */
export const gustafson = (p: number, cores: number) => 1 - p + p * cores

// ── 일을 나누는 법 (셈으로 흉내 낸다) ────────────────────
/** 일감마다 드는 시간 cost 를 일꾼 workers 명이 나눠 한다. 일꾼마다 언제부터 언제까지 무엇을 했는지 돌려준다. */
export function schedule(cost: ArrayLike<number>, workers: number, chunk: number): { from: number; to: number; first: number; count: number }[][] {
  const plan: { from: number; to: number; first: number; count: number }[][] = Array.from({ length: workers }, () => [])
  const free = new Float64Array(workers) // 일꾼이 손이 비는 때
  const work = (first: number, count: number) => {
    let sum = 0
    for (let k = first; k < first + count; k++) sum += cost[k]!
    return sum
  }
  if (chunk === 0) {
    // 미리 똑같이 자른다: 일감의 수는 같지만 무게는 다를 수 있다
    const share = Math.ceil(cost.length / workers)
    for (let w = 0; w < workers; w++) {
      const first = w * share
      const count = Math.max(0, Math.min(share, cost.length - first))
      plan[w]!.push({ from: 0, to: work(first, count), first, count })
    }
    return plan
  }
  // 손이 빈 일꾼이 다음 덩이를 가져간다
  for (let first = 0; first < cost.length; first += chunk) {
    let w = 0
    for (let k = 1; k < workers; k++) if (free[k]! < free[w]!) w = k
    const count = Math.min(chunk, cost.length - first)
    const to = free[w]! + work(first, count)
    plan[w]!.push({ from: free[w]!, to, first, count })
    free[w] = to
  }
  return plan
}

// ── 같이 만질 때 (셈으로 흉내 낸다) ──────────────────────
/**
 * 두 스레드가 같은 수를 times 번씩 올린다. "올린다"는 읽기, 더하기, 쓰기의 세 걸음이다.
 * 차례가 섞여 둘이 같은 값을 읽으면 한 번 올린 것이 사라진다. locked 면 세 걸음을 끊기지 않게 묶는다.
 */
export function race(times: number, seed: number, locked: boolean, watch?: (who: number, step: number, held: number, shared: number) => void): number {
  let shared = 0
  const held = [0, 0] // 스레드가 읽어서 들고 있는 값
  const step = [0, 0] // 0 읽을 차례, 1 더할 차례, 2 쓸 차례
  const done = [0, 0]
  let state = seed >>> 0 || 1
  const coin = () => {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    return (state >>> 0) / 4294967296
  }
  let who = 0
  while (done[0]! < times || done[1]! < times) {
    // 셋에 한 번꼴로 다른 스레드에게 차례가 넘어간다. 언제 넘어갈지는 아무도 정하지 않는다
    if (coin() < 1 / 3) who = 1 - who
    if (done[who]! >= times) who = 1 - who
    // 잠갔으면 한쪽이 세 걸음을 다 마칠 때까지 다른 쪽은 기다린다
    if (locked && step[1 - who]! > 0) who = 1 - who
    if (step[who] === 0) held[who] = shared
    else if (step[who] === 1) held[who]!++
    else {
      shared = held[who]!
      done[who]!++
    }
    watch?.(who, step[who]!, held[who]!, shared)
    step[who] = (step[who]! + 1) % 3
  }
  return shared
}
