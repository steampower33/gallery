import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { readableBlocks, splitSentences, spokenText } from '../reading'
import { audioUrl, type AudioManifest } from '../works'

// 글 읽어주기. 두 가지 방식이 있고, 화면(버튼, 문단 강조, 따라 스크롤, 눌러서 이동)은 같다.
//   오디오   그 장에 미리 만든 오디오(gallery-audio 저장소, tools/tts 가 만든다)가 있으면 그것을 튼다. 폰 화면이 꺼져도 계속 나온다.
//   내장 음성 없으면 브라우저 내장 음성(Web Speech API)으로 읽는다. 음질은 기기의 한국어 음성에 달려 있다.
// 읽는 문단이 보이게 글을 스크롤하므로, 단계형 글에서는 듣고만 있어도 scene 이 설명에 맞춰 바뀐다.

/** 읽기 엔진: 순서대로 놓인 "조각"(오디오는 문단, 내장 음성은 문장)을 i 번째부터 읽는다. */
interface Engine {
  /** 조각마다 그것이 들어 있는 문단. */
  elements: HTMLElement[]
  play(i: number): void
  pause(): void
  resume(): void
  stop(): void
  setRate(rate: number): void
}
interface EngineEvents {
  /** i 번째 조각을 읽기 시작했다. */
  onUnit(i: number): void
  /** 끝까지 읽었다. */
  onDone(): void
  /** 읽을 수 없다 (오디오를 못 받았거나 음성 오류). */
  onFail(): void
}

const RATES = [1, 1.25, 1.5, 2, 0.8]
const RATE_KEY = 'gallery.readerRate'
// 읽는 문단을 글 영역의 위에서 이 비율 지점에 맞춘다. Notes.tsx 의 READ_LINE(0.35)보다 위여야 단계가 같이 넘어간다.
const SCROLL_TO = 0.2

/** 한국어 음성 중 하나를 고른다. 자연스러운 쪽(온라인/Natural/Google)을 먼저. */
function pickVoice(): SpeechSynthesisVoice | null {
  const korean = speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith('ko'))
  return korean.find((v) => /natural|online|google|premium|enhanced/i.test(v.name)) ?? korean[0] ?? null
}

/** 브라우저 내장 음성. 문장 하나씩 읽는다. */
function speechEngine(blocks: HTMLElement[], rate: number, events: EngineEvents): Engine {
  const chunks = blocks.flatMap((el) => splitSentences(spokenText(el)).map((text) => ({ el, text })))
  // 문장을 새로 읽기 시작할 때마다 올린다. 취소된 문장의 끝 알림이 다음 문장으로 넘기지 못하게 한다.
  let generation = 0
  let index = 0
  // 읽는 동안 발화 객체가 수거되면 끝 알림이 오지 않는 브라우저가 있어 붙잡아 둔다.
  let utterance: SpeechSynthesisUtterance | null = null

  const play = (i: number) => {
    const chunk = chunks[i]
    const gen = ++generation
    speechSynthesis.cancel()
    if (!chunk) return events.onDone()
    index = i
    events.onUnit(i)
    const u = new SpeechSynthesisUtterance(chunk.text)
    u.lang = 'ko-KR'
    u.rate = rate
    const voice = pickVoice()
    if (voice) u.voice = voice
    u.onend = () => {
      if (gen === generation) play(i + 1)
    }
    u.onerror = (e) => {
      // 우리가 취소한 것(다음 문장, 일시정지)은 오류가 아니다.
      if (gen === generation && e.error !== 'interrupted' && e.error !== 'canceled') events.onFail()
    }
    utterance = u
    speechSynthesis.speak(u)
  }
  // 일시정지는 "취소하고 자리만 기억"으로 한다. 브라우저의 pause/resume 은 안드로이드에서 동작하지 않는다.
  const halt = () => {
    generation++
    speechSynthesis.cancel()
    utterance = null
  }
  return {
    elements: chunks.map((c) => c.el),
    play,
    pause: halt,
    resume: () => play(index),
    stop: halt,
    setRate(next) {
      rate = next
      if (utterance) play(index)
    },
  }
}

/** 미리 만든 오디오. 장 전체가 파일 하나이고, 문단별 시작/끝 시각으로 지금 문단을 안다. */
function audioEngine(blocks: HTMLElement[], manifest: AudioManifest, title: string, rate: number, events: EngineEvents): Engine {
  const audio = new Audio(audioUrl(manifest.file))
  audio.preload = 'auto'
  audio.playbackRate = rate
  let current = -1

  const unitAt = (time: number) => {
    // 문단 사이의 쉼은 앞 문단에 속한 것으로 본다.
    let i = 0
    while (i + 1 < manifest.blocks.length && time >= manifest.blocks[i + 1]![0]) i++
    return i
  }
  audio.addEventListener('timeupdate', () => {
    const i = unitAt(audio.currentTime)
    if (i !== current && !audio.paused) events.onUnit((current = i))
  })
  audio.addEventListener('ended', () => events.onDone())
  audio.addEventListener('error', () => events.onFail())

  // 잠금 화면과 알림창의 재생 조작부에 장 제목을 보여 준다.
  if ('mediaSession' in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({ title, artist: 'Gallery' })
  }

  const start = () => void audio.play().catch(() => events.onFail())
  return {
    elements: blocks,
    play(i) {
      audio.currentTime = manifest.blocks[i]?.[0] ?? 0
      events.onUnit((current = i))
      start()
    },
    pause: () => audio.pause(),
    resume: start,
    stop() {
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
    },
    setRate(next) {
      audio.playbackRate = next
    },
  }
}

export default function Reader({
  bodyRef,
  html,
  hidden,
  title,
  loadAudio,
}: {
  /** 글의 스크롤 영역. */
  bodyRef: RefObject<HTMLDivElement | null>
  /** 글 내용. 바뀌면 읽기를 멈춘다. */
  html: string
  hidden: boolean
  title: string
  /** 이 장에 미리 만든 오디오가 있으면 그 정보를 불러오는 함수. */
  loadAudio?: () => Promise<AudioManifest>
}) {
  const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window
  // 음성 목록은 늦게 채워진다. 목록이 왔는데 한국어가 없을 때만 내장 음성을 못 쓰는 것으로 본다 (목록을 안 주는 브라우저도 읽기는 된다).
  const [noKorean, setNoKorean] = useState(false)
  const [status, setStatus] = useState<'idle' | 'loading' | 'playing' | 'paused'>('idle')
  const [mode, setMode] = useState<'audio' | 'speech' | null>(null)
  const [rate, setRate] = useState(() => {
    try {
      const saved = Number(localStorage.getItem(RATE_KEY))
      if (RATES.includes(saved)) return saved
    } catch {
      // 못 읽으면 기본 속도.
    }
    return 1
  })

  const engine = useRef<Engine | null>(null)
  const rateRef = useRef(rate)
  const marked = useRef<HTMLElement | null>(null)
  // 시작을 눌렀다가 오디오 정보를 받는 사이에 멈추면, 뒤늦게 온 응답이 재생을 시작하지 못하게 한다.
  const session = useRef(0)

  useEffect(() => {
    if (!canSpeak) return
    const check = () => {
      const voices = speechSynthesis.getVoices()
      setNoKorean(voices.length > 0 && !voices.some((v) => v.lang.toLowerCase().startsWith('ko')))
    }
    check()
    speechSynthesis.addEventListener('voiceschanged', check)
    return () => speechSynthesis.removeEventListener('voiceschanged', check)
  }, [canSpeak])
  const speechOk = canSpeak && !noKorean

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
    session.current++
    engine.current?.stop()
    engine.current = null
    mark(null)
    setStatus('idle')
    setMode(null)
  }, [mark])

  /** 지금 화면에 보이는 첫 문단부터 읽기 시작한다. */
  const start = async () => {
    const body = bodyRef.current
    if (!body) return
    const mine = ++session.current
    const blocks = readableBlocks(body)
    const top = body.getBoundingClientRect().top
    const firstVisible = Math.max(0, blocks.findIndex((el) => el.getBoundingClientRect().bottom > top + 8))

    const begin = (kind: 'audio' | 'speech', make: (events: EngineEvents) => Engine) => {
      const created = make({
        onUnit: (i) => mark(created.elements[i] ?? null),
        onDone: stop,
        // 오디오가 안 되면 내장 음성으로 같은 자리부터 이어 읽는다.
        onFail: () => {
          if (session.current !== mine) return
          created.stop()
          if (kind === 'audio' && speechOk) begin('speech', (events) => speechEngine(blocks, rateRef.current, events))
          else stop()
        },
      })
      engine.current = created
      setMode(kind)
      setStatus('playing')
      created.play(Math.max(0, created.elements.indexOf(blocks[firstVisible]!)))
    }

    if (loadAudio) {
      setStatus('loading')
      const manifest = await loadAudio().catch(() => null)
      if (session.current !== mine) return
      // 글을 고친 뒤 오디오를 다시 만들지 않았으면 문단 수가 어긋난다. 그때는 내장 음성으로 읽는다.
      if (manifest && manifest.blocks.length === blocks.length) {
        return begin('audio', (events) => audioEngine(blocks, manifest, title, rateRef.current, events))
      }
    }
    if (speechOk) begin('speech', (events) => speechEngine(blocks, rateRef.current, events))
    else stop()
  }

  const pause = () => {
    engine.current?.pause()
    setStatus('paused')
  }
  const resume = () => {
    engine.current?.resume()
    setStatus('playing')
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
    if (status === 'playing') engine.current?.setRate(next)
  }

  const active = status === 'playing' || status === 'paused'

  // 읽는 중(또는 일시정지)에 문단을 누르면 거기부터 읽는다.
  useEffect(() => {
    const body = bodyRef.current
    if (!body || !active) return
    const onClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement
      if (target.closest('a, button')) return
      const i = engine.current?.elements.findIndex((el) => el.contains(target)) ?? -1
      if (i < 0) return
      engine.current?.play(i)
      setStatus('playing')
    }
    body.addEventListener('click', onClick)
    return () => body.removeEventListener('click', onClick)
  }, [bodyRef, active])

  // 글이 바뀌거나, 글을 접거나, 화면을 떠나면 멈춘다.
  useEffect(() => stop, [html, stop])
  useEffect(() => {
    if (hidden) stop()
  }, [hidden, stop])

  // 탭을 닫거나 다른 사이트로 가면 멈춘다. 브라우저 내장 음성은 페이지가 사라져도 계속 읽는 브라우저가 있다.
  // 탭을 뒤로 보내거나 화면을 끄는 것(pagehide 가 아니다)은 멈추지 않는다. 들으면서 다른 일을 할 수 있어야 한다.
  useEffect(() => {
    const leave = () => {
      stop()
      if (canSpeak) speechSynthesis.cancel()
    }
    window.addEventListener('pagehide', leave)
    return () => window.removeEventListener('pagehide', leave)
  }, [stop, canSpeak])

  if (hidden || (!loadAudio && !speechOk)) return null

  return (
    <div className={active ? 'reader active' : 'reader'} role="group" aria-label="글 읽어주기">
      {status === 'playing' ? (
        <button type="button" onClick={pause} aria-label="일시정지">
          ⏸
        </button>
      ) : (
        <button type="button" disabled={status === 'loading'} onClick={status === 'paused' ? resume : () => void start()}>
          ▶{!active && <span>{status === 'loading' ? '준비 중' : '듣기'}</span>}
        </button>
      )}
      {active && (
        <>
          <button type="button" onClick={stop} aria-label="읽기 끝내기">
            ■
          </button>
          <button type="button" className="reader-rate" onClick={cycleRate} aria-label="읽는 속도">
            {rate}×
          </button>
          {/* 미리 만든 오디오는 합성 음성이라는 것을 밝힌다. */}
          {mode === 'audio' && <span className="reader-note">AI 음성</span>}
        </>
      )}
    </div>
  )
}
