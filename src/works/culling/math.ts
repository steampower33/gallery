// 컬링의 계산. 위에서 내려다본 2차원 세계에서 한다.
// 3차원에서는 시야가 평면 여섯 개로 둘러싸인 뿔대이고 화면이 2차원이지만,
// 여기서는 시야가 직선 네 개로 둘러싸인 사다리꼴이고 화면이 1차원 (한 줄) 이다. 계산은 같은 꼴이다.

export interface Camera {
  x: number
  y: number
  /** 보는 방향. 0 이면 +y 쪽이고, 커질수록 오른쪽으로 돈다 (라디안). */
  yaw: number
  /** 시야각의 절반 (라디안). */
  half: number
  near: number
  far: number
}

/** 경계 하나. n·p + d >= 0 인 쪽이 안이다. */
export interface Plane {
  nx: number
  ny: number
  d: number
}

export interface Wall {
  ax: number
  ay: number
  bx: number
  by: number
}

const forward = (c: Camera): [number, number] => [Math.sin(c.yaw), Math.cos(c.yaw)]
const right = (c: Camera): [number, number] => [Math.cos(c.yaw), -Math.sin(c.yaw)]

/** 시야를 둘러싼 경계 넷: 왼쪽, 오른쪽, 가까운 쪽, 먼 쪽. 법선은 모두 안쪽을 향한다. */
export function frustumPlanes(c: Camera): Plane[] {
  const [fx, fy] = forward(c)
  const [rx, ry] = right(c)
  const s = Math.sin(c.half)
  const k = Math.cos(c.half)
  const through = (nx: number, ny: number, offset: number): Plane => ({ nx, ny, d: -(nx * c.x + ny * c.y) + offset })
  return [
    through(rx * k + fx * s, ry * k + fy * s, 0), // 왼쪽 경계: 카메라를 지난다
    through(-rx * k + fx * s, -ry * k + fy * s, 0), // 오른쪽 경계
    through(fx, fy, -c.near),
    through(-fx, -fy, c.far),
  ]
}

/**
 * 원 (3차원이라면 물체를 감싸는 공) 이 시야의 어디에 있는가.
 * -1: 어느 한 경계의 완전히 바깥이다. 그릴 필요가 없다.
 *  1: 모든 경계의 완전히 안쪽이다.
 *  0: 경계에 걸쳐 있다.
 * 경계마다 "중심에서 경계까지의 거리" 하나만 구하면 된다.
 */
export function circleVsPlanes(planes: readonly Plane[], x: number, y: number, r: number): -1 | 0 | 1 {
  let inside = true
  for (const p of planes) {
    const distance = p.nx * x + p.ny * y + p.d
    if (distance < -r) return -1
    if (distance < r) inside = false
  }
  return inside ? 1 : 0
}

/** 카메라 기준 좌표: x 는 오른쪽, z 는 앞쪽 (깊이). */
export function toView(c: Camera, x: number, y: number): { x: number; z: number } {
  const [fx, fy] = forward(c)
  const [rx, ry] = right(c)
  const dx = x - c.x
  const dy = y - c.y
  return { x: dx * rx + dy * ry, z: dx * fx + dy * fy }
}

/** 화면에서의 크기 (픽셀). 화면의 가로가 screen 픽셀일 때 반지름 r 인 물체가 덮는 폭. */
export function pixelSize(c: Camera, x: number, y: number, r: number, screen: number): number {
  const v = toView(c, x, y)
  if (v.z <= c.near) return screen
  return ((2 * r) / (v.z * Math.tan(c.half) * 2)) * screen
}

/** 화면의 자리 s (-1 ~ 1) 로 나가는 광선이 벽에 닿는 깊이. 안 닿으면 far. */
function wallDepth(c: Camera, walls: readonly Wall[], s: number): number {
  const [fx, fy] = forward(c)
  const [rx, ry] = right(c)
  const t = s * Math.tan(c.half)
  // 방향을 "앞으로 1 만큼 갈 때" 로 잡으면 광선의 매개변수가 곧 깊이다.
  const dx = fx + rx * t
  const dy = fy + ry * t
  let nearest = c.far
  for (const w of walls) {
    const ex = w.bx - w.ax
    const ey = w.by - w.ay
    const det = ex * dy - ey * dx
    if (Math.abs(det) < 1e-9) continue
    const ox = w.ax - c.x
    const oy = w.ay - c.y
    const depth = (ex * oy - ey * ox) / det
    const along = (dx * oy - dy * ox) / det
    if (depth > c.near && along >= 0 && along <= 1 && depth < nearest) nearest = depth
  }
  return nearest
}

/**
 * 가리는 물체 (벽) 만 그린 1차원 깊이 버퍼. 칸마다 "이 방향으로 가장 가까운 벽까지의 깊이" 가 적힌다.
 * 한 칸이 덮는 범위의 양 끝과 가운데에서 재서 가장 먼 값을 적는다. 벽이 칸을 다 덮지 못하면 가리지 않는 것으로 치려는 것이다.
 */
export function renderDepth(c: Camera, walls: readonly Wall[], columns: number): Float32Array {
  const depth = new Float32Array(columns)
  for (let i = 0; i < columns; i++) {
    let farthest = 0
    for (const f of [0.02, 0.5, 0.98]) farthest = Math.max(farthest, wallDepth(c, walls, ((i + f) / columns) * 2 - 1))
    depth[i] = farthest
  }
  return depth
}

/** 깊이 버퍼를 절반씩 줄인 피라미드. 줄일 때 둘 가운데 더 먼 값을 남긴다. */
export function buildPyramid(depth: Float32Array): Float32Array[] {
  const levels = [depth]
  while (levels[levels.length - 1]!.length > 1) {
    const prev = levels[levels.length - 1]!
    const next = new Float32Array(prev.length >> 1)
    for (let i = 0; i < next.length; i++) next[i] = Math.max(prev[i * 2]!, prev[i * 2 + 1]!)
    levels.push(next)
  }
  return levels
}

/**
 * 원이 깊이 버퍼에 완전히 가려지는가.
 * 원이 화면에서 덮는 범위를 구하고, 그 범위가 칸 둘 이하에 들어가는 단계의 피라미드를 읽는다.
 * 그 칸들에 적힌 "가장 먼 벽" 보다도 원의 가장 가까운 점이 더 멀면, 어느 방향으로 봐도 벽 뒤다.
 */
export function isOccluded(c: Camera, pyramid: readonly Float32Array[], x: number, y: number, r: number): boolean {
  const v = toView(c, x, y)
  const nearest = v.z - r
  if (nearest <= c.near) return false
  const columns = pyramid[0]!.length
  const scale = 1 / (nearest * Math.tan(c.half)) // 가장 가까운 깊이로 나눠서 범위를 넉넉하게 잡는다
  const s0 = (v.x - r) * scale
  const s1 = (v.x + r) * scale
  if (s1 < -1 || s0 > 1) return false
  let c0 = Math.max(0, Math.floor((s0 * 0.5 + 0.5) * columns))
  let c1 = Math.min(columns - 1, Math.floor((s1 * 0.5 + 0.5) * columns))
  let level = 0
  while (c1 - c0 > 1 && level < pyramid.length - 1) {
    c0 >>= 1
    c1 >>= 1
    level++
  }
  const row = pyramid[level]!
  for (let i = c0; i <= c1; i++) if (row[i]! >= nearest) return false
  return true
}
