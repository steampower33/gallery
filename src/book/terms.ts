// 용어 사전. 장마다 terms/<id>.json 에 그 장이 가장 잘 설명하는 용어를 적는다. 필요할 때 불러온다.

export interface Term {
  term: string
  /** 영어 이름. */
  en: string
  /** 한 문장 뜻. */
  mean: string
  /** 이 용어를 설명하는 단계. */
  step: string
  /** 장 id (파일 이름에서 온다). */
  id: string
}

const files = import.meta.glob<Omit<Term, 'id'>[]>('./terms/*.json', { eager: true, import: 'default' })

export const terms: readonly Term[] = Object.entries(files)
  .flatMap(([path, list]) => list.map((t) => ({ ...t, id: path.slice('./terms/'.length, -'.json'.length) })))
  .sort((a, b) => a.term.localeCompare(b.term, 'ko'))
