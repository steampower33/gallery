// 꼭짓점 하나가 모델 공간에서 화면 픽셀까지 가는 길.
// 행렬은 숫자 열여섯 개를 열 단위로 늘어놓은 배열이다 (WGSL 의 mat4x4f 와 같은 순서). 점은 세로 벡터로 보고 행렬의 오른쪽에 곱한다.

export type Vec3 = readonly [number, number, number]
export type Vec4 = readonly [number, number, number, number]
export type Mat4 = readonly number[] // 길이 16

export const multiply = (a: Mat4, b: Mat4): Mat4 => {
  const out = new Array<number>(16)
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      let sum = 0
      for (let k = 0; k < 4; k++) sum += a[k * 4 + row]! * b[col * 4 + k]!
      out[col * 4 + row] = sum
    }
  }
  return out
}

export const transform = (m: Mat4, p: Vec4): Vec4 => [
  m[0]! * p[0] + m[4]! * p[1] + m[8]! * p[2] + m[12]! * p[3],
  m[1]! * p[0] + m[5]! * p[1] + m[9]! * p[2] + m[13]! * p[3],
  m[2]! * p[0] + m[6]! * p[1] + m[10]! * p[2] + m[14]! * p[3],
  m[3]! * p[0] + m[7]! * p[1] + m[11]! * p[2] + m[15]! * p[3],
]

// ---- 1. 모델 행렬: 물체를 세계에 놓는다 ------------------------------------------------------------------------
export const translation = (x: number, y: number, z: number): Mat4 => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]

/** y 축을 중심으로 돌린다 (위에서 내려다보면 반시계 방향). */
export const rotationY = (angle: number): Mat4 => {
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]
}

// ---- 2. 뷰 행렬: 세계를 카메라 기준으로 옮긴다 ------------------------------------------------------------------
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const normalize = (a: Vec3): Vec3 => {
  const len = Math.hypot(a[0], a[1], a[2])
  return [a[0] / len, a[1] / len, a[2] / len]
}

/** 카메라의 세 축. 카메라는 자기 -z 쪽을 본다 (오른손 좌표계의 관례). */
export const cameraAxes = (eye: Vec3, target: Vec3, up: Vec3) => {
  const z = normalize(sub(eye, target)) // 뒤쪽
  const x = normalize(cross(up, z)) // 오른쪽
  const y = cross(z, x) // 위쪽
  return { x, y, z }
}

/** 카메라를 세계에 놓는 행렬: 열이 카메라의 세 축과 위치다. */
export const cameraToWorld = (eye: Vec3, target: Vec3, up: Vec3): Mat4 => {
  const { x, y, z } = cameraAxes(eye, target, up)
  return [x[0], x[1], x[2], 0, y[0], y[1], y[2], 0, z[0], z[1], z[2], 0, eye[0], eye[1], eye[2], 1]
}

/** 뷰 행렬: 위 행렬의 역행렬. 회전은 행과 열을 맞바꾸면 되돌려지고, 이동은 거꾸로 간 것을 그 축들로 잰 값이다. */
export const lookAt = (eye: Vec3, target: Vec3, up: Vec3): Mat4 => {
  const { x, y, z } = cameraAxes(eye, target, up)
  return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1]
}

// ---- 3. 투영 행렬: 보이는 영역(절두체)을 클립 공간으로 --------------------------------------------------------------
/** 원근 투영. 카메라는 -z 를 보고, 깊이는 가까운 면이 0, 먼 면이 1 이 된다 (WebGPU 의 범위). */
export const perspective = (fovY: number, aspect: number, near: number, far: number): Mat4 => {
  const f = 1 / Math.tan(fovY / 2)
  const q = far / (near - far)
  // 넷째 행이 (0, 0, -1, 0) 이라서 결과의 w 에 "카메라 앞으로의 거리"가 들어간다.
  return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, q, -1, 0, 0, q * near, 0]
}

// ---- 4. 원근 나눗셈: 클립 좌표를 w 로 나눠 NDC 로 -------------------------------------------------------------------
export const toNdc = (clip: Vec4): Vec3 => [clip[0] / clip[3], clip[1] / clip[3], clip[2] / clip[3]]

// ---- 5. 뷰포트 변환: NDC 를 픽셀 좌표로. y 가 뒤집힌다 (NDC 는 위가 +, 픽셀은 아래가 +) ---------------------------
export const toScreen = (ndc: Vec3, width: number, height: number): Vec3 => [
  (ndc[0] + 1) * 0.5 * width,
  (1 - ndc[1]) * 0.5 * height,
  ndc[2],
]

/**
 * 선분을 클립 공간에서 자른다. 보이는 영역은 -w ≤ x ≤ w, -w ≤ y ≤ w, 0 ≤ z ≤ w 다.
 * 나눗셈보다 먼저 해야 한다: 카메라 뒤의 점은 w 가 음수라서 나누면 앞쪽으로 뒤집혀 나온다.
 * 남는 구간을 선분 위의 비율 [t0, t1] 로 돌려준다. 전부 잘리면 null.
 */
export const clipSegment = (a: Vec4, b: Vec4, nearOnly = false): readonly [number, number] | null => {
  const planes = (p: Vec4) => (nearOnly ? [p[2]] : [p[3] + p[0], p[3] - p[0], p[3] + p[1], p[3] - p[1], p[2], p[3] - p[2]])
  const da = planes(a)
  const db = planes(b)
  let t0 = 0
  let t1 = 1
  for (let i = 0; i < da.length; i++) {
    const d0 = da[i]!
    const d1 = db[i]!
    if (d0 < 0 && d1 < 0) return null
    if (d0 < 0) t0 = Math.max(t0, d0 / (d0 - d1))
    else if (d1 < 0) t1 = Math.min(t1, d0 / (d0 - d1))
  }
  return t0 < t1 ? [t0, t1] : null
}
