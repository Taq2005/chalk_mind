import { Box, useEditor, useValue } from 'tldraw'
import { FlaskConical, Keyboard, Maximize, Minus, Plus } from 'lucide-react'
import { Shimmer } from '../shapes/shared'

/** Shimmer drawn over the ink while the AI reads it. */
export function InkBusy({ bounds }: { bounds: Box | null }) {
  const editor = useEditor()
  const rect = useValue(
    'inkbusy',
    () => {
      if (!bounds) return null
      const p = editor.pageToViewport({ x: bounds.minX, y: bounds.minY })
      const z = editor.getZoomLevel()
      const pad = 12
      return { x: p.x - pad, y: p.y - pad, w: bounds.w * z + pad * 2, h: bounds.h * z + pad * 2 }
    },
    [editor, bounds],
  )
  if (!rect) return null
  return (
    <div className="cm-ink-busy" style={{ left: rect.x, top: rect.y, width: rect.w, height: Math.max(rect.h, 64) }}>
      <Shimmer label="Reading handwriting…" />
    </div>
  )
}

export function ZoomPill({ onHelp }: { onHelp: () => void }) {
  const editor = useEditor()
  const zoom = useValue('zoom', () => Math.round(editor.getZoomLevel() * 100), [editor])
  const anim = { animation: { duration: 220 } }
  return (
    <div className="cm-ui cm-panel cm-zoom">
      <button type="button" className="cm-btn cm-btn-ghost" aria-label="Zoom out" title="Zoom out" onClick={() => editor.zoomOut(undefined, anim)}>
        <Minus size={16} />
      </button>
      <span className="cm-zoom-value">{zoom}%</span>
      <button type="button" className="cm-btn cm-btn-ghost" aria-label="Zoom in" title="Zoom in" onClick={() => editor.zoomIn(undefined, anim)}>
        <Plus size={16} />
      </button>
      <button type="button" className="cm-btn cm-btn-ghost" aria-label="Fit board to screen" title="Fit to screen" onClick={() => editor.zoomToFit(anim)}>
        <Maximize size={15} />
      </button>
      <button type="button" className="cm-btn cm-btn-ghost" aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)" onClick={onHelp}>
        <Keyboard size={16} />
      </button>
    </div>
  )
}

export function EmptyHint({ hidden, onDemo, demoBusy }: { hidden: boolean; onDemo: () => void; demoBusy: boolean }) {
  const editor = useEditor()
  const empty = useValue('empty', () => editor.getCurrentPageShapeIds().size === 0, [editor])
  if (!empty || hidden) return null
  return (
    <div className="cm-ui cm-panel cm-empty">
      <h2>Write it. Loop it. Understand it.</h2>
      <p>Handwritten maths becomes live equations, graphs and verified step-by-step solutions.</p>
      <ol>
        <li>
          <span>
            <b>Write</b> an equation with the pen.
          </span>
        </li>
        <li>
          <span>
            <b>Loop</b> it with the lasso, then press <b>Convert</b>.
          </span>
        </li>
        <li>
          <span>
            Press <b>Plot it</b> or <b>Explain</b> on the result.
          </span>
        </li>
      </ol>
      <button type="button" className="cm-btn cm-btn-primary" style={{ height: 38 }} onClick={onDemo} disabled={demoBusy}>
        <FlaskConical size={16} /> Load demo board
      </button>
    </div>
  )
}
