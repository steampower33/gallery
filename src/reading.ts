// 글에서 "소리 내어 읽을 것"을 뽑는 규칙. 두 곳이 똑같이 쓴다.
//   components/Reader.tsx        브라우저에서 읽어 줄 때
//   tools/tts/build-audio.mjs    오디오를 미리 만들 때
// 미리 만든 오디오는 문단 순서로 맞춰 재생하므로, 두 곳의 문단 목록이 같아야 한다. 규칙은 여기서만 고친다.

/** 읽을 문단들: 제목, 문단, 목록 항목. 표, 코드, 가운데 수식, 버튼 줄, 읽지 않기로 한 구역(::: silent)은 건너뛴다. root 는 글(article)을 품은 요소. */
export function readableBlocks(root: ParentNode): HTMLElement[] {
  const article = root.querySelector('article')
  if (!article) return []
  const blocks: HTMLElement[] = []
  for (const el of article.querySelectorAll<HTMLElement>('h2, h3, p, li')) {
    if (el.closest('pre, table, .try, .math, .silent')) continue
    // 문단을 품은 목록 항목은 그 문단 쪽에서 읽는다.
    if (el.tagName === 'LI' && [...el.children].some((c) => c.tagName === 'P')) continue
    if (spokenText(el)) blocks.push(el)
  }
  return blocks
}

/** 수식 기호의 읽는 법. */
const MATH_NAMES: Record<string, string> = {
  theta: '세타', pi: '파이', omega: '오메가', Omega: '오메가', alpha: '알파', beta: '베타', phi: '파이', lambda: '람다',
  cos: '코사인', sin: '사인', tan: '탄젠트', sqrt: '루트', propto: '비례', approx: '약', times: '곱하기', infty: '무한대',
  Delta: '델타', delta: '델타', gamma: '감마', epsilon: '엡실론', eta: '에타', mu: '뮤', tau: '타우', sigma: '시그마', nabla: '나블라',
}

/** 수식 안에서 한 낱말로 읽을 이름들. */
const MATH_WORDS = new Set(['log', 'ln', 'exp', 'det', 'max', 'min', 'sin', 'cos', 'tan', 'sqrt'])

/** 문단에서 읽을 글자만 남긴다: 수식은 TeX 원문을 풀어서, 코드 블록과 버튼과 안쪽 목록은 뺀다. */
export function spokenText(el: Element): string {
  const copy = el.cloneNode(true) as Element
  for (const skip of copy.querySelectorAll('pre, .math, button, ul, ol')) skip.remove()
  for (const math of copy.querySelectorAll('.katex')) {
    const tex = math.querySelector('annotation')?.textContent ?? ''
    const plain = tex
      .replace(/\\[,;:! ]/g, ' ')
      .replace(/\\(mathbf|mathrm|mathit|mathsf|text|operatorname)\b/g, ' ')
      .replace(/\\cdot\b/g, ' 내적 ') // 이 책에서 가운뎃점은 벡터의 내적에만 쓴다
      .replace(/\s-\s/g, ' 빼기 ')
      .replace(/\\([a-zA-Z]+)/g, (m, name: string) => (name in MATH_NAMES ? ` ${MATH_NAMES[name]} ` : m))
      .replace(/\\([a-zA-Z]+)/g, ' $1 ')
      .replace(/[{}_^\\]/g, ' ')
      // 붙어 있는 글자는 변수의 곱이다 (tD, oc). 함수 이름이 아니면 한 글자씩 읽는다.
      .replace(/[A-Za-z]{2,}/g, (word) => (MATH_WORDS.has(word) ? word : word.split('').join(' ')))
    // 뒤는 띄우지 않는다: 수식 바로 뒤에 붙은 조사(P를, N은)가 떨어지지 않게.
    math.replaceWith(` ${plain.trim()}`)
  }
  return (copy.textContent ?? '').replace(/\s+/g, ' ').trim()
}

/** 문장 단위로 자른다. 브라우저 내장 음성은 긴 문장을 통째로 넘기면 중간에 끊기는 경우가 있다. */
export function splitSentences(text: string): string[] {
  return text.split(/(?<=[.?!])\s+/).filter(Boolean)
}
