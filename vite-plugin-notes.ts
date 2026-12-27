// 장의 설명 글(notes.md)을 빌드할 때 HTML 문자열로 바꾸는 Vite 플러그인.
//   import notes from './notes.md'   →   notes 는 HTML 조각 문자열
// Markdown 과 수식 변환은 전부 여기서(빌드 시점에) 끝나므로 브라우저로는 결과 HTML 만 간다.
//
// 표준 Markdown(표 포함) 위에 더한 문법:
//   $a^2$, $$ ... $$                      수식 (KaTeX)
//   ::: step <id> <제목>  ...  :::        단계 구역. 읽는 동안 scene 이 steps[id] 상태가 된다
//   ::: note | tip | warn | lead | try    상자 (try 는 글 속 버튼 줄)
//   ::: silent  ...  :::                  읽어주기가 건너뛰는 구역 (참고 자료 목록처럼 소리로 듣기 어려운 것)
//   [[라벨|key=값, key=값]]               누르면 파라미터를 바꾸는 버튼
// 줄 안에서는 HTML 도 그대로 쓸 수 있다.

import MarkdownIt from 'markdown-it'
import container from 'markdown-it-container'
import cjkFriendly from 'markdown-it-cjk-friendly'
import katex from 'katex'
import type { Plugin } from 'vite'

const md = new MarkdownIt({ html: true, linkify: false, typographer: false })
  // 한글 조사 앞의 **굵게**가 풀리지 않게 한다 (예: **"질문"**이다).
  .use(cjkFriendly)

// 수식. 틀린 수식은 빌드 에러로 알린다.
const tex = (src: string, displayMode: boolean) => katex.renderToString(src, { displayMode, throwOnError: true })

// $ ... $  문장 속 수식. 여는 $ 뒤와 닫는 $ 앞에는 공백이 없어야 하고, 닫는 $ 뒤에 숫자가 오면 안 된다 ($5 와 $10 같은 글 보호).
md.inline.ruler.after('escape', 'math_inline', (state, silent) => {
  const { src, pos } = state
  if (src[pos] !== '$' || src[pos + 1] === '$' || /\s/.test(src[pos + 1] ?? ' ')) return false
  let end = pos + 1
  for (;;) {
    end = src.indexOf('$', end)
    if (end < 0) return false
    if (src[end - 1] !== '\\') break
    end++
  }
  if (/\s/.test(src[end - 1]!) || /\d/.test(src[end + 1] ?? '')) return false
  if (!silent) state.push('html_inline', '', 0).content = tex(src.slice(pos + 1, end), false)
  state.pos = end + 1
  return true
})

// $$ 로 시작하는 줄부터 $$ 로 끝나는 줄까지: 가운데 정렬 수식.
md.block.ruler.before('fence', 'math_block', (state, startLine, endLine, silent) => {
  const lineText = (line: number) => state.src.slice(state.bMarks[line]! + state.tShift[line]!, state.eMarks[line])
  const first = lineText(startLine)
  if (!first.startsWith('$$')) return false
  let line = startLine
  let body = first.slice(2)
  while (!body.trimEnd().endsWith('$$')) {
    if (++line >= endLine) return false
    body += '\n' + lineText(line)
  }
  if (silent) return true
  const token = state.push('html_block', '', 0)
  token.content = `<div class="math">${tex(body.trimEnd().slice(0, -2), true)}</div>\n`
  token.map = [startLine, line + 1]
  state.line = line + 1
  return true
}, { alt: ['paragraph', 'blockquote', 'list'] })

// ::: step <id> <제목>
md.use(container, 'step', {
  validate: (params: string) => /^step\s+\S+/.test(params.trim()),
  render(tokens: { info: string; nesting: number }[], idx: number) {
    const token = tokens[idx]!
    if (token.nesting !== 1) return '</section>\n'
    const [, id = '', title = ''] = token.info.trim().match(/^step\s+(\S+)\s*(.*)$/) ?? []
    const titleAttr = title ? ` data-title="${md.utils.escapeHtml(title)}"` : ''
    return `<section data-step="${md.utils.escapeHtml(id)}"${titleAttr}>\n`
  },
})
for (const name of ['note', 'tip', 'warn', 'lead', 'try', 'silent']) md.use(container, name)

// [[라벨|key=값, key=값]] → <button data-set="key=값, key=값">라벨</button>
md.inline.ruler.before('link', 'set_button', (state, silent) => {
  if (!state.src.startsWith('[[', state.pos)) return false
  const end = state.src.indexOf(']]', state.pos + 2)
  if (end < 0) return false
  const body = state.src.slice(state.pos + 2, end)
  const bar = body.lastIndexOf('|')
  if (bar < 0 || body.includes('\n')) return false
  if (!silent) {
    const token = state.push('html_inline', '', 0)
    const label = md.utils.escapeHtml(body.slice(0, bar).trim())
    const set = md.utils.escapeHtml(body.slice(bar + 1).trim())
    token.content = `<button type="button" data-set="${set}">${label}</button>`
  }
  state.pos = end + 2
  return true
})

// 바깥 링크는 새 탭으로.
const renderLink = md.renderer.rules.link_open ?? ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options))
md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
  const token = tokens[idx]!
  if (/^https?:/.test(String(token.attrGet('href') ?? ''))) {
    token.attrSet('target', '_blank')
    token.attrSet('rel', 'noreferrer')
  }
  return renderLink(tokens, idx, options, env, self)
}

/** Markdown 글을 HTML 조각으로. 오디오 생성 스크립트(tools/tts)도 같은 변환을 쓴다. */
export const renderNotes = (markdown: string): string => md.render(markdown)

export default function notes(): Plugin {
  return {
    name: 'gallery-notes',
    transform(code, id) {
      if (!id.endsWith('.md')) return null
      return { code: `export default ${JSON.stringify(renderNotes(code))}`, map: null }
    },
  }
}
