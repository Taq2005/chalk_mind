import { useEffect, useRef, useState } from 'react'
import { useEditor, useValue, type TLShapeId } from 'tldraw'
import { Plus, RotateCcw, Scan, X } from 'lucide-react'
import { MAX_FNS, fnInputText, parseFnInput, round2, suggestDomainsMulti, type GraphFn } from '../lib/graphmath'
import { fnColor } from '../lib/palette'
import { GRAPH_FOOTER_H, GRAPH_HEADER_H, getFns, type GraphShape } from '../shapes/GraphShape'
import { pendingGraphFocus } from '../actions'

const SUGGESTIONS = ['x', 'sin(x)', 'x^2 - 4', 'cos(x)', '2x + 1', 'x^3']
const LIMIT = 1e6
const PANEL_W = 372

const fmt = (n: number) => String(Number(n.toPrecision(6)))

/** A floating editor for the selected graph: functions, domain and range, and the marker toggle. */
export function GraphPanel() {
  const editor = useEditor()
  const dark = useValue('dark', () => editor.getColorMode() === 'dark', [editor])

  const info = useValue(
    'graphpanel',
    () => {
      if (editor.getCurrentToolId() !== 'select') return null
      const sel = editor.getSelectedShapes()
      if (sel.length !== 1 || sel[0].type !== 'graph') return null
      // While the teacher pans and zooms inside the graph, keep the panel out of the way.
      if (editor.getEditingShapeId() === sel[0].id) return null
      const b = editor.getSelectionPageBounds()
      if (!b) return null
      const tl = editor.pageToViewport({ x: b.minX, y: b.minY })
      const br = editor.pageToViewport({ x: b.maxX, y: b.maxY })
      const vp = editor.getViewportScreenBounds()
      const count = (sel[0] as GraphShape).props.fns?.length ?? 1
      const panelH = Math.min(221 + 41 * count, vp.h - 150)
      const clampY = (y: number) => Math.min(Math.max(y, 76), Math.max(76, vp.h - panelH - 104))
      // Never cover the graph being edited: beside it if there is room, else below or above, else docked in a corner.
      let x: number
      let y: number
      if (br.x + 16 + PANEL_W <= vp.w - 12) {
        x = br.x + 16
        y = clampY(tl.y)
      } else if (tl.x - 16 - PANEL_W >= 12) {
        x = tl.x - 16 - PANEL_W
        y = clampY(tl.y)
      } else if (br.y + 14 + panelH <= vp.h - 104) {
        x = Math.min(Math.max((tl.x + br.x) / 2 - PANEL_W / 2, 12), vp.w - PANEL_W - 12)
        y = br.y + 14
      } else if (tl.y - 14 - panelH >= 76) {
        x = Math.min(Math.max((tl.x + br.x) / 2 - PANEL_W / 2, 12), vp.w - PANEL_W - 12)
        y = tl.y - 14 - panelH
      } else {
        x = Math.max(12, vp.w - PANEL_W - 12)
        y = clampY(76)
      }
      return { id: sel[0].id as TLShapeId, x, y }
    },
    [editor],
  )

  const shape = useValue('graphshape', () => (info ? (editor.getShape(info.id) as GraphShape | undefined) : undefined), [editor, info?.id])
  const [drafts, setDrafts] = useState<Record<number, string>>({})
  const [errors, setErrors] = useState<Record<number, string>>({})
  const [domain, setDomain] = useState<string[] | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const [focusIdx, setFocusIdx] = useState<number | null>(null)

  // Forget half-typed text when a different graph is selected.
  useEffect(() => {
    setDrafts({})
    setErrors({})
    setDomain(null)
  }, [info?.id])

  // A graph created with the G key opens with its first function selected, ready to type over.
  useEffect(() => {
    if (!info || pendingGraphFocus.id !== info.id) return
    pendingGraphFocus.id = null
    setFocusIdx(0)
  }, [info])

  useEffect(() => {
    if (focusIdx === null) return
    const el = listRef.current?.querySelectorAll<HTMLInputElement>('input.cm-fn-input')[focusIdx]
    if (el) {
      el.focus()
      el.select()
    }
    setFocusIdx(null)
  }, [focusIdx, shape])

  if (!info || !shape) return null
  const fns = getFns(shape.props)
  const poi = shape.props.poi ?? false
  const view = shape.props.view.length === 4 ? shape.props.view : shape.props.home
  const plotW = shape.props.w
  const plotH = shape.props.h - GRAPH_HEADER_H - GRAPH_FOOTER_H

  const update = (props: Record<string, unknown>) => editor.updateShape({ id: shape.id, type: 'graph', props })
  const stamp = (name: string) => editor.markHistoryStoppingPoint(name)

  const writeFns = (next: GraphFn[], extra: Record<string, unknown> = {}) => {
    update({ fns: next, fn: next[0].expr, fnType: next[0].kind, label: next[0].tex, ...extra })
  }

  const onType = (i: number, text: string) => {
    setDrafts((d) => ({ ...d, [i]: text }))
    const parsed = parseFnInput(text)
    if ('error' in parsed) {
      setErrors((e) => ({ ...e, [i]: parsed.error }))
      return
    }
    setErrors((e) => {
      const { [i]: _drop, ...rest } = e
      return rest
    })
    const next = fns.map((f, k) => (k === i ? parsed.fn : f))
    writeFns(next)
  }

  const blurFn = (i: number) => {
    // Leave an invalid draft visible only while it has focus; the graph keeps the last good function.
    setDrafts((d) => {
      const { [i]: _drop, ...rest } = d
      return rest
    })
    setErrors((e) => {
      const { [i]: _drop, ...rest } = e
      return rest
    })
  }

  const addFn = () => {
    if (fns.length >= MAX_FNS) return
    stamp('add-function')
    // Pick the first suggestion that is not already on the graph.
    const taken = new Set(fns.map((f) => f.expr))
    const text = SUGGESTIONS.find((s) => {
      const p = parseFnInput(s)
      return 'fn' in p && !taken.has(p.fn.expr)
    })
    const parsed = parseFnInput(text ?? 'x')
    if ('error' in parsed) return
    writeFns([...fns, parsed.fn])
    setFocusIdx(fns.length)
  }

  const removeFn = (i: number) => {
    if (fns.length <= 1) return
    stamp('remove-function')
    setDrafts({})
    setErrors({})
    writeFns(fns.filter((_, k) => k !== i))
  }

  const fit = () => {
    stamp('fit-graph')
    const d = suggestDomainsMulti(fns, plotW, plotH)
    const home = [d.x[0], d.x[1], d.y[0], d.y[1]].map(round2)
    update({ home, view: [] })
    setDomain(null)
  }

  const resetView = () => {
    stamp('reset-graph-view')
    update({ view: [] })
    setDomain(null)
  }

  const domainValues = domain ?? view.map(fmt)
  const domainBad = (() => {
    const n = domainValues.map((s) => Number(s))
    if (n.some((v) => !Number.isFinite(v) || Math.abs(v) > LIMIT)) return true
    return n[0] >= n[1] || n[2] >= n[3]
  })()

  const commitDomain = () => {
    if (!domain) return
    if (domainBad) return
    stamp('graph-domain')
    update({ view: domain.map(Number) })
  }

  const setDomainAt = (i: number, text: string) => {
    const next = [...domainValues]
    next[i] = text
    setDomain(next)
    const n = next.map((s) => Number(s))
    if (next.every((s) => s.trim() !== '') && n.every((v) => Number.isFinite(v) && Math.abs(v) <= LIMIT) && n[0] < n[1] && n[2] < n[3]) {
      update({ view: n })
    }
  }

  const labels = ['x min', 'x max', 'y min', 'y max']

  return (
    <div
      className="cm-ui cm-panel cm-gpanel"
      style={{ left: info.x, top: info.y, maxHeight: 'calc(100vh - 180px)', overflowY: 'auto' }}
      role="group"
      aria-label="Graph settings"
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <p className="cm-gpanel-title">Functions</p>
      <div className="cm-fnlist" ref={listRef}>
        {fns.map((f, i) => (
          <div key={i}>
            <div className="cm-fnrow">
              <i className="cm-fndot" style={{ background: fnColor(i, dark) }} />
              <input
                className="cm-input cm-fn-input"
                aria-label={`Function ${i + 1}`}
                aria-invalid={!!errors[i]}
                spellCheck={false}
                autoComplete="off"
                value={drafts[i] ?? fnInputText(f)}
                placeholder="e.g. x^2 or sin(x)"
                onFocus={() => stamp('edit-function')}
                onChange={(e) => onType(i, e.target.value)}
                onBlur={() => blurFn(i)}
              />
              <button
                type="button"
                className="cm-icon-btn"
                aria-label={`Remove function ${i + 1}`}
                title="Remove"
                disabled={fns.length <= 1}
                onClick={() => removeFn(i)}
              >
                <X size={15} />
              </button>
            </div>
            {errors[i] ? <p className="cm-fnerr">{errors[i]}</p> : null}
          </div>
        ))}
      </div>
      <div className="cm-gpanel-row">
        <button type="button" className="cm-btn" onClick={addFn} disabled={fns.length >= MAX_FNS} title={fns.length >= MAX_FNS ? `Up to ${MAX_FNS} functions` : 'Add another function'}>
          <Plus size={15} /> Add function
        </button>
        <label className="cm-check">
          <input
            type="checkbox"
            checked={poi}
            onChange={(e) => {
              stamp('graph-markers')
              update({ poi: e.target.checked })
            }}
          />
          Mark roots &amp; intersections
        </label>
      </div>

      <hr />
      <p className="cm-gpanel-title">Domain and range</p>
      <div className="cm-domain">
        {labels.map((label, i) => (
          <label key={label}>
            {label}
            <input
              className="cm-input cm-dom-input"
              inputMode="decimal"
              aria-label={label}
              aria-invalid={domainBad && domain !== null}
              value={domainValues[i]}
              onFocus={() => stamp('graph-domain')}
              onChange={(e) => setDomainAt(i, e.target.value)}
              onBlur={() => (domainBad ? setDomain(null) : commitDomain())}
              onKeyDown={(e) => {
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
              }}
            />
          </label>
        ))}
      </div>
      {domain && domainBad ? <p className="cm-fnerr" style={{ marginLeft: 0 }}>Each minimum must be smaller than its maximum.</p> : null}
      <div className="cm-gpanel-row">
        <button type="button" className="cm-btn" onClick={fit} title="Choose a window that shows every function">
          <Scan size={15} /> Fit to functions
        </button>
        <button type="button" className="cm-btn" onClick={resetView} title="Back to the starting window">
          <RotateCcw size={14} /> Reset view
        </button>
      </div>
    </div>
  )
}
