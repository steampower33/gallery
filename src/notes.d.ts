// notes.md 는 vite-plugin-notes.ts 가 HTML 조각 문자열로 바꿔 준다.
declare module '*.md' {
  const html: string
  export default html
}
// 찾기 색인. vite-plugin-search.ts 가 만든다.
declare module 'virtual:search-index' {
  const sections: import('./book/search').Section[]
  export default sections
}
