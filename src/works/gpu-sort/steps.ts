// 그림으로 보여 줄 셈들. 진짜 GPU 정렬은 ../_shared/sorter.wgsl 에 있다.

export interface Link { from: number; to: number; plus: boolean }
/** 한 단계가 끝난 뒤의 값들과, 바로 윗줄의 어느 칸이 어느 칸으로 갔는가. */
export interface Row { values: number[]; links: Link[]; note: string }
export interface Scan { rows: Row[]; adds: number; steps: number }

/** 앞에서부터 하나씩. 앞의 답이 나와야 다음을 더할 수 있다. */
export function oneByOne(input: readonly number[]): Scan {
  const rows: Row[] = [{ values: [...input], links: [], note: '' }]
  for (let i = 1; i < input.length; i++) {
    const v = [...rows[i - 1]!.values]
    v[i]! += v[i - 1]!
    rows.push({ values: v, links: [{ from: i - 1, to: i, plus: true }], note: '' })
  }
  return { rows, adds: input.length - 1, steps: input.length - 1 }
}

/** 힐리스와 스틸: 거리를 1, 2, 4, … 로 늘리며 모두가 한꺼번에 앞의 것을 더한다. */
export function doubling(input: readonly number[]): Scan {
  const rows: Row[] = [{ values: [...input], links: [], note: '' }]
  let adds = 0
  for (let d = 1; d < input.length; d *= 2) {
    const old = rows.at(-1)!.values
    const links: Link[] = []
    for (let i = d; i < old.length; i++) links.push({ from: i - d, to: i, plus: true })
    adds += links.length
    rows.push({ values: old.map((v, i) => (i >= d ? v + old[i - d]! : v)), links, note: `${d}칸 앞을 더한다` })
  }
  return { rows, adds, steps: rows.length - 1 }
}

/** 블렐로크: 짝지어 더해 올라갔다가, 나누어 주며 내려온다. 결과는 나를 뺀 앞까지의 합이다. */
export function upAndDown(input: readonly number[]): Scan {
  const n = input.length
  const rows: Row[] = [{ values: [...input], links: [], note: '' }]
  let adds = 0
  for (let d = 1; d < n; d *= 2) {
    const v = [...rows.at(-1)!.values]
    const links: Link[] = []
    for (let i = 2 * d - 1; i < n; i += 2 * d) {
      v[i]! += v[i - d]!
      links.push({ from: i - d, to: i, plus: true })
      adds++
    }
    rows.push({ values: v, links, note: '올라가기' })
  }
  for (let d = n / 2; d >= 1; d /= 2) {
    const v = [...rows.at(-1)!.values]
    if (d === n / 2) v[n - 1] = 0
    const links: Link[] = []
    for (let i = 2 * d - 1; i < n; i += 2 * d) {
      const left = v[i - d]!
      v[i - d] = v[i]!
      v[i]! += left
      links.push({ from: i, to: i - d, plus: false }, { from: i - d, to: i, plus: true })
      adds++
    }
    rows.push({ values: v, links, note: '내려오기' })
  }
  return { rows, adds, steps: rows.length - 1 }
}

/** 한 자리만 보고 나누어 담는다. stable 이 아니면 같은 숫자끼리의 순서가 뒤집힌다. 돌려주는 것은 "몇째에 누가 왔는가". */
export function byDigit(keys: readonly number[], digit: (k: number) => number, base: number, stable = true): { counts: number[]; starts: number[]; from: number[] } {
  const counts = new Array<number>(base).fill(0)
  for (const k of keys) counts[digit(k)]!++
  const starts = counts.map((_, i) => counts.slice(0, i).reduce((a, b) => a + b, 0))
  const next = [...starts]
  const from = new Array<number>(keys.length)
  const order = keys.map((_, i) => (stable ? i : keys.length - 1 - i))
  for (const i of order) from[next[digit(keys[i]!)]!++] = i
  return { counts, starts, from }
}
