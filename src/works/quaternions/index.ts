// 쿼터니언과 회전 보간. 종이비행기를 돌려 보면서 축과 각, 오일러 각의 짐벌 락, 세 가지 보간을 견준다.
//   math.ts  쿼터니언 연산 (글 끝에 실린다)
// 그리기는 ../_shared/draw.ts 를 쓴다. 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { COLORS, createDraw, type Color, type Draw } from '../_shared/draw'
import mathCode from './math.ts?raw'
import notesHtml from './notes.md'
import { dot, fromAxisAngle, fromEuler, multiply, nearest, nlerp, rotate, slerp, type Quat, type Vec3 } from './math'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{code}}', () => escapeHtml(mathCode.trim()))

const values = {
  view: 2, // 0 축과 각, 1 오일러 각 (짐벌), 2 보간
  angle: 60, // 축 둘레로 돌린 각 (보기 0)
  yaw: 30, // 오일러 각 (보기 1)
  pitch: 20,
  roll: 0,
  method: 2, // 보간 방법 (보기 2): 0 오일러 각을 섞기, 1 nlerp, 2 slerp
  t: 0.5, // 보간의 진행 (0 ~ 1)
  auto: 1, // 1 이면 t 가 저절로 오간다
  long: 0, // 1 이면 -q 쪽으로 돌아서 먼 길로 간다
}

export const params: readonly ParamDef[] = [
  { key: 'view', label: '보기 (0 축과 각 · 1 오일러 각 · 2 보간)', min: 0, max: 2, step: 1, value: values.view },
  { key: 'angle', label: '각도 (도)', min: 0, max: 360, step: 5, value: values.angle },
  { key: 'yaw', label: '요 (도)', min: -180, max: 180, step: 5, value: values.yaw },
  { key: 'pitch', label: '피치 (도)', min: -90, max: 90, step: 5, value: values.pitch },
  { key: 'roll', label: '롤 (도)', min: -180, max: 180, step: 5, value: values.roll },
  { key: 'method', label: '보간 (0 오일러 · 1 nlerp · 2 slerp)', min: 0, max: 2, step: 1, value: values.method },
  { key: 't', label: '진행', min: 0, max: 1, step: 0.01, value: values.t },
  { key: 'auto', label: '저절로 움직이기', min: 0, max: 1, step: 1, value: values.auto },
  { key: 'long', label: '먼 길로 돌기', min: 0, max: 1, step: 1, value: values.long },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  axis: { view: 0, angle: 60 }, // 회전은 축 하나와 각 하나
  euler: { view: 1, yaw: 30, pitch: 20, roll: 0 }, // 오일러 각
  gimbal: { view: 1, yaw: 30, pitch: 90, roll: 0 }, // 짐벌 락
  quat: { view: 0, angle: 120 }, // 쿼터니언
  lerp: { view: 2, method: 0 }, // 오일러 각을 섞으면
  slerp: { view: 2, method: 2 }, // 구 위의 가장 짧은 길
  nlerp: { view: 2, method: 1 }, // 더 싼 방법
  double: { view: 2, method: 2, long: 1 }, // q 와 -q
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

const RAD = Math.PI / 180
// 보간의 두 끝. 오일러 각 (요, 피치, 롤) 으로 적어 둔다.
const FROM = [-70, 10, 0] as const
const TO = [100, 55, 130] as const
const AXIS: Vec3 = [0.4472, 0.8944, 0] // 보기 0 의 회전축 (길이 1)

// 종이비행기. 코가 +z 를 본다. 좌우와 위아래가 달라서 어떻게 돌았는지 알 수 있다.
const NOSE: Vec3 = [0, 0, 1]
const WING_L: Vec3 = [-0.6, 0, -0.7]
const WING_R: Vec3 = [0.6, 0, -0.7]
const TAIL: Vec3 = [0, 0, -0.7]
const FIN: Vec3 = [0, 0.4, -0.7]
const FIN_ROOT: Vec3 = [0, 0, -0.1]

let draw: Draw | null = null
const observer = { yaw: 0.5, pitch: 0.3 }
let last: { x: number; y: number } | null = null

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  draw = createDraw(canvas, device, gpu)
  canvas.style.cursor = 'grab'
  observer.yaw = 0.5
  observer.pitch = 0.3
  last = null
}

export function frame(time: number): void {
  if (!draw) return
  const d = draw
  if (d.pointer.down) {
    if (last) {
      observer.yaw -= ((d.pointer.x - last.x) / d.dpr) * 0.007
      observer.pitch = Math.max(-1.3, Math.min(1.3, observer.pitch + ((d.pointer.y - last.y) / d.dpr) * 0.007))
    }
    last = { x: d.pointer.x, y: d.pointer.y }
  } else last = null

  // 바깥에서 보는 눈: 요와 피치로 돌린 뒤 원근을 준다.
  const ca = Math.cos(observer.yaw)
  const sa = Math.sin(observer.yaw)
  const cb = Math.cos(observer.pitch)
  const sb = Math.sin(observer.pitch)
  const cx = d.w / 2
  const cy = d.h * 0.54
  const focal = Math.min(d.w, d.h) * 1.9
  const px = (p: Vec3): [number, number, number] => {
    const x = p[0] * ca - p[2] * sa
    const z = p[0] * sa + p[2] * ca
    const y = p[1] * cb - z * sb
    const depth = p[1] * sb + z * cb
    const s = focal / (6 - depth)
    return [cx + x * s, cy - y * s, depth]
  }
  const line = (a: Vec3, b: Vec3, color: Color, width = 1.5) => {
    const p = px(a)
    const q = px(b)
    d.line(p[0], p[1], q[0], q[1], color, width)
  }
  const fade = (c: Color, a: number): Color => [c[0], c[1], c[2], (c[3] ?? 1) * a]
  /** 축 axis 에 수직인 평면에 반지름 r 인 원을 그린다. */
  const circle = (axis: Vec3, r: number, color: Color, width = 1) => {
    const helper: Vec3 = Math.abs(axis[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]
    const u = normalize3(cross3(axis, helper))
    const v = cross3(axis, u)
    const pts: number[] = []
    for (let i = 0; i <= 64; i++) {
      const a = (i / 64) * Math.PI * 2
      const p = px([(u[0] * Math.cos(a) + v[0] * Math.sin(a)) * r, (u[1] * Math.cos(a) + v[1] * Math.sin(a)) * r, (u[2] * Math.cos(a) + v[2] * Math.sin(a)) * r])
      pts.push(p[0], p[1])
    }
    d.polyline(pts, color, width)
  }
  const plane = (q: Quat, alpha = 1) => {
    const [nose, l, r, tail, fin, root] = [NOSE, WING_L, WING_R, TAIL, FIN, FIN_ROOT].map((p) => px(rotate(q, p)))
    d.tri(nose![0], nose![1], l![0], l![1], r![0], r![1], fade([1, 0.82, 0.4, 0.5], alpha))
    d.tri(root![0], root![1], tail![0], tail![1], fin![0], fin![1], fade([1, 0.45, 0.38, 0.75], alpha))
    d.polyline([nose![0], nose![1], l![0], l![1], r![0], r![1]], fade(COLORS.yellow, alpha), 2, true)
    d.line(nose![0], nose![1], tail![0], tail![1], fade(COLORS.yellow, alpha), 2)
    d.circle(nose![0], nose![1], 4, fade(COLORS.text, alpha))
  }

  d.begin()
  // 반지름 1 인 구. 비행기의 코는 늘 이 구 위에 있다.
  circle([0, 1, 0], 1, COLORS.grid)
  circle([1, 0, 0], 1, COLORS.grid)
  circle([0, 0, 1], 1, COLORS.grid)
  const left = 14 * d.dpr
  const top = (d.compact ? 44 : 58) * d.dpr
  const row = (d.compact ? 14 : 22) * d.dpr
  const info = (n: number, s: string, color: Color = COLORS.text) => d.label(left, top + n * row, s, color, 'l')
  const fq = (q: Quat) => `(${q.map((n) => (Math.abs(n) < 0.005 ? 0 : n).toFixed(2)).join(', ')})`

  if (values.view === 0) {
    // ---- 축과 각 ----
    const angle = values.angle * RAD
    const q = fromAxisAngle(AXIS, angle)
    line([AXIS[0] * -1.5, AXIS[1] * -1.5, AXIS[2] * -1.5], [AXIS[0] * 1.5, AXIS[1] * 1.5, AXIS[2] * 1.5], COLORS.purple, 2.5)
    const tip = px([AXIS[0] * 1.5, AXIS[1] * 1.5, AXIS[2] * 1.5])
    d.label(tip[0] + 12 * d.dpr, tip[1], '축', COLORS.purple, 'l')
    // 코가 지나온 길.
    const path: number[] = []
    for (let i = 0; i <= 48; i++) {
      const p = px(rotate(fromAxisAngle(AXIS, (angle * i) / 48), NOSE))
      path.push(p[0], p[1])
    }
    d.polyline(path, COLORS.green, 2.5)
    plane([0, 0, 0, 1], 0.3)
    plane(q)
    info(0, `축 둘레로 ${values.angle}° 돌렸다`, COLORS.purple)
    info(1, `쿼터니언 (x, y, z, w) = ${fq(q)}`)
    info(2, `w = cos(${values.angle / 2}°) = ${Math.cos(angle / 2).toFixed(2)},  (x, y, z) = sin(${values.angle / 2}°) × 축`, COLORS.dim)
  } else if (values.view === 1) {
    // ---- 오일러 각과 짐벌 ----
    const yaw = values.yaw * RAD
    const pitch = values.pitch * RAD
    const roll = values.roll * RAD
    const qYaw = fromAxisAngle([0, 1, 0], yaw)
    const qPitch = multiply(qYaw, fromAxisAngle([1, 0, 0], pitch))
    // 세 회전축이 지금 놓인 방향. 요 축은 고정이고, 피치 축은 요를 따라 돌고, 롤 축은 요와 피치를 따라 돈다.
    const axes: [Vec3, Color, string, number][] = [
      [[0, 1, 0], COLORS.green, '요', 1.3],
      [rotate(qYaw, [1, 0, 0]), COLORS.red, '피치', 1.18],
      [rotate(qPitch, [0, 0, 1]), COLORS.blue, '롤', 1.06],
    ]
    for (const [axis, color, name, r] of axes) {
      circle(axis, r, color, 2)
      line([axis[0] * -1.45, axis[1] * -1.45, axis[2] * -1.45], [axis[0] * 1.45, axis[1] * 1.45, axis[2] * 1.45], fade(color, 0.7), 1.5)
      const p = px([axis[0] * 1.55, axis[1] * 1.55, axis[2] * 1.55])
      d.label(p[0], p[1], name, color)
    }
    plane(fromEuler(yaw, pitch, roll))
    const aligned = Math.abs(axes[2]![0][1])
    info(0, `요 ${values.yaw}°, 피치 ${values.pitch}°, 롤 ${values.roll}°`)
    info(1, `요 축과 롤 축이 겹친 정도 = ${(aligned * 100).toFixed(0)}%`, aligned > 0.98 ? COLORS.red : COLORS.dim)
    if (aligned > 0.98) info(2, '짐벌 락: 요와 롤이 같은 축을 돌린다. 돌릴 수 있는 방향이 하나 줄었다', COLORS.red)
  } else {
    // ---- 보간 ----
    const a = fromEuler(FROM[0] * RAD, FROM[1] * RAD, FROM[2] * RAD)
    let b = nearest(a, fromEuler(TO[0] * RAD, TO[1] * RAD, TO[2] * RAD))
    if (values.long > 0.5) b = [-b[0], -b[1], -b[2], -b[3]] // 같은 회전인데 반대쪽 쿼터니언
    const at = (method: number, t: number): Quat => {
      if (method === 0) {
        const mix = (i: number) => (FROM[i]! + (TO[i]! - FROM[i]!) * t) * RAD
        return fromEuler(mix(0), mix(1), mix(2))
      }
      return method === 1 ? nlerp(a, b, t) : slerp(a, b, t)
    }
    const colors: Color[] = [COLORS.red, COLORS.blue, COLORS.green]
    const names = ['오일러 각을 섞기', 'nlerp', 'slerp']
    // 세 방법의 코가 가는 길. 고른 것은 진하게, 같은 시간 간격의 점도 찍는다.
    for (let m = 0; m < 3; m++) {
      const on = m === values.method
      const path: number[] = []
      for (let i = 0; i <= 80; i++) {
        const p = px(rotate(at(m, i / 80), NOSE))
        path.push(p[0], p[1])
      }
      d.polyline(path, fade(colors[m]!, on ? 1 : 0.25), on ? 2.5 : 1.5)
      if (on) {
        for (let i = 0; i <= 12; i++) {
          const p = px(rotate(at(m, i / 12), NOSE))
          d.circle(p[0], p[1], 3, colors[m]!)
        }
      }
    }
    const t = values.auto > 0.5 ? 0.5 - 0.5 * Math.cos(time * 0.9) : values.t
    plane(a, 0.25)
    plane(b, 0.25)
    plane(at(values.method, t))
    info(0, `${names[values.method]} · 진행 ${(t * 100).toFixed(0)}%`, colors[values.method]!)
    info(1, `두 쿼터니언의 내적 = ${dot(a, b).toFixed(2)}${values.long > 0.5 ? '  (음수: 먼 길)' : ''}`, COLORS.dim)
    info(2, '점은 같은 시간 간격으로 찍은 것. 간격이 고르면 속도가 일정하다', COLORS.dim)
  }
  d.end()
}

const cross3 = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const normalize3 = (a: Vec3): Vec3 => {
  const len = Math.hypot(a[0], a[1], a[2])
  return [a[0] / len, a[1] / len, a[2] / len]
}

export function dispose(): void {
  draw?.dispose()
  draw = null
  last = null
}
