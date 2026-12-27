// 쿼터니언으로 하는 회전. 쿼터니언은 숫자 네 개 [x, y, z, w] 로 적는다 (glTF 와 같은 순서, w 가 스칼라).

export type Vec3 = readonly [number, number, number]
export type Quat = readonly [number, number, number, number]

/** 단위 벡터 axis 를 축으로 angle 라디안 돌리는 쿼터니언. 각도가 절반으로 들어간다. */
export const fromAxisAngle = (axis: Vec3, angle: number): Quat => {
  const s = Math.sin(angle / 2)
  return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(angle / 2)]
}

/** 곱: a · b. 벡터에 쓰면 b 의 회전이 먼저, a 의 회전이 나중에 적용된다. 순서를 바꾸면 결과가 다르다. */
export const multiply = (a: Quat, b: Quat): Quat => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
]

/** 켤레: 벡터 부분의 부호를 바꾼다. 단위 쿼터니언에서는 이것이 거꾸로 돌리는 회전이다. */
export const conjugate = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]]

/** 벡터를 돌린다: q · v · q 의 켤레. v 는 w 가 0 인 쿼터니언으로 본다. */
export const rotate = (q: Quat, v: Vec3): Vec3 => {
  const r = multiply(multiply(q, [v[0], v[1], v[2], 0]), conjugate(q))
  return [r[0], r[1], r[2]]
}

export const dot = (a: Quat, b: Quat): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]

export const normalize = (q: Quat): Quat => {
  const len = Math.hypot(q[0], q[1], q[2], q[3])
  return [q[0] / len, q[1] / len, q[2] / len, q[3] / len]
}

/** 오일러 각 (라디안) 으로 쿼터니언을 만든다. 롤(z) 을 먼저, 피치(x) 를 다음에, 요(y) 를 마지막에 돌린다. */
export const fromEuler = (yaw: number, pitch: number, roll: number): Quat =>
  multiply(fromAxisAngle([0, 1, 0], yaw), multiply(fromAxisAngle([1, 0, 0], pitch), fromAxisAngle([0, 0, 1], roll)))

/** q 와 -q 는 같은 회전이다. 둘 중 a 에 가까운 쪽을 고르면 짧은 길로 간다. */
export const nearest = (a: Quat, b: Quat): Quat => (dot(a, b) < 0 ? [-b[0], -b[1], -b[2], -b[3]] : b)

/** nlerp: 숫자 네 개를 그냥 섞고 길이를 1 로 되돌린다. 싸지만 속도가 고르지 않다 (가운데에서 빠르다). */
export const nlerp = (a: Quat, b: Quat, t: number): Quat =>
  normalize([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t])

/** slerp: 4차원 구 위의 큰 원을 따라 일정한 속도로 간다. */
export const slerp = (a: Quat, b: Quat, t: number): Quat => {
  const cos = Math.max(-1, Math.min(1, dot(a, b)))
  const omega = Math.acos(cos) // 두 쿼터니언 사이의 각
  // 거의 같은 방향이면 sin 이 0 에 가까워 나눌 수 없다. 이때는 nlerp 와 차이가 없다.
  if (omega < 1e-4) return nlerp(a, b, t)
  const sa = Math.sin((1 - t) * omega) / Math.sin(omega)
  const sb = Math.sin(t * omega) / Math.sin(omega)
  return [a[0] * sa + b[0] * sb, a[1] * sa + b[1] * sb, a[2] * sa + b[2] * sb, a[3] * sa + b[3] * sb]
}
