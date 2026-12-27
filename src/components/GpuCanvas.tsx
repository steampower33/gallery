import { useEffect, useRef, useState } from 'react'
import { runWork } from '../gpu/runner'
import type { WorkModule } from '../works/types'

/**
 * 예제 하나를 캔버스에 실행한다. 언마운트되면 예제를 정리한다.
 * 예제가 params 를 선언했으면 캔버스 위에 슬라이더 패널을 얹는다 (showParams 가 false 면 숨김).
 * 값 자체는 useWorkParams 가 들고 있고, 여기서는 보여 주고 바꾸기만 한다.
 */
export default function GpuCanvas({
  work,
  values,
  onChange,
  onReset,
  showParams = true,
  collapsed = false,
}: {
  work: WorkModule
  values: Readonly<Record<string, number>>
  onChange: (key: string, value: number) => void
  onReset: () => void
  showParams?: boolean
  /** 슬라이더 패널을 접은 채로 시작한다 (scene 이 작은 좁은 화면). */
  collapsed?: boolean
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [error, setError] = useState<string | null>(null)
  const params = work.params ?? []

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    setError(null)
    const handle = runWork(work, canvas, setError)
    return () => handle.stop()
  }, [work])

  return (
    <div className="canvas-wrap">
      <canvas ref={canvasRef} className="gpu-canvas" />
      {showParams && params.length > 0 && (
        <details className="params" open={!collapsed}>
          <summary>파라미터</summary>
          {params.map((p) => (
            <label key={p.key}>
              <span>{p.label}</span>
              <output>{values[p.key] ?? p.value}</output>
              <input
                type="range"
                min={p.min}
                max={p.max}
                step={p.step}
                value={values[p.key] ?? p.value}
                onChange={(e) => onChange(p.key, e.currentTarget.valueAsNumber)}
              />
            </label>
          ))}
          <button type="button" onClick={onReset}>
            처음 상태로
          </button>
        </details>
      )}
      {error && <div className="notice canvas-error">{error}</div>}
    </div>
  )
}
