// 이 장에서 쓰는 두 신경망의 모양과, 미리 배워 둔 숫자를 읽는 법

import { conv, full, pool, relu, type Stage } from './cnn'
import { N } from './digits'

const bellOf = (dice: () => number) => () => Math.sqrt(-2 * Math.log(dice() + 1e-12)) * Math.cos(2 * Math.PI * dice())
/** 합성곱 신경망: 커널 8장 → 반으로 → 커널 16장 → 반으로 → 열 갈래 */
export const convNet = (dice: () => number): Stage[] => {
  const b = bellOf(dice)
  return [conv(N, 1, 8, 5, b), relu(8 * N * N), pool(N, 8), conv(N / 2, 8, 16, 3, b), relu((16 * N * N) / 4), pool(N / 2, 16), full(16 * (N / 4) ** 2, 10, b)]
}
/** 견줄 상대: 픽셀마다 따로 잇는 신경망. 숫자의 수는 비슷하거나 더 많다 */
export const fullNet = (dice: () => number): Stage[] => {
  const b = bellOf(dice)
  return [full(N * N, 24, b), relu(24), full(24, 10, b)]
}
export const countKnobs = (s: readonly Stage[]): number => s.reduce((a, l) => a + l.knobs.reduce((c, k) => c + k.v.length, 0), 0)

/** 숫자 하나를 한 바이트로 줄여 글자로 적어 둔다 */
export function pack(stages: readonly Stage[]): string[] {
  return stages.flatMap((s) => s.knobs).map(({ v }) => {
    const top = Math.max(...v.map(Math.abs), 1e-9)
    return `${top.toPrecision(5)}:${btoa(String.fromCharCode(...Array.from(v, (x) => Math.round((x / top) * 127) + 128)))}`
  })
}
export function unpack(stages: Stage[], text: readonly string[]): Stage[] {
  stages.flatMap((s) => s.knobs).forEach(({ v }, i) => {
    const [top, body] = text[i]!.split(':') as [string, string]
    const raw = atob(body)
    for (let k = 0; k < v.length; k++) v[k] = ((raw.charCodeAt(k) - 128) / 127) * Number(top)
  })
  return stages
}
