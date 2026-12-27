// notes.md 는 vite-plugin-notes.ts 가 HTML 조각 문자열로 바꿔 준다.
declare module '*.md' {
  const html: string
  export default html
}
