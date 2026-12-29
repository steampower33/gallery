// 렌더 그래프. 한 프레임을 이루는 패스들이 무엇을 읽고 쓰는지 적어 두면, 순서와 메모리와 장벽이 저절로 정해진다.
//   graph.ts  고르기, 수명, 겹쳐 놓기, 장벽 (글 끝에 실린다)
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { createDraw, type Draw } from '../_shared/draw'
import { compile, schedule, type Pass, type Plan, type Resource } from './graph'
import graphCode from './graph.ts?raw'
import notesHtml from './notes.md'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{code}}', () => escapeHtml(graphCode.trim()))

const values = {
  view: 0, // 0 쓰고 읽는 표, 1 메모리, 2 시간
  size: 1, // 0 HD, 1 FHD, 2 4K
  cull: 1,
  share: 1,
  reorder: 0,
  aside: 0,
  barrier: 0,
  ao: 1,
  bloom: 1,
  blur: 1,
  walk: 0,
}

export const params: readonly ParamDef[] = [
  { key: 'view', label: '보기 (0 쓰고 읽는 표 · 1 메모리 · 2 시간)', min: 0, max: 2, step: 1, value: values.view },
  { key: 'size', label: '화면 (0 1280×720 · 1 1920×1080 · 2 3840×2160)', min: 0, max: 2, step: 1, value: values.size },
  { key: 'cull', label: '안 쓰이는 패스 빼기', min: 0, max: 1, step: 1, value: values.cull },
  { key: 'share', label: '메모리 겹쳐 쓰기', min: 0, max: 1, step: 1, value: values.share },
  { key: 'reorder', label: '차례 바꾸기 (메모리를, 두 큐면 시간을 줄이게)', min: 0, max: 1, step: 1, value: values.reorder },
  { key: 'aside', label: '계산 큐를 따로 쓰기', min: 0, max: 1, step: 1, value: values.aside },
  { key: 'barrier', label: '장벽 보기', min: 0, max: 1, step: 1, value: values.barrier },
  { key: 'ao', label: '주변광 차폐', min: 0, max: 1, step: 1, value: values.ao },
  { key: 'bloom', label: '블룸', min: 0, max: 1, step: 1, value: values.bloom },
  { key: 'blur', label: '모션 블러', min: 0, max: 1, step: 1, value: values.blur },
  { key: 'walk', label: '차례대로 돌려 보기', min: 0, max: 1, step: 1, value: values.walk },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  frame: { cull: 0, walk: 1 }, // 한 프레임
  declare: { cull: 0 }, // 적어 두기만
  cull: {}, // 안 쓰이는 것
  toggle: { ao: 0 }, // 끄고 켜기
  life: { walk: 1 }, // 수명
  alias: { view: 1, share: 0 }, // 따로 두면
  share: { view: 1 }, // 겹쳐 쓰기
  order: { view: 1, reorder: 1 }, // 차례
  barrier: { barrier: 1 }, // 장벽
  time: { view: 2 }, // 시간
  aside: { view: 2, aside: 1, reorder: 1 }, // 옆에서 함께
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

const SIZES = [[1280, 720], [1920, 1080], [3840, 2160]] as const
const MB = 2 ** 20

/** 이 장이 다루는 한 프레임. 읽는 것과 쓰는 것만 적는다. */
export function makeFrame(): { passes: Pass[]; resources: Map<string, Resource> } {
  const [w, h] = SIZES[values.size]!
  const resources = new Map<string, Resource>()
  const texture = (name: string, bytes: number, scale = 1, more = 1) => (resources.set(name, { name, bytes: Math.ceil(((w * scale * h * scale) * bytes * more) / 65536) * 65536 }), name)
  resources.set('화면', { name: '화면', bytes: w * h * 4, outside: true })
  const shadow = '그림자 맵'
  resources.set(shadow, { name: shadow, bytes: 2048 * 2048 * 4 * 4 })
  const [depth, base, normal, motion] = [texture('깊이', 4), texture('바탕색', 4), texture('법선', 8), texture('움직임', 4)]
  const [raw, soft] = [texture('차폐', 1, 0.5), texture('다듬은 차폐', 1, 0.5)]
  const [light, sharp, tiles, blurred] = [texture('빛', 8), texture('다듬은 빛', 8), texture('빠른 타일', 4, 1 / 32), texture('번진 빛', 8)]
  const bloom = texture('블룸', 8, 0.5, 1.33)
  const cloud = texture('구름', 8)
  const [flat, check] = [texture('완성', 4), texture('법선 확인', 4)]
  const passes: Pass[] = [{ name: '그림자', reads: [], writes: [shadow], ms: 1.6 }, { name: '구름', reads: [], writes: [cloud], ms: 1.2, aside: true }, { name: 'G-버퍼', reads: [], writes: [depth, base, normal, motion], ms: 2.4 }]
  const pass = (name: string, reads: string[], writes: string[], ms: number, aside = false) => passes.push({ name, reads, writes, ms, aside })
  pass('차폐', [depth, normal], [raw], 1.1, true)
  pass('차폐 다듬기', [raw, depth], [soft], 0.4, true)
  pass('법선 확인', [normal], [check], 0.2)
  pass('빛', [shadow, depth, base, normal, ...(values.ao === 1 ? [soft] : [])], [light], 1.7)
  pass('반투명·구름', [depth, shadow, cloud, light], [light], 0.9)
  pass('시간 모으기', [light, motion, depth], [sharp], 0.7)
  if (values.blur === 1) {
    pass('빠른 타일', [motion], [tiles], 0.2, true)
    pass('모션 블러', [sharp, motion, depth, tiles], [blurred], 0.8)
  }
  const last = values.blur === 1 ? blurred : sharp
  pass('블룸', [last], [bloom], 0.6)
  pass('톤 매핑', values.bloom === 1 ? [last, bloom] : [last], [flat], 0.3)
  pass('내보내기', [flat], ['화면'], 0.2)
  return { passes, resources }
}

const DIM = [0.55, 0.59, 0.69] as const
const FAINT = [0.13, 0.15, 0.21] as const
const TEXT = [0.9, 0.91, 0.94] as const
const WRITE = [1, 0.62, 0.35] as const
const READ = [0.45, 0.7, 1] as const
const GOLD = [1, 0.82, 0.4] as const
const TONES: [number, number, number][] = [[0.38, 0.55, 0.92], [0.3, 0.68, 0.62], [0.88, 0.5, 0.42], [0.62, 0.48, 0.88], [0.85, 0.68, 0.32], [0.45, 0.72, 0.4], [0.86, 0.46, 0.66], [0.42, 0.62, 0.72]]

let draw: Draw | null = null
let key = ''
let plan: Plan | null = null
let frameData: ReturnType<typeof makeFrame> | null = null

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  draw = createDraw(canvas, device, gpu)
  key = ''
}

const rect = (d: Draw, x: number, y: number, w: number, h: number, c: readonly [number, number, number]) => d.fill([x, y, x + w, y, x + w, y + h, x, y + h], [...c])
const tone = (i: number, k = 1): [number, number, number] => TONES[i % TONES.length]!.map((v) => v * k) as [number, number, number]
const size = (b: number) => (b / MB >= 10 ? Math.round(b / MB).toString() : (b / MB).toFixed(1)) + 'MB'

/** 휴대폰의 낮은 그림 칸에서 쓰는 짧은 이름 */
const SHORT: Record<string, string> = { '차폐 다듬기': '다듬기', '반투명·구름': '반투명', '시간 모으기': '모으기', '모션 블러': '모션', '톤 매핑': '톤', '빠른 타일': '타일', 내보내기: '끝' }

export function frame(time: number): void {
  if (!draw) return
  const d = draw
  const now = JSON.stringify(values)
  if (now !== key) {
    key = now
    frameData = makeFrame()
    plan = compile(frameData.passes, frameData.resources, { cull: values.cull === 1, share: values.share === 1, reorder: values.reorder === 1, aside: values.aside === 1 })
  }
  const [p, f] = [plan!, frameData!]
  const names = [...f.resources.keys()].filter((r) => r !== '화면')
  const u = d.dpr
  const narrow = d.w < 620 * u
  const top = (d.compact ? 66 : narrow ? 74 : 86) * u
  // 돌려 보기: 0.6초에 한 패스
  const at = values.walk === 1 ? Math.floor(time / 0.7) % (p.order.length + 2) : -1
  d.begin()

  const columns = values.view === 2 ? [] : [...p.order]
  const left = (narrow ? 66 : 112) * u
  const right = d.w - 14 * u
  const cw = (right - left) / Math.max(1, columns.length)
  const x = (i: number) => left + i * cw
  const heading = (i: number, name: string, on: boolean) => {
    // 좁으면 두 줄로 어긋나게 놓는다
    const y = top + (cw < 74 * u ? (i % 2) * (d.compact ? 11 : 15) * u : 7 * u)
    d.label(x(i) + cw / 2, y, d.compact ? (SHORT[name] ?? name) : name, on ? [...GOLD] : [...TEXT])
  }

  if (values.view === 0) {
    const rows = names.filter((r) => p.life.has(r))
    const y0 = top + (d.compact ? 19 : 32) * u
    const rh = Math.min(34 * u, (d.h - y0 - (d.compact ? 4 : 46) * u) / (rows.length + 1))
    columns.forEach((c, i) => {
      if (i === at) rect(d, x(i), top - 12 * u, cw, d.h - top - (d.compact ? 0 : 24) * u, [0.12, 0.13, 0.17])
      else if (i % 2 === 1) rect(d, x(i), y0, cw, rh * (rows.length + 1), [0.052, 0.058, 0.085])
      heading(i, c.name, i === at)
    })
    ;[...rows, '화면'].forEach((r, k) => {
      const y = y0 + (k + 0.5) * rh
      const l = p.life.get(r)
      const live = at >= 0 && l && at >= l.first && at <= l.last
      d.label(left - 10 * u, y, r, live ? [...GOLD] : r === '화면' ? [...GOLD] : [...DIM], 'r')
      d.line(left, y, right, y, [...FAINT], 1)
      if (!l) return
      // 수명
      rect(d, x(l.first) + cw * 0.5, y - rh * 0.17, (l.last - l.first) * cw, rh * 0.34, tone(k, at < 0 || live ? 0.55 : 0.25))
      columns.forEach((c, i) => {
        const s = Math.min(rh * 0.3, 8 * u)
        const px = x(i) + cw / 2
        const on = at < 0 || i <= at ? 1 : 0.35
        if (c.writes.includes(r)) rect(d, px - s, y - s, s * 2, s * 2, WRITE.map((v) => v * on) as [number, number, number])
        if (c.reads.includes(r)) d.circle(px, y, (c.writes.includes(r) ? 0.55 : 0.85) * (s / u), READ.map((v) => v * on) as [number, number, number])
      })
      if (values.barrier === 1)
        p.barriers.filter((b) => b.resource === r).forEach((b) => {
          const bx = x(b.before) + (b.what === '자리 넘기기' ? 3 * u : 0)
          d.line(bx, y - rh * 0.42, bx, y + rh * 0.42, b.what === '자리 넘기기' ? [0.95, 0.45, 0.9] : [1, 0.95, 0.6], 3)
        })
    })
    if (!d.compact) {
      const ly = d.h - 22 * u
      rect(d, left, ly - 6 * u, 12 * u, 12 * u, WRITE)
      d.label(left + 18 * u, ly, '쓴다', [...TEXT], 'l')
      d.circle(left + 66 * u, ly, 6, [...READ])
      d.label(left + 78 * u, ly, '읽는다', [...TEXT], 'l')
      if (values.barrier === 1) {
        d.line(left + 140 * u, ly - 8 * u, left + 140 * u, ly + 8 * u, [1, 0.95, 0.6], 3)
        d.label(left + 148 * u, ly, `장벽 ${p.barriers.length}개`, [...TEXT], 'l')
      } else if (values.cull === 1 && p.dropped.length > 0) d.label(left + 134 * u, ly, `뺀 패스: ${p.dropped.map((q) => q.name).join(', ')}`, [1, 0.6, 0.5], 'l')
    }
  } else if (values.view === 1) {
    // 가로는 때, 세로는 메모리의 자리
    const y0 = top + 30 * u
    const y1 = d.h - 40 * u
    const H = y1 - y0
    const scale = H / p.separate
    columns.forEach((c, i) => {
      if (i % 2 === 1) rect(d, x(i), y0, cw, H, [0.052, 0.058, 0.085])
      heading(i, c.name, false)
    })
    names.forEach((r, k) => {
      const l = p.life.get(r)
      const o = p.place.get(r)
      if (!l || o === undefined) return
      const b = f.resources.get(r)!.bytes
      const [px, py, w, h] = [x(l.first), y1 - (o + b) * scale, (l.last - l.first + 1) * cw, b * scale]
      if (values.share === 0) rect(d, left, py + u, right - left, h - 2 * u, tone(k, 0.16)) // 쓰지 않는 때에도 차지한다
      rect(d, px + 1.5 * u, py + u, w - 3 * u, Math.max(u, h - 2 * u), tone(k, 0.72))
      if (h > 13 * u && w > 40 * u) d.label(px + w / 2, py + h / 2, w > 110 * u ? `${r} ${size(b)}` : r, [1, 1, 1])
    })
    d.line(left, y1 - p.separate * scale, right, y1 - p.separate * scale, [...DIM], 1.5)
    d.label(left - 8 * u, y1 - p.separate * scale, size(p.separate), [...DIM], 'r')
    if (values.share === 1) {
      d.line(left, y1 - p.peak * scale, right, y1 - p.peak * scale, [...GOLD], 2.5)
      d.label(left - 8 * u, y1 - p.peak * scale, size(p.peak), [...GOLD], 'r')
    }
    d.label((left + right) / 2, y1 + 20 * u, values.share === 1 ? `따로 두면 ${size(p.separate)} → 겹쳐 쓰면 ${size(p.peak)}` : `저마다 따로: ${size(p.separate)}`, values.share === 1 ? [...GOLD] : [...TEXT])
  } else {
    const s = schedule(p.order, values.aside === 1)
    const one = schedule(p.order, false).total
    const x0 = (narrow ? 58 : 90) * u
    const sx = (d.w - x0 - 24 * u) / one
    const lanes = values.aside === 1 ? 2 : 1
    const lh = Math.min(92 * u, (d.h - top - 100 * u) / 2)
    const y0 = top + 34 * u
    for (let t = 0; t <= one; t += 2) {
      d.line(x0 + t * sx, y0 - 8 * u, x0 + t * sx, y0 + 2 * lh + 16 * u, [...FAINT], 1)
      d.label(x0 + t * sx, y0 + 2 * lh + 28 * u, `${t}ms`, [...DIM])
    }
    ;['그리기 큐', '계산 큐'].slice(0, lanes).forEach((n, k) => d.label(x0 - 8 * u, y0 + (k + 0.5) * lh, n, [...DIM], 'r'))
    p.order.forEach((q, i) => {
      const lane = values.aside === 1 && q.aside ? 1 : 0
      const [px, py, w] = [x0 + s.start[i]! * sx, y0 + lane * lh + 4 * u, q.ms * sx]
      rect(d, px + u, py, w - 2 * u, lh - 8 * u, tone(q.aside ? 1 : 0, q.aside ? 0.85 : 0.5 + (i % 2) * 0.14))
      if (w > 34 * u) d.label(px + w / 2, py + lh / 2 - 4 * u + (w < 80 * u ? ((i % 3) - 1) * 20 * u : 0), q.name, [1, 1, 1])
    })
    d.line(x0 + s.total * sx, y0 - 10 * u, x0 + s.total * sx, y0 + 2 * lh + 10 * u, [...GOLD], 2.5)
    d.label(x0 + s.total * sx, y0 - 20 * u, `${s.total.toFixed(1)}ms`, [...GOLD])
  }

  // 머리글
  const [w, h] = SIZES[values.size]!
  d.label(12 * u, (d.compact ? 50 : 56) * u, `패스 ${p.order.length}개${p.dropped.length > 0 ? ` (뺀 것 ${p.dropped.length})` : ''} · 자원 ${p.place.size}개 · ${w}×${h}`, [...DIM], 'l')
  d.end()
}

export function dispose(): void {
  draw?.dispose()
  draw = null
}
