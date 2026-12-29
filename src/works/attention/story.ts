// 작은 신경망에게 가르칠 이야기. 누가 무엇을 샀는지 세 줄을 읽고 물음에 답한다.

export const PEOPLE = ['민수', '지수', '영희', '철수', '유나', '도윤']
export const THINGS = ['사과', '우산', '책', '모자', '연필', '시계', '공', '빵']
const WHEN = ['어제', '아침에', '몰래', '또']
const josa = (w: string, a: string, b: string) => ((w.charCodeAt(w.length - 1) - 0xac00) % 28 ? a : b)
export const WORDS: readonly string[] = [
  ...PEOPLE.map((p) => p + josa(p, '은', '는')),
  ...THINGS.map((t) => t + josa(t, '을', '를')),
  '샀다.',
  ...WHEN,
  ...PEOPLE.map((p) => p + josa(p, '이', '가') + ' 산 것은?'),
  ...THINGS,
]
const [P, T, W] = [PEOPLE.length, THINGS.length, WHEN.length]
const at = { who: 0, what: P, did: P + T, when: P + T + 1, ask: P + T + 1 + W, answer: 2 * P + T + 1 + W }
export const LONGEST = 18

/** goal 은 자리마다 맞는 다음 낱말. 물음 자리에만 있고 나머지는 -1 이다. */
export interface Story { tokens: number[]; goal: number[] }
/** 세 사람이 저마다 하나씩 산다. asks 명을 차례로 묻는다. */
export function tell(dice: () => number, asks = 3): Story {
  const pick = (n: number, many: number) => {
    const all = Array.from({ length: n }, (_, i) => i)
    return Array.from({ length: many }, () => all.splice(Math.floor(dice() * all.length), 1)[0]!)
  }
  const [who, what] = [pick(P, 3), pick(T, 3)]
  const tokens: number[] = []
  who.forEach((p, i) => {
    const when = dice() < 0.5 ? at.when + Math.floor(dice() * W) : -1
    tokens.push(at.who + p)
    if (when >= 0) tokens.push(when)
    tokens.push(at.what + what[i]!, at.did)
  })
  const goal = tokens.map(() => -1)
  pick(3, asks).forEach((k, i) => {
    tokens.push(at.ask + who[k]!)
    goal.push(at.answer + what[k]!)
    if (i < asks - 1) {
      tokens.push(at.answer + what[k]!)
      goal.push(-1)
    }
  })
  return { tokens, goal }
}
