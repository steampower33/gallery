// 이 갤러리의 글을 토막 낸 것과, 그 글을 읽힌 트랜스포머. 처음 쓸 때 한 번만 차린다.

import { unpackKnobs } from '../_shared/pack'
import { transformer, type Model } from '../attention/transformer'
import corpus from './corpus.json'
import { NET } from './trained'
import { cutter, cutWord, type Cutter } from './words'

const dicer = (seed: number) => {
  let s = seed
  return () => (s = (s * 48271) % 2147483647) / 2147483647
}
export const fresh = (): Model => unpackKnobs(transformer({ vocab: 1 + corpus.base.length + corpus.merges.length, length: 48, d: 64, heads: 4, layers: 2, hidden: 128, order: true }, dicer(1)), NET)
/** 모델은 처음 쓸 때 한 번 차린다 */
export interface Brain { c: Cutter; text: Uint16Array; lines: string[]; all: Set<string>; net: Model }
let mind: Brain | null = null
export function brain(): Brain {
  if (mind) return mind
  const c = cutter(corpus.base, corpus.merges)
  const lines = corpus.text.split('\n')
  const seen = new Map<string, number[]>()
  const text: number[] = []
  for (const l of lines) {
    l.split(' ').forEach((w, i) => {
      const key = (i ? '_' : '') + w
      let ids = seen.get(key)
      if (!ids) seen.set(key, (ids = cutWord(c, key).map((t) => c.index.get(t)!)))
      text.push(...ids)
    })
    text.push(0)
  }
  const net = fresh()
  return (mind = { c, text: Uint16Array.from(text), lines, all: new Set(lines), net })
}
