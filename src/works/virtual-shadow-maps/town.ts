// 그림자를 드리울 마을. 모든 것이 돌린 상자다. 상자 하나는 수 16개: 가운데, 절반 크기, 쿼터니언, 색.
export const BOX = 16
export type V3 = [number, number, number]
type Q = [number, number, number, number]

const yaw = (a: number): Q => [0, Math.sin(a / 2), 0, Math.cos(a / 2)]
const roll = (a: number): Q => [0, 0, Math.sin(a / 2), Math.cos(a / 2)]

export function town(): number[] {
  const out: number[] = []
  let seed = 11
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0), seed / 2 ** 32)
  const box = (at: V3, half: V3, q: Q, c: V3) => out.push(...at, 0, ...half, 0, ...q, ...c, 0)
  const tree = (x: number, z: number, h: number) => {
    box([x, h * 0.3, z], [0.09 * h * 0.3, h * 0.3, 0.09 * h * 0.3], yaw(rnd()), [0.33, 0.22, 0.14])
    for (let i = 0; i < 34; i++) {
      const [a, r, y] = [rnd() * 6.28, Math.sqrt(rnd()) * h * 0.3, rnd()]
      const w = r * Math.sqrt(Math.max(0.05, 1 - (y * 2 - 1) ** 2))
      const s = h * (0.035 + rnd() * 0.045)
      const q: Q = [rnd() - 0.5, rnd() - 0.5, rnd() - 0.5, rnd() - 0.5]
      const l = Math.hypot(...q)
      const g = 0.32 + rnd() * 0.22
      box([x + Math.cos(a) * w, h * (0.52 + y * 0.46), z + Math.sin(a) * w], [s, s * 0.35, s], q.map((v) => v / l) as Q, [g * 0.55, g, g * 0.32])
    }
  }
  box([0, -0.5, 60], [160, 0.5, 160], yaw(0), [0, 0, 0]) // 땅. 색은 셰이더가 정한다
  // 울타리
  for (let z = -2; z < 60; z += 0.32) for (const s of [-1, 1]) if (Math.abs(z - 14) > 1.5) {
    box([s * 2.6, 0.45, z], [0.05, 0.45, 0.018], yaw(0), [0.82, 0.8, 0.75])
    if (Math.round(z / 0.32) % 6 === 0) for (const y of [0.3, 0.68]) box([s * 2.64, y, z + 0.96], [0.012, 0.035, 0.96], yaw(0), [0.75, 0.73, 0.68])
  }
  // 집
  for (let i = 0; i < 13; i++) for (const s of [-1, 1]) {
    const z = 6 + i * 11 + rnd() * 3
    if (s === 1 && i === 1) continue
    const [w, h, d] = [2 + rnd() * 0.8, 1.6 + rnd() * 1.4, 2.4 + rnd()]
    const x = s * (7 + rnd() * 1.5)
    const c = [[0.86, 0.78, 0.66], [0.72, 0.42, 0.34], [0.62, 0.7, 0.74], [0.9, 0.86, 0.78]][Math.floor(rnd() * 4)] as V3
    box([x, h, z], [w, h, d], yaw(0), c)
    for (const t of [-1, 1]) box([x + t * w * 0.52, h * 2 + w * 0.42, z], [w * 0.8, 0.07, d + 0.3], roll(-t * 0.72), [0.42, 0.22, 0.2])
    box([x + w * 0.5, h * 2 + w * 0.8, z + d * 0.4], [0.22, 0.6, 0.22], yaw(0), [0.5, 0.3, 0.26])
    for (const dz of [-0.5, 0.5]) box([x - s * w, h * 1.1, z + dz * d], [0.05, 0.4, 0.34], yaw(0), [0.25, 0.32, 0.42])
  }
  for (let i = 0; i < 26; i++) tree((i % 2 ? 1 : -1) * (4 + rnd() * 1), 2.5 + i * 4.3 + rnd() * 2, 3 + rnd() * 2.2)
  // 가로등
  for (let i = 0; i < 12; i++) {
    const z = 4 + i * 9
    box([-2.1, 1.5, z], [0.035, 1.5, 0.035], yaw(0), [0.16, 0.18, 0.22])
    box([-1.8, 2.95, z], [0.32, 0.025, 0.025], yaw(0), [0.16, 0.18, 0.22])
    box([-1.5, 2.88, z], [0.12, 0.06, 0.09], yaw(0), [0.95, 0.88, 0.65])
  }
  // 풍차의 몸, 먼 탑
  box([5.4, 2.6, 19], [0.7, 2.6, 0.7], yaw(0), [0.88, 0.85, 0.8])
  box([5.4, 5.5, 19], [0.85, 0.4, 0.85], yaw(0), [0.45, 0.25, 0.22])
  for (let i = 0; i < 5; i++) box([0, 5 + i * 8, 128], [5 - i * 0.7, 4, 5 - i * 0.7], yaw(0.3), [0.6, 0.62, 0.7])
  return out
}
export const MOVERS = 13
/** 움직이는 것들: 풍차의 날개 넷과 살, 길을 오가는 수레. */
export function movers(time: number): number[] {
  const out: number[] = []
  const hub: V3 = [5.4, 4.7, 18.1]
  for (let i = 0; i < 4; i++) {
    const a = time * 0.8 + (i * Math.PI) / 2
    const [c, s] = [Math.cos(a), Math.sin(a)]
    out.push(hub[0] + c * 1.5, hub[1] + s * 1.5, hub[2], 0, 1.5, 0.05, 0.04, 0, ...roll(a), 0.4, 0.28, 0.18, 0)
    out.push(hub[0] + c * 1.75 - s * 0.24, hub[1] + s * 1.75 + c * 0.24, hub[2], 0, 1.15, 0.22, 0.012, 0, ...roll(a), 0.93, 0.9, 0.82, 0)
  }
  const z = 11 + 7 * Math.sin(time * 0.35)
  const put = (at: V3, half: V3, c: V3) => out.push(...at, 0, ...half, 0, 0, 0, 0, 1, ...c, 0)
  put([0.9, 0.62, z], [0.45, 0.2, 0.75], [0.75, 0.32, 0.22])
  for (const [x, dz] of [[0.42, -0.45], [1.38, -0.45], [0.42, 0.45], [1.38, 0.45]]) put([x!, 0.24, z + dz!], [0.05, 0.24, 0.24], [0.2, 0.17, 0.15])
  return out
}
