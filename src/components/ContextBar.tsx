import { useEditor, useValue, type TLShapeId } from 'tldraw'
import { LineChart, ListOrdered, Sigma } from 'lucide-react'
import { getMatrixSelection, type MatrixOp } from '../actions'

interface Props {
  hidden: boolean
  converting: boolean
  explaining: Set<TLShapeId>
  onConvert: () => void
  onPlot: (id: TLShapeId) => void
  onExplain: (id: TLShapeId) => void
  onMatrixOp: (op: MatrixOp) => void
}

type Mode = 'ink' | 'equation' | 'matrix1' | 'matrix2'

const short = (name: string) => {
  const t = name.trim() || '?'
  return t.length > 9 ? `${t.slice(0, 8)}…` : t
}

/** A small floating bar anchored to the selection: Convert for ink, Plot it / Explain for equations, maths for matrices. */
export function ContextBar({ hidden, converting, explaining, onConvert, onPlot, onExplain, onMatrixOp }: Props) {
  const editor = useEditor()

  const anchor = useValue(
    'ctxbar',
    () => {
      if (editor.getCurrentToolId() !== 'select' || !editor.isIn('select.idle')) return null
      const shapes = editor.getSelectedShapes()
      if (shapes.length === 0) return null

      let mode: Mode | null = null
      let id: TLShapeId | null = null
      let names: string[] = []
      const matrices = getMatrixSelection(editor)
      if (matrices) {
        mode = matrices.length === 1 ? 'matrix1' : 'matrix2'
        names = matrices.map((m) => short(m.props.name))
      } else if (shapes.length === 1 && shapes[0].type === 'equation') {
        if ((shapes[0] as { props: { loading: boolean } }).props.loading) return null
        mode = 'equation'
        id = shapes[0].id
      } else if (shapes.some((s) => s.type === 'draw')) {
        mode = 'ink'
      }
      if (!mode) return null

      const b = editor.getSelectionPageBounds()
      if (!b) return null
      const top = editor.pageToViewport({ x: b.midX, y: b.minY })
      const bottom = editor.pageToViewport({ x: b.midX, y: b.maxY })
      const vw = editor.getViewportScreenBounds().w
      const half = mode === 'matrix1' ? 270 : mode === 'matrix2' ? 210 : 120
      const x = Math.min(Math.max(top.x, half), Math.max(half, vw - half))
      const placeAbove = top.y > 86
      return { mode, id, names, x, y: placeAbove ? top.y - 58 : bottom.y + 14 }
    },
    [editor],
  )

  if (hidden || !anchor) return null

  const op = (o: MatrixOp, label: string, title: string) => (
    <button key={o} type="button" className="cm-btn" title={title} onClick={() => onMatrixOp(o)}>
      {label}
    </button>
  )

  return (
    <div className="cm-ui cm-panel cm-ctx" style={{ left: anchor.x, top: anchor.y }} role="toolbar" aria-label="Actions for selection">
      {anchor.mode === 'ink' ? (
        <button type="button" className="cm-btn cm-btn-primary" disabled={converting} onClick={onConvert}>
          <Sigma size={16} strokeWidth={2.4} /> {converting ? 'Reading…' : 'Convert to maths'}
        </button>
      ) : anchor.mode === 'equation' ? (
        <>
          <button type="button" className="cm-btn" onClick={() => anchor.id && onPlot(anchor.id)}>
            <LineChart size={16} strokeWidth={2.2} /> Plot it
          </button>
          <button
            type="button"
            className="cm-btn cm-btn-primary"
            disabled={!!anchor.id && explaining.has(anchor.id)}
            onClick={() => anchor.id && onExplain(anchor.id)}
          >
            <ListOrdered size={16} strokeWidth={2.4} /> {anchor.id && explaining.has(anchor.id) ? 'Explaining…' : 'Explain'}
          </button>
        </>
      ) : anchor.mode === 'matrix1' ? (
        <>
          {op('determinant', 'Determinant', 'Determinant (square matrices)')}
          {op('inverse', 'Inverse', 'Inverse (square, non-singular matrices)')}
          {op('transpose', 'Transpose', 'Swap rows and columns')}
          {op('rank', 'Rank', 'Number of independent rows')}
          {op('eigenvalues', 'Eigenvalues', 'Eigenvalues (square matrices)')}
        </>
      ) : (
        <>
          {op('add', `${anchor.names[0]} + ${anchor.names[1]}`, 'Add the two matrices')}
          {op('multiply', `${anchor.names[0]} × ${anchor.names[1]}`, 'Multiply, left one first')}
          {op('multiplyReverse', `${anchor.names[1]} × ${anchor.names[0]}`, 'Multiply, right one first')}
        </>
      )}
    </div>
  )
}
