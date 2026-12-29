// 폭풍오리: 화면, 조작, 기록을 묶어 게임을 돌린다. 규칙은 sim.ts, 탄막은 stages.ts.

import { checkWebGPUSupport, createGpuSession } from '../gpu/device'
import * as audio from './audio'
import { PLANE, Renderer, type Drop, type Look, type Toy } from './renderer'
import { AREA, Game, RECOVER, SHIELD, STEP, WINDOW, type Input, type Kind, type Mode } from './sim'
import { STAGES } from './stages'
import './style.css'

const canvas = document.querySelector<HTMLCanvasElement>('#view')!
const ui = document.querySelector<HTMLDivElement>('#ui')!
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0.25 : 1

// ---- 기록 ----
interface Save { open: number; best: (number | null)[]; deaths: number[]; storm: number; muted: boolean }
const KEY = 'gallery-storm-duck-v1'
const save: Save = { open: 0, best: STAGES.map(() => null), deaths: STAGES.map(() => 0), storm: 0, muted: false }
try {
  const old = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Save>
  if (typeof old.open === 'number') save.open = Math.max(0, Math.min(STAGES.length - 1, old.open))
  if (typeof old.storm === 'number') save.storm = old.storm
  STAGES.forEach((_, i) => {
    const [b, d] = [old.best?.[i], old.deaths?.[i]]
    if (typeof b === 'number') save.best[i] = b
    if (typeof d === 'number') save.deaths[i] = d
  })
  save.muted = old.muted === true
} catch { /* 기록을 못 읽으면 처음부터 */ }
const keep = () => {
  try { localStorage.setItem(KEY, JSON.stringify(save)) } catch { /* 저장이 막힌 브라우저 */ }
}
audio.mute(save.muted)

// ---- 화면의 글자 ----
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  e.innerHTML = html
  return e
}
const ICON = {
  on: '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9zM16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/></svg>',
  off: '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9zM17 9.5l5 5M22 9.5l-5 5"/></svg>',
  pause: '<svg viewBox="0 0 24 24"><path d="M8 5v14M16 5v14"/></svg>',
}
const hud = el('div', 'hud')
hud.hidden = true
const top = el('div', 'top', '<b></b><div class="bar"><u></u><i></i></div>')
const [nameText, bar] = [top.querySelector('b')!, top.querySelector<HTMLDivElement>('.bar')!]
const [barLag, barNow] = [bar.querySelector('u')!, bar.querySelector('i')!]
const info = el('div', 'info')
const pauseButton = el('button', 'corner', ICON.pause)
pauseButton.id = 'pause'
pauseButton.ariaLabel = '일시 정지'
const hitButton = el('button', 'hit', '받아치기')
hitButton.tabIndex = -1
hud.append(top, info, pauseButton, hitButton)
const muteButton = el('button', 'corner')
muteButton.id = 'mute'
const panel = el('div')
ui.append(hud, panel, muteButton)
const showMute = () => {
  muteButton.innerHTML = save.muted ? ICON.off : ICON.on
  muteButton.ariaLabel = save.muted ? '소리 켜기' : '소리 끄기'
}
showMute()
const toggleMute = () => {
  save.muted = !save.muted
  audio.wake()
  audio.mute(save.muted)
  showMute()
  keep()
}
muteButton.onclick = () => {
  toggleMute()
  muteButton.blur()
}

const clockText = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`
const pop = (text: string, x: number, z: number, big = false) => {
  const p = renderer!.project(x, z)
  const e = el('div', big ? 'pop big' : 'pop', text)
  e.style.left = `${p.x * 100}%`
  e.style.top = `${p.y * 100 - 7}%`
  hud.append(e)
  setTimeout(() => e.remove(), 650)
}
const cry = (text: string, small: string) => {
  hud.querySelector('.cry')?.remove()
  const e = el('div', 'cry', `<b>${text}</b><span>${small}</span>`)
  hud.append(e)
  setTimeout(() => e.remove(), 1750)
}

// ---- 상태 ----
type Page = 'title' | 'play' | 'pause' | 'dead' | 'won' | 'end'
let page: Page = 'title'
let renderer: Renderer | null = null
let game = new Game('boss', save.open)
let picked = save.open
let tries = 1
let primary: (() => void) | null = null // 스페이스나 엔터로 누르는 것
let ready = 0 // 이 시각 전에는 다시 시작을 받지 않는다 (잘못 누름 막기)
let resume = 0

const LOOKS: Look[] = [
  { deep: [0.012, 0.035, 0.085], glow: [0.9, 0.36, 0.26], swell: 0.75 },
  { deep: [0.006, 0.05, 0.075], glow: [0.2, 0.75, 0.6], swell: 0.85 },
  { deep: [0.03, 0.016, 0.09], glow: [0.55, 0.36, 1], swell: 0.95 },
  { deep: [0.035, 0.012, 0.05], glow: [0.95, 0.25, 0.6], swell: 1.05 },
  { deep: [0.006, 0.012, 0.035], glow: [0.95, 0.16, 0.1], swell: 1.2 },
]
const look: Look = { ...LOOKS[picked]!, deep: [...LOOKS[picked]!.deep], glow: [...LOOKS[picked]!.glow] }

const setPage = (p: Page, cls: string, html: string) => {
  page = p
  panel.className = cls
  panel.innerHTML = html
  panel.hidden = !html
  document.body.classList.toggle('play', p === 'play')
  hud.hidden = p === 'title' || p === 'end'
  muteButton.hidden = false
}
const on = (id: string, f: () => void) => {
  const b = panel.querySelector<HTMLButtonElement>(id)
  if (b) b.onclick = () => {
    audio.wake()
    audio.sound('click')
    f()
  }
}

function title(): void {
  audio.stop()
  game = new Game('boss', picked)
  const chips = STAGES.map((s, i) => {
    const open = i <= save.open
    const best = save.best[i]
    return `<button class="chip${i === picked ? ' on' : ''}" data-i="${i}" ${open ? '' : 'disabled'} aria-label="${i + 1}단계 ${open ? s.name : '잠김'}">${open ? i + 1 : '🔒'}<small>${best != null ? clockText(best) : open ? '도전 중' : ''}</small></button>`
  }).join('')
  const touch = document.body.classList.contains('touch')
  setPage('title', 'panel title', `
    <div class="head"><h1>폭풍오리</h1><p class="sub">한 번 맞으면 끝. 금빛만 받아쳐라.</p></div>
    <div class="foot">
      <div class="row">${chips}</div>
      <button class="go" id="go">${picked + 1}단계 ${STAGES[picked]!.name}</button>
      <button class="alt" id="storm">끝없는 폭풍${save.storm ? ` · 최고 ${save.storm.toLocaleString()}점` : ''}</button>
      <p class="how">${touch
        ? '한 손가락으로 끌어 피하고, <b>다른 손가락으로 톡</b> 쳐서 금빛 탄을 받아칩니다.'
        : '<b>마우스</b>로 피하고 <b>클릭</b>으로 받아치기, 또는 <b>방향키</b>와 <b>스페이스</b>.'}
        <br>금빛을 받아쳐야만 보스가 다칩니다. 늦게 칠수록 두 배로 아픕니다.</p>
    </div>`)
  panel.querySelectorAll<HTMLButtonElement>('.chip').forEach((c) => (c.onclick = () => {
    picked = Number(c.dataset.i)
    audio.wake()
    audio.sound('click')
    title()
  }))
  const go = () => begin('boss', picked, true)
  on('#go', go)
  on('#storm', () => begin('endless', 0, true))
  primary = go
}

function begin(mode: Mode, stage: number, fresh: boolean): void {
  audio.wake()
  if (fresh) tries = 1
  if (mode === 'boss') picked = stage
  game = new Game(mode, stage)
  game.start()
  goal = { x: 0, z: 4.6 }
  if (pointer === 'mouse' && mouse) goal = mouse
  parts.length = 0
  punch = flash = freeze = slow = 0
  setPage('play', '', '')
  primary = null
  hud.classList.toggle('storm', mode === 'endless')
  bar.querySelectorAll('s').forEach((s) => s.remove())
  const n = STAGES[stage]!.phases.length
  for (let i = 1; i < n; i++) {
    const s = el('s')
    s.style.left = `${(i / n) * 100}%`
    bar.append(s)
  }
  shown = ''
  if (fresh) cry(mode === 'boss' ? STAGES[stage]!.title : '끝없는 폭풍', mode === 'boss' ? STAGES[stage]!.tip : '무늬가 바뀔 때마다 점점 빨라집니다')
  audio.play(STAGES[stage]!.tempo, stage * 2)
}
const again = () => {
  if (performance.now() < ready) return
  tries++
  begin(game.mode, game.mode === 'boss' ? game.stage : 0, false)
}

const TAUNT = ['꿀꺽.', '가라앉았다.', '삐약….', '파도에 먹혔다.', '아직 멀었다.', '물 많이 먹었다.']
function dead(): void {
  const boss = game.mode === 'boss'
  let html: string
  if (boss) {
    const left = game.boss.hp / game.boss.max
    html = `<h2>${left <= 0.15 ? '딱 한 끗.' : TAUNT[tries % TAUNT.length]}</h2>
      <div class="left"><p class="sub">남은 체력 ${Math.ceil(left * 100)}%</p><div class="bar"><i style="transform:scaleX(${left})"></i></div></div>
      <p>${tries}번째 도전 · ${clockText(game.time)} 버팀</p>`
  } else {
    const record = game.score > save.storm
    if (record) {
      save.storm = game.score
      keep()
    }
    html = `<h2>${game.score.toLocaleString()}점</h2><p class="${record ? 'new' : ''}">${record ? '최고 기록!' : `최고 ${save.storm.toLocaleString()}점`}</p>
      <div class="stats"><b>${clockText(game.time)}</b><b>${game.parries}</b><b>${game.best}</b><span>버틴 시간</span><span>받아치기</span><span>최고 연속</span></div>`
  }
  setPage('dead', 'panel shade', `${html}<button class="go" id="again">다시</button><button class="alt" id="home">처음으로</button><p class="how">화면 아무 데나 눌러도 다시 시작합니다</p>`)
  on('#again', again)
  on('#home', title)
  primary = again
  ready = performance.now() + 150
}
function won(): void {
  const i = game.stage
  const old = save.best[i]
  const record = old == null || game.time < old
  if (record) save.best[i] = Math.round(game.time * 10) / 10
  const last = i === STAGES.length - 1
  save.open = Math.max(save.open, Math.min(STAGES.length - 1, i + 1))
  keep()
  const sum = save.deaths.reduce((a, b) => a + b, 0)
  setPage(last ? 'end' : 'won', 'panel shade', `
    <h2>${last ? '바다가 잠잠해졌다' : '격파!'}</h2>
    <p class="${record ? 'new' : ''}">${record ? '최고 기록!' : `최고 ${clockText(old)}`}</p>
    <div class="stats"><b>${clockText(game.time)}</b><b>${game.perfects}/${game.parries}</b><b>${tries}</b><span>시간</span><span>완벽/받아치기</span><span>번째 도전</span></div>
    ${last ? `<p>모두 ${sum.toLocaleString()}번 가라앉고, 결국 해냈습니다.<br>이제 끝없는 폭풍이 기다립니다.</p><button class="go" id="next">끝없는 폭풍</button>` : `<button class="go" id="next">다음: ${STAGES[i + 1]!.name}</button>`}
    <button class="alt" id="again">기록 다시 재기</button><button class="alt" id="home">처음으로</button>`)
  const next = last ? () => begin('endless', 0, true) : () => begin('boss', i + 1, true)
  on('#next', next)
  on('#again', () => begin('boss', i, true))
  picked = save.open
  on('#home', title)
  primary = () => performance.now() > ready && next()
  ready = performance.now() + 500
}
function pause(): void {
  if (page !== 'play' || game.state !== 'play') return
  resume = 0
  setPage('pause', 'panel shade', '<h2>멈춤</h2><button class="go" id="on">이어 하기</button><button class="alt" id="again">처음부터 다시</button><button class="alt" id="home">처음으로</button>')
  audio.muffle(true)
  const go = () => {
    setPage('play', '', '')
    primary = null
    // 바로 풀리면 억울하게 죽으니 잠깐 숨 고를 틈을 준다
    resume = 0.9
    cry('준비', '')
    audio.muffle(false)
  }
  on('#on', go)
  on('#again', () => begin(game.mode, game.mode === 'boss' ? game.stage : 0, false))
  on('#home', title)
  primary = go
}
pauseButton.onclick = pause

// ---- 조작 ----
let pointer: 'mouse' | 'touch' | 'keys' = matchMedia('(pointer: coarse)').matches ? 'touch' : 'mouse'
document.body.classList.add(pointer)
let goal = { x: 0, z: 4.6 }
let mouse: { x: number; z: number } | null = null
let drag: { id: number; x: number; y: number } | null = null
let press = 0 // 눌린 받아치기를 잠깐 기억한다 (다시 칠 수 있을 때 바로 나가게)
const keys = new Set<string>()
const use = (p: typeof pointer) => {
  if (p === pointer) return
  document.body.classList.remove(pointer)
  document.body.classList.add(p)
  pointer = p
}
const spot = (e: PointerEvent) => renderer!.pick(e.clientX / innerWidth, e.clientY / innerHeight)
const hit = () => {
  press = 0.07
  hitButton.classList.add('down')
  setTimeout(() => hitButton.classList.remove('down'), 90)
}
canvas.addEventListener('pointerdown', (e) => {
  e.preventDefault()
  if (!renderer) return
  audio.wake()
  if (e.pointerType === 'mouse') {
    use('mouse')
    mouse = goal = spot(e)
    if (page === 'play') hit()
    return
  }
  use('touch')
  if (page !== 'play') return
  if (drag) return hit()
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY }
})
// 판이 덮고 있어도 (글자는 눌림을 지나 보낸다) 아무 데나 누르면 다시 시작
addEventListener('pointerdown', (e) => {
  if (page !== 'dead' || (e.target as Element).closest('button')) return
  if (performance.now() < ready) return
  audio.wake()
  again()
  if (e.pointerType !== 'mouse') drag = { id: e.pointerId, x: e.clientX, y: e.clientY }
}, true)
hitButton.addEventListener('pointerdown', (e) => {
  e.preventDefault()
  if (page === 'play') hit()
})
addEventListener('pointermove', (e) => {
  if (!renderer) return
  if (e.pointerType === 'mouse') {
    if (e.movementX || e.movementY || pointer === 'mouse') {
      use('mouse')
      mouse = goal = spot(e)
    }
    return
  }
  if (!drag || e.pointerId !== drag.id) return
  const now = spot(e)
  const old = renderer.pick(drag.x / innerWidth, drag.y / innerHeight)
  // 손가락보다 조금 더 움직여 손목만으로 끝에서 끝까지 간다
  goal = {
    x: Math.max(-AREA.x, Math.min(AREA.x, goal.x + (now.x - old.x) * 1.3)),
    z: Math.max(AREA.top, Math.min(AREA.bottom, goal.z + (now.z - old.z) * 1.3)),
  }
  drag.x = e.clientX
  drag.y = e.clientY
})
const lift = (e: PointerEvent) => {
  if (drag?.id === e.pointerId) drag = null
}
addEventListener('pointerup', lift)
addEventListener('pointercancel', lift)
addEventListener('contextmenu', (e) => e.preventDefault())
addEventListener('keydown', (e) => {
  if (e.code === 'KeyM' && !e.repeat) return toggleMute()
  if (e.code === 'Escape' || e.code === 'KeyP') return e.repeat ? undefined : page === 'play' ? pause() : page === 'pause' ? primary?.() : undefined
  const go = e.code === 'Space' || e.code === 'Enter'
  if (page === 'play') {
    if (/^(Arrow|Key[WASDZJ]|Space|Shift)/.test(e.code)) e.preventDefault()
    keys.add(e.code)
    if (/^(Arrow|Key[WASD]$)/.test(e.code)) use('keys')
    if (!e.repeat && (e.code === 'Space' || e.code === 'KeyZ' || e.code === 'KeyJ')) hit()
  } else if (!e.repeat && (go || (page === 'dead' && e.code === 'KeyR')) && !(document.activeElement instanceof HTMLButtonElement && page !== 'dead')) {
    e.preventDefault()
    audio.wake()
    primary?.()
  }
})
addEventListener('keyup', (e) => keys.delete(e.code))
addEventListener('blur', () => {
  keys.clear()
  drag = null
})
document.addEventListener('visibilitychange', () => {
  audio.hide(document.hidden)
  if (document.hidden) pause()
})

const input: Input = { goal: null, dir: { x: 0, z: 0 }, slow: false, parry: false }
function read(): void {
  const held = (...list: string[]) => (list.some((k) => keys.has(k)) ? 1 : 0)
  input.goal = pointer === 'keys' ? null : goal
  input.dir.x = held('ArrowRight', 'KeyD') - held('ArrowLeft', 'KeyA')
  input.dir.z = held('ArrowDown', 'KeyS') - held('ArrowUp', 'KeyW')
  input.slow = held('ShiftLeft', 'ShiftRight') === 1
}

// ---- 불꽃과 흔들림 ----
interface Part { x: number; y: number; z: number; vx: number; vy: number; vz: number; size: number; life: number; full: number; r: number; g: number; b: number; ring: number }
const parts: Part[] = []
const drops: Drop[] = []
let [punch, flash, freeze, slow, shake, gray, lunge] = [0, 0, 0, 0, 0, 0, 0]
const COLOR: Record<Kind, [number, number, number]> = { pink: [1, 0.13, 0.36], cyan: [0.12, 0.62, 1], gold: [1, 0.66, 0.1], bomb: [0.72, 0.28, 1] }
const spray = (x: number, z: number, n: number, speed: number, [r, g, b]: [number, number, number], size = 0.2, life = 0.5) => {
  for (let i = 0; i < n && parts.length < 1200; i++) {
    const a = Math.random() * 6.283
    const v = speed * (0.25 + Math.random() * 0.75)
    const t = life * (0.5 + Math.random() * 0.7)
    // 한 점에서 겹쳐 하얗게 타지 않도록 조금 나아간 자리에서 시작한다
    const o = v * 0.05
    parts.push({ x: x + Math.sin(a) * o, y: PLANE, z: z + Math.cos(a) * o, vx: Math.sin(a) * v, vy: Math.random() * speed * 0.55, vz: Math.cos(a) * v, size: size * (0.5 + Math.random()), life: t, full: t, r, g, b, ring: 0 })
  }
}
const ring = (x: number, z: number, wide: number, life: number, [r, g, b]: [number, number, number]) =>
  parts.push({ x, y: PLANE * 0.8, z, vx: 0, vy: 0, vz: 0, size: wide, life, full: life, r, g, b, ring: 1 })
const drop = (x: number, z: number, r: number, power: number) => void drops.push({ x, z, r, power })

function react(): void {
  for (const e of game.events) {
    const { x, z } = e
    switch (e.type) {
      case 'parry':
        audio.sound('parry', e.combo - 1)
        if (e.perfect) audio.sound('perfect')
        freeze = e.perfect ? 0.075 : 0.035
        slow = e.perfect ? 0.16 : 0
        punch = e.perfect ? 1 : 0.5
        shake = Math.max(shake, e.perfect ? 0.5 : 0.25)
        spray(x, z, e.perfect ? 46 : 20, e.perfect ? 11 : 7, COLOR.gold, 0.22)
        ring(x, z, e.perfect ? 3.4 : 2, 0.4, COLOR.gold)
        drop(x, z, 0.7, e.perfect ? -9 : -5)
        pop(e.perfect ? '완벽!' : e.combo > 1 ? `${e.combo}연속` : '탁!', x, z, e.perfect)
        lunge = 1
        break
      case 'swing': audio.sound('swing'); lunge = Math.max(lunge, 0.7); break
      case 'whiff': audio.sound('whiff'); break
      case 'graze': audio.sound('graze'); spray(x, z, 2, 3, [0.9, 0.95, 1], 0.1, 0.25); break
      case 'shield': audio.sound('shield'); ring(x, z, 1.8, 0.5, [0.4, 0.9, 1]); pop('방어막', x, z); break
      case 'break':
        audio.sound('break')
        shake = 0.9
        punch = 1
        freeze = 0.08
        spray(x, z, 40, 8, [0.4, 0.85, 1])
        ring(x, z, 3.6, 0.5, [0.4, 0.9, 1])
        drop(x, z, 0.8, -9)
        break
      case 'hurt':
        audio.sound('hurt')
        shake = Math.max(shake, 0.28 * e.power)
        spray(x, z + 0.5, 18 * e.power, 7, [1, 0.6, 0.25], 0.26)
        ring(x, z, 1.8 + e.power * 0.6, 0.35, [1, 0.75, 0.4])
        drop(x, z, 1.4, -4 * e.power)
        break
      case 'phase':
        audio.sound('phase')
        audio.intensity(game.phase)
        flash = 1
        shake = 0.8
        ring(x, z, 9, 0.9, look.glow)
        drop(x, z, 1.6, -14)
        if (game.mode === 'boss') cry(game.phase === STAGES[game.stage]!.phases.length - 1 ? '마지막 발악' : `${game.phase + 1}막`, '')
        else audio.play(STAGES[game.stage]!.tempo * (0.9 + game.rate * 0.12), game.stage * 2)
        break
      case 'win':
        audio.sound('win')
        audio.stop()
        flash = 1.4
        punch = 1.5
        freeze = 0.18
        slow = 0.9
        shake = 1.4
        for (let i = 0; i < 4; i++) ring(x, z, 4 + i * 3, 0.7 + i * 0.25, i % 2 ? COLOR.gold : [1, 0.5, 0.3])
        spray(x, z, 160, 14, [1, 0.6, 0.2], 0.34, 1.1)
        drop(x, z, 2, -22)
        setTimeout(() => game.state === 'won' && page === 'play' && won(), 1500)
        break
      case 'die':
        audio.sound('die')
        audio.muffle(true)
        freeze = 0.09
        slow = 0.6
        shake = 1.2
        punch = 1.6
        spray(x, z, 70, 9, [1, 0.72, 0.1], 0.26, 0.8)
        spray(x, z, 40, 6, [0.6, 0.85, 1], 0.24, 0.8)
        ring(x, z, 4.2, 0.6, [1, 0.3, 0.3])
        drop(x, z, 1, -14)
        if (game.mode === 'boss') save.deaths[game.stage]!++
        keep()
        setTimeout(() => game.state === 'dead' && page === 'play' && dead(), 420)
        break
      case 'warn': audio.sound('warn'); ring(x, z, 1.1, 0.25, COLOR.gold); break
      case 'beam': audio.sound('beam'); shake = Math.max(shake, 0.3); flash = Math.max(flash, 0.3); break
      case 'burst': audio.sound('burst'); ring(x, z, 1.4, 0.3, COLOR.bomb); drop(x, z, 0.6, -5); break
      case 'gone': if (parts.length < 700) spray(x, z, 3, 3.4, COLOR[e.kind], 0.17, 0.4); break
      case 'fire': audio.sound('fire'); break
    }
  }
  game.events.length = 0
}

// ---- 그리기 ----
let shown = ''
function text(): void {
  const s = STAGES[game.stage]!
  const key = game.mode === 'boss' ? `${game.boss.hp}|${game.phase}|${Math.floor(game.time * 10)}` : `${game.score}|${game.stage}`
  if (key === shown) return
  shown = key
  nameText.textContent = game.mode === 'boss' ? `${game.stage + 1}. ${s.name}` : s.name
  const left = `scaleX(${game.boss.hp / game.boss.max})`
  barNow.style.transform = left
  barLag.style.transform = left
  info.textContent = game.mode === 'boss' ? `${clockText(game.time)} · ${tries}번째 도전` : `${game.score.toLocaleString()}점`
}

let wake = { x: 0, z: 0 }
function paint(r: Renderer, time: number, dt: number): void {
  const aim = LOOKS[game.stage]!
  const k = 1 - Math.exp(-dt * 2.5)
  for (let i = 0; i < 3; i++) {
    look.deep[i]! += (aim.deep[i]! - look.deep[i]!) * k
    look.glow[i]! += (aim.glow[i]! - look.glow[i]!) * k
  }
  look.swell += (aim.swell - look.swell) * k
  const { duck, boss } = game
  const live = page !== 'title'

  for (const b of game.beams) {
    const c: [number, number, number] = [0.75, 0.6, 1]
    if (b.wait > 0) r.push(b.x, 0.3, b.z, b.width, ...c, 6, b.a, 15 / b.width, b.wait / b.full, 0.12)
    else r.push(b.x, 0.4, b.z, b.width * 1.25, ...c, 7, b.a, 15 / b.width, Math.min(1, b.live * 9), 2.2)
  }
  for (const p of parts) {
    const t = p.life / p.full
    if (p.ring) r.push(p.x, p.y, p.z, p.size * (1 - t * t * 0.85), p.r, p.g, p.b, 4, 0, 1, t, 0)
    else r.push(p.x, p.y, p.z, p.size * (0.4 + t * 0.6), p.r, p.g, p.b, 3, 0, 1, Math.min(1, t * 1.6), t * 0.35)
  }
  if (live && game.state !== 'dead') {
    const fill = game.shield ? 1 : game.graze / SHIELD
    r.push(duck.x, PLANE, duck.z, 0.66, game.shield ? 0.35 : 0.55, game.shield ? 0.95 : 0.75, 1, 8, 0, 1, game.shield ? 1.3 : 0.55, fill)
    if (game.swing > 0) r.push(duck.x, PLANE, duck.z, 0.95, ...COLOR.gold, 4, 0, 1, 0.5 + game.swing / WINDOW, 0.8)
  }
  // 금빛은 맨 위에 그려 겹쳐도 놓치지 않게 한다
  for (const gold of [false, true])
    for (const b of game.bullets) {
      if ((b.kind === 'gold') !== gold) continue
      const grow = Math.min(1, 0.3 + b.age * 7)
      if (b.kind === 'gold') {
        r.push(b.x, PLANE, b.z, 0.56 * grow * (b.hold > 0 ? 1 + 0.12 * Math.sin(time * 40) : 1), ...COLOR.gold, 1, 0, 1, 1, 1.3)
        if (Math.random() < dt * 40) spray(b.x, b.z, 1, 0.8, COLOR.gold, 0.16, 0.3)
      } else if (b.kind === 'bomb') r.push(b.x, PLANE, b.z, 0.62 * grow, ...COLOR.bomb, 2, 0, 1, Math.max(0, Math.min(1, b.fuse / 1.25)), 1)
      else r.push(b.x, PLANE, b.z, 0.43 * grow, ...COLOR[b.kind], 0, 0, 1, 1, 0.75)
    }
  for (const s of game.shots) {
    r.push(s.x, PLANE, s.z, 0.6 + s.power * 0.15, ...COLOR.gold, 1, 0, 1, 1, 2)
    if (Math.random() < dt * 90) spray(s.x, s.z, 2, 1.5, COLOR.gold, 0.24, 0.35)
  }
  // 맞는 점은 무엇에도 가리지 않는다
  if (live && game.state !== 'dead') {
    const spent = game.rest > 0 && game.swing <= 0 ? game.rest / RECOVER : 0
    r.push(duck.x, PLANE, duck.z, 0.26, 0.05 + spent * 0.3, 0.8 - spent * 0.5, 0.2 + spent * 0.1, 5, 0, 1, 1, 0.25)
  }

  const toys: Toy[] = []
  const bob = Math.sin(time * 2.1) * 0.05
  if (game.state !== 'dead') {
    const blink = game.safe > 0 && live ? 0.35 : 0
    const s = 0.62 * (1 + lunge * 0.22)
    toys.push({
      model: 0, x: duck.x, y: 0.02 + bob + lunge * 0.18, z: duck.z + 0.05, size: [s, s, s], yaw: -Math.max(-0.7, Math.min(0.7, duck.vx * 0.05)) + lunge * lunge * 0.9,
      pitch: Math.max(-0.45, Math.min(0.45, duck.vz * 0.04)), roll: -Math.max(-0.55, Math.min(0.55, duck.vx * 0.05)) + Math.sin(time * 1.7) * 0.05, tint: [blink, blink, blink * 1.2],
    })
  }
  const gone = game.state === 'won'
  sink = gone ? Math.min(3, sink + dt * 1.6) : 0
  if (sink < 2.8) {
    const h = boss.hurt
    const rage = game.phase * 0.04
    const breath = Math.sin(time * (2.2 + game.phase)) * 0.025
    const base = 0.92
    toys.push({
      model: game.stage + 1, x: boss.x + (h > 0 ? Math.sin(time * 70) * 0.09 * h : 0), y: -0.12 + bob * 1.5 - sink, z: boss.z,
      size: [base * (1 + breath + h * 0.12), base * (1 - breath * 1.5 - h * 0.14), base * (1 + breath + h * 0.12)],
      yaw: Math.max(-0.6, Math.min(0.6, (duck.x - boss.x) * 0.09)) + sink * 2, pitch: FACE[game.stage]! + Math.sin(time * 1.3) * 0.05, roll: Math.max(-0.3, Math.min(0.3, (boss.x - boss.tx) * 0.12)) + sink * 0.3,
      tint: [h * 0.9 + rage, h * 0.7, h * 0.6],
    })
  }
  const moved = Math.hypot(duck.x - wake.x, duck.z - wake.z)
  if (moved > 0.16 && game.state !== 'dead') {
    drop(duck.x, duck.z + 0.1, 0.32, Math.min(1.6, 0.5 + moved))
    wake = { x: duck.x, z: duck.z }
  }
  if (Math.random() < dt * 5) drop(boss.x + (Math.random() - 0.5) * 2, boss.z + (Math.random() - 0.5) * 2, 0.45, -1.2)

  const a = shake * shake * 0.22 * calm
  r.draw({
    time, dt, look, toys, drops, zoom: 1 - Math.min(0.03, punch * 0.02) * calm,
    shake: a > 1e-4 ? [Math.sin(time * 71) * a, Math.sin(time * 93 + 1) * a, Math.sin(time * 57 + 2) * a * 0.06] : [0, 0, 0],
    flash: flash * calm, punch: punch * calm, gray, dim: page === 'title' ? 0.9 : 1, arena: live ? 1 : 0, center: { x: duck.x, z: duck.z },
  })
}
let sink = 0
const FACE = [-0.12, -0.4, -0.1, -0.2, -0.72] // 보스마다 얼굴이 보이게 젖히는 정도

let last = 0
let owed = 0
let sea = 0
let timing: number[] = []
function frame(now: number): void {
  requestAnimationFrame(frame)
  const r = renderer!
  const real = Math.min(0.1, (now - last) / 1000)
  last = now
  if (document.hidden) return
  // 느리면 화질을 한 단계 내린다
  timing.push(real)
  if (timing.length >= 100) {
    timing.sort((a, b) => a - b)
    if (timing[60]! > 1 / 48 && r.level > 0) r.level--
    timing = []
  }
  const fade = (v: number, rate: number) => Math.max(0, v - real * rate)
  punch = fade(punch, 3.4)
  flash = fade(flash, 2.2)
  shake = fade(shake, 2.4)
  lunge = fade(lunge, 5)
  gray += ((page === 'dead' || game.state === 'dead' ? 0.75 : 0) - gray) * (1 - Math.exp(-real * 7))
  press = fade(press, 1)

  let dt = real
  if (page === 'pause') dt = 0
  else if (resume > 0) {
    resume -= real
    dt = 0
  } else if (freeze > 0) {
    freeze -= real
    dt = 0
  } else if (slow > 0) {
    slow -= real
    dt *= 0.3
  } else if (page === 'dead') dt *= 0.25
  if (page !== 'title') {
    owed += dt
    read()
    while (owed >= STEP) {
      owed -= STEP
      input.parry = press > 0 && game.rest <= 0
      if (input.parry) press = 0
      game.step(input)
      react()
    }
    text()
  } else {
    game.clock += dt
    game.duck.x = Math.sin(now / 1700) * 0.8
    game.duck.z = 1.6 + Math.sin(now / 1100) * 0.2
    game.boss.x = Math.sin(now / 2300) * 0.6
    game.boss.z = -2.6
  }
  for (const p of parts) {
    p.life -= dt
    p.x += p.vx * dt
    p.y = Math.max(0.1, p.y + p.vy * dt)
    p.z += p.vz * dt
    p.vy -= 9 * dt
    p.vx *= Math.exp(-dt * 2.4)
    p.vz *= Math.exp(-dt * 2.4)
  }
  let n = 0
  for (const p of parts) if (p.life > 0) parts[n++] = p
  parts.length = n
  sea += page === 'pause' ? 0 : page === 'play' ? dt : real
  paint(r, sea, page === 'pause' ? 0 : Math.min(real, 0.05))
  audio.tick()
}

const stopWith = (head: string, body: string) => {
  hud.hidden = muteButton.hidden = true
  panel.hidden = false
  panel.className = 'panel shade'
  panel.innerHTML = `<h2>${head}</h2><p>${body}</p><button class="go" id="reload">새로 고침</button>`
  panel.querySelector<HTMLButtonElement>('#reload')!.onclick = () => location.reload()
}
async function main(): Promise<void> {
  panel.className = 'panel'
  panel.innerHTML = '<p class="sub">바다를 깨우는 중…</p>'
  const support = await checkWebGPUSupport()
  if (support !== 'supported')
    return stopWith('이 기기에서는 열 수 없습니다', support === 'no-api'
      ? '이 게임은 WebGPU로 그립니다. 최신 크롬·엣지, iOS 26 이상의 사파리에서 https 주소로 열어 주세요.'
      : '브라우저는 WebGPU를 지원하지만 쓸 수 있는 그래픽 장치를 찾지 못했습니다. 브라우저 설정의 하드웨어 가속과 그래픽 드라이버를 확인해 주세요.')
  try {
    const gpu = await createGpuSession(canvas)
    void gpu.device.lost.then((i) => {
      if (i.reason !== 'destroyed') stopWith('그래픽 장치가 끊겼습니다', '기록은 저장되어 있습니다. 새로 고치면 이어서 할 수 있습니다.')
    })
    const r = new Renderer(gpu, canvas)
    await r.init((p) => (panel.innerHTML = `<p class="sub">바다를 깨우는 중… ${Math.round(p * 100)}%</p>`))
    renderer = r
  } catch (e) {
    console.error(e)
    return stopWith('시작하지 못했습니다', '그래픽을 준비하다 문제가 생겼습니다. 다른 탭을 닫고 새로 고쳐 주세요.')
  }
  title()
  requestAnimationFrame((t) => {
    last = t
    frame(t)
  })
}
// 개발 서버에서만: 시험하는 봇이 상태를 들여다본다
if (import.meta.env.DEV) Object.assign(window, { duck: { game: () => game, renderer: () => renderer, page: () => page, goal: (x: number, z: number) => (goal = { x, z }), hit, begin } })
void main()
