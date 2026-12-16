import { useEffect, type RefObject } from 'react'
import katex from 'katex'
import { useEditor, type TLShapeId } from 'tldraw'

/** Render LaTeX to an HTML string. Never throws; bad input renders as red source text. */
export function renderLatex(latex: string, display = false): string {
  try {
    return katex.renderToString(latex || '\\;', {
      throwOnError: false,
      displayMode: display,
      output: 'html',
      strict: 'ignore',
      trust: false,
    })
  } catch {
    return ''
  }
}

export function Latex({ tex, display = false, className }: { tex: string; display?: boolean; className?: string }) {
  return <span className={className} dangerouslySetInnerHTML={{ __html: renderLatex(tex, display) }} />
}

/** A path for the selection indicator: a plain rectangle the size of the shape. */
export function rectPath(w: number, h: number): Path2D {
  const p = new Path2D()
  p.rect(0, 0, w, h)
  return p
}

export function Shimmer({ label }: { label?: string }) {
  return (
    <div className="cm-shimmer" role="status" aria-live="polite">
      <div className="cm-shimmer-sweep" />
      {label ? <span className="cm-shimmer-label">{label}</span> : null}
    </div>
  )
}

/**
 * Keep a shape's w/h in sync with the size of its rendered content.
 * Uses offsetWidth/offsetHeight (layout size) so canvas zoom does not affect it.
 * The update is not added to the undo history.
 */
export function useAutosize(
  shapeId: TLShapeId,
  type: 'equation' | 'steps',
  ref: RefObject<HTMLElement | null>,
  opts: { padX: number; padY: number; minW?: number; fixedW?: number; enabled?: boolean },
) {
  const editor = useEditor()
  const { padX, padY, minW = 0, fixedW, enabled = true } = opts

  useEffect(() => {
    const el = ref.current
    if (!el || !enabled) return
    const apply = () => {
      const cur = editor.getShape(shapeId)
      if (!cur) return
      const w = fixedW ?? Math.max(minW, Math.ceil(el.offsetWidth) + padX)
      const h = Math.ceil(el.offsetHeight) + padY
      const props = cur.props as { w: number; h: number }
      if (Math.abs(props.w - w) > 1 || Math.abs(props.h - h) > 1) {
        editor.run(() => editor.updateShape({ id: shapeId, type, props: { w, h } }), { history: 'ignore' })
      }
    }
    apply()
    const ro = new ResizeObserver(apply)
    ro.observe(el)
    return () => ro.disconnect()
  }, [editor, shapeId, type, ref, padX, padY, minW, fixedW, enabled])
}
