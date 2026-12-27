// 글의 문장을 "소리 내어 읽을 대본"으로 바꾼다. 음성 모델은 숫자와 약어를 글자 그대로 읽으므로
// (29,954개 → "이구구오사개"), 미리 한국어 읽기로 풀어 준다: 29,954개 → 이만 구천구백오십사 개.
//
//   1. lexicon.json 의 낱말을 읽기로 바꾼다 (SIMD → 심디)
//   2. 남은 대문자 약어와 홀로 선 알파벳을 글자 이름으로 (BVH → 비브이에이치, N → 엔)
//   3. 숫자를 한국어로. 개/번/배 같은 단위 앞의 99 이하는 고유어로 (2개 → 두 개), 나머지는 한자어로 (32바이트 → 삼십이 바이트)
//   4. 기호를 말로 (× → 곱하기, ~ → 에서, % → 퍼센트)
//
// 결과가 어색한 낱말은 lexicon.json 에 읽기를 추가한다. `npm run audio -- --dry` 로 대본만 뽑아 볼 수 있다.

import { readFileSync } from 'node:fs'

const lexicon = JSON.parse(readFileSync(new URL('./lexicon.json', import.meta.url), 'utf8'))
// 긴 낱말부터 바꿔야 "Bounding Volume Hierarchy" 가 "Bounding" 보다 먼저 잡힌다.
const lexiconEntries = Object.entries(lexicon).sort((a, b) => b[0].length - a[0].length)
const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const LETTERS = {
  A: '에이', B: '비', C: '씨', D: '디', E: '이', F: '에프', G: '지', H: '에이치', I: '아이', J: '제이', K: '케이', L: '엘', M: '엠',
  N: '엔', O: '오', P: '피', Q: '큐', R: '알', S: '에스', T: '티', U: '유', V: '브이', W: '더블유', X: '엑스', Y: '와이', Z: '지',
}
const spell = (word) => [...word.toUpperCase()].map((c) => LETTERS[c] ?? c).join('')

const DIGITS = ['영', '일', '이', '삼', '사', '오', '육', '칠', '팔', '구']

/** 1 ~ 9999 를 한자어로. 십/백/천 앞의 일은 읽지 않는다 (110 → 백십). */
function sinoGroup(n) {
  let out = ''
  for (const [div, unit] of [[1000, '천'], [100, '백'], [10, '십'], [1, '']]) {
    const d = Math.floor(n / div) % 10
    if (d) out += (d === 1 && unit ? '' : DIGITS[d]) + unit
  }
  return out
}

/** 0 이상의 정수를 한자어로. 만 단위로 띄어 읽는다 (29954 → 이만 구천구백오십사). */
export function sino(n) {
  if (n === 0) return '영'
  const parts = []
  for (const unit of ['', '만', '억', '조', '경']) {
    const group = n % 10000
    // 10000 은 "일만" 이 아니라 "만".
    if (group) parts.unshift((group === 1 && unit === '만' ? '' : sinoGroup(group)) + unit)
    n = Math.floor(n / 10000)
    if (!n) break
  }
  return parts.join(' ')
}

const NATIVE_ONES = ['', '한', '두', '세', '네', '다섯', '여섯', '일곱', '여덟', '아홉']
const NATIVE_TENS = ['', '열', '스물', '서른', '마흔', '쉰', '예순', '일흔', '여든', '아흔']

/** 1 ~ 99 를 단위 앞에 오는 고유어로 (2 → 두, 20 → 스무, 45 → 마흔다섯). */
function native(n) {
  if (n === 20) return '스무'
  return NATIVE_TENS[Math.floor(n / 10)] + NATIVE_ONES[n % 10]
}

// 고유어 수로 세는 단위. 뒤에 다른 낱말이 이어지는 경우(3개월, 2배열)는 제외한다.
const NATIVE_COUNTER = /^ ?(개(?!월|념|발|수)|번(?!호|지|역)|명(?!령)|배(?!열|치|경)|칸|줄(?!기)|쌍|가지|겹|마리|곳|군데|살(?!펴)|바퀴|묶음|무리(?!하)|덩어리|조각)/

// 수 바로 뒤에 붙여 읽는 말: 큰 수 단위, 조사, 차원/번째 같은 접미사.
const ATTACHED = /^(만|억|조|차원|번째|에서|에게|으로|이면|이다|이라|이고|였|인지|인|이|가|은|는|을|를|의|에|로|와|과|도|보다|까지|부터|쯤|씩)/

// 조사를 고칠 자리를 표시하는 임시 글자 (글에 나올 일이 없는 문자).
const PARTICLE_MARK = '\u0001'
const PAIRS = { 이: ['이', '가'], 가: ['이', '가'], 은: ['은', '는'], 는: ['은', '는'], 을: ['을', '를'], 를: ['을', '를'], 과: ['과', '와'], 와: ['과', '와'] }
/** 앞 글자에 받침이 있으면 이/은/을/과, 없으면 가/는/를/와. */
function fixParticle(last, particle) {
  const hasFinal = (last.charCodeAt(0) - 0xac00) % 28 !== 0
  return PAIRS[particle][hasFinal ? 0 : 1]
}

function readNumber(digits, fraction, rest) {
  // 0 으로 시작하는 수나 아주 긴 수는 자릿수대로 한 글자씩.
  if ((digits.length > 1 && digits.startsWith('0')) || digits.length > 16) return [...digits].map((d) => DIGITS[d]).join('')
  const n = Number(digits)
  if (fraction) return `${sino(n)} 점 ${[...fraction].map((d) => DIGITS[d]).join('')}`
  if (n >= 1 && n <= 99 && NATIVE_COUNTER.test(rest)) return native(n)
  return sino(n)
}

export function normalize(text) {
  let s = ` ${text} `

  // 영어 낱말을 한글 읽기로. 뒤에 조사가 붙어 있으면 띄우지 않고, 읽기의 받침에 맞게 조사를 고친다 (NaN이 → 낫 어 넘버가).
  const say = (reading) => (m, offset, whole) => {
    const rest = whole.slice(offset + m.length)
    return /^[가-힣]/.test(rest) ? ` ${reading}${PARTICLE_MARK}` : ` ${reading} `
  }
  for (const [term, reading] of lexiconEntries) {
    s = s.replace(new RegExp(`(?<![A-Za-z])${escapeRegExp(term)}(?![A-Za-z])`, 'g'), say(reading))
  }
  // 대문자 약어 (뒤에 숫자가 붙어도 된다: BVH4), 홀로 선 알파벳 한 글자 (N번, x축).
  s = s.replace(/(?<![A-Za-z])[A-Z]{2,6}(?![A-Za-z])/g, (m, o, w) => say(spell(m))(m, o, w))
  s = s.replace(/(?<![A-Za-z'’])[A-Za-z](?![A-Za-z'’])/g, (m, o, w) => say(spell(m))(m, o, w))
  s = s.replace(new RegExp(`([가-힣])${PARTICLE_MARK}(이|가|은|는|을|를|과|와)(?=[\\s,.!?)])`, 'g'), (_, last, particle) => last + fixParticle(last, particle))
  s = s.replaceAll(PARTICLE_MARK, '')

  s = s.replace(/(\d),(?=\d{3})/g, '$1') // 29,954 → 29954
  s = s.replace(/(\d)\s*[~∼]\s*(?=\d)/g, '$1에서 ') // 2~8 → 2에서 8
  s = s.replace(/([가-힣])\s*~\s*(?=[가-힣])/g, '$1에서 ') // 수십~백여
  s = s.replace(/\s*[×✕]\s*/g, ' 곱하기 ')
  s = s.replace(/(\d)\s*\/\s*/g, '$1 나누기 ')
  s = s.replace(/\s*%/g, ' 퍼센트')

  s = s.replace(/(\d+)(?:\.(\d+))?/g, (m, digits, fraction, offset) => {
    const rest = s.slice(offset + m.length)
    const reading = readNumber(digits, fraction, rest)
    // 만/억/조, 조사, 차원처럼 붙여 읽는 말 앞에서는 붙이고 (3만 → 삼만, 0이면 → 영이면), 나머지 낱말과는 띄운다 (32바이트 → 삼십이 바이트).
    return NATIVE_COUNTER.test(rest) || !ATTACHED.test(rest) ? `${reading} ` : reading
  })

  s = s
    .replace(/\s*(→|⇒|·|\/)\s*/g, ', ')
    .replace(/\s*=\s*/g, ', 즉 ')
    .replace(/([가-힣])-(?=\s*[가-힣])/g, '$1 ') // 광선-삼각형 → 광선 삼각형
    .replace(/\s*\+\s*/g, ' 더하기 ')
    .replace(/\s*&\s*/g, ' 앤드 ')
    .replace(/\s*∞\s*/g, ' 무한대 ')
    .replace(/[`*_#<>{}[\]|\\]/g, ' ')
    .replace(/\s+([,.!?):;])/g, '$1')
    .replace(/\(\s+/g, '(')
    .replace(/\s+/g, ' ')

  return s.trim()
}
