// 틀린 문제를 며칠 뒤 다시 내는 장부. localStorage 에 남는다.
//   틀리면         내일 다시
//   다시 맞히면    3일, 7일, 21일 뒤로 점점 멀어지다가 장부에서 빠진다
// 처음부터 맞힌 문제는 장부에 오르지 않는다.

import { useSyncExternalStore } from 'react'

const KEY = 'gallery.review'
const DAYS = [1, 3, 7, 21]

/** 문제 하나. 열쇠는 "<장 id>/<몇 번째 문제>". */
interface Entry {
  /** 지금까지 연달아 맞힌 횟수. */
  hits: number
  /** 다시 낼 날 (dayOf 의 값). */
  due: number
}
type Book = Readonly<Record<string, Entry>>

/** 그 지역 시간의 날짜를 하루에 1씩 느는 수로. 자정이 지나면 다음 날이다. */
const dayOf = (d: Date) => Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000)
export const today = () => dayOf(new Date())

function read(): Book {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
      return Object.fromEntries(
        Object.entries(saved as Record<string, Partial<Entry> | null>).flatMap(([k, e]) =>
          Number.isFinite(e?.hits) && Number.isFinite(e?.due) ? [[k, { hits: e!.hits!, due: e!.due! }]] : [],
        ),
      )
    }
  } catch {
    // 못 읽으면 빈 장부.
  }
  return {}
}

let book = read()
const listeners = new Set<() => void>()
// 다른 탭에서 푼 것도 반영한다.
window.addEventListener('storage', (e) => {
  if (e.key !== KEY) return
  book = read()
  for (const f of listeners) f()
})

export const useReviewBook = (): Book =>
  useSyncExternalStore(
    (f) => {
      listeners.add(f)
      return () => listeners.delete(f)
    },
    () => book,
  )

/** 문제를 푼 결과를 적는다. */
export function answered(key: string, right: boolean) {
  const old = book[key]
  const next = { ...book }
  if (!right) next[key] = { hits: 0, due: today() + DAYS[0]! }
  else if (old && old.due <= today()) {
    const hits = old.hits + 1
    if (hits < DAYS.length) next[key] = { hits, due: today() + DAYS[hits]! }
    else delete next[key]
  } else return
  book = next
  try {
    localStorage.setItem(KEY, JSON.stringify(book))
  } catch {
    // 저장 실패는 무시.
  }
  for (const f of listeners) f()
}

/** 오늘 다시 풀 문제들. */
export const dueKeys = (b: Book) => Object.keys(b).filter((k) => b[k]!.due <= today())
