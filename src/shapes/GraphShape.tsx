import { useEffect, useMemo, useRef, useState } from 'react'
import fpModule from 'function-plot'
import {
  BaseBoxShapeUtil,
  HTMLContainer,
  T,
  stopEventPropagation,
  useEditor,
  useIsEditing,
  useValue,
  type RecordProps,
  type TLShape,
} from 'tldraw'
import { RotateCcw } from 'lucide-react'
import { Latex, rectPath } from './shared'
import { findPois, formatPoint, type GraphFn } from '../lib/graphmath'
import { fnColor } from '../lib/palette'

// function-plot is a CommonJS package; depending on the bundler its default import arrives
// either as the function itself or wrapped as { default: fn }. Handle both.
const functionPlot: typeof fpModule = (fpModule as unknown as { default?: typeof fpModule }).default ?? fpModule

export interface GraphProps {
  w: number
  h: number
  /** Legacy single-function fields (Phase 1 boards). `fns` wins when present. */
  fn: string
  fnType: 'linear' | 'implicit'
  /** LaTeX shown in the header chip (legacy). */
  label: string
  note: string
  /** Saved viewport: [x0, x1, y0, y1]. Empty means "use the default". */
  view: number[]
  /** Default viewport used by "reset view": [x0, x1, y0, y1]. */
  home: number[]
  /** Every function on the graph. Optional so boards saved before Phase 2 still load. */
  fns?: GraphFn[]
  /** Mark roots and intersections. */
  poi?: boolean
}

declare module 'tldraw' {
  interface TLGlobalShapePropsMap {
    graph: GraphProps
  }
}

export type GraphShape = TLShape<'graph'>

export const GRAPH_HEADER_H = 40
export const GRAPH_FOOTER_H = 34

/** The functions on a graph, falling back to the single Phase 1 function. */
export function getFns(p: Pick<GraphProps, 'fns' | 'fn' | 'fnType' | 'label'>): GraphFn[] {
  if (p.fns && p.fns.length > 0) return p.fns
  return [{ expr: p.fn, kind: p.fnType, tex: p.label }]
}

const SVG_NS = 'http://www.w3.org/2000/svg'

function GraphView({ shape }: { shape: GraphShape }) {
  const editor = useEditor()
  const { w, h, note, view, home } = shape.props
  const fns = useMemo(() => getFns(shape.props), [shape.props])
  const showPoi = shape.props.poi ?? false
  const isEditing = useIsEditing(shape.id)
  const dark = useValue('dark', () => editor.getColorMode() === 'dark', [editor])
  const hostRef = useRef<HTMLDivElement>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<number[]>(view)
  const chartRef = useRef<ReturnType<typeof functionPlot> | null>(null)
  const fnsRef = useRef(fns)
  fnsRef.current = fns
  const poiRef = useRef(showPoi)
  poiRef.current = showPoi

  const plotW = Math.max(120, Math.round(w))
  const plotH = Math.max(100, Math.round(h - GRAPH_HEADER_H - GRAPH_FOOTER_H))
  const fnKey = JSON.stringify(fns.map((f) => [f.expr, f.kind]))

  /** Draw roots and intersections over the plot, in plot coordinates. Safe to call at any time. */
  const drawPois = useRef(() => {})
  drawPois.current = () => {
    const chart = chartRef.current as unknown as {
      meta?: { xScale: { (n: number): number; domain(): number[] }; yScale: { (n: number): number } }
    } | null
    const content = hostRef.current?.querySelector('g.content') ?? null
    if (!chart?.meta || !content) return
    content.querySelectorAll('.cm-poi').forEach((n) => n.remove())
    if (!poiRef.current) return
    const { xScale, yScale } = chart.meta
    const [d0, d1] = xScale.domain()
    const span = d1 - d0
    if (!Number.isFinite(span) || span <= 0) return
    const pois = findPois(fnsRef.current, d0 - span * 1.5, d1 + span * 1.5)
    const layer = document.createElementNS(SVG_NS, 'g')
    layer.setAttribute('class', 'cm-poi')
    // Labels that would land on top of an earlier label are left out (the dot keeps its tooltip).
    const taken: { x0: number; y0: number; x1: number; y1: number }[] = []
    const free = (r: { x0: number; y0: number; x1: number; y1: number }) =>
      !taken.some((t) => r.x0 < t.x1 && r.x1 > t.x0 && r.y0 < t.y1 && r.y1 > t.y0)
    for (const p of pois) {
      const cx = xScale(p.x)
      const cy = yScale(p.y)
      if (!Number.isFinite(cx) || !Number.isFinite(cy)) continue
      const g = document.createElementNS(SVG_NS, 'g')
      g.setAttribute('data-poi', p.type)
      const dot = document.createElementNS(SVG_NS, 'circle')
      dot.setAttribute('class', 'cm-poi-dot')
      dot.setAttribute('cx', String(cx))
      dot.setAttribute('cy', String(cy))
      dot.setAttribute('r', p.type === 'root' ? '4.5' : '5.5')
      const colour = fnColor(p.fns[0] ?? 0, dark)
      dot.setAttribute('fill', p.type === 'root' ? colour : 'var(--cm-inset)')
      dot.setAttribute('stroke', p.type === 'root' ? 'var(--cm-inset)' : colour)
      const title = document.createElementNS(SVG_NS, 'title')
      title.textContent = `${p.type === 'root' ? 'Root' : 'Intersection'} ${formatPoint(p)}`
      dot.appendChild(title)
      g.appendChild(dot)
      const text = formatPoint(p)
      const tw = text.length * 6.4
      const spots = [
        { x: cx + 8, y: cy - 8 },
        { x: cx + 8, y: cy + 17 },
        { x: cx - 8 - tw, y: cy - 8 },
        { x: cx - 8 - tw, y: cy + 17 },
      ]
      for (const at of spots) {
        const r = { x0: at.x - 2, y0: at.y - 12, x1: at.x + tw + 2, y1: at.y + 3 }
        if (!free(r)) continue
        taken.push(r)
        const label = document.createElementNS(SVG_NS, 'text')
        label.setAttribute('class', 'cm-poi-label')
        label.setAttribute('x', String(at.x))
        label.setAttribute('y', String(at.y))
        label.textContent = text
        g.appendChild(label)
        break
      }
      layer.appendChild(g)
    }
    content.appendChild(layer)
  }

  // Keep the live viewport (what the teacher zoomed to) separate from React state.
  // When the saved view changes from outside (domain inputs, Reset, Fit), rebuild the chart at the new window.
  // function-plot has no public "set the window" call, and a rebuild is instant.
  const [bump, setBump] = useState(0)
  useEffect(() => {
    const target = view.length === 4 ? view : home
    const live = viewRef.current.length === 4 ? viewRef.current : home
    const same = target.every((n, i) => Math.abs(n - live[i]) < 1e-9)
    viewRef.current = view
    if (!same) setBump((n) => n + 1)
  }, [view, home])

  // (Re)build the plot when its inputs change.
  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    host.innerHTML = ''
    const v = viewRef.current.length === 4 ? viewRef.current : home
    try {
      const chart = functionPlot({
        target: host,
        width: plotW,
        height: plotH,
        grid: true,
        xAxis: { domain: [v[0], v[1]] },
        yAxis: { domain: [v[2], v[3]] },
        data: fnsRef.current.map((f, i) => ({
          fn: f.expr,
          fnType: f.kind,
          color: fnColor(i, dark),
          graphType: f.kind === 'implicit' ? 'interval' : 'polyline',
        })),
        tip: { xLine: true, yLine: true },
      })
      chartRef.current = chart
      chart.on('all:zoom', () => {
        const { xScale, yScale } = chart.meta
        viewRef.current = [...xScale.domain(), ...yScale.domain()]
        drawPois.current()
      })
      chart.on('after:draw', () => drawPois.current())
      drawPois.current()
    } catch (err) {
      console.warn('ChalkMind: could not plot', fnsRef.current, err)
      host.textContent = 'Could not plot this expression.'
    }
    return () => {
      chartRef.current = null
    }
    // `view` is intentionally excluded: zooming must not rebuild the chart.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fnKey, plotW, plotH, dark, home, bump])

  // Toggling the markers only redraws them.
  useEffect(() => {
    drawPois.current()
  }, [showPoi])

  // Save the viewport back to the shape when the teacher stops editing.
  const wasEditing = useRef(false)
  useEffect(() => {
    if (wasEditing.current && !isEditing && viewRef.current.length === 4) {
      editor.run(() => editor.updateShape({ id: shape.id, type: 'graph', props: { view: viewRef.current } }), { history: 'ignore' })
    }
    wasEditing.current = isEditing
  }, [editor, isEditing, shape.id])

  // While editing, the plot must own wheel events so scrolling zooms the graph, not the canvas.
  useEffect(() => {
    const el = wrapRef.current
    if (!el || !isEditing) return
    const stop = (e: WheelEvent) => e.stopPropagation()
    el.addEventListener('wheel', stop, { passive: false })
    return () => el.removeEventListener('wheel', stop)
  }, [isEditing])

  const reset = () => {
    viewRef.current = []
    editor.run(() => editor.updateShape({ id: shape.id, type: 'graph', props: { view: [] } }), { history: 'ignore' })
    setBump((n) => n + 1)
  }

  return (
    <HTMLContainer>
      <div className="cm-card cm-graph" style={{ width: w, height: h }} data-editing={isEditing}>
        <div className="cm-graph-head" style={{ height: GRAPH_HEADER_H }}>
          <span className="cm-chip cm-chip-inline">Graph</span>
          <span className="cm-legend" aria-label="Legend">
            {fns.map((f, i) => (
              <span className="cm-legend-item" key={i} data-legend={i}>
                <i className="cm-legend-dot" style={{ background: fnColor(i, dark) }} />
                <Latex tex={f.tex} />
              </span>
            ))}
          </span>
          {isEditing ? (
            <button
              type="button"
              className="cm-btn cm-btn-ghost cm-graph-reset"
              style={{ pointerEvents: 'all' }}
              onPointerDown={stopEventPropagation}
              onClick={reset}
              title="Reset view"
            >
              <RotateCcw size={13} /> Reset
            </button>
          ) : null}
        </div>

        <div
          ref={wrapRef}
          className="cm-graph-plot"
          style={{ height: plotH, pointerEvents: isEditing ? 'all' : 'none', cursor: isEditing ? 'grab' : 'default' }}
          onPointerDown={isEditing ? stopEventPropagation : undefined}
          onTouchStart={isEditing ? stopEventPropagation : undefined}
        >
          <div ref={hostRef} />
        </div>

        <div className="cm-graph-foot" style={{ height: GRAPH_FOOTER_H }}>
          {isEditing ? 'Scroll to zoom · drag to pan · Esc to finish' : `Double-click to zoom and pan.${note ? ' ' + note : ''}`}
        </div>
      </div>
    </HTMLContainer>
  )
}

const fnValidator = T.object({
  expr: T.string,
  kind: T.literalEnum('linear', 'implicit'),
  tex: T.string,
  src: T.string.optional(),
})

export class GraphShapeUtil extends BaseBoxShapeUtil<GraphShape> {
  static override type = 'graph' as const
  static override props: RecordProps<GraphShape> = {
    w: T.number,
    h: T.number,
    fn: T.string,
    fnType: T.literalEnum('linear', 'implicit'),
    label: T.string,
    note: T.string,
    view: T.arrayOf(T.number),
    home: T.arrayOf(T.number),
    fns: T.arrayOf(fnValidator).optional(),
    poi: T.boolean.optional(),
  }

  override getDefaultProps(): GraphProps {
    return {
      w: 460,
      h: 360,
      fn: 'x',
      fnType: 'linear',
      label: 'y = x',
      note: '',
      view: [],
      home: [-10, 10, -8, 8],
      fns: [{ expr: 'x', kind: 'linear', tex: 'y=x' }],
      poi: true,
    }
  }

  override canEdit() {
    return true
  }

  override canResize() {
    return true
  }

  override isAspectRatioLocked() {
    return false
  }

  override component(shape: GraphShape) {
    return <GraphView shape={shape} />
  }

  override getIndicatorPath(shape: GraphShape) {
    return rectPath(shape.props.w, shape.props.h)
  }
}
