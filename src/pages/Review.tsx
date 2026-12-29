import { useState } from 'react'
import { questionsOf, type Question } from '../book/quiz'
import { dueKeys, today, useReviewBook } from '../book/review'
import { QuestionCard } from '../components/Quiz'
import { findChapter, written } from '../works'

interface Item {
  id: string
  index: number
  question: Question
}
const itemOf = (key: string): Item[] => {
  const [id = '', n = ''] = key.split('/')
  const question = questionsOf(id)[Number(n)]
  return question && findChapter(id) ? [{ id, index: Number(n), question }] : []
}
const shuffle = <T,>(list: T[]) => list.map((v) => [Math.random(), v] as const).sort((a, b) => a[0] - b[0]).map(([, v]) => v)

const ROUND = 10

/** 틀린 문제를 다시 푸는 곳. 한 번에 한 문제씩 낸다. */
export default function Review({ read }: { read: ReadonlySet<string> }) {
  const book = useReviewBook()
  // 푸는 동안 장부가 바뀌어도 이번 묶음은 그대로 둔다.
  const [round, setRound] = useState<Item[] | null>(null)
  const [at, setAt] = useState(0)
  const [right, setRight] = useState(0)
  const [solved, setSolved] = useState(false)

  const due = dueKeys(book).flatMap(itemOf)
  const waiting = Object.entries(book).filter(([k]) => itemOf(k).length)
  const nextDay = Math.min(...waiting.map(([, e]) => e.due)) - today()
  const start = (items: Item[]) => {
    setRound(shuffle(items).slice(0, ROUND))
    setAt(0)
    setRight(0)
    setSolved(false)
  }
  const pool = written.filter((c) => read.size === 0 || read.has(c.id)).flatMap((c) => questionsOf(c.id).map((question, index) => ({ id: c.id, index, question })))

  const item = round?.[at]
  if (round && item)
    return (
      <div className="page">
        <h1>복습</h1>
        <QuestionCard
          key={at}
          {...item}
          label={`${at + 1} / ${round.length} · ${findChapter(item.id)?.title}`}
          onAnswer={(ok) => {
            setSolved(true)
            if (ok) setRight((n) => n + 1)
          }}
        />
        {solved && (
          <button
            type="button"
            className="quiz-start"
            onClick={() => {
              setAt(at + 1)
              setSolved(false)
            }}
          >
            {at + 1 < round.length ? '다음 문제' : '결과 보기'}
          </button>
        )}
      </div>
    )

  return (
    <div className="page">
      <h1>복습</h1>
      {round && (
        <p className="page-score">
          {round.length}문제 가운데 <b>{right}문제</b>를 맞혔습니다.
        </p>
      )}
      <p className="page-lead">
        {due.length
          ? `오늘 다시 풀 문제가 ${due.length}개 있습니다.`
          : waiting.length
            ? `오늘 몫은 없습니다. 다음 문제는 ${nextDay}일 뒤에 나옵니다.`
            : '아직 틀린 문제가 없습니다. 장 끝의 복습 문제를 틀리면 다음 날부터 여기에 다시 나옵니다.'}
      </p>
      {due.length > 0 && (
        <button type="button" className="quiz-start" onClick={() => start(due)}>
          오늘 복습 시작
        </button>
      )}
      {pool.length > 0 && (
        <button type="button" className="quiz-start plain" onClick={() => start(pool)}>
          {read.size ? '읽은 장에서' : '책 전체에서'} 아무거나 {Math.min(ROUND, pool.length)}문제
        </button>
      )}
      <p className="page-lead small">맞힐수록 1일, 3일, 7일, 21일로 간격이 벌어지고, 그 뒤로는 나오지 않습니다. 기록은 이 브라우저에만 남습니다.</p>
    </div>
  )
}
