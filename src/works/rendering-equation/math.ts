// 렌더링 방정식을 한 점에서 풀어 보는 계산. 표면의 법선은 +y 다.
// 나가는 빛 = 반구의 모든 방향에 대해 (BRDF × 들어오는 빛 × 코사인) 을 더한 것.

export type Vec3 = readonly [number, number, number]

export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

/** 표면에서 나가는 방향 w 를 법선(+y)에 대해 거울처럼 뒤집는다. */
export const mirror = (w: Vec3): Vec3 => [-w[0], w[1], -w[2]]

/** 법선에서 angle(라디안)만큼 기운, 그림의 평면(z = 0) 위의 방향. */
export const inPlane = (angle: number): Vec3 => [Math.sin(angle), Math.cos(angle), 0]

export interface Scene {
  /** 광원이 있는 방향. */
  lamp: Vec3
  /** 광원이 하늘에서 차지하는 각 반지름 (라디안). */
  lampSize: number
  /** 광원이 표면을 정면으로 비출 때 주는 빛의 양. 광원이 작아져도 이 값은 같다. */
  lampPower: number
  /** 하늘 전체에서 고르게 오는 빛. */
  sky: number
}

/** 광원이 하늘에서 차지하는 입체각. */
export const lampSolidAngle = (s: Scene) => 2 * Math.PI * (1 - Math.cos(s.lampSize))

/** 들어오는 빛 L_i: 방향 w 에서 이 점으로 오는 빛의 세기 (복사 휘도). */
export function incoming(s: Scene, w: Vec3): number {
  const inLamp = dot(w, s.lamp) > Math.cos(s.lampSize)
  return s.sky + (inLamp ? s.lampPower / lampSolidAngle(s) : 0)
}

export interface Material {
  /** 확산 반사율 (0 ~ 1). */
  diffuse: number
  /** 반사광의 반사율 (0 ~ 1). */
  specular: number
  /** 반사광의 지수. 클수록 거울에 가깝다. */
  gloss: number
}

/**
 * BRDF f(w_i, w_o): w_i 에서 들어온 빛 가운데 w_o 쪽으로 나가는 비율.
 * 확산은 방향과 상관없는 상수 (반사율 / π) 고, 반사광은 거울 방향 둘레에 몰린 봉우리다.
 */
export function brdf(m: Material, wi: Vec3, wo: Vec3): number {
  const lambert = m.diffuse / Math.PI
  const lobe = Math.pow(Math.max(dot(mirror(wi), wo), 0), m.gloss)
  return lambert + (m.specular * (m.gloss + 2) * lobe) / (2 * Math.PI)
}

/** 적분 기호 안의 값: BRDF × 들어오는 빛 × 코사인. */
export function integrand(s: Scene, m: Material, wi: Vec3, wo: Vec3): number {
  return brdf(m, wi, wo) * incoming(s, wi) * Math.max(wi[1], 0)
}

/** 반구에서 고르게 뽑은 방향. 확률 밀도는 1 / 2π. */
export function uniformHemisphere(u1: number, u2: number): Vec3 {
  const r = Math.sqrt(Math.max(0, 1 - u1 * u1))
  return [r * Math.cos(2 * Math.PI * u2), u1, r * Math.sin(2 * Math.PI * u2)]
}

/** 코사인에 비례하게 뽑은 방향 (법선 쪽을 더 자주). 확률 밀도는 cos / π. */
export function cosineHemisphere(u1: number, u2: number): Vec3 {
  const r = Math.sqrt(u1)
  return [r * Math.cos(2 * Math.PI * u2), Math.sqrt(Math.max(0, 1 - u1)), r * Math.sin(2 * Math.PI * u2)]
}

export interface Sample {
  w: Vec3
  /** 이 표본 하나가 말하는 답: 적분 기호 안의 값 ÷ 그 방향을 뽑을 확률 밀도. */
  value: number
}

/** 몬테카를로: 방향을 무작위로 뽑아서 적분을 어림한다. 표본들의 value 를 평균하면 추정값이다. */
export function sampleDirections(s: Scene, m: Material, wo: Vec3, count: number, cosine: boolean, random: () => number): Sample[] {
  const out: Sample[] = []
  for (let i = 0; i < count; i++) {
    const u1 = random()
    const u2 = random()
    const w = cosine ? cosineHemisphere(u1, u2) : uniformHemisphere(u1, u2)
    const pdf = cosine ? w[1] / Math.PI : 1 / (2 * Math.PI)
    out.push({ w, value: pdf > 1e-6 ? integrand(s, m, w, wo) / pdf : 0 })
  }
  return out
}

/** 기준값: 방향을 촘촘한 격자로 나눠서 더한다. 하늘과 광원을 따로 적분한다. */
export function reference(s: Scene, m: Material, wo: Vec3): number {
  let sum = 0
  // 하늘: 반구 전체. 고도(y)와 방위각으로 나누면 칸마다 입체각이 같다.
  const NY = 48
  const NP = 96
  const skyOnly: Scene = { ...s, lampPower: 0 }
  for (let i = 0; i < NY; i++) {
    const y = (i + 0.5) / NY
    const r = Math.sqrt(1 - y * y)
    for (let j = 0; j < NP; j++) {
      const phi = ((j + 0.5) / NP) * 2 * Math.PI
      sum += integrand(skyOnly, m, [r * Math.cos(phi), y, r * Math.sin(phi)], wo) * ((2 * Math.PI) / (NY * NP))
    }
  }
  // 광원: 광원이 차지하는 원 안쪽만.
  const lampOnly: Scene = { ...s, sky: 0 }
  const cosMax = Math.cos(s.lampSize)
  // 광원 방향을 축으로 하는 좌표계.
  const a = s.lamp
  const t: Vec3 = Math.abs(a[1]) < 0.99 ? [a[2], 0, -a[0]] : [1, 0, 0]
  const tl = Math.hypot(t[0], t[1], t[2])
  const b1: Vec3 = [t[0] / tl, t[1] / tl, t[2] / tl]
  const b2: Vec3 = [a[1] * b1[2] - a[2] * b1[1], a[2] * b1[0] - a[0] * b1[2], a[0] * b1[1] - a[1] * b1[0]]
  const NC = 24
  for (let i = 0; i < NC; i++) {
    const c = 1 - ((i + 0.5) / NC) * (1 - cosMax)
    const sn = Math.sqrt(Math.max(0, 1 - c * c))
    for (let j = 0; j < NC; j++) {
      const phi = ((j + 0.5) / NC) * 2 * Math.PI
      const x = sn * Math.cos(phi)
      const z = sn * Math.sin(phi)
      const w: Vec3 = [a[0] * c + b1[0] * x + b2[0] * z, a[1] * c + b1[1] * x + b2[1] * z, a[2] * c + b1[2] * x + b2[2] * z]
      sum += integrand(lampOnly, m, w, wo) * (lampSolidAngle(s) / (NC * NC))
    }
  }
  return sum
}

/** 씨앗이 같으면 같은 수열을 내는 난수 (mulberry32). */
export function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
