import { Box, createShapeId, type Editor, type TLShapeId } from 'tldraw'
import { AiError, convertImage, explainProblem } from './lib/ai'
import { findFreeSpot, placeInView } from './lib/placement'
import { verifyExplain, toPlotSpec } from './lib/mathcheck'
import { latexToPlain } from './lib/latex'
import { parseFnInput, suggestDomainsMulti, round2, type GraphFn } from './lib/graphmath'
import {
  MAX_DIM,
  MatrixError,
  addMatrices,
  determinant,
  eigenvalues,
  flatToCells,
  inverse,
  multiplyMatrices,
  rank,
  transposeMatrix,
  type MatrixInput,
  type MatrixOutput,
} from './lib/matrix'
import type { MathKind } from './lib/types'
import type { EquationShape, MatrixShape } from './shapes'
import { matrixSize } from './shapes/MatrixShape'

export interface Notice {
  title: string
  description?: string
  severity?: 'info' | 'warning' | 'error' | 'success'
}

export interface Ctx {
  editor: Editor
  notify: (n: Notice) => void
  setConverting: (bounds: Box | null) => void
  setExplaining: (id: TLShapeId, on: boolean) => void
}

/** Shape types that count as the teacher's own writing/drawing. */
const INK_TYPES = new Set(['draw', 'line', 'geo', 'arrow'])
const OUR_TYPES = new Set(['equation', 'graph', 'steps', 'matrix'])

/** Set when a graph is created from the keyboard so its editor can focus the first input. */
export const pendingGraphFocus: { id: TLShapeId | null } = { id: null }

export function friendlyError(err: unknown): Notice {
  if (err instanceof AiError) {
    switch (err.code) {
      case 'RATE_LIMIT':
        return {
          title: 'The AI needs a breather',
          description: `${err.message} Tip: “Load demo board” works without any AI quota.`,
          severity: 'warning',
        }
      case 'NETWORK':
        return { title: 'You seem to be offline', description: err.message, severity: 'error' }
      case 'NO_BACKEND':
        return { title: 'AI backend not running', description: err.message, severity: 'error' }
      case 'NO_KEY':
      case 'BAD_KEY':
      case 'MODEL_NOT_FOUND':
        return { title: 'The AI is not set up yet', description: err.message, severity: 'error' }
      case 'UNREADABLE':
        return { title: "Couldn't read that", description: err.message, severity: 'warning' }
      case 'TOO_LARGE':
        return { title: 'Selection too large', description: err.message, severity: 'warning' }
      default:
        return { title: 'Something went wrong', description: err.message, severity: 'error' }
    }
  }
  return { title: 'Something went wrong', description: 'Please try again in a moment.', severity: 'error' }
}

/** Is `p` inside the polygon? (ray casting) */
export function inPolygon(p: { x: number; y: number }, poly: { x: number; y: number }[]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]
    const b = poly[j]
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

/** Select every shape that a lasso loop (in page coordinates) mostly encloses. */
export function selectInsidePolygon(editor: Editor, poly: { x: number; y: number }[]): TLShapeId[] {
  const hits: TLShapeId[] = []
  for (const shape of editor.getCurrentPageShapes()) {
    if (editor.isShapeOrAncestorLocked(shape)) continue
    const transform = editor.getShapePageTransform(shape)
    let pts = editor
      .getShapeGeometry(shape)
      .vertices.map((v) => transform.applyToPoint(v))
    if (pts.length === 0) {
      const b = editor.getShapePageBounds(shape)
      if (!b) continue
      pts = [{ x: b.midX, y: b.midY } as (typeof pts)[number]]
    }
    // Sample at most ~60 points per shape.
    const stride = Math.max(1, Math.floor(pts.length / 60))
    let total = 0
    let inside = 0
    for (let i = 0; i < pts.length; i += stride) {
      total++
      if (inPolygon(pts[i], poly)) inside++
    }
    if (total > 0 && inside / total >= 0.6) hits.push(shape.id)
  }
  return hits
}

/** True if at least one hand-drawn stroke is selected. */
export function hasInk(editor: Editor): boolean {
  return editor.getSelectedShapes().some((s) => s.type === 'draw')
}

function ensureVisible(editor: Editor, boxes: Box[]) {
  const target = Box.Common(boxes)
  // Treat the floating top bar and bottom toolbar as occupied space, not just the viewport edge.
  const tl = editor.pageToViewport({ x: target.minX, y: target.minY })
  const br = editor.pageToViewport({ x: target.maxX, y: target.maxY })
  const vp = editor.getViewportScreenBounds()
  const fits = tl.x >= 16 && tl.y >= 76 && br.x <= vp.w - 16 && br.y <= vp.h - 112
  if (fits) return
  editor.zoomToBounds(target.clone().expandBy(40), {
    animation: { duration: 380 },
    inset: 120,
    targetZoom: Math.min(editor.getZoomLevel(), 1),
  })
}

/* ------------------------------------------------------------------ */
/* Matrices: creating, naming, connecting                              */
/* ------------------------------------------------------------------ */

/** A, B, C ... the first letter no matrix on this page is using. */
export function nextMatrixName(editor: Editor): string {
  const used = new Set(
    editor
      .getCurrentPageShapes()
      .filter((s): s is MatrixShape => s.type === 'matrix')
      .map((s) => s.props.name),
  )
  for (let i = 0; i < 26; i++) {
    const letter = String.fromCharCode(65 + i)
    if (!used.has(letter)) return letter
  }
  return `M${used.size + 1}`
}

interface NewMatrix {
  cells: string[][]
  name?: string
  /** Centre the matrix here; otherwise it goes in the visible middle of the canvas. */
  center?: { x: number; y: number }
  /** Top-left corner; takes priority over center. */
  at?: { x: number; y: number }
}

export function createMatrix(editor: Editor, opts: NewMatrix): TLShapeId {
  const rows = opts.cells.length
  const cols = opts.cells[0]?.length ?? 0
  const flat = opts.cells.flat()
  const size = matrixSize(rows, cols, flat)
  const pos = opts.at
    ? opts.at
    : opts.center
      ? { x: opts.center.x - size.w / 2, y: opts.center.y - size.h / 2 }
      : placeInView(editor, size)
  const id = createShapeId()
  editor.createShape<MatrixShape>({
    id,
    type: 'matrix',
    x: pos.x,
    y: pos.y,
    props: { ...size, rows, cols, cells: flat, name: opts.name ?? nextMatrixName(editor) },
  })
  return id
}

/** The "M" shortcut and toolbar button: a blank 2x2 matrix in the middle of the screen. */
export function insertMatrix(ctx: Ctx) {
  const { editor } = ctx
  editor.markHistoryStoppingPoint('insert-matrix')
  const id = createMatrix(editor, { cells: [['', ''], ['', '']] })
  editor.setCurrentTool('select')
  editor.select(id)
  const mb = editor.getShapePageBounds(id)
  if (mb) ensureVisible(editor, [mb])
  // Put the cursor in the first cell so the teacher can start typing straight away.
  window.setTimeout(() => {
    document.querySelector<HTMLInputElement>(`[data-shape-id="${id}"] [data-cell="0-0"], [data-cell="0-0"]`)?.focus()
  }, 60)
}

/** Draw an arrow from one shape to another, glued to both so it follows them around. */
function connect(editor: Editor, fromId: TLShapeId, toId: TLShapeId) {
  const a = editor.getShapePageBounds(fromId)
  const b = editor.getShapePageBounds(toId)
  if (!a || !b) return
  const arrowId = createShapeId()
  editor.createShape({
    id: arrowId,
    type: 'arrow',
    x: a.midX,
    y: a.midY,
    props: { color: 'yellow', start: { x: 0, y: 0 }, end: { x: b.midX - a.midX, y: b.midY - a.midY } },
  })
  const anchor = { normalizedAnchor: { x: 0.5, y: 0.5 }, isExact: false, isPrecise: false, snap: 'none' as const }
  editor.createBindings([
    { type: 'arrow', fromId: arrowId, toId: fromId, props: { terminal: 'start', ...anchor } },
    { type: 'arrow', fromId: arrowId, toId: toId, props: { terminal: 'end', ...anchor } },
  ])
}

export type MatrixOp = 'add' | 'multiply' | 'multiplyReverse' | 'determinant' | 'inverse' | 'transpose' | 'rank' | 'eigenvalues'

/** The selected matrices, left to right, if (and only if) the selection is one or two matrices. */
export function getMatrixSelection(editor: Editor): MatrixShape[] | null {
  const shapes = editor.getSelectedShapes()
  if (shapes.length < 1 || shapes.length > 2 || !shapes.every((s) => s.type === 'matrix')) return null
  const matrices = shapes as MatrixShape[]
  return matrices.slice().sort((p, q) => p.x - q.x || p.y - q.y)
}

const toInput = (s: MatrixShape): MatrixInput => ({
  name: s.props.name.trim() || 'Matrix',
  cells: flatToCells(s.props.cells, s.props.rows, s.props.cols),
})

/** Compute with math.js and show the answer as a new matrix, joined to its inputs by arrows. */
export function runMatrixOp(ctx: Ctx, op: MatrixOp) {
  const { editor } = ctx
  const sources = getMatrixSelection(editor)
  if (!sources) return
  const inputs = sources.map(toInput)
  const two = op === 'add' || op === 'multiply' || op === 'multiplyReverse'

  if (two && inputs.length !== 2) {
    ctx.notify({ title: 'Select two matrices', description: 'Hold Shift and click a second matrix, then choose the operation.', severity: 'info' })
    return
  }
  if (!two && inputs.length !== 1) {
    ctx.notify({ title: 'Select one matrix', description: 'This operation works on a single matrix.', severity: 'info' })
    return
  }

  let out: MatrixOutput
  try {
    switch (op) {
      case 'add':
        out = addMatrices(inputs[0], inputs[1])
        break
      case 'multiply':
        out = multiplyMatrices(inputs[0], inputs[1])
        break
      case 'multiplyReverse':
        out = multiplyMatrices(inputs[1], inputs[0])
        break
      case 'determinant':
        out = determinant(inputs[0])
        break
      case 'inverse':
        out = inverse(inputs[0])
        break
      case 'transpose':
        out = transposeMatrix(inputs[0])
        break
      case 'rank':
        out = rank(inputs[0])
        break
      case 'eigenvalues':
        out = eigenvalues(inputs[0])
        break
    }
  } catch (err) {
    ctx.notify({
      title: "Can't do that",
      description: err instanceof MatrixError ? err.message : 'Something is wrong with the numbers in these matrices.',
      severity: 'warning',
    })
    return
  }

  const bounds = Box.Common(sources.map((s) => editor.getShapePageBounds(s.id)).filter((b): b is Box => !!b))
  const flat = out.cells.flat()
  const size = matrixSize(out.cells.length, out.cells[0].length, flat)
  const at = findFreeSpot(editor, bounds, size, sources.map((s) => s.id), 90)

  editor.markHistoryStoppingPoint('matrix-op')
  const resultId = createMatrix(editor, { cells: out.cells, name: out.name, at })
  for (const s of sources) connect(editor, s.id, resultId)
  editor.select(resultId)
  ensureVisible(editor, [bounds, new Box(at.x, at.y, size.w, size.h)])
}

/* ------------------------------------------------------------------ */
/* Handwriting -> equation or matrix                                   */
/* ------------------------------------------------------------------ */

export async function convertSelection(ctx: Ctx) {
  const { editor } = ctx
  const ink = editor.getSelectedShapes().filter((s) => !OUR_TYPES.has(s.type) && INK_TYPES.has(s.type))
  if (!ink.some((s) => s.type === 'draw')) {
    ctx.notify({ title: 'Select your handwriting first', description: 'Use the lasso (or drag a box) around the strokes, then press Convert.', severity: 'info' })
    return
  }
  const ids = ink.map((s) => s.id)
  const bounds = Box.Common(ids.map((id) => editor.getShapePageBounds(id)).filter((b): b is Box => !!b))

  ctx.setConverting(bounds)
  try {
    // Light background + dark ink gives the model the cleanest picture, whatever the board theme.
    const maxDim = Math.max(bounds.w, bounds.h) + 48
    const scale = Math.min(2.5, 1400 / Math.max(maxDim, 1))
    const { blob } = await editor.toImage(ids, { format: 'png', background: true, darkMode: false, padding: 24, scale, pixelRatio: 1 })
    const { result } = await convertImage(blob)

    if (result.type === 'matrix') {
      const rows = result.rows
      const width = rows?.[0]?.length ?? 0
      if (!rows || rows.length === 0 || width === 0 || rows.some((r) => r.length !== width)) {
        throw new AiError("I couldn't read that matrix. Write it a little larger, with the rows lined up.", 'UNREADABLE')
      }
      if (rows.length > MAX_DIM || width > MAX_DIM) {
        throw new AiError(`That matrix is ${rows.length}×${width}, but ChalkMind supports up to ${MAX_DIM}×${MAX_DIM}.`, 'UNREADABLE')
      }
      // One undo step: removes the matrix and brings the ink back.
      editor.markHistoryStoppingPoint('convert')
      const id = createMatrix(editor, { cells: rows, center: { x: bounds.midX, y: bounds.midY } })
      editor.deleteShapes(ids)
      editor.select(id)
      return
    }

    // One undo step: removes the equation and brings the ink back.
    editor.markHistoryStoppingPoint('convert')
    const id = createShapeId()
    const w = 240
    const h = 96
    editor.createShape<EquationShape>({
      id,
      type: 'equation',
      x: bounds.midX - w / 2,
      y: bounds.midY - h / 2,
      props: { w, h, latex: result.latex, plain: result.plainExpression, kind: result.type as MathKind, loading: false },
    })
    editor.deleteShapes(ids)
    editor.select(id)
  } catch (err) {
    ctx.notify(friendlyError(err))
  } finally {
    ctx.setConverting(null)
  }
}

/* ------------------------------------------------------------------ */
/* Typed equations (MathLive)                                          */
/* ------------------------------------------------------------------ */

/** Create or update an equation from LaTeX typed in the equation dialog. */
export function submitEquation(ctx: Ctx, latex: string, editId: TLShapeId | null) {
  const { editor } = ctx
  const clean = latex.trim()
  if (!clean) return
  const parsed = latexToPlain(clean)
  const props = { latex: clean, plain: parsed?.plain ?? '', kind: (parsed?.kind ?? 'expression') as MathKind }

  if (editId && editor.getShape(editId)) {
    editor.markHistoryStoppingPoint('edit-equation')
    editor.updateShape({ id: editId, type: 'equation', props })
    editor.select(editId)
  } else {
    const size = { w: 240, h: 96 }
    const pos = placeInView(editor, size)
    editor.markHistoryStoppingPoint('insert-equation')
    const id = createShapeId()
    editor.createShape<EquationShape>({ id, type: 'equation', x: pos.x, y: pos.y, props: { ...size, ...props, loading: false } })
    editor.setCurrentTool('select')
    editor.select(id)
    ensureVisible(editor, [new Box(pos.x, pos.y, size.w, size.h)])
  }
  if (!parsed) {
    ctx.notify({
      title: 'Shown, but not computable',
      description: "I couldn't turn that into something math.js can calculate, so Plot it and the answer check are skipped for this one.",
      severity: 'info',
    })
  }
}

/* ------------------------------------------------------------------ */
/* Graphs                                                              */
/* ------------------------------------------------------------------ */

const GRAPH = { w: 460, h: 360 }
const GRAPH_CHROME = 74 // header + footer

function graphProps(fns: GraphFn[], note: string, label: string) {
  const dom = suggestDomainsMulti(fns, GRAPH.w, GRAPH.h - GRAPH_CHROME)
  return {
    ...GRAPH,
    fn: fns[0].expr,
    fnType: fns[0].kind,
    label,
    note,
    view: [] as number[],
    home: [dom.x[0], dom.x[1], dom.y[0], dom.y[1]].map(round2),
    fns,
    poi: true,
  }
}

/** The "G" shortcut and toolbar button: a new graph of y = x^2, ready to edit. */
export function insertGraph(ctx: Ctx) {
  const { editor } = ctx
  const parsed = parseFnInput('x^2')
  if ('error' in parsed) return
  const pos = placeInView(editor, GRAPH)
  editor.markHistoryStoppingPoint('insert-graph')
  const id = createShapeId()
  editor.createShape({
    id,
    type: 'graph',
    x: pos.x,
    y: pos.y,
    props: graphProps([parsed.fn], 'Use the panel beside it to add functions.', parsed.fn.tex),
  })
  editor.setCurrentTool('select')
  pendingGraphFocus.id = id
  editor.select(id)
  ensureVisible(editor, [new Box(pos.x, pos.y, GRAPH.w, GRAPH.h)])
}

/* ------------------------------------------------------------------ */
/* Plot it                                                             */
/* ------------------------------------------------------------------ */

export function plotEquation(ctx: Ctx, eqId: TLShapeId) {
  const { editor } = ctx
  const eq = editor.getShape(eqId) as EquationShape | undefined
  const eqBounds = editor.getShapePageBounds(eqId)
  if (!eq || !eqBounds) return

  const spec = toPlotSpec(eq.props.plain, eq.props.kind)
  if (!spec) {
    ctx.notify({
      title: "Nothing to plot here",
      description: 'Plotting works for functions of x, equations in x, and curves in x and y. A plain number has no graph.',
      severity: 'info',
    })
    return
  }

  const fn: GraphFn = { expr: spec.fn, kind: spec.fnType, tex: eq.props.latex }
  const pos = findFreeSpot(editor, eqBounds, GRAPH, [eqId])

  editor.markHistoryStoppingPoint('plot')
  const id = createShapeId()
  editor.createShape({
    id,
    type: 'graph',
    x: pos.x,
    y: pos.y,
    props: graphProps([fn], spec.note, eq.props.latex),
  })
  editor.select(id)
  ensureVisible(editor, [eqBounds, new Box(pos.x, pos.y, GRAPH.w, GRAPH.h)])
}

/* ------------------------------------------------------------------ */
/* Explain                                                             */
/* ------------------------------------------------------------------ */

export async function explainEquation(ctx: Ctx, eqId: TLShapeId) {
  const { editor } = ctx
  const eq = editor.getShape(eqId) as EquationShape | undefined
  const eqBounds = editor.getShapePageBounds(eqId)
  if (!eq || !eqBounds) return

  const size = { w: 460, h: 220 }
  const pos = findFreeSpot(editor, eqBounds, size, [eqId])

  editor.markHistoryStoppingPoint('explain')
  const id = createShapeId()
  editor.createShape({
    id,
    type: 'steps',
    x: pos.x,
    y: pos.y,
    props: { ...size, steps: [], current: 0, loading: true, verification: 'unchecked', note: '' },
  })
  ctx.setExplaining(eqId, true)
  ensureVisible(editor, [eqBounds, new Box(pos.x, pos.y, size.w, size.h)])

  try {
    const problem = { latex: eq.props.latex, plainExpression: eq.props.plain, type: eq.props.kind }
    const { result } = await explainProblem(problem)
    const verdict = verifyExplain(problem, result)
    if (!editor.getShape(id)) return // the teacher deleted the placeholder while we waited
    editor.updateShape({
      id,
      type: 'steps',
      props: { steps: result.steps, current: 0, loading: false, verification: verdict.verification, note: verdict.note },
    })
    editor.select(id)
  } catch (err) {
    if (editor.getShape(id)) editor.deleteShape(id)
    ctx.notify(friendlyError(err))
  } finally {
    ctx.setExplaining(eqId, false)
  }
}
