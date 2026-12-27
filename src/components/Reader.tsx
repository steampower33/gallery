import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'

// 글 읽어주기. 브라우저 내장 음성(Web Speech API)을 쓴다: 서버도 패키지도 필요 없고, 음질은 기기의 한국어 음성에 달려 있다.
// 글을 문장 단위로 잘라 하나씩 읽고, 읽는 문단을 강조하며 그 문단이 보이게 글을 스크롤한다.
// 스크롤이 따라가므로 단계형 글에서는 듣고만 있어도 scene 이 설명에 맞춰 바뀐다.

interface Chunk {
  /** 이 문장이 들어 있는 문단(제목, 문단, 목록 항목). */
  el: HTMLElement
  text: string
}

const RATES = [1, 1.25, 1.5, 2, 0.8]
const RATE_KEY = 'gallery.readerRate'
// 읽는 문단을 글 영역의 위에서 이 비율 지점에 맞춘다. Notes.tsx 의 READ_LINE(0.35)보다 위여야 단계가 같이 넘어간다.
const SCROLL_TO = 0.2

/** 소리 내어 읽을 글자만 남긴다: 수식은 TeX 원문을 풀어서, 코드 블록과 버튼은 뺀다. */
function spokenText(el: HTMLElement): string {
  const copy = el.cloneNode(true) as HTMLElement
  for (const skip of copy.querySelectorAll('pre, .math, button, ul, ol')) skip.remove()
  for (const math of copy.querySelectorAll('.katex')) {
    const tex = math.querySelector('annotation')?.textContent ?? ''
    const plain = tex
      .replace(/\\[,;:! ]/g, ' ')
      .replace(/\\([a-zA-Z]+)/g, '$1 ')
      .replace(/[{}_^\\]/g, ' ')
    math.replaceWith(` ${plain} `)
  }
  return (copy.textContent ?? '').replace(/\s+/g, ' ').trim()
}

/** 글에서 읽을 문장들을 순서대로 모은다. 표, 코드, 가운데 수식, 버튼 줄은 건너뛴다. */
function collect(body: HTMLElement): Chunk[] {
  const chunks: Chunk[] = []
  for (const el of body.querySelectorAll<HTMLElement>('article :is(h2, h3, p, li)')) {
    if (el.closest('pre, table, .try, .math')) continue
    // 문단을 품은 목록 항목은 그 문단 쪽에서 읽는다.
    if (el.tagName === 'LI' && el.querySelector(':scope > p')) continue
    // 긴 문장 하나를 통째로 넘기면 일부 브라우저가 중간에 끊으므로 문장 단위로 자른다.
    for (const text of spokenText(el).split(/(?<=[.?!])\s+/)) if (text) chunks.push({ el, text })
  }
  return chunks
}

/** 한국어 음성 중 하나를 고른다. 자연스러운 쪽(온라인/Natural/Google)을 먼저. */
function pickVoice(): SpeechSynthesisVoice | null {
  const korean = speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith('ko'))
  return korean.find((v) => /natural|online|google|premium|enhanced/i.test(v.name)) ?? korean[0] ?? null
}

export default function Reader({
  bodyRef,
  html,
  hidden,
}: {
  /** 글의 스크롤 영역. */
  bodyRef: RefObject<HTMLDivElement | null>
  /** 글 내용. 바뀌면 읽기를 멈춘다. */
  html: string
  hidden: boolean
}) {
  const supported = typeof window !== 'undefined' && 'speechSynthesis' in window
  // 음성 목록은 늦게 채워진다. 목록이 왔는데 한국어가 없을 때만 버튼을 숨긴다 (목록을 안 주는 브라우저도 읽기는 된다).
  const [noKorean, setNoKorean] = useState(false)
  const [status, setStatus] = useState<'idle' | 'playing' | 'paused'>('idle')
  const [rate, setRate] = useState(() => {
    try {
      const saved = Number(localStorage.getItem(RATE_KEY))
      if (RATES.includes(saved)) return saved
    } catch {
      // 못 읽으면 기본 속도.
    }
    return 1
  })

  const chunks = useRef<Chunk[]>([])
  const index = useRef(0)
  // 문장을 새로 읽기 시작할 때마다 올린다. 취소된 문장의 끝 알림이 다음 문장으로 넘기지 못하게 한다.
  const generation = useRef(0)
  const rateRef = useRef(rate)
  // 읽는 동안 발화 객체가 수거되면 끝 알림이 오지 않는 브라우저가 있어 붙잡아 둔다.
  const utterance = useRef<SpeechSynthesisUtterance | null>(null)
  const marked = useRef<HTMLElement | null>(null)

  useEffect(() => {
    if (!supported) return
    const check = () => {
      const voices = speechSynthesis.getVoices()
      setNoKorean(voices.length > 0 && !voices.some((v) => v.lang.toLowerCase().startsWith('ko')))
    }
    check()
    speechSynthesis.addEventListener('voiceschanged', check)
    return () => speechSynthesis.removeEventListener('voiceschanged', check)
  }, [supported])

  const mark = useCallback(
    (el: HTMLElement | null) => {
      if (marked.current === el) return
      marked.current?.classList.remove('reading')
      marked.current = el
      const body = bodyRef.current
      if (!el || !body) return
      el.classList.add('reading')
      const offset = el.getBoundingClientRect().top - body.getBoundingClientRect().top
      body.scrollTo({ top: body.scrollTop + offset - body.clientHeight * SCROLL_TO, behavior: 'smooth' })
    },
    [bodyRef],
  )

  const stop = useCallback(() => {
    generation.current++
    if (supported) speechSynthesis.cancel()
    utterance.current = null
    mark(null)
    setStatus('idle')
  }, [supported, mark])

  const speak = useCallback(
    (i: number) => {
      const chunk = chunks.current[i]
      if (!chunk) return stop()
      index.current = i
      const gen = ++generation.current
      speechSynthesis.cancel()
      mark(chunk.el)

      const u = new SpeechSynthesisUtterance(chunk.text)
      u.lang = 'ko-KR'
      u.rate = rateRef.current
      const voice = pickVoice()
      if (voice) u.voice = voice
      u.onend = () => {
        if (gen === generation.current) speak(i + 1)
      }
      u.onerror = (e) => {
        // 우리가 취소한 것(다음 문장, 일시정지)은 오류가 아니다.
        if (gen === generation.current && e.error !== 'interrupted' && e.error !== 'canceled') stop()
      }
      utterance.current = u
      speechSynthesis.speak(u)
      setStatus('playing')
    },
    [mark, stop],
  )

  /** 지금 화면에 보이는 첫 문단부터 읽기 시작한다. */
  const start = () => {
    const body = bodyRef.current
    if (!body) return
    chunks.current = collect(body)
    const top = body.getBoundingClientRect().top
    const first = chunks.current.findIndex((c) => c.el.getBoundingClientRect().bottom > top + 8)
    speak(Math.max(0, first))
  }

  // 일시정지는 "취소하고 자리만 기억"으로 한다. 브라우저의 pause/resume 은 안드로이드에서 동작하지 않는다.
  const pause = () => {
    generation.current++
    speechSynthesis.cancel()
    setStatus('paused')
  }

  const cycleRate = () => {
    const next = RATES[(RATES.indexOf(rate) + 1) % RATES.length] ?? 1
    rateRef.current = next
    setRate(next)
    try {
      localStorage.setItem(RATE_KEY, String(next))
    } catch {
      // 저장 실패는 무시.
    }
    if (status === 'playing') speak(index.current)
  }

  // 읽는 중(또는 일시정지)에 문단을 누르면 거기부터 읽는다.
  useEffect(() => {
    const body = bodyRef.current
    if (!body || status === 'idle') return
    const onClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement
      if (target.closest('a, button')) return
      const i = chunks.current.findIndex((c) => c.el.contains(target))
      if (i >= 0) speak(i)
    }
    body.addEventListener('click', onClick)
    return () => body.removeEventListener('click', onClick)
  }, [bodyRef, status, speak])

  // 글이 바뀌거나, 글을 접거나, 화면을 떠나면 멈춘다.
  useEffect(() => stop, [html, stop])
  useEffect(() => {
    if (hidden) stop()
  }, [hidden, stop])

  if (!supported || noKorean || hidden) return null

  return (
    <div className={status === 'idle' ? 'reader' : 'reader active'} role="group" aria-label="글 읽어주기">
      {status === 'playing' ? (
        <button type="button" onClick={pause} aria-label="일시정지">
          ⏸
        </button>
      ) : (
        <button type="button" onClick={status === 'paused' ? () => speak(index.current) : start}>
          ▶{status === 'idle' && <span>듣기</span>}
        </button>
      )}
      {status !== 'idle' && (
        <>
          <button type="button" onClick={stop} aria-label="읽기 끝내기">
            ■
          </button>
          <button type="button" className="reader-rate" onClick={cycleRate} aria-label="읽는 속도">
            {rate}×
          </button>
        </>
      )}
    </div>
  )
}
