import { Box, createShapeId, toRichText, type Editor } from 'tldraw'
import { explainKeyFor } from './lib/ai'
import { cacheSet } from './lib/cache'
import { suggestDomains, toPlotSpec, verifyExplain } from './lib/mathcheck'
import { parseFnInput, suggestDomainsMulti, round2, type GraphFn } from './lib/graphmath'
import { createMatrix } from './actions'
import type { ExplainResult, MathKind } from './lib/types'

interface DemoProblem {
  latex: string
  plain: string
  kind: MathKind
  explain: ExplainResult
}

/** Hand-checked worked solutions. They are seeded into the response cache so Explain works with no AI quota. */
const QUADRATIC: DemoProblem = {
  latex: 'x^{2}-5x+6=0',
  plain: 'x^2 - 5*x + 6 = 0',
  kind: 'equation',
  explain: {
    variable: 'x',
    answerKind: 'solutions',
    answer: ['2', '3'],
    steps: [
      { text: 'The equation already has zero on one side, so we can factorise.', latex: 'x^{2}-5x+6=0' },
      { text: 'Find two numbers that multiply to 6 and add to −5.', latex: '(-2)\\times(-3)=6,\\qquad (-2)+(-3)=-5' },
      { text: 'Use those numbers to factorise the quadratic.', latex: '(x-2)(x-3)=0' },
      { text: 'A product is zero only when one of its factors is zero.', latex: 'x-2=0\\quad\\text{or}\\quad x-3=0' },
      { text: 'Solve each small equation.', latex: 'x=2\\quad\\text{or}\\quad x=3' },
    ],
  },
}

const PARABOLA: DemoProblem = {
  latex: 'y=x^{2}-4',
  plain: 'x^2 - 4',
  kind: 'function',
  explain: {
    variable: 'x',
    answerKind: 'solutions',
    answer: ['2', '-2'],
    steps: [
      { text: 'The graph crosses the x-axis where the function equals zero.', latex: 'x^{2}-4=0' },
      { text: 'Add 4 to both sides.', latex: 'x^{2}=4' },
      { text: 'Take the square root, keeping both the positive and negative roots.', latex: 'x=\\pm\\sqrt{4}' },
      { text: 'So the parabola meets the x-axis at two points.', latex: 'x=-2\\quad\\text{or}\\quad x=2' },
    ],
  },
}

const SQUARE: DemoProblem = {
  latex: '(x+1)^{2}',
  plain: '(x + 1)^2',
  kind: 'expression',
  explain: {
    variable: 'x',
    answerKind: 'equivalent',
    answer: ['x^2 + 2*x + 1'],
    steps: [
      { text: 'Write the square as two identical brackets.', latex: '(x+1)^{2}=(x+1)(x+1)' },
      { text: 'Multiply every term in the first bracket by every term in the second.', latex: 'x\\cdot x+x\\cdot 1+1\\cdot x+1\\cdot 1' },
      { text: 'Collect the like terms.', latex: 'x^{2}+2x+1' },
    ],
  },
}

const CIRCLE: DemoProblem = {
  latex: 'x^{2}+y^{2}=9',
  plain: 'x^2 + y^2 = 9',
  kind: 'equation',
  // No cached explanation: this one is here to show Plot it working fully offline.
  explain: { variable: 'x', answerKind: 'none', answer: [], steps: [] },
}

const EQ = { w: 280, h: 96 }
const GRAPH = { w: 460, h: 360 }
const STEPS = { w: 460, h: 260 }

export async function loadDemo(editor: Editor): Promise<void> {
  // Seed the cache first so every Explain click below resolves instantly.
  await Promise.all(
    [QUADRATIC, PARABOLA, SQUARE].map(async (d) => {
      cacheSet(await explainKeyFor(d.kind, d.plain), d.explain)
    }),
  )

  // Place the demo below whatever is already on the board; never delete anything.
  const existing = editor
    .getCurrentPageShapes()
    .map((s) => editor.getShapePageBounds(s))
    .filter((b): b is Box => !!b)
  const ox = existing.length ? Box.Common(existing).minX : 0
  const oy = existing.length ? Box.Common(existing).maxY + 220 : 0

  editor.markHistoryStoppingPoint('demo')
  const made: Box[] = []
  const place = (x: number, y: number, w: number, h: number) => made.push(new Box(ox + x, oy + y, w, h))

  const label = (x: number, y: number, text: string) => {
    editor.createShape({
      id: createShapeId(),
      type: 'text',
      x: ox + x,
      y: oy + y,
      props: { richText: toRichText(text), size: 's', color: 'grey', autoSize: true },
    })
    place(x, y, 520, 24)
  }

  const equation = (p: DemoProblem, x: number, y: number) => {
    const id = createShapeId()
    editor.createShape({
      id,
      type: 'equation',
      x: ox + x,
      y: oy + y,
      props: { ...EQ, latex: p.latex, plain: p.plain, kind: p.kind, loading: false },
    })
    place(x, y, EQ.w, EQ.h)
    return id
  }

  // Row 1: a finished example (handwriting already converted, plotted and explained).
  label(0, -52, 'A finished example')
  equation(QUADRATIC, 0, 0)

  const spec = toPlotSpec(QUADRATIC.plain, QUADRATIC.kind)
  if (spec) {
    const dom = suggestDomains(spec.fn, spec.fnType, GRAPH.w, GRAPH.h - 74)
    editor.createShape({
      id: createShapeId(),
      type: 'graph',
      x: ox + 420,
      y: oy - 110,
      props: {
        ...GRAPH,
        fn: spec.fn,
        fnType: spec.fnType,
        label: QUADRATIC.latex,
        note: spec.note,
        view: [],
        home: [dom.x[0], dom.x[1], dom.y[0], dom.y[1]].map((n) => Math.round(n * 100) / 100),
        fns: [{ expr: spec.fn, kind: spec.fnType, tex: QUADRATIC.latex }],
        poi: true,
      },
    })
    place(420, -110, GRAPH.w, GRAPH.h)
  }

  const verdict = verifyExplain({ plainExpression: QUADRATIC.plain, type: QUADRATIC.kind }, QUADRATIC.explain)
  editor.createShape({
    id: createShapeId(),
    type: 'steps',
    x: ox + 960,
    y: oy - 110,
    props: {
      ...STEPS,
      steps: QUADRATIC.explain.steps,
      current: 0,
      loading: false,
      verification: verdict.verification,
      note: verdict.note,
    },
  })
  place(960, -110, STEPS.w, STEPS.h)

  // Row 2: try it yourself. Plot it always works offline; Explain is cached for the first three.
  label(0, 400, 'Your turn: pick one, press Plot it')
  equation(PARABOLA, 0, 450)
  equation(SQUARE, 0, 600)
  equation(CIRCLE, 0, 750)

  // Row 3: the maths toolkit. Two matrices to add or multiply, and several functions on one graph.
  label(420, 400, 'Shift-click both, then Add or Multiply')
  const m = (name: string, cells: string[][], x: number, y: number) => {
    const id = createMatrix(editor, { name, cells, at: { x: ox + x, y: oy + y } })
    const b = editor.getShapePageBounds(id)
    if (b) made.push(b)
  }
  m('A', [['1', '2'], ['3', '4']], 420, 450)
  m('B', [['0', '1'], ['1', '0']], 420, 650)

  const demoFns: GraphFn[] = ['x^2 - 4', 'x + 2'].flatMap((t) => {
    const r = parseFnInput(t)
    return 'fn' in r ? [r.fn] : []
  })
  if (demoFns.length > 0) {
    const d = suggestDomainsMulti(demoFns, GRAPH.w, GRAPH.h - 74)
    editor.createShape({
      id: createShapeId(),
      type: 'graph',
      x: ox + 960,
      y: oy + 400,
      props: {
        ...GRAPH,
        fn: demoFns[0].expr,
        fnType: demoFns[0].kind,
        label: demoFns[0].tex,
        note: 'Roots and intersections are marked.',
        view: [],
        home: [d.x[0], d.x[1], d.y[0], d.y[1]].map(round2),
        fns: demoFns,
        poi: true,
      },
    })
    place(960, 400, GRAPH.w, GRAPH.h)
  }

  // Leave room on the right for tldraw's style panel so it never covers the examples.
  const all = Box.Common(made)
  editor.zoomToBounds(new Box(all.x, all.y, all.w + 260, all.h), { animation: { duration: 500 }, inset: 80 })
}
