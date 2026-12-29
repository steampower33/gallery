// 글을 토막으로 자르고, 토막이 이어지는 횟수를 세고, 확률에서 하나를 고른다.

/** 자주 붙어 나오는 두 토막을 합치는 차례. rank 가 작을수록 먼저 합친다. */
export interface Cutter { vocab: string[]; index: Map<string, number>; rank: Map<string, number> }
export function cutter(base: string, merges: readonly string[]): Cutter {
  const vocab = ['\n', ...base, ...merges.map((m) => m.replace('|', ''))]
  return { vocab, index: new Map(vocab.map((v, i) => [v, i])), rank: new Map(merges.map((m, i) => [m, i])) }
}
/** 낱말 하나를 글자로 흩은 뒤, 먼저 합칠 짝부터 합친다. 처음 limit 번째까지의 합치기만 쓴다. */
export function cutWord(c: Cutter, word: string, limit = Infinity): string[] {
  let parts = [...word]
  for (;;) {
    let best = limit
    let at = -1
    for (let i = 0; i + 1 < parts.length; i++) {
      const r = c.rank.get(`${parts[i]}|${parts[i + 1]}`)
      if (r !== undefined && r < best) [best, at] = [r, i]
    }
    if (at < 0) return parts
    const [a, b] = [parts[at]!, parts[at + 1]!]
    const next: string[] = []
    for (let i = 0; i < parts.length; i++) {
      if (parts[i] === a && parts[i + 1] === b) next.push(a + b), i++
      else next.push(parts[i]!)
    }
    parts = next
  }
}
/** 빈칸은 _ 로 바꿔 다음 낱말의 머리에 붙인다 */
export const cut = (c: Cutter, text: string, limit = Infinity): string[] => text.split(' ').flatMap((w, i) => cutWord(c, (i ? '_' : '') + w, limit))

/** 글 전체를 훑어, before 바로 뒤에 무엇이 몇 번 나왔는지 센다 */
export function count(text: ArrayLike<number>, before: readonly number[]): Map<number, number> {
  const row = new Map<number, number>()
  const n = before.length
  for (let i = n; i < text.length; i++) {
    let same = true
    for (let k = 1; k <= n && same; k++) same = text[i - k] === before[n - k]
    if (same) row.set(text[i]!, (row.get(text[i]!) ?? 0) + 1)
  }
  return row
}
/** 앞의 n 개를 본 횟수로 확률을 낸다. 본 적이 적으면 하나 덜 보는 쪽에 기댄다. */
export function guess(text: ArrayLike<number>, before: readonly number[], n: number, vocab: number): Float64Array {
  let p = new Float64Array(vocab).fill(1 / vocab)
  for (let k = 0; k <= Math.min(n, before.length); k++) {
    const row = count(text, before.slice(before.length - k))
    if (!row.size) break
    let all = 0
    for (const v of row.values()) all += v
    const lean = row.size / (row.size + all)
    p = p.map((v) => v * lean)
    for (const [t, v] of row) p[t]! += (v / all) * (1 - lean)
  }
  return p
}

/** 고르는 법. 온도로 뾰족하게 하고, 위에서 k 개만, 또는 더해서 p 가 될 때까지만 남긴다. */
export interface Taste { heat: number; k: number; p: number }
export function shortlist(chance: ArrayLike<number>, taste: Taste): { id: number; p: number }[] {
  const list = Array.from(chance, (p, id) => ({ id, p })).sort((a, b) => b.p - a.p)
  if (taste.heat <= 0) return [{ id: list[0]!.id, p: 1 }]
  // 확률에 1/온도 제곱을 하는 것은 점수를 온도로 나누는 것과 같다
  const hot = list.map((e) => ({ id: e.id, p: (e.p / list[0]!.p) ** (1 / taste.heat) }))
  const all = hot.reduce((a, e) => a + e.p, 0)
  const keep: { id: number; p: number }[] = []
  let sum = 0
  for (const e of hot) {
    if (keep.length >= taste.k || sum >= taste.p) break
    keep.push({ id: e.id, p: e.p / all })
    sum += e.p / all
  }
  return keep.map((e) => ({ id: e.id, p: e.p / sum }))
}
export function draw(list: readonly { id: number; p: number }[], dice: () => number): number {
  let r = dice()
  for (const e of list) if ((r -= e.p) <= 0) return e.id
  return list[list.length - 1]!.id
}
