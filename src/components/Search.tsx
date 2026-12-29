import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import type { Hit } from '../book/search'

type Find = (query: string) => Hit[]

export const linkOf = (id: string, at?: string) => `/works/${id}${at ? `?at=${encodeURIComponent(at)}` : ''}`

function marked({ text, marks }: Hit): ReactNode {
  const out: ReactNode[] = []
  let last = 0
  for (const [from, to] of marks) {
    out.push(text.slice(last, from), <mark key={from}>{text.slice(from, to)}</mark>)
    last = to
  }
  return [...out, text.slice(last)]
}

/** 책 전체에서 찾기. 색인은 처음 열 때 불러온다. */
export default function Search({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [find, setFind] = useState<Find | 'failed' | null>(null)
  const [query, setQuery] = useState('')

  useEffect(() => {
    dialog.current?.showModal()
    let alive = true
    import('../book/search').then(
      (m) => alive && setFind(() => m.find),
      () => alive && setFind('failed'),
    )
    return () => {
      alive = false
    }
  }, [])

  const hits = typeof find === 'function' ? find(query) : []
  const move = (step: number) => {
    const links = [...(list.current?.querySelectorAll('a') ?? [])]
    const i = links.indexOf(document.activeElement as HTMLAnchorElement) + step
    if (i < 0) dialog.current?.querySelector('input')?.focus()
    else links[Math.min(i, links.length - 1)]?.focus()
  }

  return (
    <dialog
      ref={dialog}
      className="search"
      aria-label="책에서 찾기"
      onClose={onClose}
      // 창 바깥(가림막)을 누르면 닫는다.
      onClick={(e) => e.target === dialog.current && dialog.current.close()}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return
        if (e.key === 'ArrowDown') move(1)
        else if (e.key === 'ArrowUp') move(-1)
        else if (e.key === 'Enter' && e.target instanceof HTMLInputElement) list.current?.querySelector('a')?.click()
        else return
        e.preventDefault()
      }}
    >
      <div className="search-box">
        <div className="search-bar">
          <input
            type="search"
            autoFocus
            placeholder="프레넬, 섀도 맵, bvh …"
            aria-label="찾을 말"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button type="button" onClick={() => dialog.current?.close()}>
            닫기
          </button>
        </div>
        <div ref={list} className="search-hits" aria-live="polite">
          {find === null && <p className="search-note">책을 펼치는 중…</p>}
          {find === 'failed' && <p className="search-note">색인을 불러오지 못했습니다. 연결을 확인하고 다시 열어 주세요.</p>}
          {typeof find === 'function' && !query.trim() && (
            <p className="search-note">장 제목, 용어, 본문을 한꺼번에 찾습니다. 띄어쓰기는 상관없습니다.</p>
          )}
          {typeof find === 'function' && query.trim() && !hits.length && <p className="search-note">찾은 것이 없습니다.</p>}
          {hits.map((h, i) => (
            <Link key={i} to={linkOf(h.id, h.at)} className={`search-hit ${h.kind}`} onClick={() => dialog.current?.close()}>
              <span className="search-title">
                {h.title}
                <small>{h.sub}</small>
              </span>
              {h.text && <span className="search-text">{marked(h)}</span>}
            </Link>
          ))}
        </div>
      </div>
    </dialog>
  )
}
