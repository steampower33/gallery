// 스키닝과 스켈레탈 애니메이션. 뼈를 움직이고, 살이 뼈를 따라오게 한다.
//   skeleton.ts  뼈대, 자세, 걷기, 닿기, 가중치 (글 끝에 실린다)
//   skin.wgsl    정점마다 뼈의 움직임을 섞기 (글 끝에 실린다)
//   index.ts     모델 만들기와 그리기. 살은 마칭 큐브 장의 코드로 만든다
// 설명 글: notes.md

import type { GpuContext, ParamDef } from '../types'
import { cameraMatrix, createSolid, type Solid } from '../_shared/solid'
import { polygonize } from '../marching-cubes/cubes'
import { add, ARM, axisAngle, BODY, cross, flesh, fromTo, mix, place, reach, rotate, stride, unit, weigh, type Bone, type Placed, type Pose, type Quat, type Vec } from './skeleton'
import skeletonCode from './skeleton.ts?raw'
import shaderCode from './skin.wgsl?raw'
import notesHtml from './notes.md'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const notes = notesHtml.replace('{{code}}', () => escapeHtml(skeletonCode.trim())).replace('{{shader}}', () => escapeHtml(shaderCode.trim()))

const values = {
  scene: 0, // 0 사람, 1 팔 하나
  pose: 1, // 0 처음 자세, 1 걷기
  shoulder: 0,
  run: 0,
  keys: 0,
  interpolate: 1,
  reach: 0,
  bend: 0,
  twist: 0,
  method: 0,
  band: 0.06,
  paint: 0,
  bones: 0,
  flesh: 1,
  move: 1,
}

export const params: readonly ParamDef[] = [
  { key: 'scene', label: '모델 (0 사람 · 1 팔 하나)', min: 0, max: 1, step: 1, value: values.scene },
  { key: 'pose', label: '자세 (0 처음 자세 · 1 걷기)', min: 0, max: 1, step: 1, value: values.pose },
  { key: 'shoulder', label: '어깨 돌리기 (도, 처음 자세)', min: -90, max: 120, step: 5, value: values.shoulder },
  { key: 'run', label: '걷기와 뛰기 섞기', min: 0, max: 1, step: 0.05, value: values.run },
  { key: 'keys', label: '한 바퀴의 열쇠 자세 수 (0 이면 식 그대로)', min: 0, max: 16, step: 1, value: values.keys },
  { key: 'interpolate', label: '열쇠 사이 잇기', min: 0, max: 1, step: 1, value: values.interpolate },
  { key: 'reach', label: '손으로 공 잡기', min: 0, max: 1, step: 1, value: values.reach },
  { key: 'bend', label: '굽히기 (도, 팔 하나)', min: 0, max: 150, step: 5, value: values.bend },
  { key: 'twist', label: '비틀기 (도, 팔 하나)', min: 0, max: 180, step: 5, value: values.twist },
  { key: 'method', label: '섞기 (0 자리를 · 1 움직임을)', min: 0, max: 1, step: 1, value: values.method },
  { key: 'band', label: '가중치가 겹치는 폭', min: 0, max: 0.3, step: 0.01, value: values.band },
  { key: 'paint', label: '가중치를 색으로', min: 0, max: 1, step: 1, value: values.paint },
  { key: 'bones', label: '뼈 보기', min: 0, max: 1, step: 1, value: values.bones },
  { key: 'flesh', label: '살 보기', min: 0, max: 1, step: 1, value: values.flesh },
  { key: 'move', label: '움직이기', min: 0, max: 1, step: 1, value: values.move },
]

// 글(notes.md)의 단계별 scene 상태. 적지 않은 값은 위의 기본값이다.
export const steps = {
  scene: {}, // 걷는 사람
  skeleton: { pose: 0, bones: 1, flesh: 0, shoulder: 60 }, // 뼈대
  bind: { pose: 0, bones: 1 }, // 처음 자세
  rigid: { scene: 1, bones: 1, band: 0, bend: 70 }, // 뼈 하나에만 붙이면
  weights: { scene: 1, bones: 1, band: 0.08, bend: 70, paint: 1 }, // 가중치
  elbow: { scene: 1, band: 0.12, bend: 130 }, // 팔꿈치가 꺼진다
  candy: { scene: 1, band: 0.12, twist: 170 }, // 사탕 껍질
  dual: { scene: 1, band: 0.12, twist: 170, method: 1 }, // 움직임을 섞는다
  bulge: { scene: 1, band: 0.12, bend: 130, method: 1 }, // 불거진다
  keys: { keys: 4, bones: 1 }, // 열쇠 자세
  blend: { run: 0.5 }, // 동작 섞기
  reach: { reach: 1, bones: 1 }, // 거꾸로 풀기
  free: {},
}

export function setParam(key: string, value: number): void {
  if (key in values) values[key as keyof typeof values] = value
}

const DIM: [number, number, number] = [0.6, 0.63, 0.72]
const BG: [number, number, number] = [0.05, 0.06, 0.09]
const STRIDE = 18 // 자리 3, 법선 3, 뼈 4, 가중치 4, 색 4
const FLOOR = -0.955
const TAN = 0.42

let solid: Solid | null = null
let deviceRef: GPUDevice | null = null
let mesh: GPUBuffer | null = null
let meshVertices = 0
let meshKey = ''
let surfaces: ({ points: Float32Array; normals: Float32Array } | null)[] = [null, null]
let extra: GPUBuffer | null = null
let list: number[] = []
let last = 0
let clock = 0
let phase = 0
let walked = 0
let turnX = 0
let turnY = 0

export function init(canvas: HTMLCanvasElement, device: GPUDevice, gpu: GpuContext): void {
  deviceRef = device
  const attribute = (shaderLocation: number, offset: number, format: GPUVertexFormat) => ({ shaderLocation, offset: offset * 4, format })
  solid = createSolid(canvas, device, gpu, shaderCode, 24 + 128, {
    arrayStride: STRIDE * 4,
    attributes: [attribute(0, 0, 'float32x3'), attribute(1, 3, 'float32x3'), attribute(2, 6, 'float32x4'), attribute(3, 10, 'float32x4'), attribute(4, 14, 'float32x4')],
  })
  extra = device.createBuffer({ size: 4000 * STRIDE * 4, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST })
  meshKey = ''
  last = clock = phase = walked = turnX = turnY = 0
}

/** 살의 표면. 처음 자세에서 한 번만 만든다. */
function surface(which: number): { points: Float32Array; normals: Float32Array } {
  const old = surfaces[which]
  if (old) return old
  const bones = which === 0 ? BODY : ARM
  const f = (x: number, y: number, z: number) => flesh(bones, x, y, z)
  const { points } = polygonize(f, 72, 1, true)
  const normals = new Float32Array(points.length)
  const e = 0.006
  for (let i = 0; i < points.length; i += 3) {
    const [x, y, z] = [points[i]!, points[i + 1]!, points[i + 2]!]
    normals.set(unit([f(x + e, y, z) - f(x - e, y, z), f(x, y + e, z) - f(x, y - e, z), f(x, y, z + e) - f(x, y, z - e)]), i)
  }
  return (surfaces[which] = { points, normals })
}

/** 꼭짓점마다 뼈 넷의 번호와 가중치를 적는다. */
function build(): void {
  const { points, normals } = surface(values.scene)
  const bones = values.scene === 0 ? BODY : ARM
  const n = points.length / 3
  const data = new Float32Array(n * STRIDE)
  for (let i = 0; i < n; i++) {
    const [x, y, z] = [points[i * 3]!, points[i * 3 + 1]!, points[i * 3 + 2]!]
    const w = weigh(bones, x, y, z, values.band)
    while (w.length < 4) w.push([0, 0])
    let color: number[]
    if (values.scene === 1) {
      // 비틀림이 보이도록 네모 무늬를 두른다
      const on = (Math.floor((x + 2) / 0.12) + Math.floor(((Math.atan2(z, y) + Math.PI) / Math.PI) * 5.999)) & 1
      color = on ? [0.8, 0.42, 0.25] : [0.86, 0.72, 0.56]
    } else {
      const part = w[0]![0]
      if (part === 2) color = [0.82, 0.56, 0.42]
      else if (part === 4 || part === 9) color = Math.abs(x) > 0.5 ? [0.82, 0.56, 0.42] : [0.16, 0.36, 0.62]
      else if (part === 7 || part === 12) color = [0.12, 0.12, 0.15]
      else color = part === 1 || part === 3 || part === 8 ? [0.16, 0.36, 0.62] : [0.2, 0.2, 0.25]
    }
    data.set([x, y, z, normals[i * 3]!, normals[i * 3 + 1]!, normals[i * 3 + 2]!, ...w.map((v) => v[0]), ...w.map((v) => v[1]), ...color, 1], i * STRIDE)
  }
  mesh?.destroy()
  mesh = deviceRef!.createBuffer({ size: data.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST })
  deviceRef!.queue.writeBuffer(mesh, 0, data)
  meshVertices = n
}

const vertex = (p: readonly number[], n: readonly number[], c: readonly number[]) => list.push(...p, ...n, 0, 0, 0, 0, 0, 0, 0, 0, ...c)
function triangle(a: Vec, b: Vec, c: Vec, color: readonly number[]): void {
  const n = unit(cross(add(b, a, -1), add(c, a, -1)))
  for (const p of [a, b, c]) vertex(p, n, color)
}
/** 뼈: 관절 쪽이 굵은 팔면체. */
function drawBone(from: Vec, to: Vec, color: readonly number[]): void {
  const d = unit(add(to, from, -1))
  const s = unit(cross(d, Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]))
  const t = cross(d, s)
  const size = Math.hypot(...add(to, from, -1)) * 0.1
  const waist = add(from, d, size * 1.6)
  const ring = [add(waist, s, size), add(waist, t, size), add(waist, s, -size), add(waist, t, -size)]
  for (let i = 0; i < 4; i++) {
    triangle(from, ring[(i + 1) % 4]!, ring[i]!, color)
    triangle(to, ring[i]!, ring[(i + 1) % 4]!, color)
  }
}
function drawBall(at: Vec, r: number, color: readonly number[]): void {
  const point = (i: number, j: number): Vec => {
    const [a, b] = [(i / 10) * Math.PI, (j / 16) * Math.PI * 2]
    return [Math.sin(a) * Math.cos(b), Math.cos(a), Math.sin(a) * Math.sin(b)]
  }
  for (let i = 0; i < 10; i++)
    for (let j = 0; j < 16; j++)
      for (const [x, y] of [[0, 0], [1, 0], [0, 1], [0, 1], [1, 0], [1, 1]]) {
        const d = point(i + x!, j + y!)
        vertex(add(at, d, r), d, color)
      }
}

/** 걷는 자세. 열쇠 자세의 수가 정해져 있으면 그 자세들만 쓰고 사이를 잇는다. */
function walking(): Pose {
  const at = (p: number) => mix(stride(p, false), stride(p, true), values.run)
  if (values.keys < 2) return at(phase)
  const k = ((phase / (Math.PI * 2)) % 1) * values.keys
  const i = Math.floor(k)
  const key = (n: number) => at((n / values.keys) * Math.PI * 2)
  return values.interpolate === 1 ? mix(key(i), key(i + 1), k - i) : key(i)
}

export function frame(time: number): void {
  if (!solid || !extra || !deviceRef) return
  const s = solid
  const dt = values.move === 1 ? Math.max(0, Math.min(time - last, 0.05)) : 0
  last = time
  clock += dt
  const walk = values.scene === 0 && values.pose === 1
  if (walk) {
    phase += dt * (4.6 + values.run * 4)
    walked += dt * (4.6 + values.run * 4) * (0.4 + values.run * 0.42) // 발이 미끄러지지 않을 만큼
  }

  const key = [values.scene, values.band].join()
  if (key !== meshKey) {
    meshKey = key
    build()
  }

  // 자세
  const bones: readonly Bone[] = values.scene === 0 ? BODY : ARM
  const rad = Math.PI / 180
  let pose: Pose
  if (walk) pose = walking()
  else {
    pose = { root: [0, 0, 0], turns: bones.map((): Quat => [0, 0, 0, 1]) }
    if (values.scene === 0) pose.turns[3] = axisAngle([0, 0, 1], values.shoulder * rad)
    else pose.turns[1] = values.twist > 0 ? axisAngle([1, 0, 0], values.twist * rad) : axisAngle([0, 0, 1], values.bend * rad)
  }
  let placed: Placed[] = place(bones, pose)
  let ball: Vec | null = null
  if (values.scene === 0 && values.reach === 1) {
    const [up, low] = [3, 4]
    ball = [0.32 + 0.2 * Math.sin(clock * 0.9), 0.38 + 0.26 * Math.sin(clock * 1.3), 0.3 + 0.1 * Math.cos(clock * 0.9)]
    const [a, b] = [bones[up]!, bones[low]!]
    const length = (x: Bone) => Math.hypot(...add(x.tip, x.at, -1))
    const { elbow, hand } = reach(placed[up]!.joint, length(a), length(b), ball, [0.5, -1, -0.4])
    // 처음 자세에서의 뼈의 방향을 새 방향으로 돌리는 회전을 구해 바꿔 끼운다
    placed = place(bones, pose, new Map([
      [up, fromTo(unit(add(a.tip, a.at, -1)), unit(add(elbow, placed[up]!.joint, -1)))],
      [low, fromTo(unit(add(b.tip, b.at, -1)), unit(add(hand, elbow, -1)))],
    ]))
  }

  // 카메라
  const m = Math.min(s.w, s.h)
  turnX -= (s.pointer.dx / m) * 2.5
  turnY = Math.max(-0.4, Math.min(1.1, turnY + (s.pointer.dy / m) * 1.5))
  const arm = values.scene === 1
  const tan = TAN * Math.max(1, (s.h / s.w) * (arm ? 1.15 : 0.8))
  const a = (arm ? 0.15 : 0.65) + turnX
  const b = (arm ? 0.2 : 0.14) + turnY
  const far = arm ? 2.9 : 2.75
  const target: Vec = arm ? [values.bend > 0 && values.twist === 0 ? -0.15 : 0, values.bend > 0 && values.twist === 0 ? 0.2 : 0, 0] : [0, -0.02, 0]
  const eye = add(target, [Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b)], far)
  const camera = cameraMatrix(eye, target, tan, s.w / s.h, 0.05, 30)

  // 바닥, 뼈, 공
  list = []
  if (!arm) {
    const R = 6
    for (const [x, z] of [[-R, -R], [-R, R], [R, -R], [R, -R], [-R, R], [R, R]]) vertex([x!, FLOOR, z!], [0, 1, 0], [0, 0, 0, 0])
  }
  if (values.bones === 1)
    bones.forEach((bone, i) => {
      const p = placed[i]!
      const tone = [0.95, 0.78, 0.35]
      drawBone(p.joint, add(p.joint, rotate(p.turn, add(bone.tip, bone.at, -1))), [...(arm && i === 1 ? [0.4, 0.7, 1] : tone), 2])
    })
  if (ball) drawBall(ball, 0.05, [1, 0.35, 0.2, 1])
  const more = new Float32Array(list)
  deviceRef.queue.writeBuffer(extra, 0, more)

  // 뼈마다: 처음 자세의 관절을 원점으로 옮기고, 돌리고, 지금의 관절로 옮긴다
  const uniforms = new Float32Array(24 + 128)
  uniforms.set([...camera, ...eye, values.method, values.paint, walked, 0, 0])
  bones.forEach((bone, i) => {
    const p = placed[i]!
    const shift = add(p.joint, rotate(p.turn, bone.at), -1)
    uniforms.set([...p.turn, ...shift, 0], 24 + i * 8)
  })

  const way = values.method === 1 ? '움직임을 섞기' : '자리를 섞기'
  if (arm) {
    s.info(0, values.twist > 0 ? `${values.twist}도 비틀기` : `${values.bend}도 굽히기`)
    s.info(1, `${way} · 겹치는 폭 ${values.band.toFixed(2)}`, DIM)
  } else {
    s.info(0, `뼈 ${bones.length}개 · 삼각형 ${(meshVertices / 3).toLocaleString()}개`)
    s.info(1, values.reach === 1 ? '손이 공을 쫓는다' : walk ? (values.keys > 1 ? `열쇠 자세 ${values.keys}개 · ${values.interpolate === 1 ? '사이를 잇기' : '잇지 않기'}` : `걷기 ${Math.round((1 - values.run) * 100)}% · 뛰기 ${Math.round(values.run * 100)}%`) : '처음 자세', DIM)
  }
  s.draw(uniforms, [{ buffer: mesh!, vertices: values.flesh === 1 ? meshVertices : 0 }, { buffer: extra, vertices: list.length / STRIDE }], BG)
}

export function dispose(): void {
  solid?.dispose()
  mesh?.destroy()
  extra?.destroy()
  surfaces = [null, null]
  solid = null
  mesh = null
  extra = null
}
