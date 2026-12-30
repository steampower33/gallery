// 그림에 쓰는 셈: 구조체가 버퍼에 놓이는 자리, 조가 함께 더하는 과정.

export type Kind = 'f32' | 'vec2f' | 'vec3f' | 'vec4f'
/** 크기와, 시작할 수 있는 자리의 간격 (바이트). vec3f 만 둘이 다르다. */
const RULE: Record<Kind, readonly [size: number, align: number]> = { f32: [4, 4], vec2f: [8, 8], vec3f: [12, 16], vec4f: [16, 16] }
const up = (v: number, to: number) => Math.ceil(v / to) * to

export interface Member {
  name: string
  kind: Kind
}
/** 멤버마다 시작하는 바이트와, 구조체 하나가 차지하는 바이트. */
export function layout(members: readonly Member[]): { offsets: number[]; size: number; used: number } {
  let end = 0
  let widest = 0
  let used = 0
  const offsets = members.map(({ kind }) => {
    const [size, align] = RULE[kind]
    const start = up(end, align)
    end = start + size
    used += size
    widest = Math.max(widest, align)
    return start
  })
  return { offsets, size: up(end, widest), used }
}

export interface Job {
  who: number
  round: number
  from: number
  to: number
  /** 그때 칠판에서 읽은 이웃의 값과, 고쳐 적은 값 */
  read: number
  wrote: number
}
/** 여덟 명이 둘씩 짝지어 더한다. wait 이 false 면 남을 기다리지 않는다. pace 는 사람과 차례마다 걸리는 시간. */
export function teamSum(values: readonly number[], pace: (who: number, round: number) => number, wait: boolean): { jobs: Job[]; answer: number; walls: number[] } {
  const n = values.length
  const board = [...values]
  const free = values.map(() => 0) // 저마다 다음 일을 시작할 수 있는 때
  const jobs: Job[] = []
  const walls: number[] = []
  for (let gap = 1, round = 0; gap < n; gap *= 2, round++) {
    for (let who = 0; who < n; who += gap * 2) jobs.push({ who, round, from: 0, to: 0, read: 0, wrote: 0 })
    if (!wait) continue
    // 기다리면 차례마다 모두 같은 때에 시작한다
    const start = Math.max(...free)
    if (round > 0) walls.push(start)
    free.fill(start)
    for (const job of jobs.filter((j) => j.round === round)) {
      job.from = start
      job.to = free[job.who] = start + pace(job.who, round)
      job.read = board[job.who + gap]!
      job.wrote = board[job.who]! + job.read
    }
    for (const job of jobs.filter((j) => j.round === round)) board[job.who] = job.wrote
  }
  if (!wait) {
    // 저마다 제 속도로 간다. 적는 순간을 차례대로 겪으며, 시작할 때 보이는 값을 읽는다
    for (const job of jobs) {
      job.from = free[job.who]!
      job.to = free[job.who] = job.from + pace(job.who, job.round)
    }
    const events = jobs.flatMap((j) => [{ t: j.from, j, read: true }, { t: j.to, j, read: false }]).sort((a, b) => a.t - b.t || Number(a.read) - Number(b.read))
    for (const { j, read } of events) {
      if (read) {
        j.read = board[j.who + 2 ** j.round]!
        j.wrote = board[j.who]! + j.read
      } else board[j.who] = j.wrote
    }
  }
  return { jobs, answer: board[0]!, walls }
}
