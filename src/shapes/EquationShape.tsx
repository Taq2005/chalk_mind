import { useRef } from 'react'
import { BaseBoxShapeUtil, HTMLContainer, T, type RecordProps, type TLShape } from 'tldraw'
import { Latex, Shimmer, rectPath, useAutosize } from './shared'

export interface EquationProps {
  w: number
  h: number
  latex: string
  plain: string
  kind: 'equation' | 'function' | 'expression'
  loading: boolean
}

declare module 'tldraw' {
  interface TLGlobalShapePropsMap {
    equation: EquationProps
  }
}

export type EquationShape = TLShape<'equation'>

export const EDIT_EQUATION_EVENT = 'chalkmind:edit-equation'

const KIND_LABEL: Record<EquationProps['kind'], string> = {
  equation: 'Equation',
  function: 'Function',
  expression: 'Expression',
}

function EquationView({ shape }: { shape: EquationShape }) {
  const { w, h, latex, kind, loading } = shape.props
  const mathRef = useRef<HTMLDivElement>(null)
  const empty = loading && !latex

  useAutosize(shape.id, 'equation', mathRef, { padX: 64, padY: 66, minW: 200, enabled: !empty })

  return (
    <HTMLContainer>
      <div className="cm-card cm-eq" style={{ width: w, height: h }} data-loading={loading}>
        <div className="cm-chip">{KIND_LABEL[kind]}</div>
        <div className="cm-eq-body">
          {empty ? (
            <div className="cm-skeleton" aria-hidden>
              <i style={{ width: '70%' }} />
              <i style={{ width: '45%' }} />
            </div>
          ) : (
            <div ref={mathRef} className="cm-eq-math">
              <Latex tex={latex} />
            </div>
          )}
        </div>
        {loading ? <Shimmer label={empty ? 'Reading handwriting…' : undefined} /> : null}
      </div>
    </HTMLContainer>
  )
}

export class EquationShapeUtil extends BaseBoxShapeUtil<EquationShape> {
  static override type = 'equation' as const
  static override props: RecordProps<EquationShape> = {
    w: T.number,
    h: T.number,
    latex: T.string,
    plain: T.string,
    kind: T.literalEnum('equation', 'function', 'expression'),
    loading: T.boolean,
  }

  override getDefaultProps(): EquationProps {
    return { w: 240, h: 96, latex: '', plain: '', kind: 'equation', loading: false }
  }

  override canResize() {
    return false
  }

  /** Double-click, or Enter on a selected equation, opens the equation editor (the board owns the dialog). */
  override canEdit(shape: EquationShape) {
    return !shape.props.loading
  }

  override onEditStart(shape: EquationShape) {
    window.dispatchEvent(new CustomEvent(EDIT_EQUATION_EVENT, { detail: { id: shape.id } }))
    // The dialog is the editor; leave tldraw's own text-editing state straight away.
    queueMicrotask(() => this.editor.setEditingShape(null))
  }

  override onDoubleClick(shape: EquationShape) {
    if (shape.props.loading) return
    window.dispatchEvent(new CustomEvent(EDIT_EQUATION_EVENT, { detail: { id: shape.id } }))
  }

  override component(shape: EquationShape) {
    return <EquationView shape={shape} />
  }

  override getIndicatorPath(shape: EquationShape) {
    return rectPath(shape.props.w, shape.props.h)
  }
}
