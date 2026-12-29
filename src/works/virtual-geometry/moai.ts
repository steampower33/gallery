// 석상의 겉면: 높이와 방향마다 가운데에서 얼마나 나와 있는가. 가로 around, 세로 up 칸의 격자로 자른다.

const bump = (x: number, c: number, w: number) => Math.exp(-(((x - c) / w) ** 2))
const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
function hash(x: number, y: number, z: number): number {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 2147483647 ^ 0x5bd1e995)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32
}
function noise(x: number, y: number, z: number): number {
  const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)]
  const s = (t: number) => t * t * (3 - 2 * t)
  const [u, v, w] = [s(x - i), s(y - j), s(z - k)]
  let sum = 0
  for (let c = 0; c < 8; c++) {
    const [a, b, d] = [c & 1, (c >> 1) & 1, c >> 2]
    sum += hash(i + a, j + b, k + d) * (a ? u : 1 - u) * (b ? v : 1 - v) * (d ? w : 1 - w)
  }
  return sum
}

/** t 는 높이(0 바닥, 1 정수리), a 는 방향(0 이 얼굴 앞). */
function point(t: number, a: number): [number, number, number] {
  const y = t * 2
  const f = Math.cos(a) // 앞을 볼수록 1
  const side = Math.sin(a)
  const head = smooth(0.42, 0.52, t)
  // 몸통과 머리의 네모진 단면
  const wide = 0.44 - 0.09 * head + 0.05 * bump(t, 0.3, 0.12) - 0.07 * bump(t, 0.46, 0.04)
  const deep = 0.3 + 0.05 * head - 0.05 * bump(t, 0.46, 0.04)
  const p = 2.8
  let r = 1 / (Math.abs(side / wide) ** p + Math.abs(f / deep) ** p) ** (1 / p)
  const front = Math.max(0, f)
  const x = side * r // 얼굴의 왼쪽 오른쪽
  if (f > 0) {
    r += 0.13 * head * bump(x, 0, 0.055 + 0.05 * smooth(0.82, 0.64, t)) * smooth(0.6, 0.645, t) * smooth(0.86, 0.72, t) * front // 코
    r += 0.075 * bump(t, 0.845, 0.028) * smooth(0.3, 0.2, Math.abs(x)) * front // 눈썹뼈
    r -= 0.075 * bump(t, 0.785, 0.04) * bump(Math.abs(x), 0.16, 0.075) * front // 눈
    r += 0.035 * (bump(t, 0.602, 0.011) + bump(t, 0.572, 0.011)) * bump(x, 0, 0.13) * front // 입술
    r += 0.06 * bump(t, 0.52, 0.03) * bump(x, 0, 0.17) * front // 턱
  }
  r += 0.045 * bump(t, 0.72, 0.1) * bump(Math.abs(side), 1, 0.05) * smooth(0.5, 0, Math.abs(f)) // 귀
  r += 0.03 * bump(t, 0.2, 0.14) * bump(Math.abs(side), 0.93, 0.07) // 팔
  r *= Math.sqrt(Math.max(0, 1 - smooth(0.93, 1, t) ** 2 * 0.999)) // 정수리
  const [px, pz] = [side, f]
  const n = noise(px * r * 6 + 9, y * 6, pz * r * 6 + 9) * 0.5 + noise(px * r * 17, y * 17, pz * r * 17 + 5) * 0.28 + noise(px * r * 48, y * 48 + 7, pz * r * 48) * 0.2
  r *= 1 + (n - 0.5) * 0.1
  return [side * r, y, f * r]
}

export interface Mesh {
  points: Float32Array
  normals: Float32Array
  index: Uint32Array
  /** 처음 조각: 이웃한 8×8 칸, 삼각형 128개씩 */
  clusters: Uint32Array[]
}

export function moai(around = 256, up = 160): Mesh {
  const rows = up - 1 // 위아래 끝은 점 하나로 모은다
  const points = new Float32Array((around * rows + 2) * 3)
  for (let j = 0; j < rows; j++) for (let i = 0; i < around; i++) points.set(point((j + 1) / up, (i / around) * Math.PI * 2), (j * around + i) * 3)
  const [foot, crown] = [around * rows, around * rows + 1]
  points.set([0, 0, 0], foot * 3)
  points.set([0, 2.0, 0], crown * 3)
  const at = (i: number, j: number) => (j === 0 ? foot : j === up ? crown : (j - 1) * around + (i % around))
  const clusters: Uint32Array[] = []
  for (let bj = 0; bj < up; bj += 8)
    for (let bi = 0; bi < around; bi += 8) {
      const list: number[] = []
      for (let j = bj; j < bj + 8; j++)
        for (let i = bi; i < bi + 8; i++) {
          const [a, b, c, d] = [at(i, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1)]
          if (a !== b) list.push(a, b, c)
          if (c !== d) list.push(b, d, c)
        }
      clusters.push(new Uint32Array(list))
    }
  const index = new Uint32Array(clusters.reduce((s, c) => s + c.length, 0))
  let o = 0
  for (const c of clusters) {
    index.set(c, o)
    o += c.length
  }
  const normals = new Float32Array(points.length)
  for (let k = 0; k < index.length; k += 3) {
    const [a, b, c] = [index[k]! * 3, index[k + 1]! * 3, index[k + 2]! * 3]
    const u = [0, 1, 2].map((q) => points[b + q]! - points[a + q]!)
    const v = [0, 1, 2].map((q) => points[c + q]! - points[a + q]!)
    const n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!]
    for (const p of [a, b, c]) for (let q = 0; q < 3; q++) normals[p + q]! += n[q]!
  }
  for (let i = 0; i < normals.length; i += 3) {
    const l = Math.hypot(normals[i]!, normals[i + 1]!, normals[i + 2]!) || 1
    for (let q = 0; q < 3; q++) normals[i + q]! /= l
  }
  return { points, normals, index, clusters }
}
