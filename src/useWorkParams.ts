import { useCallback, useEffect, useState } from 'react'
import type { WorkModule } from './works/types'

const defaultsOf = (work: WorkModule): Record<string, number> =>
  Object.fromEntries((work.params ?? []).map((p) => [p.key, p.value]))

/**
 * 예제의 파라미터 값. 슬라이더, 글 속 버튼, 글의 단계가 모두 여기를 거쳐 예제의 setParam 을 부른다.
 * 예제에 들어오거나 단계가 바뀌면 "기본값 + 그 단계의 값"으로 맞춘다
 * (예제의 값은 모듈 수준에 남아 있으므로 들어올 때마다 되돌려야 한다).
 */
export function useWorkParams(work: WorkModule, stepId: string | null) {
  const [values, setValues] = useState(() => defaultsOf(work))

  /** 선언된 파라미터만, 범위 안으로 잘라서 적용한다. */
  const set = useCallback(
    (patch: Readonly<Record<string, number>>) => {
      const known: Record<string, number> = {}
      for (const p of work.params ?? []) {
        const v = patch[p.key]
        if (v === undefined || !Number.isFinite(v)) continue
        const clamped = Math.max(p.min, Math.min(p.max, v))
        known[p.key] = clamped
        work.setParam?.(p.key, clamped)
      }
      setValues((prev) => ({ ...prev, ...known }))
    },
    [work],
  )

  /** 지금 단계의 처음 상태로. */
  const reset = useCallback(() => {
    set({ ...defaultsOf(work), ...(stepId ? work.steps?.[stepId] : undefined) })
  }, [work, stepId, set])

  useEffect(() => {
    reset()
  }, [reset])

  return { values, set, reset }
}
