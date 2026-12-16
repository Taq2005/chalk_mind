import { useRef, type KeyboardEvent, type PointerEvent } from 'react'
import { BaseBoxShapeUtil, HTMLContainer, T, stopEventPropagation, useEditor, type RecordProps, type TLShape } from 'tldraw'
import { Minus, Plus } from 'lucide-react'
import { MAX_DIM, resizeCells } from '../lib/matrix'
import { rectPath } from './shared'

export interface MatrixProps {
  w: number
  h: number
  rows: number
  cols: number
  /** Row-major cell text, exactly as typed. */
  cells: string[]
  name: string
}

declare module 'tldraw' {
  interface TLGlobalShapePropsMap {
    matrix: MatrixProps
  }
}

export type MatrixShape = TLShape<'matrix'>

const HEAD_H = 46
const PAD = 18
const CELL_H = 40
const GAP = 6

/** Cell width grows a little when a cell holds longer text such as -123/456. */
export const cellWidth = (cells: string[]) => {
  const longest = cells.reduce((m, c) => Math.max(m, c.length), 0)
  return Math.min(120, Math.max(58, 30 + longest * 9))
}

export function matrixSize(rows: number, cols: number, cells: string[]) {
  const cw = cellWidth(cells)
  return {
    w: Math.max(292, cols * cw + (cols - 1) * GAP + PAD * 2 + 26),
    h: HEAD_H + rows * CELL_H + (rows - 1) * GAP + PAD * 2,
  }
}

function MatrixView({ shape }: { shape: MatrixShape }) {
  const editor = useEditor()
  const { w, h, rows, cols, cells, name } = shape.props
  const gridRef = useRef<HTMLDivElement>(null)
  const cw = cellWidth(cells)

  const patch = (props: Partial<MatrixProps>) => editor.updateShape({ id: shape.id, type: 'matrix', props })

  const setCell = (i: number, value: string) => {
    const next = cells.slice()
    next[i] = value
    patch({ cells: next, ...matrixSize(rows, cols, next) })
  }

  const resize = (nr: number, nc: number) => {
    nr = Math.min(MAX_DIM, Math.max(1, nr))
    nc = Math.min(MAX_DIM, Math.max(1, nc))
    if (nr === rows && nc === cols) return
    editor.markHistoryStoppingPoint('resize-matrix')
    const next = resizeCells(cells, rows, cols, nr, nc)
    patch({ rows: nr, cols: nc, cells: next, ...matrixSize(nr, nc, next) })
  }

  // Interactive bits take the pointer so typing works, but a shift-click still lets tldraw add the
  // matrix to the selection (that is how you pick two matrices to add or multiply).
  const grab = (e: PointerEvent) => {
    if (e.shiftKey || e.metaKey || e.ctrlKey) {
      e.preventDefault()
      return
    }
    stopEventPropagation(e)
    if (!editor.getSelectedShapeIds().includes(shape.id)) editor.select(shape.id)
  }

  const focusCell = (r: number, c: number) => {
    gridRef.current?.querySelector<HTMLInputElement>(`[data-cell="${r}-${c}"]`)?.focus()
  }

  const onKey = (e: KeyboardEvent<HTMLInputElement>, r: number, c: number) => {
    e.stopPropagation() // keep Delete, arrows and letters out of the canvas shortcuts while typing
    const el = e.currentTarget
    if (e.key === 'Enter' || e.key === 'ArrowDown') {
      e.preventDefault()
      focusCell(Math.min(rows - 1, r + 1), c)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      focusCell(Math.max(0, r - 1), c)
    } else if (e.key === 'ArrowRight' && el.selectionStart === el.value.length && c < cols - 1) {
      e.preventDefault()
      focusCell(r, c + 1)
    } else if (e.key === 'ArrowLeft' && el.selectionStart === 0 && c > 0) {
      e.preventDefault()
      focusCell(r, c - 1)
    } else if (e.key === 'Escape') {
      el.blur()
    }
  }

  const stepper = (label: string, value: number, onChange: (v: number) => void) => (
    <div className="cm-stepper" role="group" aria-label={label}>
      <button type="button" aria-label={`Fewer ${label}`} disabled={value <= 1} onPointerDown={grab} onClick={() => onChange(value - 1)}>
        <Minus size={12} strokeWidth={2.6} />
      </button>
      <span>
        {value} <i>{label}</i>
      </span>
      <button type="button" aria-label={`More ${label}`} disabled={value >= MAX_DIM} onPointerDown={grab} onClick={() => onChange(value + 1)}>
        <Plus size={12} strokeWidth={2.6} />
      </button>
    </div>
  )

  return (
    <HTMLContainer>
      <div
        className="cm-card cm-matrix"
        style={{ width: w, height: h }}
        // Focusing a cell must never scroll the card sideways and clip the bracket.
        onScroll={(e) => {
          e.currentTarget.scrollLeft = 0
          e.currentTarget.scrollTop = 0
        }}
      >
        <div className="cm-matrix-head" style={{ height: HEAD_H }}>
          <input
            className="cm-matrix-name"
            aria-label="Matrix name"
            value={name}
            maxLength={24}
            spellCheck={false}
            style={{ pointerEvents: 'all' }}
            onPointerDown={grab}
            onFocus={() => editor.markHistoryStoppingPoint('rename-matrix')}
            onKeyDown={(e) => {
              e.stopPropagation()
              if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur()
            }}
            onChange={(e) => patch({ name: e.target.value })}
          />
          <div className="cm-matrix-steppers" style={{ pointerEvents: 'all' }}>
            {stepper('rows', rows, (v) => resize(v, cols))}
            {stepper('cols', cols, (v) => resize(rows, v))}
          </div>
        </div>

        <div className="cm-matrix-body" style={{ padding: PAD, paddingTop: 10 }}>
          <div
            ref={gridRef}
            className="cm-matrix-grid"
            style={{
              gridTemplateColumns: `repeat(${cols}, ${cw}px)`,
              gridAutoRows: `${CELL_H}px`,
              gap: GAP,
              pointerEvents: 'all',
            }}
          >
            {cells.map((value, i) => {
              const r = Math.floor(i / cols)
              const c = i % cols
              return (
                <input
                  key={i}
                  data-cell={`${r}-${c}`}
                  className="cm-cell"
                  value={value}
                  placeholder="0"
                  inputMode="text"
                  autoComplete="off"
                  spellCheck={false}
                  aria-label={`Row ${r + 1}, column ${c + 1}`}
                  onPointerDown={grab}
                  onFocus={(e) => {
                    editor.markHistoryStoppingPoint('edit-cell')
                    e.currentTarget.select()
                  }}
                  onKeyDown={(e) => onKey(e, r, c)}
                  onChange={(e) => setCell(i, e.target.value)}
                />
              )
            })}
          </div>
        </div>
      </div>
    </HTMLContainer>
  )
}

export class MatrixShapeUtil extends BaseBoxShapeUtil<MatrixShape> {
  static override type = 'matrix' as const
  static override props: RecordProps<MatrixShape> = {
    w: T.number,
    h: T.number,
    rows: T.number,
    cols: T.number,
    cells: T.arrayOf(T.string),
    name: T.string,
  }

  override getDefaultProps(): MatrixProps {
    const cells = ['', '', '', '']
    return { rows: 2, cols: 2, cells, name: 'A', ...matrixSize(2, 2, cells) }
  }

  override canResize() {
    return false
  }

  override component(shape: MatrixShape) {
    return <MatrixView shape={shape} />
  }

  override getIndicatorPath(shape: MatrixShape) {
    return rectPath(shape.props.w, shape.props.h)
  }
}
