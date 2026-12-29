import { Link } from 'react-router'
import { paths } from '../book/paths'
import { findChapter } from '../works'

/** 읽는 길 고르기. */
export default function Paths({ read }: { read: ReadonlySet<string> }) {
  return (
    <div className="page">
      <h1>읽는 길</h1>
      <p className="page-lead">궁금한 것에서 시작해 보세요. 길을 따라가는 동안에는 글 끝의 "다음"이 그 길의 다음 장으로 이어집니다.</p>
      {paths.map((p) => {
        const list = p.chapters.flatMap((id) => findChapter(id) ?? [])
        const done = list.filter((c) => read.has(c.id)).length
        const next = list.find((c) => !read.has(c.id)) ?? list[0]
        return (
          <section key={p.id} className="path">
            <h2>{p.title}</h2>
            <p>{p.goal}</p>
            <ol>
              {list.map((c) => (
                <li key={c.id} className={read.has(c.id) ? 'done' : undefined}>
                  <Link to={`/works/${c.id}?path=${p.id}`}>{c.title}</Link>
                </li>
              ))}
            </ol>
            {next && (
              <Link className="path-go" to={`/works/${next.id}?path=${p.id}`}>
                {done === 0 ? '시작하기' : done === list.length ? '처음부터 다시' : '이어서 읽기'}
                <small>
                  {done} / {list.length}
                </small>
              </Link>
            )}
          </section>
        )
      })}
    </div>
  )
}
