// 한 줄로 묶인 사람들이 발맞춰 갈 때 얼마나 노는가. 그림에 쓰는 셈.

/** 망델브로 집합: 이 점이 몇 번 만에 달아나는가. 픽셀마다 일의 양이 다른 대표 예다. */
export function escapeTime(cx: number, cy: number, most: number): number {
  let x = 0
  let y = 0
  for (let n = 0; n < most; n++) {
    const x2 = x * x - y * y + cx
    y = 2 * x * y + cy
    x = x2
    if (x * x + y * y > 4) return n + 1
  }
  return most
}

/** 한 줄은 가장 오래 걸리는 사람이 끝나야 끝난다. 쓴 시간 가운데 일한 몫을 돌려준다. */
export function share(work: ArrayLike<number>, line: number): number {
  let done = 0
  let spent = 0
  for (let i = 0; i < work.length; i += line) {
    let longest = 0
    for (let k = i; k < Math.min(i + line, work.length); k++) {
      done += work[k]!
      longest = Math.max(longest, work[k]!)
    }
    spent += longest * line
  }
  return done / spent
}

/** 네모난 그림을 가로 w, 세로 h 짜리 줄로 묶었을 때의 차례. 줄 하나가 이웃한 픽셀들이 되게 한다. */
export function tiles(nx: number, ny: number, w: number, h: number): Uint32Array {
  const order = new Uint32Array(nx * ny)
  let at = 0
  for (let ty = 0; ty < ny; ty += h) for (let tx = 0; tx < nx; tx += w) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) order[at++] = (ty + y) * nx + tx + x
  return order
}
