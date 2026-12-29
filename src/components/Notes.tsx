import { useEffect, useMemo, useRef, type MouseEvent, type ReactNode } from 'react'
import { highlightNotes } from '../highlight'
import Reader from './Reader'
import type { AudioManifest } from '../works'

/** 지금 읽고 있는 단계. */
export interface StepInfo {
  id: string
  index: number
  count: number
  title: string
}

/** data-set="split=0, heat=1" → { split: 0, heat: 1 } */
function parseSet(text: string | undefined): Record<string, number> {
  const out: Record<string, number> = {}
  for (const part of (text ?? '').split(',')) {
    const [key, value] = part.split('=')
    if (key && value !== undefined) out[key.trim()] = Number(value)
  }
  return out
}

// 글 영역의 위에서 이 비율만큼 내려온 선을 지난 마지막 단계가 "지금 읽는 단계"다.
const READ_LINE = 0.35

/**
 * 설명 글 본문. 글은 예제 폴더의 HTML 조각이고, 그 안의 두 가지 표시를 scene 과 잇는다.
 *   <section data-step="id" data-title="제목">  이 구역을 읽는 동안 scene 이 그 단계 상태가 된다
 *   <button data-set="key=값, key=값">          누르면 파라미터를 바꾼다
 */
export default function Notes({
  html,
  hidden,
  values,
  onSet,
  onStep,
  onEnd,
  at,
  title,
  loadAudio,
  children,
}: {
  html: string
  /** 글을 접어 둔 상태. 스크롤 위치를 잃지 않도록 언마운트하지 않고 숨긴다. */
  hidden: boolean
  values: Readonly<Record<string, number>>
  onSet: (patch: Record<string, number>) => void
  /** 읽는 단계가 바뀔 때. 단계가 없는 글이면 null 로 한 번 불린다. 참조가 바뀌지 않는 함수여야 한다. */
  onStep: (step: StepInfo | null) => void
  /** 글을 끝까지 내렸을 때 (읽음 표시). */
  onEnd?: () => void
  /** 이 자리로 스크롤한다: 단계 id, 또는 "h:제목". 같은 자리로 다시 가라고 할 때도 새 객체로 넘긴다. */
  at?: { to: string } | null
  /** 장 제목과, 미리 만든 오디오가 있으면 그것을 불러오는 함수 (읽어주기용). */
  title: string
  loadAudio?: () => Promise<AudioManifest>
  /** 글 끝에 붙는 것 (이전/다음 장). */
  children?: ReactNode
}) {
  const bodyRef = useRef<HTMLDivElement>(null)
  // 코드 블록에 색을 입힌 HTML.
  const rendered = useMemo(() => highlightNotes(html), [html])
  const savedScroll = useRef(0)
  const onEndRef = useRef(onEnd)
  onEndRef.current = onEnd

  // 스크롤 위치 → 읽는 단계.
  useEffect(() => {
    const body = bodyRef.current
    if (!body || hidden) return
    body.scrollTop = savedScroll.current
    const sections = [...body.querySelectorAll<HTMLElement>('[data-step]')]
    let current: HTMLElement | null | undefined
    let raf = 0

    const update = () => {
      raf = 0
      savedScroll.current = body.scrollTop
      // 글(article)의 끝까지. 그 아래의 복습 문제는 풀지 않아도 읽은 것이다.
      const end = body.querySelector('article')?.getBoundingClientRect().bottom ?? Infinity
      if (end <= body.getBoundingClientRect().top + body.clientHeight + 48) onEndRef.current?.()
      const line = body.getBoundingClientRect().top + body.clientHeight * READ_LINE
      let found = sections[0] ?? null
      for (const s of sections) if (s.getBoundingClientRect().top <= line) found = s
      if (found === current) return
      current?.classList.remove('current')
      found?.classList.add('current')
      current = found
      if (!found) return onStep(null)
      const id = found.dataset.step ?? ''
      onStep({
        id,
        index: sections.indexOf(found),
        count: sections.length,
        title: found.dataset.title ?? found.querySelector('h2')?.textContent ?? id,
      })
    }
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(update)
    }

    update()
    body.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule)
    return () => {
      cancelAnimationFrame(raf)
      body.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
      current?.classList.remove('current')
    }
  }, [html, hidden, onStep])

  // 찾기나 용어 사전에서 온 자리로.
  useEffect(() => {
    const body = bodyRef.current
    if (!body || !at || hidden) return
    const el = at.to.startsWith('h:')
      ? [...body.querySelectorAll('article h2')].find((h) => h.textContent?.trim() === at.to.slice(2))
      : [...body.querySelectorAll<HTMLElement>('[data-step]')].find((s) => s.dataset.step === at.to)
    if (!el) return
    const go = () => {
      const top = (el.querySelector('h2') ?? el).getBoundingClientRect().top
      body.scrollTop += top - body.getBoundingClientRect().top - 12
    }
    go()
    // 글꼴이 늦게 와서 줄이 밀리면 다시 맞춘다. 그새 스크롤했으면 그대로 둔다.
    const was = body.scrollTop
    let alive = true
    void document.fonts.ready.then(() => alive && Math.abs(body.scrollTop - was) < 2 && go())
    return () => {
      alive = false
    }
  }, [html, hidden, at])

  // 지금 값과 일치하는 글 속 버튼을 눌린 모양으로.
  useEffect(() => {
    const body = bodyRef.current
    if (!body) return
    for (const el of body.querySelectorAll<HTMLElement>('[data-set]')) {
      const on = Object.entries(parseSet(el.dataset.set)).every(([k, v]) => values[k] === v)
      el.classList.toggle('on', on)
      el.setAttribute('aria-pressed', String(on))
    }
  }, [html, values])

  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-set]')
    if (el) onSet(parseSet(el.dataset.set))
  }

  return (
    <>
      <div ref={bodyRef} className="notes-body" onClick={onClick}>
        {/* 글은 저장소 안의 예제 폴더에서 온 HTML 조각이다 (외부 입력 아님). */}
        <article dangerouslySetInnerHTML={{ __html: rendered }} />
        {children}
      </div>
      <Reader bodyRef={bodyRef} html={rendered} hidden={hidden} title={title} loadAudio={loadAudio} />
    </>
  )
}
