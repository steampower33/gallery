// 이 장에서 쓰는 동작들. 기록한 것이 아니라 식으로 만든 것이다.
import { axisAngle, BODY, mix, mul, stride, type Pose, type Quat, type Vec } from '../skinning/skeleton'

const X: Vec = [1, 0, 0]
const Y: Vec = [0, 1, 0]
const Z: Vec = [0, 0, 1]

export const NAMES = ['서 있기', '걷기', '뛰기', '살금살금'] as const
/** 한 초에 나아가는 바퀴의 각과, 1라디안마다 나아가는 거리 */
export const RATE = [2.2, 4.6, 8.6, 3.4] as const
export const LENGTH = [0, 0.4, 0.82, 0.26] as const

export function still(): Pose {
  const turns = BODY.map((): Quat => [0, 0, 0, 1])
  for (const [s, o] of [[1, 3], [-1, 8]] as const) {
    turns[o] = axisAngle(Z, -0.82 * s)
    turns[o + 1] = axisAngle(X, -0.18)
  }
  return { root: [0, 0, 0], turns }
}
export function clip(which: number, phase: number): Pose {
  if (which === 1) return stride(phase, false)
  if (which === 2) return stride(phase, true)
  if (which === 0) {
    const p = still()
    const b = Math.sin(phase)
    p.turns[1] = axisAngle(X, 0.02 + 0.02 * b)
    p.turns[2] = mul(axisAngle(Y, 0.25 * Math.sin(phase * 0.37)), axisAngle(X, -0.02 * b))
    p.root = [0, -0.004 * b, 0]
    return p
  }
  // 살금살금: 웅크린 걸음
  const p = stride(phase, false)
  p.root = [0, -0.17 + 0.02 * Math.cos(2 * phase), 0]
  p.turns[1] = mul(axisAngle(X, 0.55), p.turns[1]!)
  p.turns[2] = axisAngle(X, -0.45)
  ;[0, 1].forEach((side) => {
    const o = 3 + side * 5
    const q = phase + side * Math.PI
    const thigh = -0.72 - 0.42 * Math.sin(q)
    const knee = 1.15 + 0.6 * Math.max(0, Math.cos(q)) ** 1.4
    p.turns[o + 2] = axisAngle(X, thigh)
    p.turns[o + 3] = axisAngle(X, knee)
    p.turns[o + 4] = axisAngle(X, -(thigh + knee) * 0.8)
    p.turns[o] = mul(axisAngle(X, -0.55 + 0.15 * Math.sin(q)), axisAngle(Z, side ? 0.7 : -0.7))
    p.turns[o + 1] = axisAngle(X, -1.3)
  })
  return p
}
/** 손 흔들기: 왼팔을 들고 아래팔을 까딱인다. */
export function wave(time: number): Pose {
  const p = still()
  p.turns[3] = axisAngle(Z, 1.15)
  p.turns[4] = axisAngle(Z, 0.75 + 0.45 * Math.sin(time * 9))
  p.turns[2] = axisAngle(Z, -0.12)
  return p
}
/** 놀라 움츠리기: 짧게 웅크렸다 돌아온다. */
export function flinch(t: number): Pose {
  const k = Math.max(0, Math.sin(Math.min(1, t / 0.7) ** 0.45 * Math.PI))
  const p = still()
  p.turns[1] = axisAngle(X, 0.7 * k)
  p.turns[2] = axisAngle(X, 0.45 * k)
  for (const [s, o] of [[1, 3], [-1, 8]] as const) {
    p.turns[o] = mul(axisAngle(X, -0.9 * k), axisAngle(Z, -0.82 * s))
    p.turns[o + 1] = axisAngle(X, -0.18 - 1.3 * k)
  }
  return p
}
/** 빠르기 하나로 정하는 걸음. 0 서 있기, 1 걷기, 2 뛰기. */
export const gait = (speed: number, phase: number): Pose =>
  speed <= 1 ? mix(clip(0, phase * 0.5), clip(1, phase), speed) : mix(clip(1, phase), clip(2, phase), speed - 1)
export const pick = (list: readonly number[], speed: number) => {
  const i = Math.min(1, Math.floor(speed))
  return list[i]! + (list[i + 1]! - list[i]!) * (speed - i)
}
