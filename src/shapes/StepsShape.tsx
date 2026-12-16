import { useRef } from 'react'
import {
  BaseBoxShapeUtil,
  HTMLContainer,
  T,
  stopEventPropagation,
  useEditor,
  type RecordProps,
  type TLShape,
} from 'tldraw'
import { ChevronLeft, ChevronRight, CircleHelp, ShieldCheck, TriangleAlert } from 'lucide-react'
import { Latex, Shimmer, rectPath, useAutosize } from './shared'

export interface StepsProps {
  w: number
  h: number
  steps: { latex: string; text: string }[]
  current: number
  loading: boolean
  verification: 'verified' | 'mismatch' | 'unchecked'
  note: string
}

declare module 'tldraw' {
  interface TLGlobalShapePropsMap {
    steps: StepsProps
  }
}

export type StepsShape = TLShape<'steps'>

function Badge({ v, note }: { v: StepsProps['verification']; note: string }) {
  if (v === 'verified') {
    return (
      <span className="cm-badge cm-badge-ok" title={note}>
        <ShieldCheck size={13} strokeWidth={2.4} /> Verified by math.js
      </span>
    )
  }
  if (v === 'mismatch') {
    return (
      <span className="cm-badge cm-badge-bad" title={note}>
        <TriangleAlert size={13} strokeWidth={2.4} /> math.js disagrees
      </span>
    )
  }
  return (
    <span className="cm-badge cm-badge-muted" title={note}>
      <CircleHelp size={13} strokeWidth={2.4} /> Not auto-checked
    </span>
  )
}

function StepsView({ shape }: { shape: StepsShape }) {
  const editor = useEditor()
  const { w, h, steps, current, loading, verification, note } = shape.props
  const cardRef = useRef<HTMLDivElement>(null)
  const empty = loading && steps.length === 0

  useAutosize(shape.id, 'steps', cardRef, { padX: 0, padY: 0, fixedW: w, enabled: true })

  const go = (to: number) => {
    const next = Math.max(0, Math.min(steps.length - 1, to))
    if (next !== current) editor.updateShape({ id: shape.id, type: 'steps', props: { current: next } })
  }
  const stop = { onPointerDown: stopEventPropagation, onPointerUp: stopEventPropagation } as const
  const last = steps.length > 0 && current === steps.length - 1

  return (
    <HTMLContainer>
      <div ref={cardRef} className="cm-card cm-steps" style={{ width: w, minHeight: Math.min(h, 120) }} data-loading={loading}>
        <div className="cm-steps-head">
          <span className="cm-chip cm-chip-inline">Step by step</span>
          {!empty && steps.length > 0 ? <Badge v={verification} note={note} /> : null}
        </div>

        {empty ? (
          <div className="cm-skeleton cm-skeleton-steps" aria-hidden>
            <i style={{ width: '40%' }} />
            <i style={{ width: '85%' }} />
            <i style={{ width: '60%' }} />
          </div>
        ) : (
          <>
            {/* Every step is laid out in the same grid cell so the card is as tall as the tallest step and never jumps. */}
            <div className="cm-steps-stage">
              {steps.map((s, i) => (
                <div key={i} className="cm-step" data-active={i === current} data-past={i < current} aria-hidden={i !== current}>
                  <div className="cm-step-count">
                    Step {i + 1} <span>of {steps.length}</span>
                  </div>
                  <p className="cm-step-text">{s.text}</p>
                  <div className="cm-step-math">
                    <Latex tex={s.latex} display />
                  </div>
                </div>
              ))}
            </div>

            {last && note ? <p className="cm-step-note">{note}</p> : null}

            <div className="cm-steps-nav" style={{ pointerEvents: 'all' }} {...stop}>
              <button type="button" className="cm-btn cm-btn-ghost" onClick={() => go(current - 1)} disabled={current <= 0} aria-label="Previous step">
                <ChevronLeft size={16} />
              </button>
              <div className="cm-dots" role="tablist" aria-label="Steps">
                {steps.map((_, i) => (
                  <button
                    key={i}
                    type="button"
                    role="tab"
                    aria-selected={i === current}
                    aria-label={`Go to step ${i + 1}`}
                    className="cm-dot"
                    data-active={i === current}
                    data-seen={i < current}
                    onClick={() => go(i)}
                  />
                ))}
              </div>
              <button type="button" className="cm-btn cm-btn-primary" onClick={() => go(current + 1)} disabled={last} aria-label="Next step">
                Next <ChevronRight size={16} />
              </button>
            </div>
          </>
        )}
        {loading ? <Shimmer label={empty ? 'Working it out…' : undefined} /> : null}
      </div>
    </HTMLContainer>
  )
}

export class StepsShapeUtil extends BaseBoxShapeUtil<StepsShape> {
  static override type = 'steps' as const
  static override props: RecordProps<StepsShape> = {
    w: T.number,
    h: T.number,
    steps: T.arrayOf(T.object({ latex: T.string, text: T.string })),
    current: T.number,
    loading: T.boolean,
    verification: T.literalEnum('verified', 'mismatch', 'unchecked'),
    note: T.string,
  }

  override getDefaultProps(): StepsProps {
    return { w: 460, h: 220, steps: [], current: 0, loading: false, verification: 'unchecked', note: '' }
  }

  override canResize() {
    return false
  }

  override component(shape: StepsShape) {
    return <StepsView shape={shape} />
  }

  override getIndicatorPath(shape: StepsShape) {
    return rectPath(shape.props.w, shape.props.h)
  }
}
