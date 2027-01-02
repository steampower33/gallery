// 책 전체에서 찾기. 띄어쓰기와 대소문자는 따지지 않는다 ("그림자맵"으로 "그림자 맵"을 찾는다).
// 색인이 크므로 이 파일은 처음 찾을 때 불러온다 (components/Search.tsx).

import sections from 'virtual:search-index'
import { written } from '../works'
import { terms } from './terms'

/** 글의 한 구역 (제목 하나와 그 아래 글). */
export interface Section {
  /** 장 id. */
  id: string
  /** 단계 구역이면 그 id. */
  step?: string
  head: string
  text: string
}

export interface Hit {
  kind: 'chapter' | 'term' | 'section'
  id: string
  /** 갈 곳 (?at= 의 값). 없으면 장의 처음. */
  at?: string
  title: string
  sub: string
  /** 보여 줄 글 토막과, 그 안에서 칠할 [시작, 끝] 들. */
  text: string
  marks: [number, number][]
}

const squeeze = (s: string) => s.toLowerCase().replace(/\s+/g, '')
const chapters = new Map(written.map((c, order) => [c.id, { title: c.title, order }]))

const chapterRows = written.map((c) => ({ c, title: squeeze(c.title), all: squeeze(`${c.title} ${c.id} ${c.description ?? ''}`) }))
const termRows = terms.map((t) => ({ t, name: squeeze(t.term), all: squeeze(`${t.term} ${t.en}`) }))
const sectionRows = sections
  .filter((s) => chapters.has(s.id))
  .map((s) => ({ s, head: squeeze(s.head), text: squeeze(s.text) }))

/** 찾은 말 둘레의 글 토막. */
function excerpt(text: string, words: string[]): Pick<Hit, 'text' | 'marks'> {
  // 띄어쓰기를 뺀 글자마다 원래 자리.
  const at: number[] = []
  let tight = ''
  for (let i = 0; i < text.length; i++) {
    const low = text[i]!.toLowerCase()
    if (/\s/.test(low) || low.length !== 1) continue
    tight += low
    at.push(i)
  }
  const found = words
    .map((w) => [tight.indexOf(w), w.length] as const)
    .filter(([i]) => i >= 0)
    .map(([i, n]) => [at[i]!, at[i + n - 1]! + 1] as [number, number])
    .sort((a, b) => a[0] - b[0])
  const start = Math.max(0, (found[0]?.[0] ?? 0) - 28)
  const cut = start && text.indexOf(' ', start) < (found[0]?.[0] ?? 0) ? text.indexOf(' ', start) + 1 : start
  const lead = cut ? '… ' : ''
  const body = text.slice(cut, cut + 130)
  const marks: [number, number][] = []
  for (const [a, b] of found) {
    const from = a - cut + lead.length
    const to = b - cut + lead.length
    if (to <= lead.length + body.length && from >= (marks.at(-1)?.[1] ?? 0)) marks.push([from, to])
  }
  return { text: lead + body + (cut + 130 < text.length ? ' …' : ''), marks }
}

// 같은 것을 부르는 여러 이름. 하나로 찾으면 나머지로도 찾는다 (띄어쓰기 없이 소문자로).
const SAME = [
  ['섀도맵', '그림자맵', '쉐도우맵', '섀도우맵', 'shadowmap'],
  ['섀도애크니', '그림자여드름', 'shadowacne'],
  ['쿼터니언', '사원수'],
  ['셰이더', '쉐이더', 'shader'],
  ['노멀맵', '법선맵', '노말맵'],
  ['노이즈', '잡음'],
  ['레이트레이싱', '광선추적', 'raytracing'],
  ['안티에일리어싱', '계단없애기', 'antialiasing', '안티앨리어싱'],
  ['피사계심도', '심도', 'dof'],
  ['글로벌일루미네이션', '전역조명', 'gi'],
  ['역운동학', 'ik'],
  ['레벨셋', '레벨세트', 'levelset', '등위집합'],
  ['메시단순화', '메쉬단순화', '데시메이션', 'decimation'],
  ['복셀', 'voxel', '박셀'],
  ['불리언', '부울', 'boolean', 'csg'],
  ['에지', '엣지', '경계선', 'edge'],
  ['번들조정', 'sfm', '모션에서구조', 'bundleadjustment'],
  ['스테레오', '양안', 'stereo'],
  ['경사하강', '그래디언트디센트', 'gradientdescent', 'sgd'],
  ['합성곱', '컨볼루션', 'cnn', 'convolution'],
  ['트랜스포머', 'transformer', '어텐션', 'attention'],
  ['언어모델', 'llm', 'gpt', '다음토막'],
  ['미세조정', '파인튜닝', 'finetuning', 'lora', '로라'],
  ['디퓨전', '확산모델', 'diffusion', 'stablediffusion'],
  ['컴퓨트셰이더', '계산셰이더', '컴퓨트쉐이더', 'computeshader', 'compute', 'gpgpu'],
  ['최적화', '성능', '프로파일링', 'gpu가느려지는까닭', 'profiling'],
  ['빠른행진법', '패스트마칭', 'fastmarching', 'fmm', '아이코널'],
  ['유한요소법', '유한요소', 'fem', 'finiteelement', '구조해석'],
  ['물질점법', 'mpm', 'materialpoint', '머티리얼포인트'],
  ['컬러맵', '색지도', '색표', 'colormap', 'colourmap', 'viridis', '비리디스', '무지개색'],
  ['벡터장', '흐름보기', '유선', 'streamline', 'vectorfield', 'lic', '선적분합성곱'],
  ['피킹', '고르기', '선택', 'picking', '아이디버퍼', 'idbuffer'],
  ['아크볼', '트랙볼', 'arcball', 'trackball', '턴테이블', 'turntable', '오빗', 'orbit', '카메라조작'],
  ['공간해시', '공간해싱', 'spatialhash', 'spatialhashing', '이웃찾기', '이웃탐색', 'neighborsearch', '균일격자', 'uniformgrid'],
  ['모턴', '모턴순서', '모턴코드', 'morton', 'zorder', '지순서', '힐베르트', 'hilbert'],
  ['자동미분', 'autodiff', 'automaticdifferentiation', '역전파', 'backpropagation', 'backprop', '이원수', 'dualnumber', '미분가능'],
  ['다중격자', '멀티그리드', 'multigrid', 'v사이클', 'vcycle', 'fmg', '스무더', 'smoother'],
  ['심디', 'simd', '벡터화', 'vectorization', 'sse', 'avx', 'neon', '웹어셈블리', 'wasm', 'webassembly'],
  ['스레드', '쓰레드', 'thread', '멀티스레드', 'multithread', '웹워커', 'webworker', '병렬', 'parallel'],
  ['암달', 'amdahl', '구스타프슨', 'gustafson'],
  ['거짓공유', 'falsesharing', '데이터경쟁', '경쟁상태', 'datarace', 'racecondition'],
  ['aos', 'soa', '구조체배열', '배열구조체', '갈래별배열'],
]

interface Scored {
  hit: Hit
  score: number
  order: number
}

export function find(query: string): Hit[] {
  const whole = squeeze(query)
  const words = query.split(/\s+/).map(squeeze).filter(Boolean)
  const best = new Map<string, Scored>()
  const add = (list: Scored[], penalty: number) => {
    for (const h of list) {
      const key = `${h.hit.kind}/${h.hit.id}/${h.hit.at}/${h.hit.title}`
      const score = h.score - penalty
      if (score > (best.get(key)?.score ?? -Infinity)) best.set(key, { ...h, score })
    }
  }
  add(match(words, whole), 0)
  for (const names of SAME) {
    if (!names.includes(whole)) continue
    for (const other of names) if (other !== whole) add(match([other], other), 1)
  }
  return [...best.values()]
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .slice(0, 40)
    .map((h) => h.hit)
}

function match(words: string[], whole: string): Scored[] {
  if (!words.length) return []
  const hits: Scored[] = []

  for (const { c, title, all } of chapterRows) {
    if (!words.every((w) => all.includes(w))) continue
    const score = title === whole ? 200 : title.includes(whole) ? 150 : words.every((w) => title.includes(w)) ? 120 : 60
    hits.push({
      hit: { kind: 'chapter', id: c.id, title: c.title, sub: '장', ...excerpt(c.description ?? '', words) },
      score,
      order: chapters.get(c.id)!.order,
    })
  }
  for (const { t, name, all } of termRows) {
    if (!words.every((w) => all.includes(w))) continue
    hits.push({
      hit: {
        kind: 'term', id: t.id, at: t.step, title: t.term, sub: `용어 · ${chapters.get(t.id)!.title}`,
        text: t.mean, marks: [],
      },
      score: name === whole ? 190 : name.startsWith(whole) ? 140 : 100,
      order: chapters.get(t.id)!.order,
    })
  }
  for (const { s, head, text } of sectionRows) {
    if (!words.every((w) => head.includes(w) || text.includes(w))) continue
    let count = 0
    for (const w of words) for (let i = text.indexOf(w); i >= 0 && count < 12; i = text.indexOf(w, i + w.length)) count++
    const inHead = words.filter((w) => head.includes(w)).length
    const score = count * 2 + (inHead / words.length) * 60 + (text.includes(whole) ? 10 : 0)
    hits.push({
      hit: {
        kind: 'section', id: s.id, at: s.step ?? (s.head ? `h:${s.head}` : undefined),
        title: s.head || '들어가며', sub: chapters.get(s.id)!.title, ...excerpt(s.text, words),
      },
      score,
      order: chapters.get(s.id)!.order,
    })
  }
  return hits
}
