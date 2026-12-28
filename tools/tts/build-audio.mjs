// 장의 글(notes.md)을 읽어주기 오디오로 만든다. PC 에서 직접 돌리고 결과를 커밋한다 (CI 에서는 돌지 않는다).
//
//   npm run audio              글이 바뀐 장만 다시 만든다
//   npm run audio -- bvh       그 장만
//   npm run audio -- --dry     오디오는 만들지 않고 대본만 뽑는다 (.tts/transcripts/<id>.txt)
//
// 장마다 나오는 것:
//   ../gallery-audio/<id>.<해시>.mp3   장 전체를 이어 붙인 오디오. 별도 저장소(gallery-audio)이고 따로 커밋해서 올린다
//   src/works/<id>/audio.json       문단별 [시작, 끝] 초. 화면이 읽는 문단을 강조하고 눌러서 이동하는 데 쓴다
//
// 문단 음성은 대본의 해시로 .tts/cache/ 에 남으므로, 글을 고치면 바뀐 문단만 새로 만든다.
// 처음 한 번은 `npm run audio:setup` 으로 모델을 받아야 한다.

import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { JSDOM } from 'jsdom'
import { readableBlocks, spokenText } from '../../src/reading.ts'
import { renderNotes } from '../../vite-plugin-notes.ts'
import { normalize } from './normalize.mjs'

const ROOT = resolve(import.meta.dirname, '../..')
const TTS = join(ROOT, '.tts')
const WORKS = join(ROOT, 'src/works')
const config = JSON.parse(readFileSync(join(import.meta.dirname, 'config.json'), 'utf8'))
// 오디오는 이 저장소에 넣지 않는다 (글을 고칠 때마다 수 MB 파일이 기록에 쌓인다). 옆 폴더의 gallery-audio 저장소에 둔다.
const AUDIO = resolve(ROOT, config.audioDir)
mkdirSync(AUDIO, { recursive: true })

// 문단 뒤에 두는 쉼 (초). 제목 뒤는 조금 길게, 목록 항목 사이는 짧게.
const GAP = { H2: 0.8, H3: 0.7, P: 0.5, LI: 0.35 }

const sha = (text) => createHash('sha1').update(text).digest('hex')
const args = process.argv.slice(2)
const dry = args.includes('--dry')
const only = args.filter((a) => !a.startsWith('--'))

const ids = readdirSync(WORKS).filter((id) => existsSync(join(WORKS, id, 'notes.md')))
const unknown = only.filter((id) => !ids.includes(id))
if (unknown.length) throw new Error(`글이 없는 장: ${unknown.join(', ')}`)

mkdirSync(join(TTS, 'transcripts'), { recursive: true })
const jobs = []

for (const id of only.length ? only : ids) {
  const html = renderNotes(readFileSync(join(WORKS, id, 'notes.md'), 'utf8'))
  const { document } = new JSDOM(`<article>${html}</article>`).window
  const blocks = readableBlocks(document).map((el) => {
    const original = spokenText(el)
    const text = normalize(original)
    // 목소리나 속도를 바꾸면 해시가 달라져 전부 새로 만든다.
    const hash = sha(`${config.voice}|${config.speed}|${config.steps}|${text}`).slice(0, 20)
    return { original, text, gap: GAP[el.tagName] ?? 0.5, wav: join(TTS, 'cache', `${hash}.wav`) }
  })

  // 대본: 원문과 달라진 문단은 원문을 같이 적어 무엇이 바뀌었는지 볼 수 있게 한다.
  const transcript = blocks.map((b) => (b.text === b.original ? b.text : `${b.text}\n    ← ${b.original}`)).join('\n\n')
  writeFileSync(join(TTS, 'transcripts', `${id}.txt`), transcript + '\n')

  const key = sha(blocks.map((b) => `${b.wav}:${b.gap}`).join('\n')).slice(0, 8)
  const file = `${id}.${key}.mp3`
  const manifestPath = join(WORKS, id, 'audio.json')
  const current = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : null
  const fresh = current?.file === file && existsSync(join(AUDIO, file))
  console.log(`${id}: 문단 ${blocks.length}개, ${fresh ? '최신' : current ? '글이 바뀜' : '오디오 없음'}`)
  if (!fresh) jobs.push({ id, file, manifestPath, blocks })
}

if (dry) {
  console.log(`\n대본: ${join(TTS, 'transcripts')}`)
  process.exit(0)
}
if (!jobs.length) process.exit(0)

const python = [join(TTS, 'venv/Scripts/python.exe'), join(TTS, 'venv/bin/python')].find(existsSync)
if (!python) throw new Error('.tts/venv 가 없다. 먼저 `npm run audio:setup` 을 실행한다.')

// 두 장을 나란히 만들어도 서로 덮어쓰지 않게 작업마다 이름을 달리한다.
const jobPath = join(TTS, `job-${process.pid}.json`)
writeFileSync(
  jobPath,
  JSON.stringify({
    supertonic: join(TTS, 'supertonic'),
    ...config,
    chapters: jobs.map((j) => ({
      out: join(AUDIO, j.file),
      timings: join(TTS, 'timings', `${j.id}.json`),
      blocks: j.blocks.map(({ wav, text, gap }) => ({ wav, text, gap })),
    })),
  }),
)
const run = spawnSync(python, [join(import.meta.dirname, 'synth.py'), jobPath], { stdio: 'inherit' })
rmSync(jobPath, { force: true })
if (run.status !== 0) throw new Error('음성 생성 실패')

for (const job of jobs) {
  const timings = JSON.parse(readFileSync(join(TTS, 'timings', `${job.id}.json`), 'utf8'))
  writeFileSync(
    job.manifestPath,
    JSON.stringify({ file: job.file, voice: config.voice, duration: timings.duration, blocks: timings.blocks }) + '\n',
  )
  // 이 장의 예전 오디오는 지운다.
  for (const old of readdirSync(AUDIO)) {
    if (old.startsWith(`${job.id}.`) && old.endsWith('.mp3') && old !== job.file) rmSync(join(AUDIO, old))
  }
}
