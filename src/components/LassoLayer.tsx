import { useEffect, useRef, useState } from 'react'
import { useEditor } from 'tldraw'

interface Pt {
  x: number
  y: number
}

/**
 * tldraw has no lasso tool, so this is one: a transparent layer that records a
 * freehand loop and hands back the loop in page coordinates.
 */
export function LassoLayer({ onFinish }: { onFinish: (pagePolygon: Pt[] | null) => void }) {
  const editor = useEditor()
  const ref = useRef<HTMLDivElement>(null)
  const client = useRef<Pt[]>([])
  const drawing = useRef(false)
  const [local, setLocal] = useState<Pt[]>([])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onFinish(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onFinish])

  const toLocal = (e: React.PointerEvent): Pt => {
    const r = ref.current!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  const down = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    drawing.current = true
    client.current = [{ x: e.clientX, y: e.clientY }]
    setLocal([toLocal(e)])
  }

  const move = (e: React.PointerEvent) => {
    if (!drawing.current) return
    const last = client.current[client.current.length - 1]
    if (Math.hypot(e.clientX - last.x, e.clientY - last.y) < 3) return
    client.current.push({ x: e.clientX, y: e.clientY })
    setLocal((pts) => [...pts, toLocal(e)])
  }

  const up = () => {
    if (!drawing.current) return
    drawing.current = false
    const pts = client.current
    client.current = []
    setLocal([])
    if (pts.length < 8) return onFinish(null)
    onFinish(pts.map((p) => editor.screenToPage(p)))
  }

  const d = local.length ? `M ${local.map((p) => `${p.x} ${p.y}`).join(' L ')} Z` : ''

  return (
    <div ref={ref} className="cm-lasso" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <svg aria-hidden>
        <path d={d} />
      </svg>
      <div className="cm-ui cm-panel cm-lasso-hint">
        Draw a loop around your handwriting <kbd>Esc</kbd> to cancel
      </div>
    </div>
  )
}
