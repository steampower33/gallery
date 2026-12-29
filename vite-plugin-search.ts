// 찾기 색인을 빌드할 때 만드는 Vite 플러그인.
//   import sections from 'virtual:search-index'
// 모든 장의 notes.md 를 제목(##) 단위로 잘라, 화면에 보이는 글자만 남긴다 (코드 블록과 가운데 수식은 뺀다).

import { readdirSync, readFileSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Plugin } from 'vite'
import type { Section } from './src/book/search'

const NAME = 'virtual:search-index'
const WORKS = resolve(import.meta.dirname, 'src/works')

/** Markdown 에서 글자만. */
const plain = (md: string) =>
  md
    .replace(/\[\[([^\]|]*)\|[^\]]*\]\]/g, '$1')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\$([^$\n]+)\$/g, (_, tex: string) => tex.replace(/\\[a-z]+|[{}\\]/gi, ' '))
    .replace(/<[^>\n]+>|\*\*|`|^#+ |^\s*[-*] |^\|[\s:|-]+\|$/gm, '')
    .replace(/[|\s]+/g, ' ')
    .trim()

export function sectionsOf(id: string, markdown: string): Section[] {
  const out: Section[] = []
  let step: string | undefined
  let head = ''
  let body: string[] = []
  const flush = () => {
    const text = plain(body.join('\n'))
    // 참고 자료 목록은 찾을 거리가 아니다.
    if (text && !/^근거와/.test(head)) out.push(step ? { id, step, head, text } : { id, head, text })
    body = []
  }
  const source = markdown.replace(/<!--[\s\S]*?-->/g, '').replace(/^```[\s\S]*?^```/gm, '').replace(/^\$\$[\s\S]*?\$\$\s*$/gm, '')
  for (const line of source.split(/\r?\n/)) {
    const open = /^:::+ step (\S+)/.exec(line)
    if (open) {
      flush()
      step = open[1]
      head = ''
    } else if (/^::::+\s*$/.test(line)) {
      flush()
      step = undefined
      head = ''
    } else if (line.startsWith('## ')) {
      flush()
      head = plain(line)
    } else if (!line.startsWith(':::')) body.push(line)
  }
  flush()
  return out
}

export default function search(): Plugin {
  return {
    name: 'gallery-search',
    resolveId: (id) => (id === NAME ? '\0' + NAME : null),
    load(id) {
      if (id !== '\0' + NAME) return null
      const sections = readdirSync(WORKS).flatMap((name) => {
        const file = join(WORKS, name, 'notes.md')
        if (!existsSync(file)) return []
        this.addWatchFile(file)
        return sectionsOf(name, readFileSync(file, 'utf8'))
      })
      return `export default ${JSON.stringify(sections)}`
    },
  }
}
