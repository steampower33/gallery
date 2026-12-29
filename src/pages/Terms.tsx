import { useState } from 'react'
import { Link } from 'react-router'
import { terms } from '../book/terms'
import { linkOf } from '../components/Search'
import { findChapter } from '../works'

const CHO = 'ㄱㄱㄴㄷㄷㄹㅁㅂㅂㅅㅅㅇㅈㅈㅊㅋㅌㅍㅎ'
/** 첫 글자의 자음 (쌍자음은 홑자음에). 한글이 아니면 'A–Z'. */
const initial = (s: string) => {
  const i = s.charCodeAt(0) - 0xac00
  return i >= 0 && i < 11172 ? CHO[Math.floor(i / 588)]! : 'A–Z'
}
const squeeze = (s: string) => s.toLowerCase().replace(/\s+/g, '')

/** 용어 사전. */
export default function Terms() {
  const [query, setQuery] = useState('')
  const q = squeeze(query)
  const groups = new Map<string, typeof terms[number][]>()
  for (const t of terms) {
    if (q && !squeeze(t.term + t.en + t.mean).includes(q)) continue
    const key = initial(t.term)
    groups.set(key, [...(groups.get(key) ?? []), t])
  }
  const keys = [...groups.keys()].sort((a, b) => a.localeCompare(b, 'ko'))
  return (
    <div className="page">
      <h1>용어</h1>
      <p className="page-lead">용어를 누르면 그것을 설명하는 자리로 갑니다. 모두 {terms.length}개.</p>
      <input type="search" className="page-search" placeholder="용어 거르기" aria-label="용어 거르기" value={query} onChange={(e) => setQuery(e.target.value)} />
      {!keys.length && <p className="page-lead">그런 용어가 없습니다.</p>}
      {keys.map((k) => (
        <section key={k} className="term-group">
          <h2>{k}</h2>
          {groups.get(k)!.map((t) => (
            <Link key={t.id + t.term} to={linkOf(t.id, t.step)} className="term">
              <span className="term-name">
                {t.term} <small>{t.en}</small>
              </span>
              <span className="term-mean">{t.mean}</span>
              <span className="term-from">{findChapter(t.id)?.title}</span>
            </Link>
          ))}
        </section>
      ))}
    </div>
  )
}
