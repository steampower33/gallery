// 컴퓨터 비전 장들이 함께 쓰는 연습용 사진. 작은 방 하나를 광선으로 찍어서, 카메라를 옮겨 가며 몇 장이든 얻는다.
// 진짜 사진과 달리 픽셀마다의 거리와 카메라의 자리를 정확히 알고 있으니, 찾아낸 답이 맞는지 확인할 수 있다.

export type V3 = readonly [number, number, number]
/** 카메라. rows 는 오른쪽, 아래, 앞쪽을 가리키는 세 방향이다 (사진의 가로, 세로, 깊이). */
export interface Eye { at: V3; rows: readonly [V3, V3, V3] }
export interface Photo { w: number; h: number; f: number; gray: Float32Array; depth: Float32Array }

const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const eye = (at: V3, yaw = 0, pitch = 0): Eye => {
  const [cy, sy, cp, sp] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)]
  return { at, rows: [[cy, 0, -sy], [-sy * sp, -cp, -cy * sp], [sy * cp, -sp, cy * cp]] }
}
/** 카메라를 기울인다 (사진이 도는 쪽으로) */
export function tilt(e: Eye, a: number): Eye {
  const [c, s] = [Math.cos(a), Math.sin(a)]
  const [r, d, f] = e.rows
  const mix = (p: V3, q: V3, k: number): V3 => [c * p[0] + k * q[0], c * p[1] + k * q[1], c * p[2] + k * q[2]]
  return { at: e.at, rows: [mix(r, d, s), mix(d, r, -s), f] }
}
/** 세상의 점이 사진의 어디에 찍히는가. [가로, 세로, 깊이] */
export function shoot(p: V3, e: Eye, f: number, w: number, h: number): [number, number, number] {
  const q: V3 = [p[0] - e.at[0], p[1] - e.at[1], p[2] - e.at[2]]
  const z = dot(e.rows[2], q)
  return [w / 2 + (f * dot(e.rows[0], q)) / z, h / 2 + (f * dot(e.rows[1], q)) / z, z]
}

/** 얼룩덜룩한 무늬: 칸마다 정해진 수를 부드럽게 잇는다 */
const cell = (x: number, y: number) => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453
  return s - Math.floor(s)
}
export function mottle(x: number, y: number): number {
  const [i, j] = [Math.floor(x), Math.floor(y)]
  const [u, v] = [x - i, y - j].map((t) => t * t * (3 - 2 * t)) as [number, number]
  return (cell(i, j) * (1 - u) + cell(i + 1, j) * u) * (1 - v) + (cell(i, j + 1) * (1 - u) + cell(i + 1, j + 1) * u) * v
}

const LIGHT: V3 = [-0.52, 0.72, -0.46]
const BALL: V3 = [-0.62, 0.45, 2.5]
const BOX = { at: [0.62, 0.42, 2.75] as V3, half: [0.36, 0.42, 0.36] as V3, turn: 0.6 }
/** 방의 크기: 바닥은 y = 0, 뒷벽은 z = 4.2 */
const WALL = 4.2

interface Hit { t: number; n: V3; paint: number }
function meet(o: V3, r: V3, busy: number): Hit | null {
  let best: Hit | null = null
  const keep = (t: number, n: V3, paint: () => number) => {
    if (t > 1e-3 && (!best || t < best.t)) best = { t, n, paint: paint() }
  }
  const at = (t: number): V3 => [o[0] + r[0] * t, o[1] + r[1] * t, o[2] + r[2] * t]
  if (r[1] < 0) {
    const t = -o[1] / r[1]
    keep(t, [0, 1, 0], () => {
      const p = at(t)
      const plank = (Math.floor(p[0] * 2.2 + 50) % 2 ? 0.3 : 0.38) + (Math.abs(((p[0] * 2.2 + 50) % 1) - 0.5) > 0.47 ? -0.16 : 0)
      return plank + busy * 0.3 * (mottle(p[0] * 9, p[2] * 5) - 0.5)
    })
  }
  if (r[2] > 0) {
    const t = (WALL - o[2]) / r[2]
    keep(t, [0, 0, -1], () => {
      const p = at(t)
      // 벽에 걸린 그림 하나
      const [x, y] = [p[0] - 0.05, p[1] - 1.55]
      if (Math.abs(x) < 0.78 && Math.abs(y) < 0.5) {
        if (Math.abs(x) > 0.71 || Math.abs(y) > 0.43) return 0.2
        if (Math.hypot(x + 0.33, y - 0.12) < 0.17) return 0.95
        if (y < -0.05 + 0.16 * Math.sin(x * 5 + 1) + 0.12 * x) return y < -0.22 + 0.08 * Math.sin(x * 9) ? 0.22 : 0.42
        return 0.72
      }
      return 0.46 + busy * 0.32 * (mottle(p[0] * 7 + 3, p[1] * 7) - 0.5)
    })
  }
  {
    const q: V3 = [o[0] - BALL[0], o[1] - BALL[1], o[2] - BALL[2]]
    const b = dot(q, r)
    const k = b * b - dot(q, q) + 0.45 ** 2
    if (k > 0) {
      const t = -b - Math.sqrt(k)
      const p = at(t)
      const n: V3 = [(p[0] - BALL[0]) / 0.45, (p[1] - BALL[1]) / 0.45, (p[2] - BALL[2]) / 0.45]
      keep(t, n, () => (Math.abs(n[1] * 0.9 + n[0] * 0.45) < 0.2 ? 0.95 : 0.34) + busy * 0.3 * (mottle(n[0] * 5 + 9, n[1] * 5) - 0.5))
    }
  }
  {
    // 상자: 상자 쪽으로 돌린 좌표에서 판 셋을 벌려 가며 만난다
    const [c, s] = [Math.cos(BOX.turn), Math.sin(BOX.turn)]
    const into = (v: V3): V3 => [c * v[0] - s * v[2], v[1], s * v[0] + c * v[2]]
    const q = into([o[0] - BOX.at[0], o[1] - BOX.at[1], o[2] - BOX.at[2]])
    const g = into(r)
    let [near, far, side] = [-Infinity, Infinity, 0]
    for (let i = 0; i < 3; i++) {
      const [a, b] = [(-BOX.half[i]! - q[i]!) / g[i]!, (BOX.half[i]! - q[i]!) / g[i]!]
      if (Math.min(a, b) > near) [near, side] = [Math.min(a, b), i]
      far = Math.min(far, Math.max(a, b))
    }
    if (near < far) {
      const m = [0, 0, 0]
      m[side] = -Math.sign(g[side]!)
      const n: V3 = [c * m[0]! + s * m[2]!, m[1]!, -s * m[0]! + c * m[2]!]
      keep(near, n, () => {
        const p = [0, 1, 2].map((i) => q[i]! + g[i]! * near)
        const [u, v] = (side === 0 ? [p[2]!, p[1]!] : side === 1 ? [p[0]!, p[2]!] : [p[0]!, p[1]!]) as [number, number]
        // 앞면에는 네모와 띠, 나머지에는 바둑판
        if (side === 2) return Math.abs(v - 0.22) < 0.05 ? 0.25 : Math.abs(u) < 0.17 && Math.abs(v + 0.1) < 0.17 ? (Math.abs(u) < 0.09 && Math.abs(v + 0.1) < 0.09 ? 0.95 : 0.3) : 0.82
        return ((Math.floor(u * 5.5 + 40) + Math.floor(v * 5.5 + 40)) % 2 ? 0.86 : 0.55) + busy * 0.1 * (mottle(u * 14, v * 14) - 0.5)
      })
    }
  }
  return best
}

/** 사진을 찍는다. f 는 초점거리(픽셀), busy 는 표면이 얼마나 얼룩덜룩한지, fine 은 거기에 얹는 자잘한 무늬다. */
export function photograph(w: number, h: number, f: number, e: Eye, busy = 0.5, samples = 2, fine = 0): Photo {
  const gray = new Float32Array(w * h)
  const depth = new Float32Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let sum = 0
      for (let k = 0; k < samples * samples; k++) {
        const u = (x + ((k % samples) + 0.5) / samples - w / 2) / f
        const v = (y + (Math.floor(k / samples) + 0.5) / samples - h / 2) / f
        const g = [0, 1, 2].map((i) => e.rows[0][i]! * u + e.rows[1][i]! * v + e.rows[2][i]!) as unknown as V3
        const l = Math.hypot(...g)
        const r: V3 = [g[0] / l, g[1] / l, g[2] / l]
        const hit = meet(e.at, r, busy)
        if (!hit) continue
        const p: V3 = [e.at[0] + r[0] * hit.t, e.at[1] + r[1] * hit.t, e.at[2] + r[2] * hit.t]
        const lit = Math.max(0, dot(hit.n, LIGHT))
        const dark = lit > 0 && meet([p[0] + hit.n[0] * 1e-3, p[1] + hit.n[1] * 1e-3, p[2] + hit.n[2] * 1e-3], LIGHT, 0) ? 0 : 1
        const speck = fine ? fine * (mottle(p[0] * 31 + p[2] * 13, p[1] * 31 + p[2] * 27) + mottle(p[0] * 57 - p[2] * 23, p[1] * 57 + p[2] * 43) - 1) : 0
        sum += Math.min(1, Math.max(0.01, hit.paint + speck) * (0.2 + 0.95 * lit * dark))
        if (k === 0) depth[y * w + x] = hit.t / l
      }
      gray[y * w + x] = Math.sqrt(sum / (samples * samples)) // 사람 눈에 맞춘 밝기
    }
  return { w, h, f, gray, depth }
}

/** 지지직거림: 고르게 섞인 두 수로 종 모양의 흔들림을 만들어 더한다 */
export function grain(gray: Float32Array, much: number, seed = 1): Float32Array {
  let s = seed
  const dice = () => (s = (s * 48271) % 2147483647) / 2147483647
  return gray.map((v) => v + much * Math.sqrt(-2 * Math.log(dice() + 1e-9)) * Math.cos(2 * Math.PI * dice()))
}

/** 픽셀 사이를 섞어 읽는다. 사진 밖은 검다 */
export function read(g: ArrayLike<number>, w: number, h: number, u: number, v: number): number {
  const [i, j] = [Math.floor(u - 0.5), Math.floor(v - 0.5)]
  if (!(i >= 0 && j >= 0 && i < w - 1 && j < h - 1)) return 0.06
  const [a, b] = [u - 0.5 - i, v - 0.5 - j]
  const k = j * w + i
  return (g[k]! * (1 - a) + g[k + 1]! * a) * (1 - b) + (g[k + w]! * (1 - a) + g[k + w + 1]! * a) * b
}
