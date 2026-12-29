// 게임의 규칙. 화면이나 소리를 모르고, 1/120 초씩 나아가며 일어난 일을 events 에 적어 둔다.

import { STAGES, type Pattern } from './stages.ts'

export const STEP = 1 / 120
/** 오리가 다닐 수 있는 곳. z 는 화면 아래쪽이 크다. */
export const AREA = { x: 4.3, top: -2.4, bottom: 6.6 }
export const HIT = 0.1 // 오리의 맞는 점
export const REACH = 0.82 // 받아치기가 닿는 거리
export const WINDOW = 0.13 // 받아치기가 살아 있는 시간
export const RECOVER = 0.4 // 헛치고 나서 다시 칠 수 있을 때까지
export const SHIELD = 70 // 방어막 하나를 채우는 스침의 수

export type Kind = 'pink' | 'cyan' | 'gold' | 'bomb'
export interface Bullet {
  x: number; z: number; vx: number; vz: number
  r: number; kind: Kind; age: number
  turn: number // 도는 빠르기
  gain: number // 1초마다 빨라지는 정도
  top: number // 빨라지다 멈추는 빠르기
  hold: number // 이 시간만큼 멈춰 있다가 오리를 노리고 떠난다 (금빛의 속임수)
  dash: number
  fuse: number // bomb: 터질 때까지
  shards: number
  grazed: boolean; dead: boolean
}
export interface Beam { x: number; z: number; a: number; wait: number; full: number; live: number; width: number; fired: boolean }
export interface Shot { x: number; z: number; vx: number; vz: number; power: number; age: number }
export type Event =
  | { type: 'parry'; x: number; z: number; perfect: boolean; combo: number }
  | { type: 'whiff' | 'swing' | 'graze' | 'shield' | 'break' | 'die'; x: number; z: number }
  | { type: 'hurt'; x: number; z: number; power: number }
  | { type: 'phase' | 'win' | 'fire' | 'warn' | 'beam' | 'burst'; x: number; z: number }
  | { type: 'gone'; x: number; z: number; kind: Kind }

/** 한 프레임의 조작. goal 이 있으면 그 자리로, 없으면 dir 방향으로. */
export interface Input { goal: { x: number; z: number } | null; dir: { x: number; z: number }; slow: boolean; parry: boolean }

export type Mode = 'boss' | 'endless'
export type State = 'ready' | 'play' | 'dead' | 'won'

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))

export class Game {
  mode: Mode
  stage: number
  state: State = 'ready'
  time = 0
  clock = 0
  duck = { x: 0, z: 4.6, vx: 0, vz: 0 }
  boss = { x: 0, z: -4.6, tx: 0, tz: -4.6, hp: 1, max: 1, hurt: 0, wind: 0 }
  phase = 0
  bullets: Bullet[] = []
  beams: Beam[] = []
  shots: Shot[] = []
  events: Event[] = []
  swing = 0 // 받아치기가 살아 있는 남은 시간
  rest = 0 // 다시 칠 수 있을 때까지
  safe = 0 // 맞지 않는 남은 시간
  graze = 0
  grazes = 0
  parries = 0
  perfects = 0
  combo = 0
  best = 0
  shield = false
  score = 0
  rate = 1 // 끝없는 폭풍에서 빨라지는 정도
  private patterns: { run: Pattern; wait: number }[] = []
  private pause = 1.1
  private segment = 0
  private random: () => number

  constructor(mode: Mode, stage: number, seed = Date.now()) {
    this.mode = mode
    this.stage = stage
    let s = seed | 0
    this.random = () => {
      s = (s + 0x6d2b79f5) | 0
      let t = Math.imul(s ^ (s >>> 15), 1 | s)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
    this.boss.hp = this.boss.max = STAGES[stage]!.hp
  }

  start(): void {
    this.state = 'play'
    this.enter()
  }

  // ---- 무늬가 쓰는 도구 ----
  rand(a = 0, b = 1): number { return a + (b - a) * this.random() }
  /** (x, z) 에서 오리를 보는 각도. 0 은 아래쪽, 양수는 오른쪽. */
  aim(x = this.boss.x, z = this.boss.z): number { return Math.atan2(this.duck.x - x, this.duck.z - z) }
  go(x: number, z = -4.6): void { this.boss.tx = x; this.boss.tz = z }
  shoot(x: number, z: number, a: number, speed: number, kind: Kind = 'pink', more: Partial<Bullet> = {}): Bullet {
    const v = speed * this.rate
    const b: Bullet = {
      x, z, vx: Math.sin(a) * v, vz: Math.cos(a) * v, r: kind === 'gold' ? 0.26 : kind === 'bomb' ? 0.42 : 0.15, kind,
      age: 0, turn: 0, gain: 0, top: 99, hold: 0, dash: 0, fuse: 0, shards: 0, grazed: false, dead: false, ...more,
    }
    if (this.bullets.length < 900) this.bullets.push(b)
    return b
  }
  fan(n: number, spread: number, speed: number, kind: Kind = 'pink', a = this.aim(), more: Partial<Bullet> = {}): void {
    for (let i = 0; i < n; i++) this.shoot(this.boss.x, this.boss.z + 0.6, a + (n > 1 ? (i / (n - 1) - 0.5) * spread : 0), speed, kind, more)
    this.fire()
  }
  ring(n: number, speed: number, kind: Kind = 'cyan', phase = 0, x = this.boss.x, z = this.boss.z, more: Partial<Bullet> = {}): void {
    for (let i = 0; i < n; i++) {
      const a = phase + (i / n) * Math.PI * 2
      this.shoot(x + Math.sin(a) * 0.5, z + Math.cos(a) * 0.5, a, speed, kind, more)
    }
    this.fire()
  }
  gold(speed: number, off = 0, more: Partial<Bullet> = {}, x = this.boss.x, z = this.boss.z + 0.7): void {
    this.shoot(x, z, this.aim(x, z) + off, speed, 'gold', more)
    this.events.push({ type: 'warn', x, z })
  }
  beam(x: number, z: number, a: number, wait = 0.8, width = 0.42, live = 0.28): void {
    this.beams.push({ x, z, a, wait: wait / this.rate, full: wait / this.rate, live, width, fired: false })
  }
  private fire(): void { this.events.push({ type: 'fire', x: this.boss.x, z: this.boss.z }) }

  // ---- 나아가기 ----
  private enter(): void {
    const s = STAGES[this.stage]!
    this.patterns = s.phases[Math.min(this.phase, s.phases.length - 1)]!.map((make) => ({ run: make(this), wait: 0 }))
  }
  /** 화면의 탄을 모두 지운다. */
  private sweep(): void {
    for (const b of this.bullets) this.events.push({ type: 'gone', x: b.x, z: b.z, kind: b.kind })
    this.bullets = []
    this.beams = []
  }

  step(input: Input): void {
    const h = STEP
    this.clock += h
    this.steer(input, h)
    const b = this.boss
    const near = 1 - Math.exp(-h * 3.2)
    b.x += (b.tx - b.x) * near
    b.z += (b.tz - b.z) * near
    b.hurt = Math.max(0, b.hurt - h * 4)
    this.fly(h)
    if (this.state !== 'play') return
    this.time += h
    this.swing = Math.max(0, this.swing - h)
    this.rest = Math.max(0, this.rest - h)
    this.safe = Math.max(0, this.safe - h)

    if (this.mode === 'endless') {
      this.rate = 0.85 + Math.min(0.75, this.time / 200)
      this.score = Math.floor(this.time * 10) + this.parries * 30 + this.perfects * 30 + this.grazes * 2
      const now = Math.floor(this.time / 11)
      if (now !== this.segment) {
        this.segment = now
        this.boss.max = this.boss.hp = 1
        // 처음에는 앞의 보스에서, 갈수록 뒤의 보스까지 고른다
        const limit = Math.min(STAGES.length, 2 + Math.floor(now / 2))
        this.stage = (this.stage + 1 + Math.floor(this.rand(0, limit - 1))) % limit
        this.phase = Math.min(2, Math.floor(this.rand(0, 1.4 + now * 0.25)))
        this.sweep()
        this.pause = 0.9
        this.events.push({ type: 'phase', x: b.x, z: b.z })
        this.enter()
      }
    }

    if (this.pause > 0) this.pause -= h
    else
      for (const p of this.patterns) {
        p.wait -= h * this.rate
        while (p.wait <= 0) {
          const next = p.run.next()
          if (next.done) { p.wait = Infinity; break }
          p.wait += next.value
        }
      }

    if (input.parry && this.rest <= 0) {
      this.swing = WINDOW
      this.rest = RECOVER
      this.events.push({ type: 'swing', x: this.duck.x, z: this.duck.z })
    } else if (this.swing > 0 && this.swing <= h) {
      this.combo = 0
      this.events.push({ type: 'whiff', x: this.duck.x, z: this.duck.z })
      this.swing = 0
    }
    this.collide()
  }

  private steer(input: Input, h: number): void {
    const d = this.duck
    if (this.state === 'dead') return
    let [vx, vz] = [0, 0]
    if (input.goal) {
      const [x, z] = [clamp(input.goal.x, -AREA.x, AREA.x) - d.x, clamp(input.goal.z, AREA.top, AREA.bottom) - d.z]
      const l = Math.hypot(x, z)
      const v = Math.min(20, l / h)
      if (l > 1e-5) [vx, vz] = [(x / l) * v, (z / l) * v]
    } else {
      const l = Math.max(1, Math.hypot(input.dir.x, input.dir.z))
      const v = input.slow ? 2.9 : 6.4
      vx = (input.dir.x / l) * v
      vz = (input.dir.z / l) * v
    }
    const [ox, oz] = [d.x, d.z]
    d.x = clamp(d.x + vx * h, -AREA.x, AREA.x)
    d.z = clamp(d.z + vz * h, AREA.top, AREA.bottom)
    // 보이는 기울기를 위한 빠르기는 부드럽게
    const k = 1 - Math.exp(-h * 14)
    d.vx += ((d.x - ox) / h - d.vx) * k
    d.vz += ((d.z - oz) / h - d.vz) * k
  }

  private fly(h: number): void {
    const { boss } = this
    const born: (() => void)[] = []
    for (const b of this.bullets) {
      b.age += h
      if (b.hold > 0) {
        // 멈칫하는 금빛: 나아가다 느려지고, 때가 되면 오리에게 달려든다
        b.hold -= h * this.rate
        b.vx *= Math.exp(-h * 5)
        b.vz *= Math.exp(-h * 5)
        if (b.hold <= 0) {
          const a = this.aim(b.x, b.z)
          b.vx = Math.sin(a) * b.dash * this.rate
          b.vz = Math.cos(a) * b.dash * this.rate
          this.events.push({ type: 'warn', x: b.x, z: b.z })
        }
      }
      if (b.turn) {
        const [c, s] = [Math.cos(b.turn * h), Math.sin(b.turn * h)]
        const vx = b.vx * c + b.vz * s
        b.vz = b.vz * c - b.vx * s
        b.vx = vx
      }
      if (b.gain) {
        const v = Math.hypot(b.vx, b.vz)
        if (v > 1e-4 && (b.gain < 0 || v < b.top)) {
          const k = Math.max(0.2, v + b.gain * h) / v
          b.vx *= k
          b.vz *= k
        }
      }
      b.x += b.vx * h
      b.z += b.vz * h
      if (b.kind === 'bomb') {
        b.fuse -= h * this.rate
        if (b.fuse <= 0 && this.state === 'play') {
          b.dead = true
          born.push(() => {
            this.ring(b.shards, 3.3, 'pink', this.rand(0, 1), b.x, b.z)
            this.events.push({ type: 'burst', x: b.x, z: b.z })
          })
        }
      }
      if (Math.abs(b.x) > 6.8 || b.z > 8.6 || b.z < -8.6 || b.age > 14) b.dead = true
    }
    this.bullets = this.bullets.filter((b) => !b.dead)
    for (const f of born) f()

    for (const b of this.beams) {
      if (b.wait > 0) {
        b.wait -= h
        if (b.wait <= 0) {
          b.fired = true
          this.events.push({ type: 'beam', x: b.x, z: b.z })
        }
      } else b.live -= h
    }
    this.beams = this.beams.filter((b) => b.live > 0)

    for (const s of this.shots) {
      s.age += h
      const [x, z] = [boss.x - s.x, boss.z - s.z]
      const l = Math.hypot(x, z)
      const v = 12 + s.age * 40
      const k = 1 - Math.exp(-h * (5 + s.age * 30))
      s.vx += ((x / l) * v - s.vx) * k
      s.vz += ((z / l) * v - s.vz) * k
      s.x += s.vx * h
      s.z += s.vz * h
      if (l < 0.9) {
        s.age = 99
        this.wound(s)
      }
    }
    this.shots = this.shots.filter((s) => s.age < 5)
  }

  private wound(s: Shot): void {
    if (this.state !== 'play') return
    const b = this.boss
    b.hurt = 1
    this.events.push({ type: 'hurt', x: b.x, z: b.z, power: s.power })
    if (this.mode === 'endless') return
    b.hp = Math.max(0, b.hp - s.power)
    if (b.hp === 0) {
      this.state = 'won'
      this.sweep()
      this.events.push({ type: 'win', x: b.x, z: b.z })
      return
    }
    const n = STAGES[this.stage]!.phases.length
    const phase = Math.min(n - 1, Math.floor((1 - b.hp / b.max) * n + 1e-6))
    if (phase !== this.phase) {
      this.phase = phase
      this.sweep()
      this.pause = 1.2
      this.go(0)
      this.events.push({ type: 'phase', x: b.x, z: b.z })
      this.enter()
    }
  }

  private collide(): void {
    const { duck } = this
    // 받아치기가 먼저다: 닿은 금빛은 죽음이 아니라 공격이 된다
    if (this.swing > 0) {
      let hit = false
      let perfect = false
      for (const b of this.bullets) {
        if (b.kind !== 'gold') continue
        const d = Math.hypot(b.x - duck.x, b.z - duck.z)
        if (d > REACH + b.r * 0.5) continue
        hit = true
        const close = d < 0.7
        perfect ||= close
        b.dead = true
        this.parries++
        if (close) this.perfects++
        this.combo++
        this.best = Math.max(this.best, this.combo)
        this.shots.push({ x: b.x, z: b.z, vx: (b.x - duck.x) * 14, vz: 6, power: close ? 2 : 1, age: 0 })
      }
      if (hit) {
        this.swing = 0
        this.rest = 0.04
        this.safe = Math.max(this.safe, 0.3)
        const wide = perfect ? 2.3 : 1.5
        for (const b of this.bullets) {
          if (b.dead || b.kind === 'gold' || Math.hypot(b.x - duck.x, b.z - duck.z) > wide) continue
          b.dead = true
          this.events.push({ type: 'gone', x: b.x, z: b.z, kind: b.kind })
        }
        this.events.push({ type: 'parry', x: duck.x, z: duck.z, perfect, combo: this.combo })
      }
      this.bullets = this.bullets.filter((b) => !b.dead)
    }
    if (this.safe > 0) return
    let struck = false
    for (const b of this.bullets) {
      const d = Math.hypot(b.x - duck.x, b.z - duck.z) - b.r - HIT
      if (d < 0) struck = true
      else if (d < 0.38 && !b.grazed) {
        b.grazed = true
        this.grazes++
        this.events.push({ type: 'graze', x: b.x, z: b.z })
        if (!this.shield && ++this.graze >= SHIELD) {
          this.graze = 0
          this.shield = true
          this.events.push({ type: 'shield', x: duck.x, z: duck.z })
        }
      }
    }
    for (const b of this.beams) {
      if (b.wait > 0) continue
      const side = Math.abs((duck.x - b.x) * Math.cos(b.a) - (duck.z - b.z) * Math.sin(b.a))
      if (side < b.width + HIT * 0.5) struck = true
    }
    if (!struck) return
    if (this.shield) {
      this.shield = false
      this.safe = 1.1
      for (const b of this.bullets) {
        if (Math.hypot(b.x - duck.x, b.z - duck.z) > 2.6) continue
        b.dead = true
        this.events.push({ type: 'gone', x: b.x, z: b.z, kind: b.kind })
      }
      this.bullets = this.bullets.filter((b) => !b.dead)
      this.events.push({ type: 'break', x: duck.x, z: duck.z })
      return
    }
    this.state = 'dead'
    this.events.push({ type: 'die', x: duck.x, z: duck.z })
  }
}
