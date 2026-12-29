import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import type { Question } from '../book/quiz'
import { answered } from '../book/review'
import { linkOf } from './Search'

/** 문제 하나. 고르면 바로 맞고 틀림과 까닭을 보여 준다. */
export function QuestionCard({
  id,
  index,
  question,
  label,
  onAnswer,
}: {
  id: string
  index: number
  question: Question
  /** 문제 위에 붙는 작은 글. */
  label: string
  onAnswer?: (right: boolean) => void
}) {
  // 보기의 순서를 섞는다. 0 번이 정답이다.
  const [order] = useState(() => {
    const o = question.a.map((_, i) => i)
    for (let i = o.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[o[i], o[j]] = [o[j]!, o[i]!]
    }
    return o
  })
  const [picked, setPicked] = useState<number | null>(null)
  const pick = (i: number) => {
    if (picked !== null) return
    setPicked(i)
    answered(`${id}/${index}`, i === 0)
    onAnswer?.(i === 0)
  }
  return (
    <div className="question">
      <span className="question-label">{label}</span>
      <p className="question-text">{question.q}</p>
      <div className="choices">
        {order.map((i) => (
          <button
            key={i}
            type="button"
            className={picked === null ? '' : i === 0 ? 'right' : i === picked ? 'wrong' : 'other'}
            aria-disabled={picked !== null}
            onClick={() => pick(i)}
          >
            {question.a[i]}
          </button>
        ))}
      </div>
      <div aria-live="polite">
        {picked !== null && (
          <p className={picked === 0 ? 'verdict right' : 'verdict wrong'}>
            <b>{picked === 0 ? '맞았습니다.' : '아쉽습니다. 내일 다시 물어볼게요.'}</b> {question.why}{' '}
            <Link to={linkOf(id, question.step)}>설명으로 가기</Link>
          </p>
        )}
      </div>
    </div>
  )
}

/** 장 끝의 복습 문제. 문제가 없는 장이면 아무것도 그리지 않는다. */
export default function Quiz({ id }: { id: string }) {
  const [list, setList] = useState<readonly Question[]>([])
  const [open, setOpen] = useState(false)
  useEffect(() => {
    let alive = true
    import('../book/quiz').then(
      (m) => alive && setList(m.questionsOf(id)),
      () => {}, // 못 불러오면 문제 없이 둔다.
    )
    return () => {
      alive = false
    }
  }, [id])
  if (!list.length) return null
  return (
    <section className="quiz">
      <h2>복습 문제</h2>
      {open ? (
        list.map((q, i) => <QuestionCard key={i} id={id} index={i} question={q} label={`${i + 1} / ${list.length}`} />)
      ) : (
        <button type="button" className="quiz-start" onClick={() => setOpen(true)}>
          {list.length}문제 풀어 보기
        </button>
      )}
    </section>
  )
}
