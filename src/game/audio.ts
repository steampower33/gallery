// 소리는 모두 그 자리에서 만든다. 음악은 16분음표마다 미리 조금씩 예약한다.

let ctx: AudioContext | null = null
let master: GainNode
let music: GainNode
let tone: BiquadFilterNode
let noise: AudioBuffer
let muted = false
let hidden = false

let playing = false
let tempo = 140
let root = 0
let heat = 0 // 0~3, 단계가 오를수록 악기가 는다
let step = 0
let next = 0

export function wake(): void {
  if (!ctx) {
    ctx = new AudioContext()
    const press = ctx.createDynamicsCompressor()
    press.connect(ctx.destination)
    master = ctx.createGain()
    master.gain.value = muted ? 0 : 0.8
    master.connect(press)
    tone = ctx.createBiquadFilter()
    tone.type = 'lowpass'
    tone.frequency.value = 12000
    music = ctx.createGain()
    music.gain.value = 0.34
    music.connect(tone).connect(master)
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
    const d = noise.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  }
  if (ctx.state === 'suspended' && !hidden) void ctx.resume()
}
export function mute(on: boolean): void {
  muted = on
  if (ctx) master.gain.setTargetAtTime(on ? 0 : 0.8, ctx.currentTime, 0.02)
}
export function hide(on: boolean): void {
  hidden = on
  if (!ctx) return
  if (on) void ctx.suspend()
  else void ctx.resume()
}

function beep(type: OscillatorType, from: number, to: number, long: number, loud: number, at = ctx!.currentTime, out: AudioNode = master): void {
  const o = ctx!.createOscillator()
  const g = ctx!.createGain()
  o.type = type
  o.frequency.setValueAtTime(from, at)
  o.frequency.exponentialRampToValueAtTime(Math.max(20, to), at + long)
  g.gain.setValueAtTime(0.0001, at)
  g.gain.exponentialRampToValueAtTime(loud, at + 0.004)
  g.gain.exponentialRampToValueAtTime(0.0001, at + long)
  o.connect(g).connect(out)
  o.start(at)
  o.stop(at + long + 0.02)
}
function hiss(type: BiquadFilterType, from: number, to: number, long: number, loud: number, at = ctx!.currentTime, out: AudioNode = master): void {
  const s = ctx!.createBufferSource()
  s.buffer = noise
  const f = ctx!.createBiquadFilter()
  f.type = type
  f.frequency.setValueAtTime(from, at)
  f.frequency.exponentialRampToValueAtTime(to, at + long)
  const g = ctx!.createGain()
  g.gain.setValueAtTime(loud, at)
  g.gain.exponentialRampToValueAtTime(0.0001, at + long)
  s.connect(f).connect(g).connect(out)
  s.start(at, Math.random() * 0.5)
  s.stop(at + long + 0.02)
}

const last = new Map<string, number>()
export function sound(name: string, power = 0): void {
  if (!ctx || ctx.state !== 'running') return
  const t = ctx.currentTime
  if (t - (last.get(name) ?? -1) < (name === 'graze' || name === 'fire' ? 0.05 : 0.02)) return
  last.set(name, t)
  switch (name) {
    case 'fire': return hiss('bandpass', 900, 400, 0.07, 0.07)
    case 'warn': return beep('triangle', 1320, 1980, 0.12, 0.13)
    case 'graze': return beep('sine', 2400, 3000, 0.035, 0.05)
    case 'swing': return hiss('bandpass', 1500, 4000, 0.09, 0.14)
    case 'whiff': return beep('sine', 220, 140, 0.09, 0.08)
    case 'parry': {
      // 잇달아 받아칠수록 음이 올라간다
      const f = 660 * 2 ** ([0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24][Math.min(10, power)]! / 12)
      beep('square', f, f, 0.16, 0.12)
      beep('sine', f * 2, f * 2, 0.35, 0.22)
      return hiss('highpass', 5000, 9000, 0.12, 0.22)
    }
    case 'perfect': {
      beep('sine', 1760, 1760, 0.6, 0.2)
      beep('sine', 2637, 2637, 0.5, 0.12, t + 0.05)
      return beep('sine', 110, 45, 0.3, 0.5)
    }
    case 'hurt': return (beep('sawtooth', 190, 60, 0.18, 0.2), hiss('lowpass', 1800, 200, 0.2, 0.35))
    case 'beam': return (hiss('bandpass', 5000, 700, 0.32, 0.4), beep('sawtooth', 900, 70, 0.22, 0.16))
    case 'burst': return hiss('lowpass', 2200, 200, 0.22, 0.25)
    case 'shield': return (beep('sine', 523, 523, 0.3, 0.16), beep('sine', 784, 784, 0.4, 0.16, t + 0.08))
    case 'break': return (hiss('highpass', 3000, 1200, 0.35, 0.35), beep('triangle', 700, 120, 0.3, 0.3))
    case 'phase': return (beep('sawtooth', 70, 160, 0.7, 0.3), hiss('lowpass', 300, 2500, 0.7, 0.3))
    case 'die': return (beep('square', 420, 40, 0.55, 0.22), hiss('lowpass', 3000, 90, 0.7, 0.5))
    case 'win': [0, 4, 7, 12, 16, 19, 24].forEach((n, i) => beep('triangle', 523 * 2 ** (n / 12), 523 * 2 ** (n / 12), 0.5, 0.18, t + i * 0.09)); return
    case 'click': return beep('sine', 700, 900, 0.06, 0.12)
  }
}

export function play(bpm: number, key: number): void {
  if (!ctx) return
  tempo = bpm
  root = key
  heat = 0
  if (!playing) {
    step = 0
    next = ctx.currentTime + 0.05
  }
  playing = true
  muffle(false)
}
export const stop = (): void => void (playing = false)
export const intensity = (n: number): void => void (heat = n)
/** 죽으면 물속에 잠긴 듯 먹먹해진다. */
export function muffle(on: boolean): void {
  if (ctx) tone.frequency.setTargetAtTime(on ? 280 : 12000, ctx.currentTime, on ? 0.04 : 0.08)
}

const BASS = [0, 0, 12, 0, 0, 10, 0, 12, 0, 0, 12, 0, 3, 5, 7, 10]
const LEAD = [0, 7, 12, 15, 14, 12, 7, 10, 0, 7, 12, 17, 15, 14, 10, 7]
const MOVE = [0, 0, -4, -2] // 마디마다 옮겨 가는 화음
/** 매 프레임 불러 다음 0.12초를 예약한다. */
export function tick(): void {
  if (!ctx || !playing || ctx.state !== 'running') return
  if (next < ctx.currentTime - 0.3) next = ctx.currentTime + 0.03
  while (next < ctx.currentTime + 0.12) {
    const t = next
    const s = step % 16
    const bar = MOVE[Math.floor(step / 16) % 4]!
    const f = 55 * 2 ** ((root + bar) / 12)
    if (s % 4 === 0) beep('sine', 150, 42, 0.2, 0.9, t, music)
    if (s % 8 === 4) hiss('bandpass', 1900, 1300, 0.13, 0.55, t, music)
    if (s % 2 === 0 || heat > 0) hiss('highpass', 8000, 9000, 0.03, s % 4 === 2 ? 0.3 : 0.14, t, music)
    const b = f * 2 ** (BASS[s]! / 12)
    beep('sawtooth', b, b, 0.11, 0.34, t, music)
    if (heat > 0 && (s % 2 === 0 || heat > 1)) {
      const l = f * 8 * 2 ** (LEAD[(s + Math.floor(step / 16) * 3) % 16]! / 12)
      beep('square', l, l, 0.09, 0.08, t, music)
    }
    step++
    next += 60 / tempo / 4
  }
}
