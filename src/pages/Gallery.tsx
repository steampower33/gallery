import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { Link, NavLink, useParams, useSearchParams } from 'react-router'
import Divider from '../components/Divider'
import GpuCanvas from '../components/GpuCanvas'
import Notes, { type StepInfo } from '../components/Notes'
import Unsupported from '../components/Unsupported'
import type { SupportStatus } from '../gpu/device'
import { useEmbed } from '../useEmbed'
import { useWebGPUSupport } from '../useWebGPUSupport'
import { useWorkParams } from '../useWorkParams'
import { audioOf, findChapter, isWritten, parts, written, type Chapter as ChapterInfo, type WrittenChapter } from '../works'
import type { WorkModule } from '../works/types'

// 양옆 패널의 폭 (CSS px). 구분선을 끌어서 바꾸고, 다음 방문 때도 유지한다. 넓은 화면에서만 쓴다.
const SIDEBAR = { key: 'gallery.sidebarWidth', min: 180, max: 520, initial: 280 }
const NOTES = { key: 'gallery.notesWidth', min: 320, max: 1000, initial: 560 }

// 이보다 좁으면 세로로 쌓는다 (목차는 서랍, scene 은 위, 글은 아래). styles.css 의 미디어 쿼리와 맞춘다.
const NARROW = '(max-width: 860px)'

// 호버 미리보기 크기 (16:9). styles.css 의 .preview 와 맞춘다.
const PREVIEW_HEIGHT = 180
const PREVIEW_GAP = 12

/** localStorage 에 저장되는 패널 폭. */
function useStoredWidth({ key, min, max, initial }: typeof SIDEBAR) {
  const [width, setWidth] = useState(() => {
    try {
      const saved = Number(localStorage.getItem(key))
      if (saved > 0) return Math.max(min, Math.min(max, saved))
    } catch {
      // localStorage 를 못 쓰는 환경(차단된 iframe 등)이면 기본값.
    }
    return initial
  })
  useEffect(() => {
    try {
      localStorage.setItem(key, String(width))
    } catch {
      // 저장 실패는 무시.
    }
  }, [key, width])
  return [width, setWidth] as const
}

function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (notify) => {
      const mq = window.matchMedia(query)
      mq.addEventListener('change', notify)
      return () => mq.removeEventListener('change', notify)
    },
    () => window.matchMedia(query).matches,
  )
}

/** 장의 코드와 글을 불러온다. 불러오는 동안은 null. */
function useChapterModule(chapter: WrittenChapter | undefined) {
  const [state, setState] = useState<{ id: string; module?: WorkModule; error?: string } | null>(null)
  useEffect(() => {
    if (!chapter) return
    let alive = true
    chapter.load().then(
      (module) => alive && setState({ id: chapter.id, module }),
      (e: unknown) => alive && setState({ id: chapter.id, error: e instanceof Error ? e.message : String(e) }),
    )
    return () => {
      alive = false
    }
  }, [chapter])
  return state && state.id === chapter?.id ? state : null
}

const READ_KEY = 'gallery.read'

/** 끝까지 읽은 장의 id 들. localStorage 에 남긴다. */
function useReadChapters() {
  const [read, setRead] = useState<ReadonlySet<string>>(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(READ_KEY) ?? '[]')
      if (Array.isArray(saved)) return new Set(saved.filter((x): x is string => typeof x === 'string'))
    } catch {
      // 못 읽으면 빈 목록.
    }
    return new Set<string>()
  })
  const markRead = useCallback((id: string) => {
    setRead((prev) => {
      if (prev.has(id)) return prev
      const next = new Set(prev).add(id)
      try {
        localStorage.setItem(READ_KEY, JSON.stringify([...next]))
      } catch {
        // 저장 실패는 무시.
      }
      return next
    })
  }, [])
  return [read, markRead] as const
}

/** scene 자리에 들어갈 것: 캔버스, 또는 WebGPU 를 못 쓸 때의 안내. */
function Scene({
  work,
  support,
  stepId,
  showParams,
  collapsed,
}: {
  work: WorkModule
  support: SupportStatus | 'checking'
  stepId: string | null
  showParams: boolean
  collapsed: boolean
}) {
  const { values, set, reset } = useWorkParams(work, stepId)
  if (support === 'checking') return null
  if (support !== 'supported') return <Unsupported status={support} />
  return (
    <GpuCanvas
      work={work}
      values={values}
      onChange={(key, value) => set({ [key]: value })}
      onReset={reset}
      showParams={showParams}
      collapsed={collapsed}
    />
  )
}

/**
 * 장 하나: scene + 글. 글을 스크롤하면 읽는 단계에 맞춰 scene 상태가 바뀐다.
 * 예제가 바뀌면 key 로 통째로 새로 만든다 (캔버스, 파라미터 값, 글의 스크롤 위치).
 */
function Chapter({
  chapter,
  work,
  support,
  narrow,
  notesHidden,
  onNotesHidden,
  onDragChange,
  onRead,
}: {
  chapter: WrittenChapter
  work: WorkModule
  support: SupportStatus | 'checking'
  narrow: boolean
  notesHidden: boolean
  onNotesHidden: (hidden: boolean) => void
  onDragChange: (dragging: boolean) => void
  onRead: () => void
}) {
  const [notesWidth, setNotesWidth] = useStoredWidth(NOTES)
  const [step, setStep] = useState<StepInfo | null>(null)
  const { values, set, reset } = useWorkParams(work, step?.id ?? null)
  const notes = work.notes
  const reading = !!notes && !notesHidden

  const index = written.indexOf(chapter)
  const prev = written[index - 1]
  const next = written[index + 1]

  let scene
  if (support === 'checking') scene = null
  else if (support !== 'supported') scene = <Unsupported status={support} />
  else
    scene = (
      <GpuCanvas
        work={work}
        values={values}
        onChange={(key, value) => set({ [key]: value })}
        onReset={reset}
        // 글을 읽는 동안에는 글이 scene 을 움직이므로 슬라이더는 접어 둔다.
        collapsed={narrow || reading}
      />
    )

  return (
    <div className={reading ? 'main' : 'main scene-only'}>
      <main className="stage">
        {scene}
        {reading && step && (
          <div className="step-chip">
            {step.index + 1} / {step.count} · {step.title}
          </div>
        )}
        {notes && notesHidden && (
          <button type="button" className="notes-toggle" onClick={() => onNotesHidden(false)}>
            설명 보기
          </button>
        )}
      </main>

      {notes && (
        <>
          {/* 글은 화면 오른쪽 끝에 붙어 있으므로 오른쪽 끝에서 포인터까지가 폭이다. */}
          {reading && (
            <Divider
              label="글 폭 조절"
              width={notesWidth}
              min={NOTES.min}
              max={NOTES.max}
              toWidth={(x) => window.innerWidth - x}
              growKey="ArrowLeft"
              onChange={setNotesWidth}
              onReset={() => setNotesWidth(NOTES.initial)}
              onDragChange={onDragChange}
            />
          )}
          <aside className="notes" hidden={notesHidden} style={{ width: notesWidth }}>
            <header className="notes-header">
              <h2>{chapter.title}</h2>
              <button type="button" aria-label="설명 닫기" onClick={() => onNotesHidden(true)}>
                ✕
              </button>
            </header>
            <Notes
              html={notes}
              hidden={notesHidden}
              values={values}
              onSet={set}
              onStep={setStep}
              onEnd={onRead}
              title={chapter.title}
              loadAudio={audioOf(chapter.id)}
            >
              <nav className="chapter-nav">
                {prev ? (
                  <Link to={`/works/${prev.id}`}>
                    <span>← 이전</span>
                    {prev.title}
                  </Link>
                ) : (
                  <span />
                )}
                {next && (
                  <Link to={`/works/${next.id}`} className="next">
                    <span>다음 →</span>
                    {next.title}
                  </Link>
                )}
              </nav>
            </Notes>
          </aside>
        </>
      )}
    </div>
  )
}

/**
 * 갤러리 전체 화면. 페이지는 이것 하나뿐이고 페이지 자체는 스크롤하지 않는다.
 *   넓은 화면:  목차 | scene | 글
 *   좁은 화면:  위에 scene, 아래에 글. 목차는 왼쪽에서 나오는 서랍.
 * 글이 본문이고 scene 은 그 글의 그림이다. 글을 접은 상태는 주소(?notes=0)에 남는다.
 */
export default function Gallery() {
  const { id } = useParams()
  const [search, setSearch] = useSearchParams()
  const embed = useEmbed()
  const support = useWebGPUSupport()
  const narrow = useMediaQuery(NARROW)
  const chapter = id ? findChapter(id) : undefined
  const loaded = useChapterModule(chapter)
  const work = loaded?.module
  const [read, markRead] = useReadChapters()

  const [sidebarWidth, setSidebarWidth] = useStoredWidth(SIDEBAR)
  const [dragging, setDragging] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [preview, setPreview] = useState<{ src: string; top: number } | null>(null)

  const notesHidden = search.get('notes') === '0'
  const setNotesHidden = (hidden: boolean) => setSearch(hidden ? { notes: '0' } : {}, { replace: true })

  // 서랍은 Esc 로 닫는다.
  useEffect(() => {
    if (!menuOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [menuOpen])

  // scene 자리에 대신 보여 줄 것: 없는 장, 불러오기 실패. 불러오는 중이면 비워 둔다.
  let fallback = null
  if (!chapter) fallback = <div className="notice">장을 찾을 수 없습니다: {id}</div>
  else if (loaded?.error) fallback = <div className="notice">장을 불러오지 못했습니다: {loaded.error}</div>

  // 블로그 iframe 임베드: 목차와 글 없이 scene 만.
  //   ?controls=1  슬라이더를 보여 준다
  //   ?step=<id>   글의 그 단계 상태로 시작한다
  if (embed) {
    return (
      <div className="embed">
        {chapter && work ? (
          <Scene
            key={chapter.id}
            work={work}
            support={support}
            stepId={search.get('step')}
            showParams={search.get('controls') === '1'}
            collapsed={narrow}
          />
        ) : (
          fallback
        )}
      </div>
    )
  }

  const showPreview = (c: ChapterInfo, el: HTMLElement) => {
    // 지금 보고 있는 장은 미리보기가 필요 없다.
    if (c.id === chapter?.id || !c.thumbnail) return setPreview(null)
    const top = Math.max(
      PREVIEW_GAP,
      Math.min(el.getBoundingClientRect().top, window.innerHeight - PREVIEW_HEIGHT - PREVIEW_GAP),
    )
    setPreview({ src: c.thumbnail, top })
  }

  const hasNotes = !!work?.notes
  const layoutClass = ['layout', dragging && 'dragging', menuOpen && 'menu-open'].filter(Boolean).join(' ')

  return (
    <div className={layoutClass}>
      <aside className="sidebar" style={{ width: sidebarWidth }}>
        <header className="sidebar-header">
          <h1>Gallery</h1>
          <a href="https://steampower33.github.io/">← 블로그</a>
        </header>
        <nav className="toc" onMouseLeave={() => setPreview(null)}>
          {parts.map((part) => {
            const done = part.chapters.filter(isWritten).length
            return (
              // 쓴 장이 있는 부만 펼쳐 둔다.
              <details key={part.title} className="toc-part" open={done > 0}>
                <summary>
                  <span>{part.title}</span>
                  <span className="toc-count">
                    {done} / {part.chapters.length}
                  </span>
                </summary>
                {part.chapters.map((c) =>
                  isWritten(c) ? (
                    <NavLink
                      key={c.id}
                      to={`/works/${c.id}`}
                      className={({ isActive }) => (isActive ? 'toc-item active' : 'toc-item')}
                      onMouseEnter={(e) => showPreview(c, e.currentTarget)}
                      onFocus={(e) => showPreview(c, e.currentTarget)}
                      onBlur={() => setPreview(null)}
                      onClick={() => {
                        setPreview(null)
                        setMenuOpen(false)
                      }}
                    >
                      <span className="toc-title">
                        {c.title}
                        {c.draft && <span className="toc-badge">작성 중</span>}
                        {read.has(c.id) && (
                          <span className="toc-read" aria-label="읽음">
                            ✓
                          </span>
                        )}
                      </span>
                      {c.description && <span className="toc-desc">{c.description}</span>}
                    </NavLink>
                  ) : (
                    <span key={c.id} className="toc-item planned">
                      {c.title}
                    </span>
                  ),
                )}
              </details>
            )
          })}
        </nav>
      </aside>
      {menuOpen && <div className="backdrop" onClick={() => setMenuOpen(false)} />}

      {/* 목차가 화면 왼쪽 끝에 붙어 있으므로 포인터 x 가 곧 목차 폭이다. */}
      <Divider
        label="목차 폭 조절"
        width={sidebarWidth}
        min={SIDEBAR.min}
        max={SIDEBAR.max}
        toWidth={(x) => x}
        growKey="ArrowRight"
        onChange={setSidebarWidth}
        onReset={() => setSidebarWidth(SIDEBAR.initial)}
        onDragChange={(d) => {
          setDragging(d)
          setPreview(null)
        }}
      />

      <div className="content">
        {/* 좁은 화면에서만 보이는 윗줄: 목차 열기, 지금 장, scene/글 전환. */}
        <header className="topbar">
          <button type="button" aria-label="목차 열기" aria-expanded={menuOpen} onClick={() => setMenuOpen(true)}>
            ☰
          </button>
          <h1>{chapter?.title ?? 'Gallery'}</h1>
          {hasNotes && (
            <button type="button" onClick={() => setNotesHidden(!notesHidden)}>
              {notesHidden ? '글 보기' : '크게 보기'}
            </button>
          )}
        </header>
        {chapter && work ? (
          <Chapter
            key={chapter.id}
            chapter={chapter}
            work={work}
            support={support}
            narrow={narrow}
            notesHidden={notesHidden}
            onNotesHidden={setNotesHidden}
            onDragChange={setDragging}
            onRead={() => markRead(chapter.id)}
          />
        ) : (
          <div className="main scene-only">
            <main className="stage">{fallback}</main>
          </div>
        )}
      </div>

      {preview && !narrow && (
        <img
          className="preview"
          src={preview.src}
          alt=""
          style={{ left: sidebarWidth + PREVIEW_GAP, top: preview.top }}
        />
      )}
    </div>
  )
}
