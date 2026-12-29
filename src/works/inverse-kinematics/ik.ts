// 역운동학: 손이 갈 자리를 주면 관절이 돌 각을 거꾸로 구한다.
// 관절은 자리의 목록이다. joints[0] 이 어깨이고 마지막이 손끝이다. 뼈의 길이는 lengths 에 있다.

export type P = [number, number]
const far = (a: P, b: P) => Math.hypot(b[0] - a[0], b[1] - a[1])
const angle = (a: P, b: P) => Math.atan2(b[1] - a[1], b[0] - a[0])
/** -180도에서 180도 사이로. */
const wrap = (t: number) => t - Math.PI * 2 * Math.round(t / (Math.PI * 2))

/** 정운동학: 관절마다 앞 뼈에서 얼마나 꺾였는지를 받아 자리를 구한다. */
export function forward(root: P, lengths: readonly number[], bends: readonly number[]): P[] {
  const out: P[] = [root]
  let sum = 0
  lengths.forEach((l, i) => {
    sum += bends[i]!
    const [x, y] = out[i]!
    out.push([x + Math.cos(sum) * l, y + Math.sin(sum) * l])
  })
  return out
}
/** 자리에서 꺾인 각을 되읽는다. */
export function bendsOf(joints: readonly P[]): number[] {
  let before = 0
  return joints.slice(1).map((p, i) => {
    const a = angle(joints[i]!, p)
    const bend = wrap(a - before)
    before = a
    return bend
  })
}

/** 뼈가 둘이면 답이 식으로 나온다. side 는 팔꿈치가 불거질 쪽 (1 또는 -1). */
export function twoBone(root: P, a: number, b: number, target: P, side: number): P[] {
  // 닿을 수 있는 거리로 자른다: 두 뼈를 다 편 길이보다 짧고, 다 접은 길이보다 길게.
  const d = Math.max(Math.abs(a - b) + 1e-6, Math.min(a + b - 1e-6, far(root, target)))
  const open = Math.acos((a * a + d * d - b * b) / (2 * a * d)) // 코사인 법칙
  const to = angle(root, target)
  const up = to + side * open
  const elbow: P = [root[0] + Math.cos(up) * a, root[1] + Math.sin(up) * a]
  return [root, elbow, [root[0] + Math.cos(to) * d, root[1] + Math.sin(to) * d]]
}

/** CCD: 끝 관절부터 하나씩, 손끝이 목표를 가리키도록 돌린다. limit 은 관절이 꺾일 수 있는 각. */
export function ccd(joints: P[], target: P, limit = Math.PI): void {
  const last = joints.length - 1
  for (let i = last - 1; i >= 0; i--) {
    const at = joints[i]!
    let turn = wrap(angle(at, target) - angle(at, joints[last]!))
    if (i > 0 && limit < Math.PI) {
      const bend = wrap(angle(at, joints[i + 1]!) - angle(joints[i - 1]!, at))
      turn = Math.max(-limit, Math.min(limit, bend + turn)) - bend
    }
    const [c, s] = [Math.cos(turn), Math.sin(turn)]
    // 이 관절 뒤에 달린 것이 모두 함께 돈다.
    for (let k = i + 1; k <= last; k++) {
      const [x, y] = [joints[k]![0] - at[0], joints[k]![1] - at[1]]
      joints[k] = [at[0] + x * c - y * s, at[1] + x * s + y * c]
    }
  }
}

/** b 를, a 에서 b 쪽으로 길이 l 인 자리로 옮긴다. */
const pull = (a: P, b: P, l: number): P => {
  const d = far(a, b) || 1e-6
  return [a[0] + ((b[0] - a[0]) * l) / d, a[1] + ((b[1] - a[1]) * l) / d]
}
/** FABRIK: 각을 잊고 자리만 옮긴다. 손끝을 목표에 놓고 당겨 오고, 어깨를 제자리에 놓고 당겨 간다. */
export function fabrik(joints: P[], lengths: readonly number[], target: P): void {
  const last = joints.length - 1
  const root = joints[0]!
  joints[last] = target
  for (let i = last - 1; i >= 0; i--) joints[i] = pull(joints[i + 1]!, joints[i]!, lengths[i]!)
  joints[0] = root
  for (let i = 1; i <= last; i++) joints[i] = pull(joints[i - 1]!, joints[i]!, lengths[i - 1]!)
}

/**
 * 야코비안: 관절 i 를 조금 돌리면 손끝은 (어깨쪽 관절에서 손끝까지)에 수직으로 움직인다. 그것이 i 번째 열이다.
 * 오차 e 를 없앨 회전을 감쇠 최소 제곱 J^T (J J^T + λ²I)^-1 e 로 구한다. 평면이라 2x2 역행렬이면 된다.
 */
export function jacobian(joints: P[], lengths: readonly number[], target: P, damping: number): number {
  const last = joints.length - 1
  const hand = joints[last]!
  const e: P = [target[0] - hand[0], target[1] - hand[1]]
  // 한 번에 너무 멀리 가려 하면 직선으로 어림한 것이 틀린다.
  const size = Math.hypot(...e)
  const most = 0.25
  if (size > most) e.forEach((v, k) => (e[k] = (v * most) / size))
  const J = joints.slice(0, last).map((p): P => [-(hand[1] - p[1]), hand[0] - p[0]])
  let [xx, xy, yy] = [damping * damping, 0, damping * damping]
  for (const [x, y] of J) (xx += x * x), (xy += x * y), (yy += y * y)
  const det = xx * yy - xy * xy || 1e-12
  const f: P = [(yy * e[0] - xy * e[1]) / det, (xx * e[1] - xy * e[0]) / det]
  const bends = bendsOf(joints)
  let biggest = 0
  J.forEach(([x, y], i) => {
    const turn = x * f[0] + y * f[1]
    bends[i]! += turn
    biggest = Math.max(biggest, Math.abs(turn))
  })
  forward(joints[0]!, lengths, bends).forEach((p, i) => (joints[i] = p))
  return biggest
}
