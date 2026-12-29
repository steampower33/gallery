import { createReadStream, existsSync, statSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join, normalize, resolve } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import notes from './vite-plugin-notes'
import search from './vite-plugin-search'

// 읽어주기 오디오는 별도 저장소(gallery-audio)에 있고, 배포된 사이트에서는 /gallery-audio/ 로 온다.
// 개발 서버와 미리보기 서버에서는 옆 폴더(../gallery-audio)의 파일을 같은 경로로 내준다.
// 오디오는 중간부터 재생(문단 이동)하므로 Range 요청에 답해야 한다.
function localAudio(): Plugin {
  const root = resolve(import.meta.dirname, '../gallery-audio')
  const serve = (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const name = normalize(decodeURIComponent((req.url ?? '').split('?')[0] ?? ''))
    const file = join(root, name)
    if (!name.endsWith('.mp3') || !file.startsWith(root) || !existsSync(file)) return next()
    const size = statSync(file).size
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '')
    const start = range?.[1] ? Number(range[1]) : 0
    const end = range?.[2] ? Math.min(Number(range[2]), size - 1) : size - 1
    res.writeHead(range ? 206 : 200, {
      'Content-Type': 'audio/mpeg',
      'Accept-Ranges': 'bytes',
      'Content-Length': end - start + 1,
      ...(range && { 'Content-Range': `bytes ${start}-${end}/${size}` }),
    })
    createReadStream(file, { start, end }).pipe(res)
  }
  return {
    name: 'gallery-local-audio',
    configureServer: (server) => void server.middlewares.use('/gallery-audio', serve),
    configurePreviewServer: (server) => void server.middlewares.use('/gallery-audio', serve),
  }
}

// GitHub Pages 프로젝트 사이트 경로: https://steampower33.github.io/gallery/
export default defineConfig({
  base: '/gallery/',
  plugins: [react(), notes(), search(), localAudio()],
  // 책(index.html)과 따로 도는 게임(game/index.html) 두 쪽을 만든다
  build: {
    rollupOptions: {
      input: { main: resolve(import.meta.dirname, 'index.html'), game: resolve(import.meta.dirname, 'game/index.html') },
    },
  },
})
