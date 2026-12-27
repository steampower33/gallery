// 글 속 코드 블록(<pre><code>)에 색을 입히는 아주 작은 강조기.
// 언어를 가리지 않고 주석, 문자열, 숫자, 키워드, 타입, 함수 호출만 구분한다 (TypeScript, WGSL, 의사 코드에 충분).
// 입력은 이미 HTML 이스케이프된 텍스트이므로 &lt; 같은 엔티티는 건드리지 않고 그대로 둔다.

const KEYWORDS = new Set(
  (
    'fn let var const struct return if else for while loop break continue switch case default discard ' +
    'function export import from type interface class new of in as extends implements readonly ' +
    'async await try catch throw typeof void null undefined true false this'
  ).split(' '),
)

// 내장 타입처럼 보이는 것: f32, u32, vec3f, mat4x4f, array, number, Float32Array ...
const TYPE = /^(?:[fiu](?:8|16|32|64)|bool|vec[234][fiuh]?|mat[234]x[234][fh]?|array|ptr|sampler|texture_\w+|number|string|boolean|[A-Z]\w*)$/

const TOKEN = new RegExp(
  [
    '(&quot;(?:(?!&quot;)[^\\n])*&quot;)', // 0 큰따옴표 문자열 (Markdown 변환기가 " 를 &quot; 로 바꾼다)
    '(&[a-z]+;|&#\\d+;)', // 1 엔티티: 그대로
    '(\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/)', // 2 주석
    '(\'(?:[^\'\\\\\\n]|\\\\.)*\'|"(?:[^"\\\\\\n]|\\\\.)*"|`(?:[^`\\\\]|\\\\.)*`)', // 3 문자열
    '(@\\w+)', // 4 WGSL 속성 (@vertex, @location ...)
    '(\\b\\d[\\d_]*(?:\\.\\d+)?(?:e[+-]?\\d+)?[fiu]?\\b|\\b0x[0-9a-fA-F]+\\b)', // 5 숫자
    '([A-Za-z_$][\\w$]*)(?=(\\s*\\()?)', // 6 식별자, 7 뒤에 ( 가 오는지
  ].join('|'),
  'g',
)

function highlightCode(code: string): string {
  return code.replace(TOKEN, (m, quoted, entity, comment, str, attr, num, ident, call) => {
    if (quoted) return `<span class="tok-s">${m}</span>`
    if (entity) return m
    if (comment) return `<span class="tok-c">${m}</span>`
    if (str) return `<span class="tok-s">${m}</span>`
    if (attr) return `<span class="tok-a">${m}</span>`
    if (num) return `<span class="tok-n">${m}</span>`
    if (ident) {
      if (KEYWORDS.has(ident)) return `<span class="tok-k">${m}</span>`
      if (TYPE.test(ident)) return `<span class="tok-t">${m}</span>`
      if (call !== undefined) return `<span class="tok-f">${m}</span>`
    }
    return m
  })
}

/** 글 HTML 안의 모든 <pre><code>…</code></pre> 내용에 색을 입힌다. */
export function highlightNotes(html: string): string {
  return html.replace(
    /(<pre><code[^>]*>)([\s\S]*?)(<\/code><\/pre>)/g,
    (_, open: string, code: string, close: string) => open + highlightCode(code) + close,
  )
}
