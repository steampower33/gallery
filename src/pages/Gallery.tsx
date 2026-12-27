import { useEffect, useState, useSyncExternalStore } from 'react'
import { Link, NavLink, useParams, useSearchParams } from 'react-router'
import Divider from '../components/Divider'
import GpuCanvas from '../components/GpuCanvas'
import Notes, { type StepInfo } from '../components/Notes'
import Unsupported from '../components/Unsupported'
import type { SupportStatus } from '../gpu/device'
import { useEmbed } from '../useEmbed'
import { useWebGPUSupport } from '../useWebGPUSupport'
import { useWorkParams } from '../useWorkParams'
import { findWork, works } from '../works'
import type { Work } from '../works/types'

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

/** scene 자리에 들어갈 것: 캔버스, 또는 WebGPU 를 못 쓸 때의 안내. */
function Scene({
  work,
  support,
  stepId,
  showParams,
  collapsed,
}: {
  work: Work
  support: SupportStatus | 'checking'
  stepId: string | null
  showParams: boolean
  collapsed: boolean
}) {
  const { values, set, reset } = useWorkParams(work.module, stepId)
  if (support === 'checking') return null
  if (support !== 'supported') return <Unsupported status={support} />
  return (
    <GpuCanvas
      work={work.module}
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
  work,
  support,
  narrow,
  notesHidden,
  onNotesHidden,
  onDragChange,
}: {
  work: Work
  support: SupportStatus | 'checking'
  narrow: boolean
  notesHidden: boolean
  onNotesHidden: (hidden: boolean) => void
  onDragChange: (dragging: boolean) => void
}) {
  const [notesWidth, setNotesWidth] = useStoredWidth(NOTES)
  const [step, setStep] = useState<StepInfo | null>(null)
  const { values, set, reset } = useWorkParams(work.module, step?.id ?? null)
  const notes = work.module.notes
  const reading = !!notes && !notesHidden

  const index = works.indexOf(work)
  const prev = works[index - 1]
  const next = works[index + 1]

  let scene
  if (support === 'checking') scene = null
  else if (support !== 'supported') scene = <Unsupported status={support} />
  else
    scene = (
      <GpuCanvas
        work={work.module}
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
              <h2>{work.module.meta.title}</h2>
              <button type="button" aria-label="설명 닫기" onClick={() => onNotesHidden(true)}>
                ✕
              </button>
            </header>
            <Notes html={notes} hidden={notesHidden} values={values} onSet={set} onStep={setStep}>
              <nav className="chapter-nav">
                {prev ? (
                  <Link to={`/works/${prev.id}`}>
                    <span>← 이전</span>
                    {prev.module.meta.title}
                  </Link>
                ) : (
                  <span />
                )}
                {next && (
                  <Link to={`/works/${next.id}`} className="next">
                    <span>다음 →</span>
                    {next.module.meta.title}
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
  const work = id ? findWork(id) : undefined

  const [sidebarWidth, setSidebarWidth] = useStoredWidth(SIDEBAR)
  const [dragging, setDragging] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [preview, setPreview] = useState<{ work: Work; top: number } | null>(null)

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

  const missing = <div className="notice">예제를 찾을 수 없습니다: {id}</div>

  // 블로그 iframe 임베드: 목차와 글 없이 scene 만.
  //   ?controls=1  슬라이더를 보여 준다
  //   ?step=<id>   글의 그 단계 상태로 시작한다
  if (embed) {
    return (
      <div className="embed">
        {work ? (
          <Scene
            key={work.id}
            work={work}
            support={support}
            stepId={search.get('step')}
            showParams={search.get('controls') === '1'}
            collapsed={narrow}
          />
        ) : (
          missing
        )}
      </div>
    )
  }

  const showPreview = (w: Work, el: HTMLElement) => {
    // 지금 보고 있는 예제는 미리보기가 필요 없다.
    if (w.id === work?.id) return setPreview(null)
    const top = Math.max(
      PREVIEW_GAP,
      Math.min(el.getBoundingClientRect().top, window.innerHeight - PREVIEW_HEIGHT - PREVIEW_GAP),
    )
    setPreview({ work: w, top })
  }

  const hasNotes = !!work?.module.notes
  const layoutClass = ['layout', dragging && 'dragging', menuOpen && 'menu-open'].filter(Boolean).join(' ')

  return (
    <div className={layoutClass}>
      <aside className="sidebar" style={{ width: sidebarWidth }}>
        <header className="sidebar-header">
          <h1>Gallery</h1>
          <a href="https://steampower33.github.io/">← 블로그</a>
        </header>
        <nav className="toc" onMouseLeave={() => setPreview(null)}>
          {works.map((w) => (
            <NavLink
              key={w.id}
              to={`/works/${w.id}`}
              className={({ isActive }) => (isActive ? 'toc-item active' : 'toc-item')}
              onMouseEnter={(e) => showPreview(w, e.currentTarget)}
              onFocus={(e) => showPreview(w, e.currentTarget)}
              onBlur={() => setPreview(null)}
              onClick={() => {
                setPreview(null)
                setMenuOpen(false)
              }}
            >
              <span className="toc-title">{w.module.meta.title}</span>
              <span className="toc-desc">{w.module.meta.description}</span>
            </NavLink>
          ))}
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
          <h1>{work?.module.meta.title ?? 'Gallery'}</h1>
          {hasNotes && (
            <button type="button" onClick={() => setNotesHidden(!notesHidden)}>
              {notesHidden ? '글 보기' : '크게 보기'}
            </button>
          )}
        </header>
        {work ? (
          <Chapter
            key={work.id}
            work={work}
            support={support}
            narrow={narrow}
            notesHidden={notesHidden}
            onNotesHidden={setNotesHidden}
            onDragChange={setDragging}
          />
        ) : (
          <div className="main scene-only">
            <main className="stage">{missing}</main>
          </div>
        )}
      </div>

      {preview && !narrow && (
        <img
          className="preview"
          src={preview.work.module.meta.thumbnail}
          alt=""
          style={{ left: sidebarWidth + PREVIEW_GAP, top: preview.top }}
        />
      )}
    </div>
  )
}
