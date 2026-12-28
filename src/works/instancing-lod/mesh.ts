// 인스턴싱과 LOD 예제의 계산: 단계별 메시 만들기, LOD 고르기, 카메라 행렬.

export interface Lod {
  /** 인덱스 버퍼에서 이 단계가 시작하는 자리와 인덱스의 수. */
  first: number
  count: number
  triangles: number
}

export interface Meshes {
  /** 정점마다 위치 3 + 법선 3. 모든 단계가 한 버퍼에 이어져 있다. */
  vertices: Float32Array
  indices: Uint16Array
  /** 0 이 가장 촘촘한 단계다. 마지막은 바닥에 쓰는 사각형이다. */
  lods: Lod[]
}

// 방향마다 반지름을 조금씩 다르게 해서 공을 울퉁불퉁한 돌로 만든다. 모든 단계가 같은 식을 쓰므로 같은 모양의 성긴 판이 된다.
function bump(x: number, y: number, z: number): number {
  return 1 + 0.16 * Math.sin(3 * x + 1) * Math.sin(4 * y) * Math.sin(5 * z + 2) + 0.09 * Math.sin(7 * x * y + 5 * z)
}

/** 정이십면체의 삼각형을 넷으로 쪼개기를 level 번 되풀이한 공. 삼각형은 20 × 4^level 개다. */
function icosphere(level: number): { positions: number[]; indices: number[] } {
  const t = (1 + Math.sqrt(5)) / 2
  const positions: number[] = []
  const add = (x: number, y: number, z: number) => {
    const l = Math.hypot(x, y, z)
    positions.push(x / l, y / l, z / l)
    return positions.length / 3 - 1
  }
  for (const [x, y, z] of [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]]) add(x!, y!, z!)
  let indices = [0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8, 3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1]
  for (let n = 0; n < level; n++) {
    const cache = new Map<number, number>()
    const middle = (a: number, b: number) => {
      const key = a < b ? a * 65536 + b : b * 65536 + a
      let m = cache.get(key)
      if (m === undefined) {
        m = add(positions[a * 3]! + positions[b * 3]!, positions[a * 3 + 1]! + positions[b * 3 + 1]!, positions[a * 3 + 2]! + positions[b * 3 + 2]!)
        cache.set(key, m)
      }
      return m
    }
    const next: number[] = []
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i]!
      const b = indices[i + 1]!
      const c = indices[i + 2]!
      const ab = middle(a, b)
      const bc = middle(b, c)
      const ca = middle(c, a)
      next.push(a, ab, ca, b, bc, ab, c, ca, bc, ab, bc, ca)
    }
    indices = next
  }
  return { positions, indices }
}

/** 돌의 네 단계 (삼각형 1280, 320, 80, 20 개) 와 바닥 사각형을 한 버퍼에 담는다. */
export function buildMeshes(): Meshes {
  const vertices: number[] = []
  const indices: number[] = []
  const lods: Lod[] = []
  for (const level of [3, 2, 1, 0]) {
    const base = vertices.length / 6
    const sphere = icosphere(level)
    for (let i = 0; i < sphere.positions.length; i += 3) {
      const x = sphere.positions[i]!
      const y = sphere.positions[i + 1]!
      const z = sphere.positions[i + 2]!
      const r = bump(x, y, z)
      vertices.push(x * r, y * r * 0.75, z * r, x, y, z) // 법선은 공의 것을 그대로 쓴다 (어림)
    }
    lods.push({ first: indices.length, count: sphere.indices.length, triangles: sphere.indices.length / 3 })
    for (const i of sphere.indices) indices.push(base + i)
  }
  const base = vertices.length / 6
  vertices.push(-1, 0, -1, 0, 1, 0, 1, 0, -1, 0, 1, 0, 1, 0, 1, 0, 1, 0, -1, 0, 1, 0, 1, 0)
  lods.push({ first: indices.length, count: 6, triangles: 2 })
  indices.push(base, base + 2, base + 1, base, base + 3, base + 2)
  return { vertices: new Float32Array(vertices), indices: new Uint16Array(indices), lods }
}

/** 반지름 radius 인 물체가 distance 만큼 떨어져 있을 때 화면에서 차지하는 지름 (픽셀). */
export function screenSize(radius: number, distance: number, fovY: number, screenHeight: number): number {
  return ((2 * radius) / (2 * distance * Math.tan(fovY / 2))) * screenHeight
}

/** 화면에서의 크기로 단계를 고른다. 크게 보일수록 촘촘한 단계다. scale 을 키우면 더 일찍 성긴 단계로 넘어간다. */
export function pickLod(pixels: number, scale: number): number {
  if (pixels > 110 * scale) return 0
  if (pixels > 45 * scale) return 1
  if (pixels > 18 * scale) return 2
  return 3
}

// ---------- 4 × 4 행렬 (열 우선) ----------

export type Mat4 = Float32Array

export function perspective(fovY: number, aspect: number, near: number, far: number): Mat4 {
  const f = 1 / Math.tan(fovY / 2)
  // WebGPU 의 깊이 범위는 0 ~ 1 이다.
  return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, far / (near - far), -1, 0, 0, (near * far) / (near - far), 0])
}

export function lookAt(eye: readonly number[], target: readonly number[]): Mat4 {
  let zx = eye[0]! - target[0]!
  let zy = eye[1]! - target[1]!
  let zz = eye[2]! - target[2]!
  const zl = Math.hypot(zx, zy, zz)
  zx /= zl
  zy /= zl
  zz /= zl
  // x = up × z (up 은 +y)
  let xx = zz
  let xz = -zx
  const xl = Math.hypot(xx, xz)
  xx /= xl
  xz /= xl
  const yx = zy * xz
  const yy = zz * xx - zx * xz
  const yz = -zy * xx
  return new Float32Array([
    xx, yx, zx, 0,
    0, yy, zy, 0,
    xz, yz, zz, 0,
    -(xx * eye[0]! + xz * eye[2]!), -(yx * eye[0]! + yy * eye[1]! + yz * eye[2]!), -(zx * eye[0]! + zy * eye[1]! + zz * eye[2]!), 1,
  ])
}

export function multiply(a: Mat4, b: Mat4): Mat4 {
  const out = new Float32Array(16)
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      let s = 0
      for (let k = 0; k < 4; k++) s += a[k * 4 + r]! * b[c * 4 + k]!
      out[c * 4 + r] = s
    }
  }
  return out
}
