// 배운 숫자를 작은 글자로 적어 두고 읽기. 숫자 하나에 한 바이트를 쓰고, 묶음마다 가장 큰 값을 따로 적는다.

interface Knobs { v: Float64Array }
export const packKnobs = (knobs: readonly Knobs[]): string[] => knobs.map(({ v }) => {
  const top = v.reduce((a, x) => Math.max(a, Math.abs(x)), 1e-9)
  let raw = ''
  for (const x of v) raw += String.fromCharCode(Math.round((x / top) * 127) + 128)
  return `${top.toPrecision(5)}:${btoa(raw)}`
})
export function unpackKnobs<T extends { knobs: readonly Knobs[] }>(model: T, text: readonly string[]): T {
  model.knobs.forEach(({ v }, i) => {
    const [top, body] = text[i]!.split(':') as [string, string]
    const raw = atob(body)
    for (let k = 0; k < v.length; k++) v[k] = ((raw.charCodeAt(k) - 128) / 127) * Number(top)
  })
  return model
}
