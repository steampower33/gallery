// 이미지 기반 조명에 쓸 것들을 미리 계산한다. 전부 장면을 그리기 전에 한 번만 한다.
//   1. 풍경 (방향마다 빛의 세기. 해처럼 1 보다 훨씬 밝은 값이 있다)
//   2. 구면 조화 계수 9개: 확산용. 방향마다 "쌓인 빛"을 숫자 아홉 개로 적는다
//   3. 거칠기마다 미리 흐려 둔 풍경: 반사광용
//   4. BRDF 표: 반사광용. 풍경과 상관없이 재질과 보는 각도만으로 정해지는 두 숫자

export type Vec3 = readonly [number, number, number]

const normalize = (v: Vec3): Vec3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1
  return [v[0] / l, v[1] / l, v[2] / l]
}
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]

// ---------- 1. 풍경 ----------

const SUN = normalize([0.5, 0.55, -0.67])

/** 방향 d 에서 오는 빛 (선형 값, 1 을 넘을 수 있다). 하늘, 해, 땅, 그리고 색이 다른 큰 조명판 둘. */
export function environment(d: Vec3): Vec3 {
  const [x, y, z] = normalize(d)
  // 조명판: 왼쪽의 주황색, 오른쪽 뒤의 푸른색.
  if (x < -0.72 && Math.abs(y - 0.15) < 0.3 && Math.abs(z) < 0.45) return [6, 2.4, 0.6]
  if (z > 0.8 && Math.abs(y - 0.1) < 0.22 && Math.abs(x - 0.25) < 0.3) return [0.5, 1.6, 5]
  if (y < 0) {
    const check = (Math.floor((x / -y) * 1.5) + Math.floor((z / -y) * 1.5)) % 2 === 0
    const g = check ? 0.16 : 0.09
    const haze = Math.exp(y * 8)
    return [g * 0.9 + (0.5 - g) * haze, g + (0.55 - g) * haze, g * 0.8 + (0.6 - g) * haze]
  }
  const t = Math.pow(y, 0.5)
  const sun = dot([x, y, z], SUN)
  if (sun > 0.975) return [8, 7, 5]
  const glow = Math.pow(Math.max(sun, 0), 24) * 1.2
  return [0.55 - 0.42 * t + glow, 0.68 - 0.4 * t + glow * 0.9, 0.85 - 0.25 * t + glow * 0.7]
}

/** 큐브맵의 면 번호와 면 위의 자리 (s, t: -1 ~ 1) 가 가리키는 방향. WebGPU 의 면 순서와 방향 약속을 따른다. */
export function faceDirection(face: number, s: number, t: number): Vec3 {
  switch (face) {
    case 0:
      return [1, -t, -s]
    case 1:
      return [-1, -t, s]
    case 2:
      return [s, 1, t]
    case 3:
      return [s, -1, -t]
    case 4:
      return [s, -t, 1]
    default:
      return [-s, -t, -1]
  }
}

// ---------- 고르게 퍼진 표본 ----------

/** 숫자의 비트를 뒤집어 0 ~ 1 사이의 수로 만든다 (van der Corput 수열). */
function radicalInverse(i: number): number {
  let bits = i >>> 0
  bits = ((bits << 16) | (bits >>> 16)) >>> 0
  bits = (((bits & 0x55555555) << 1) | ((bits & 0xaaaaaaaa) >>> 1)) >>> 0
  bits = (((bits & 0x33333333) << 2) | ((bits & 0xcccccccc) >>> 2)) >>> 0
  bits = (((bits & 0x0f0f0f0f) << 4) | ((bits & 0xf0f0f0f0) >>> 4)) >>> 0
  bits = (((bits & 0x00ff00ff) << 8) | ((bits & 0xff00ff00) >>> 8)) >>> 0
  return bits * 2.3283064365386963e-10
}
/** Hammersley 점: 무작위보다 고르게 퍼져서 같은 수로도 덜 흔들린다. */
export const hammersley = (i: number, n: number): [number, number] => [i / n, radicalInverse(i)]

// ---------- 2. 구면 조화 ----------

/** 구면 조화 함수 9개 (0, 1, 2차) 의 값. */
export function shBasis(d: Vec3): number[] {
  const [x, y, z] = d
  return [
    0.282095,
    0.488603 * y,
    0.488603 * z,
    0.488603 * x,
    1.092548 * x * y,
    1.092548 * y * z,
    0.315392 * (3 * z * z - 1),
    1.092548 * x * z,
    0.546274 * (x * x - y * y),
  ]
}

/** 풍경을 구면 조화 계수 9개 (색마다) 로 줄인다: 구 전체에서 풍경 × 기저 함수를 평균한다. */
export function projectSH(env: (d: Vec3) => Vec3, samples: number): Vec3[] {
  const c: number[][] = Array.from({ length: 9 }, () => [0, 0, 0])
  for (let i = 0; i < samples; i++) {
    const [u, v] = hammersley(i, samples)
    const y = 1 - 2 * u
    const r = Math.sqrt(Math.max(0, 1 - y * y))
    const d: Vec3 = [r * Math.cos(2 * Math.PI * v), y, r * Math.sin(2 * Math.PI * v)]
    const light = env(d)
    const basis = shBasis(d)
    for (let k = 0; k < 9; k++) for (let ch = 0; ch < 3; ch++) c[k]![ch]! += light[ch]! * basis[k]!
  }
  const weight = (4 * Math.PI) / samples
  return c.map((v) => [v[0]! * weight, v[1]! * weight, v[2]! * weight] as Vec3)
}

/** 코사인을 곱해 반구로 더하는 일은, 구면 조화에서는 차수마다 정해진 수를 곱하는 것으로 끝난다. */
export const SH_COSINE = [Math.PI, (2 * Math.PI) / 3, (2 * Math.PI) / 3, (2 * Math.PI) / 3, Math.PI / 4, Math.PI / 4, Math.PI / 4, Math.PI / 4, Math.PI / 4]

// ---------- 3. 거칠기마다 흐린 풍경 ----------

/** GGX 분포에 맞춰 뽑은 중간 벡터 (법선이 +z 인 좌표계). */
function sampleGGX(u: number, v: number, alpha: number): Vec3 {
  const phi = 2 * Math.PI * u
  const cosTheta = Math.sqrt((1 - v) / (1 + (alpha * alpha - 1) * v))
  const sinTheta = Math.sqrt(Math.max(0, 1 - cosTheta * cosTheta))
  return [sinTheta * Math.cos(phi), sinTheta * Math.sin(phi), cosTheta]
}

/**
 * 반사 방향 r 둘레의 풍경을, 거칠기에 맞는 넓이로 평균한다.
 * 법선과 눈의 방향을 모른 채 미리 계산해야 하므로, 둘 다 r 과 같다고 가정한다.
 */
export function prefilter(env: (d: Vec3) => Vec3, r: Vec3, roughness: number, samples: number): Vec3 {
  const n = normalize(r)
  const up: Vec3 = Math.abs(n[1]) < 0.99 ? [0, 1, 0] : [1, 0, 0]
  const tx = normalize(cross(up, n))
  const ty = cross(n, tx)
  const alpha = roughness * roughness
  let sum: [number, number, number] = [0, 0, 0]
  let weight = 0
  for (let i = 0; i < samples; i++) {
    const [u, v] = hammersley(i, samples)
    const h = sampleGGX(u, v, alpha)
    // 눈이 n 에 있다고 치고 h 에 대해 반사하면 빛의 방향이 나온다. (이 좌표계에서 n = (0, 0, 1).)
    const lz = 2 * h[2] * h[2] - 1
    if (lz <= 0) continue
    const lx = 2 * h[2] * h[0]
    const ly = 2 * h[2] * h[1]
    const light = env([tx[0] * lx + ty[0] * ly + n[0] * lz, tx[1] * lx + ty[1] * ly + n[1] * lz, tx[2] * lx + ty[2] * ly + n[2] * lz])
    // 너무 밝은 표본 하나가 얼룩을 만들지 않게 눌러 둔다.
    const cap = 6
    sum = [sum[0] + Math.min(light[0], cap) * lz, sum[1] + Math.min(light[1], cap) * lz, sum[2] + Math.min(light[2], cap) * lz]
    weight += lz
  }
  return weight > 0 ? [sum[0] / weight, sum[1] / weight, sum[2] / weight] : [0, 0, 0]
}

// ---------- 4. BRDF 표 ----------

/**
 * 풍경이 온통 흰색일 때의 반사광을 미리 적분한다. 답은 "정면 반사율 × scale + bias" 꼴이 된다.
 * nv 는 법선과 눈 방향의 내적.
 */
export function integrateBRDF(nv: number, roughness: number, samples: number): [number, number] {
  const alpha = roughness * roughness
  const k = alpha / 2 // 주변 전체의 빛에 쓰는 가림 식의 값
  const v: Vec3 = [Math.sqrt(Math.max(0, 1 - nv * nv)), 0, nv]
  let scale = 0
  let bias = 0
  for (let i = 0; i < samples; i++) {
    const [u1, u2] = hammersley(i, samples)
    const h = sampleGGX(u1, u2, alpha)
    const vh = dot(v, h)
    const lz = 2 * vh * h[2] - v[2]
    if (lz <= 0 || vh <= 0) continue
    const g = (lz / (lz * (1 - k) + k)) * (nv / (nv * (1 - k) + k))
    const visible = (g * vh) / (h[2] * nv)
    const fresnel = Math.pow(1 - vh, 5)
    scale += (1 - fresnel) * visible
    bias += fresnel * visible
  }
  return [scale / samples, bias / samples]
}

// ---------- 텍스처에 담기 ----------

/** 32비트 실수를 16비트 실수로. 1 을 넘는 밝기를 텍스처에 담으려고 쓴다. */
export function toHalf(value: number): number {
  const f = new Float32Array([value])
  const x = new Uint32Array(f.buffer)[0]!
  const sign = (x >>> 16) & 0x8000
  const exponent = ((x >>> 23) & 0xff) - 127 + 15
  const mantissa = x & 0x7fffff
  if (exponent <= 0) return sign
  if (exponent >= 31) return sign | 0x7bff
  return sign | (exponent << 10) | (mantissa >>> 13)
}

/** 큐브맵 한 면을 16비트 실수 RGBA 로 그린다. color 는 방향을 받아 색을 돌려준다. */
export function renderFace(face: number, size: number, color: (d: Vec3) => Vec3): Uint16Array {
  const data = new Uint16Array(size * size * 4)
  const one = toHalf(1)
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const c = color(faceDirection(face, ((i + 0.5) / size) * 2 - 1, ((j + 0.5) / size) * 2 - 1))
      const at = (j * size + i) * 4
      data[at] = toHalf(c[0])
      data[at + 1] = toHalf(c[1])
      data[at + 2] = toHalf(c[2])
      data[at + 3] = one
    }
  }
  return data
}
