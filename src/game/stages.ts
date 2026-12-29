// 보스와 탄막. 무늬 하나는 "쏘고, 몇 초 쉬고"를 되풀이하는 제너레이터이고, 한 단계에서 여럿이 같이 돈다.
// 금빛 탄은 받아쳐야만 보스를 다치게 하므로 모든 단계에 규칙적으로 섞여 있다.

import type { Game } from './sim.ts'

export type Pattern = Generator<number, void, void>
type Make = (g: Game) => Pattern
export interface Stage { name: string; title: string; tip: string; hp: number; tempo: number; phases: Make[][] }

const TAU = Math.PI * 2
/** 금빛을 every 초마다. off 는 옆으로 빗겨 쏘는 정도. */
const golds = (every: number, speed: number, first = 1): Make => function* (g) {
  yield first
  for (;;) {
    g.gold(speed)
    yield every
  }
}
/** 박자에 맞춰 잇달아 오는 금빛. */
const beat = (gaps: number[], every: number, speed: number, first = 1.2): Make => function* (g) {
  yield first
  for (;;) {
    g.gold(speed)
    for (const gap of gaps) {
      yield gap
      g.gold(speed)
    }
    yield every
  }
}
const wander = (range: number, every: number): Make => function* (g) {
  for (let side = 1; ; side = -side) {
    g.go(side * range * g.rand(0.5, 1), g.rand(-5.1, -4.2))
    yield every
  }
}
/** 위에서 내려오는 벽. 틈 하나로 빠져나간다. */
const walls = (every: number, speed: number, gap: number, drift: number): Make => function* (g) {
  let at = 0
  for (;;) {
    at = Math.max(-3.4, Math.min(3.4, at + g.rand(-drift, drift)))
    for (let x = -4.8; x <= 4.81; x += 0.48) if (Math.abs(x - at) > gap) g.shoot(x, -7.4, 0, speed, 'cyan')
    yield every
  }
}
const spiral = (arms: number, spin: number, every: number, speed: number, kind: 'pink' | 'cyan' = 'cyan', flip = 0): Make => function* (g) {
  let a = g.rand(0, TAU)
  let dir = 1
  let t = 0
  for (;;) {
    for (let i = 0; i < arms; i++) g.shoot(g.boss.x, g.boss.z, a + (i / arms) * TAU, speed, kind)
    a += spin * dir
    t += every
    if (flip && t > flip) [dir, t] = [-dir, 0]
    yield every
  }
}

export const STAGES: Stage[] = [
  {
    name: '집게 대장', title: '성난 꽃게', tip: '금빛 탄이 닿기 직전에 받아치세요', hp: 12, tempo: 132,
    phases: [
      [golds(2.1, 5.6, 0.8), wander(2, 2.2), function* (g) {
        yield 0.3
        for (;;) {
          for (let i = 0; i < 3; i++) {
            g.fan(5, 1.1, 4.4)
            yield 0.42
          }
          yield 0.9
        }
      }],
      [beat([0.42], 2.1, 6.2), wander(3, 1.7), function* (g) {
        for (;;) {
          g.ring(18, 3.3, 'cyan', g.rand(0, 1))
          yield 0.95
          for (let i = 0; i < 6; i++) {
            g.fan(1, 0, 7)
            yield 0.1
          }
          yield 0.35
        }
      }],
      [beat([0.36, 0.36], 1.9, 6.6), wander(1.5, 2.4), spiral(3, 0.23, 0.12, 3.5, 'cyan', 2.6), function* (g) {
        yield 1
        for (;;) {
          g.fan(7, 1.5, 5.2)
          yield 1.25
        }
      }],
    ],
  },
  {
    name: '가시 풍선', title: '화난 복어', tip: '커다란 탄은 터지기 전에 멀어지세요', hp: 18, tempo: 140,
    phases: [
      [golds(1.9, 6.2, 1), wander(2.4, 2), function* (g) {
        for (;;) {
          g.shoot(g.boss.x, g.boss.z + 0.6, g.aim() + g.rand(-0.5, 0.5), 4, 'bomb', { fuse: 1.25, shards: 14 })
          yield 0.85
        }
      }],
      [beat([0.5, 0.25], 2, 6.6), function* (g) {
        g.go(0, -4.2)
        for (let k = 0; ; k++) {
          g.ring(22, 3.4, 'cyan', k * 0.4, g.boss.x, g.boss.z, { turn: 0.42 })
          g.ring(22, 3.4, 'pink', k * 0.4, g.boss.x, g.boss.z, { turn: -0.42 })
          yield 1.3
        }
      }],
      [beat([0.3, 0.3, 0.3], 2.1, 7), wander(3, 1.5), function* (g) {
        for (;;) {
          for (const s of [-1, 1]) g.shoot(g.boss.x, g.boss.z + 0.5, s * 0.55 + g.rand(-0.2, 0.2), 4.4, 'bomb', { fuse: 1.3, shards: 16 })
          yield 1.5
          g.ring(26, 4.2, 'cyan', g.rand(0, 1))
          yield 0.7
        }
      }],
    ],
  },
  {
    name: '벼락 치마', title: '번개 해파리', tip: '바다에 선이 그어지면 곧 벼락이 떨어집니다', hp: 17, tempo: 148,
    phases: [
      [golds(1.7, 6.6, 1.1), wander(2, 2.6), function* (g) {
        yield 0.4
        for (;;) {
          g.beam(g.duck.x, 0, 0, 0.75)
          yield 0.45
          g.beam(g.duck.x, 0, 0, 0.75)
          yield 0.45
          g.beam(g.duck.x, g.duck.z, Math.PI / 2, 0.8)
          yield 1
        }
      }, function* (g) {
        for (;;) {
          g.shoot(g.rand(-4.6, 4.6), -7.4, g.rand(-0.12, 0.12), g.rand(3, 4.6), 'cyan')
          yield 0.11
        }
      }],
      [beat([0.33], 1.5, 7), walls(1.35, 3.3, 0.95, 2.1), function* (g) {
        yield 1.5
        for (;;) {
          g.fan(3, 0.5, 5.6)
          yield 0.9
        }
      }],
      [beat([0.3, 0.45], 1.7, 7.2), spiral(4, 0.17, 0.13, 3.4, 'cyan', 2), function* (g) {
        yield 1
        for (;;) {
          const a = g.rand(-0.5, 0.5)
          for (const s of [-1, 0, 1]) g.beam(g.duck.x + s * 2.4, g.duck.z, a, 0.85, 0.36)
          yield 1.6
          g.beam(g.duck.x, g.duck.z, 0.8, 0.8, 0.36)
          g.beam(g.duck.x, g.duck.z, -0.8, 0.8, 0.36)
          yield 1.6
        }
      }],
    ],
  },
  {
    name: '먹물 폭군', title: '거대 문어', tip: '멈칫하는 금빛은 박자를 속입니다', hp: 20, tempo: 156,
    phases: [
      [function* (g) {
        yield 1
        for (;;) {
          // 양옆에 떠 있다가 차례로 달려든다
          for (const s of [-1, 1]) g.shoot(g.boss.x, g.boss.z + 0.5, s * 1.1, 11, 'gold', { hold: s < 0 ? 0.9 : 1.35, dash: 9 })
          yield 2.6
        }
      }, spiral(8, 0.09, 0.2, 3.5, 'cyan', 1.7), wander(1.2, 3)],
      [beat([0.28, 0.5], 1.7, 7.4), wander(2.6, 1.8), function* (g) {
        // 양옆 벽에서 엇갈려 나오는 다리
        for (let k = 0; ; k++) {
          const s = k % 2 ? 1 : -1
          const off = g.rand(0, 1.1)
          for (let z = -2.6; z < 7; z += 1.15) g.shoot(s * 5.6, z + off, -s * Math.PI / 2, 3.5, 'pink')
          yield 1.05
        }
      }, function* (g) {
        yield 0.5
        for (;;) {
          g.fan(9, 1.9, 4.6, 'cyan')
          yield 1.15
        }
      }],
      [function* (g) {
        yield 1.2
        for (;;) {
          for (let i = 0; i < 4; i++) g.shoot(g.boss.x, g.boss.z + 0.5, -1.35 + i * 0.9, 9, 'gold', { hold: 0.75 + i * 0.32, dash: 9.5 })
          yield 3.1
        }
      }, spiral(5, 0.29, 0.13, 3.7, 'pink'), function* (g) {
        yield 2
        for (;;) {
          g.beam(g.duck.x, 0, 0, 0.75, 0.5)
          yield 1.9
        }
      }],
    ],
  },
  {
    name: '심해의 왕', title: '굶주린 아귀', tip: '여기까지 온 오리는 당신뿐입니다', hp: 32, tempo: 168,
    phases: [
      [beat([0.24, 0.24], 1.6, 8), wander(3, 1.4), function* (g) {
        for (;;) {
          for (let i = 0; i < 5; i++) {
            g.fan(4 + (i % 2), 1.3, 5.2 + i * 0.35)
            yield 0.24
          }
          g.ring(28, 3.6, 'cyan', g.rand(0, 1))
          yield 0.75
        }
      }],
      [beat([0.45, 0.22], 1.5, 8.2), walls(1.15, 3.8, 0.88, 2.3), function* (g) {
        yield 1.3
        for (;;) {
          g.beam(g.duck.x, g.duck.z, Math.PI / 2, 0.75, 0.4)
          yield 1.4
          g.fan(3, 0.36, 6.4)
          yield 0.9
        }
      }],
      [function* (g) {
        yield 1
        for (;;) {
          for (let i = 0; i < 3; i++) g.shoot(g.boss.x, g.boss.z + 0.5, (i - 1) * 1.15, 10, 'gold', { hold: 0.7 + i * 0.26, dash: 10 })
          yield 2.1
          g.gold(8.4)
          yield 0.3
          g.gold(8.4)
          yield 1.2
        }
      }, spiral(6, 0.13, 0.17, 3.5, 'cyan', 1.5), function* (g) {
        yield 0.7
        for (;;) {
          g.shoot(g.boss.x, g.boss.z + 0.6, g.aim() + g.rand(-0.7, 0.7), 4.6, 'bomb', { fuse: 1.2, shards: 14 })
          yield 1.7
        }
      }],
      [beat([0.22, 0.22, 0.44, 0.22], 1.7, 8.6), wander(1.4, 2), spiral(3, 0.37, 0.09, 4, 'pink', 3), function* (g) {
        yield 1
        for (;;) {
          g.beam(g.duck.x, g.duck.z, g.rand(-0.9, 0.9), 0.7, 0.4)
          yield 0.85
        }
      }, function* (g) {
        for (;;) {
          g.ring(20, 3, 'cyan', g.rand(0, 1))
          yield 1.6
        }
      }],
    ],
  },
]
