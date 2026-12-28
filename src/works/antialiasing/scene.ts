// 장면의 삼각형들. 정점 하나에 숫자 아홉: 자리 셋, 법선 셋, 무늬 좌표 둘, 재질 번호.
// 재질: 0 보통, 1 체크무늬 바닥, 2 구멍 난 판, 3 잔물결 공, 4 바람개비

type V3 = readonly [number, number, number]

export function buildScene(): Float32Array {
  const out: number[] = []
  const quad = (a: V3, b: V3, c: V3, d: V3, n: V3, kind: number) => {
    const uv: [V3, number, number][] = [[a, 0, 0], [b, 1, 0], [c, 1, 1], [a, 0, 0], [c, 1, 1], [d, 0, 1]]
    for (const [p, s, t] of uv) out.push(...p, ...n, s, t, kind)
  }
  /** 가운데 c, 반 크기 h 인 상자를 z 축으로 a 만큼 기울인다. */
  const box = (c: V3, h: V3, a: number, kind: number) => {
    const turn = (x: number, y: number, z: number): V3 => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a), z]
    const at = (x: number, y: number, z: number): V3 => {
      const p = turn(x * h[0], y * h[1], z * h[2])
      return [c[0] + p[0], c[1] + p[1], c[2] + p[2]]
    }
    quad(at(-1, -1, 1), at(1, -1, 1), at(1, 1, 1), at(-1, 1, 1), turn(0, 0, 1), kind)
    quad(at(1, -1, -1), at(-1, -1, -1), at(-1, 1, -1), at(1, 1, -1), turn(0, 0, -1), kind)
    quad(at(1, -1, 1), at(1, -1, -1), at(1, 1, -1), at(1, 1, 1), turn(1, 0, 0), kind)
    quad(at(-1, -1, -1), at(-1, -1, 1), at(-1, 1, 1), at(-1, 1, -1), turn(-1, 0, 0), kind)
    quad(at(-1, 1, 1), at(1, 1, 1), at(1, 1, -1), at(-1, 1, -1), turn(0, 1, 0), kind)
    quad(at(-1, -1, -1), at(1, -1, -1), at(1, -1, 1), at(-1, -1, 1), turn(0, -1, 0), kind)
  }
  quad([-14, 0, 3], [14, 0, 3], [14, 0, -24], [-14, 0, -24], [0, 1, 0], 1)
  box([-2.2, 1.1, -5], [0.7, 1.1, 0.7], 0.12, 0) // 기운 큰 상자
  box([2.6, 0.9, -6], [0.6, 0.9, 0.6], -0.08, 0)
  for (let i = 0; i < 6; i++) box([-3 + i * 1.2, 1.3, -4 - i * 0.7], [0.022, 1.3, 0.022], 0.03 * i, 0) // 가는 기둥
  for (let i = 0; i < 4; i++) box([0, 2.05 + i * 0.13, -4.5], [4.2, 0.008, 0.008], 0.05 - i * 0.025, 0) // 전깃줄
  quad([-1.55, 0, -0.6], [-0.45, 0, -0.6], [-0.45, 1.1, -0.6], [-1.55, 1.1, -0.6], [0, 0.3, 0.95], 2)
  box([0.15, 0.72, -1.25], [0.025, 0.72, 0.025], 0, 0) // 바람개비의 기둥
  for (let i = 0; i < 2; i++) box([0.15, 1.45, -1.2], [0.5, 0.03, 0.01], (i * Math.PI) / 2, 4)

  // 공
  const R = 0.5
  const C: V3 = [1.2, 0.5, -0.7]
  const S = 40
  const dir = (i: number, j: number): V3 => {
    const t = (i / S) * Math.PI
    const f = (j / S) * Math.PI * 2
    return [Math.sin(t) * Math.cos(f), Math.cos(t), Math.sin(t) * Math.sin(f)]
  }
  for (let i = 0; i < S; i++) {
    for (let j = 0; j < S; j++) {
      const d = [dir(i, j), dir(i, j + 1), dir(i + 1, j + 1), dir(i, j), dir(i + 1, j + 1), dir(i + 1, j)]
      for (const n of d) out.push(C[0] + n[0] * R, C[1] + n[1] * R, C[2] + n[2] * R, ...n, 0, 0, 3)
    }
  }
  return new Float32Array(out)
}
