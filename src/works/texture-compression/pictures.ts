// 압축해 볼 그림 넷: 풍경, 매끄러운 물들임, 법선 맵, 가장자리가 부드러운 스티커.
export const SIDE = 256
type Pixels = Uint8Array

const hash = (x: number, y: number) => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453
  return s - Math.floor(s)
}
const noise = (x: number, y: number) => {
  const [i, j] = [Math.floor(x), Math.floor(y)]
  const f = (t: number) => t * t * (3 - 2 * t)
  const [u, v] = [f(x - i), f(y - j)]
  return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v
}
function paint(draw: (c: CanvasRenderingContext2D) => void): Pixels {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = SIDE
  const c = canvas.getContext('2d')!
  draw(c)
  return new Uint8Array(c.getImageData(0, 0, SIDE, SIDE).data)
}
const FONT = 'Pretendard, "Malgun Gothic", sans-serif'

function landscape(): Pixels {
  const p = paint((c) => {
    const sky = c.createLinearGradient(0, 0, 0, 150)
    sky.addColorStop(0, '#2c5fae')
    sky.addColorStop(0.6, '#8fb8dd')
    sky.addColorStop(1, '#f5c99a')
    c.fillStyle = sky
    c.fillRect(0, 0, 256, 256)
    c.fillStyle = '#fff3cf'
    c.beginPath()
    c.arc(196, 52, 17, 0, 7)
    c.fill()
    const hill = (y: number, h: number, f: number, s: number, color: string) => {
      c.fillStyle = color
      c.beginPath()
      c.moveTo(0, 256)
      for (let x = 0; x <= 256; x++) c.lineTo(x, y - h * noise(x * f + s, s) - h * 0.3 * noise(x * f * 4, s))
      c.lineTo(256, 256)
      c.fill()
    }
    hill(140, 62, 0.02, 3, '#6f7fae')
    hill(158, 44, 0.03, 9, '#4c6b7d')
    hill(178, 26, 0.04, 21, '#2f6b45')
    hill(196, 14, 0.05, 33, '#4f9a3c')
    // 집과 꽃
    c.fillStyle = '#e8e0cc'
    c.fillRect(52, 158, 38, 26)
    c.fillStyle = '#c23b2e'
    c.beginPath()
    c.moveTo(46, 160)
    c.lineTo(71, 139)
    c.lineTo(96, 160)
    c.fill()
    c.fillStyle = '#28405e'
    c.fillRect(60, 166, 8, 8)
    c.fillRect(76, 166, 8, 18)
    const colors = ['#ff4d6d', '#ffd23f', '#ffffff', '#b05cff', '#ff8a3c']
    for (let i = 0; i < 210; i++) {
      const y = 196 + hash(i, 1) * 58
      c.fillStyle = colors[i % 5]!
      c.beginPath()
      c.arc(hash(i, 2) * 256, y, 1 + ((y - 190) / 58) * 1.9, 0, 7)
      c.fill()
    }
    c.font = `800 40px ${FONT}`
    c.fillStyle = '#ffffff'
    c.fillText('그래픽스', 14, 50)
    c.font = `600 13px ${FONT}`
    c.fillStyle = '#ffe08a'
    c.fillText('블록마다 여덟 바이트', 17, 72)
  })
  for (let y = 0; y < SIDE; y++)
    for (let x = 0; x < SIDE; x++) {
      const g = y > 170 ? (noise(x * 0.5, y * 0.28) - 0.5) * 46 + (hash(x, y) - 0.5) * 16 : (noise(x * 0.2, y * 0.2) - 0.5) * 6
      for (let k = 0; k < 3; k++) p[(y * SIDE + x) * 4 + k] = Math.max(0, Math.min(255, p[(y * SIDE + x) * 4 + k]! + g))
    }
  return p
}
function fade(): Pixels {
  const p = new Uint8Array(SIDE * SIDE * 4)
  for (let y = 0; y < SIDE; y++)
    for (let x = 0; x < SIDE; x++) {
      const [u, v] = [x / 255, y / 255]
      const d = Math.hypot(u - 0.3, v - 0.35)
      p.set([30 + 70 * u + 60 * Math.exp(-d * 4), 40 + 46 * v + 40 * Math.exp(-d * 3), 92 + 50 * (1 - v) * u + 30 * Math.exp(-d * 2.4), 255], (y * SIDE + x) * 4)
    }
  return p
}
function normals(): Pixels {
  const text = paint((c) => {
    c.fillStyle = '#000'
    c.fillRect(0, 0, 256, 256)
    c.filter = 'blur(2px)'
    c.fillStyle = '#fff'
    c.font = `900 82px ${FONT}`
    c.textAlign = 'center'
    c.fillText('법선', 128, 156)
    c.lineWidth = 7
    c.strokeStyle = '#fff'
    c.beginPath()
    c.arc(128, 128, 108, 0, 7)
    c.stroke()
  })
  const h = (x: number, y: number) => {
    const [i, j] = [Math.max(0, Math.min(255, x)), Math.max(0, Math.min(255, y))]
    return (text[(j * SIDE + i) * 4]! / 255) * 5 + 1.1 * Math.sin(i * 0.16 + 2 * noise(i * 0.03, j * 0.03)) * Math.sin(j * 0.16) + noise(i * 0.12, j * 0.12) * 2
  }
  const p = new Uint8Array(SIDE * SIDE * 4)
  for (let y = 0; y < SIDE; y++)
    for (let x = 0; x < SIDE; x++) {
      const [a, b] = [(h(x - 1, y) - h(x + 1, y)) * 0.55, (h(x, y + 1) - h(x, y - 1)) * 0.55]
      const l = Math.hypot(a, b, 1)
      p.set([(a / l) * 127.5 + 127.5, (b / l) * 127.5 + 127.5, 127.5 / l + 127.5, 255].map(Math.round), (y * SIDE + x) * 4)
    }
  return p
}
function sticker(): Pixels {
  const p = new Uint8Array(SIDE * SIDE * 4)
  for (let y = 0; y < SIDE; y++)
    for (let x = 0; x < SIDE; x++) {
      const [u, v] = [(x - 127.5) / 128, (y - 127.5) / 128]
      const [d, t] = [Math.hypot(u, v), Math.atan2(v, u)]
      const petal = 0.62 + 0.2 * Math.cos(t * 7)
      const a = Math.max(0, Math.min(1, (petal - d) * 9))
      const glow = Math.max(0, 1 - d) ** 1.6 * 0.75
      const core = d < 0.24
      const c = core ? [255, 214, 70] : [235 - 60 * d, 70 + 90 * d, 120 + 110 * d]
      p.set([...c, Math.max(a, glow) * 255].map(Math.round), (y * SIDE + x) * 4)
    }
  return p
}
export const pictures = (): Pixels[] => [landscape(), fade(), normals(), sticker()]
