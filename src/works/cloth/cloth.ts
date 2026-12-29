// 천의 셈. 점들을 격자로 놓고, 이웃한 점 사이의 거리를 지키게 한다.

export interface Options {
  solver: number // 0 용수철, 1 거리 맞추기(PBD), 2 무름을 정한 거리 맞추기(XPBD)
  stiffness: number // 용수철의 세기, 10 의 몇 제곱
  k: number // PBD: 한 번에 고치는 비율
  compliance: number // XPBD: 무름, 10 의 몇 제곱
  bend: number // 굽힘의 무름, 10 의 몇 제곱
  shear: boolean
  bending: boolean
  iterations: number
  substeps: number
  gravity: number
  wind: number
  drag: number
  self: boolean
}

export interface Link {
  i: number
  j: number
  rest: number
  kind: 0 | 1 | 2 // 0 가로세로, 1 대각선, 2 하나 건너
}

export interface Cloth {
  n: number // 한 줄의 칸 수. 점은 (n + 1) × (n + 1) 개
  pos: Float32Array
  prev: Float32Array
  vel: Float32Array
  weight: Float32Array // 질량의 역수. 0 이면 못 박힌 점
  links: Link[]
  spacing: number
  ball: { x: number; y: number; z: number; r: number } | null
  time: number
}

/** kind: 0 두 귀퉁이를 건 천, 1 깃발, 2 공 위로 떨어지는 천 */
export function createCloth(kind: number, n: number): Cloth {
  const side = n + 1
  const size = 1.7
  const spacing = size / n
  const count = side * side
  const pos = new Float32Array(count * 3)
  const weight = new Float32Array(count).fill(1)
  for (let y = 0; y < side; y++)
    for (let x = 0; x < side; x++) {
      const i = y * side + x
      const u = x * spacing - size / 2
      const v = y * spacing
      if (kind === 2) pos.set([u + v * 0.02, 1.62 + 0.004 * Math.sin(x * 1.7 + y), v - size / 2 - u * 0.02], i * 3)
      else if (kind === 1) pos.set([u, 2.1 - v * 0.62, 0.002 * Math.sin(x + y * 2)], i * 3)
      else pos.set([u * 0.86, 2.05 - v, 0.05 * Math.sin(x * 0.5)], i * 3)
    }
  if (kind === 0) weight[0] = weight[n] = 0
  if (kind === 1) for (let y = 0; y < side; y++) weight[y * side] = 0

  const links: Link[] = []
  const rest = (dx: number, dy: number) => Math.hypot(dx, kind === 1 ? dy * 0.62 : dy) * spacing
  const add = (x: number, y: number, dx: number, dy: number, k: 0 | 1 | 2) => {
    const [x2, y2] = [x + dx, y + dy]
    if (x2 < 0 || x2 > n || y2 > n) return
    links.push({ i: y * side + x, j: y2 * side + x2, rest: rest(dx, dy), kind: k })
  }
  for (const [dx, dy, k] of [[1, 0, 0], [0, 1, 0], [1, 1, 1], [-1, 1, 1], [2, 0, 2], [0, 2, 2]] as const)
    for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) add(x, y, dx, dy, k)

  return { n, pos, prev: pos.slice(), vel: new Float32Array(count * 3), weight, links, spacing, ball: kind === 2 ? { x: 0, y: 0.75, z: 0, r: 0.42 } : null, time: 0 }
}

/** 화면의 한 프레임(1/60초)만큼 나아간다. */
export function advance(c: Cloth, o: Options): void {
  const dt = 1 / 60 / o.substeps
  const near = o.self ? neighbors(c) : null
  for (let s = 0; s < o.substeps; s++) {
    c.time += dt
    push(c, o, dt)
    if (o.solver === 0) springs(c, o, dt)
    // 속도대로 옮겨 본다
    for (let i = 0; i < c.weight.length; i++) {
      for (let a = i * 3; a < i * 3 + 3; a++) {
        c.prev[a] = c.pos[a]!
        if (c.weight[i]! > 0) c.pos[a]! += c.vel[a]! * dt
      }
    }
    if (o.solver > 0) solve(c, o, dt)
    if (near) separate(c, near)
    collide(c)
    // 실제로 옮겨진 만큼이 새 속도다
    for (let a = 0; a < c.pos.length; a++) c.vel[a] = (c.pos[a]! - c.prev[a]!) / dt
  }
}

/** 중력과 바람. 바람은 세모마다, 정면으로 받는 만큼 민다. */
function push(c: Cloth, o: Options, dt: number): void {
  const { pos, vel, weight, n } = c
  const slow = Math.exp(-o.drag * dt)
  for (let i = 0; i < weight.length; i++) {
    if (weight[i] === 0) continue
    vel[i * 3]! *= slow
    vel[i * 3 + 1] = vel[i * 3 + 1]! * slow - o.gravity * dt
    vel[i * 3 + 2]! *= slow
  }
  if (o.wind === 0) return
  const gust = o.wind * (0.8 + 0.35 * Math.sin(c.time * 1.9) + 0.2 * Math.sin(c.time * 4.7))
  const flag = weight[n + 1] === 0 // 깃발에는 옆으로, 걸린 천에는 앞에서 뒤로 분다
  const w = flag ? [gust, 0.1 * gust, gust * 0.35 * Math.sin(c.time * 2.3)] : [gust * 0.25, 0, -gust]
  const force = (i: number, j: number, k: number) => {
    const e = [0, 1, 2].map((a) => pos[j * 3 + a]! - pos[i * 3 + a]!)
    const f = [0, 1, 2].map((a) => pos[k * 3 + a]! - pos[i * 3 + a]!)
    const cross = [e[1]! * f[2]! - e[2]! * f[1]!, e[2]! * f[0]! - e[0]! * f[2]!, e[0]! * f[1]! - e[1]! * f[0]!]
    const len = Math.hypot(...cross) || 1e-9
    let facing = 0
    for (let a = 0; a < 3; a++) facing += (cross[a]! / len) * (w[a]! - (vel[i * 3 + a]! + vel[j * 3 + a]! + vel[k * 3 + a]!) / 3)
    const strength = Math.max(-60, Math.min(60, (facing * 1.3) * (len / (c.spacing * c.spacing)))) * dt
    for (const q of [i, j, k]) if (weight[q]! > 0) for (let a = 0; a < 3; a++) vel[q * 3 + a]! += (cross[a]! / len) * strength
  }
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const i = y * (n + 1) + x
      force(i, i + n + 1, i + 1)
      force(i + 1, i + n + 1, i + n + 2)
    }
}

/** 용수철: 늘어난 만큼 당기고 줄어든 만큼 민다. 속도를 고친다. */
function springs(c: Cloth, o: Options, dt: number): void {
  const { pos, vel, weight } = c
  const k = 10 ** o.stiffness
  for (const l of c.links) {
    if ((l.kind === 1 && !o.shear) || (l.kind === 2 && !o.bending)) continue
    const [a, b] = [l.i * 3, l.j * 3]
    const d = [pos[b]! - pos[a]!, pos[b + 1]! - pos[a + 1]!, pos[b + 2]! - pos[a + 2]!]
    const len = Math.hypot(d[0]!, d[1]!, d[2]!) || 1e-9
    const f = ((l.kind === 2 ? k * 0.05 : k) * (len - l.rest) * dt) / len
    for (let q = 0; q < 3; q++) {
      vel[a + q]! += d[q]! * f * weight[l.i]!
      vel[b + q]! -= d[q]! * f * weight[l.j]!
    }
  }
}

/** 거리 맞추기: 어긋난 만큼 자리를 바로 옮긴다. 차례로 하나씩, 정한 횟수만큼 되풀이한다. */
function solve(c: Cloth, o: Options, dt: number): void {
  const { pos, weight, links } = c
  const soft = o.solver === 2
  const lambda = soft ? new Float32Array(links.length) : null
  const stretch = 10 ** o.compliance / (dt * dt)
  const bend = 10 ** o.bend / (dt * dt)
  for (let it = 0; it < o.iterations; it++) {
    for (let q = 0; q < links.length; q++) {
      const l = links[q]!
      if ((l.kind === 1 && !o.shear) || (l.kind === 2 && !o.bending)) continue
      const w = weight[l.i]! + weight[l.j]!
      if (w === 0) continue
      const [a, b] = [l.i * 3, l.j * 3]
      const dx = pos[b]! - pos[a]!
      const dy = pos[b + 1]! - pos[a + 1]!
      const dz = pos[b + 2]! - pos[a + 2]!
      const len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-9
      const off = len - l.rest
      let move: number
      if (lambda) {
        const alpha = l.kind === 2 ? bend : stretch
        const add = (-off - alpha * lambda[q]!) / (w + alpha) // 이미 준 몫을 기억해 두 번 주지 않는다
        lambda[q]! += add
        move = -add / len
      } else move = (off * (l.kind === 2 ? o.k * 0.1 : o.k)) / w / len
      const [m, n] = [move * weight[l.i]!, move * weight[l.j]!]
      pos[a]! += dx * m
      pos[a + 1]! += dy * m
      pos[a + 2]! += dz * m
      pos[b]! -= dx * n
      pos[b + 1]! -= dy * n
      pos[b + 2]! -= dz * n
    }
  }
}

/** 공과 바닥 밖으로 밀어내고, 미끄러지는 것을 조금 붙든다. */
function collide(c: Cloth): void {
  const { pos, prev, weight, ball } = c
  for (let i = 0; i < weight.length; i++) {
    if (weight[i] === 0) continue
    const a = i * 3
    let hit = false
    if (ball) {
      const d = [pos[a]! - ball.x, pos[a + 1]! - ball.y, pos[a + 2]! - ball.z]
      const len = Math.hypot(d[0]!, d[1]!, d[2]!) || 1e-9
      if (len < ball.r + 0.012) {
        const s = (ball.r + 0.012) / len
        pos.set([ball.x + d[0]! * s, ball.y + d[1]! * s, ball.z + d[2]! * s], a)
        hit = true
      }
    }
    if (pos[a + 1]! < 0.01) {
      pos[a + 1] = 0.01
      hit = true
    }
    if (hit) for (let q = 0; q < 3; q++) pos[a + q]! -= (pos[a + q]! - prev[a + q]!) * 0.25
  }
}

/** 가까이 있는 점의 짝을 찾는다. 공간을 칸으로 나누고 같은 칸과 이웃 칸만 본다. */
function neighbors(c: Cloth): Int32Array {
  const size = c.spacing * 1.6
  const cells = new Map<number, number[]>()
  const key = (x: number, y: number, z: number) => (x + 512) * 1048576 + (y + 512) * 1024 + (z + 512)
  const at = (i: number, a: number) => Math.max(-500, Math.min(500, Math.floor(c.pos[i * 3 + a]! / size)))
  const pairs: number[] = []
  for (let i = 0; i < c.weight.length; i++) {
    const [x, y, z] = [at(i, 0), at(i, 1), at(i, 2)]
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (let dz = -1; dz <= 1; dz++)
          for (const j of cells.get(key(x + dx, y + dy, z + dz)) ?? []) {
            const d = Math.hypot(c.pos[i * 3]! - c.pos[j * 3]!, c.pos[i * 3 + 1]! - c.pos[j * 3 + 1]!, c.pos[i * 3 + 2]! - c.pos[j * 3 + 2]!)
            if (d < size) pairs.push(i, j)
          }
    const own = key(x, y, z)
    const cell = cells.get(own)
    if (cell) cell.push(i)
    else cells.set(own, [i])
  }
  return Int32Array.from(pairs)
}

/** 천의 두께보다 가까워진 두 점을 떼어 놓는다. */
function separate(c: Cloth, pairs: Int32Array): void {
  const { pos, weight } = c
  const thick = c.spacing * 0.9
  for (let p = 0; p < pairs.length; p += 2) {
    const [i, j] = [pairs[p]!, pairs[p + 1]!]
    const w = weight[i]! + weight[j]!
    if (w === 0) continue
    const [a, b] = [i * 3, j * 3]
    const d = [pos[b]! - pos[a]!, pos[b + 1]! - pos[a + 1]!, pos[b + 2]! - pos[a + 2]!]
    const len = Math.hypot(d[0]!, d[1]!, d[2]!) || 1e-9
    if (len >= thick) continue
    const s = (thick - len) / len / w
    for (let q = 0; q < 3; q++) {
      pos[a + q]! -= d[q]! * s * weight[i]!
      pos[b + q]! += d[q]! * s * weight[j]!
    }
  }
}

/** 가로세로 이음이 평균 몇 % 늘어났는가. */
export function stretched(c: Cloth): number {
  let sum = 0
  let count = 0
  for (const l of c.links) {
    if (l.kind !== 0) continue
    const [a, b] = [l.i * 3, l.j * 3]
    sum += Math.hypot(c.pos[b]! - c.pos[a]!, c.pos[b + 1]! - c.pos[a + 1]!, c.pos[b + 2]! - c.pos[a + 2]!) / l.rest - 1
    count++
  }
  return (sum / count) * 100
}
