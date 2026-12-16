import { ConstantNode, parse, evaluate } from 'mathjs'
import type { ExplainResult, MathKind, Verification } from './types'

/* ----------------------------- helpers ----------------------------- */

const CONSTANTS = new Set(['pi', 'e', 'i', 'tau', 'phi', 'Infinity', 'NaN', 'true', 'false', 'null', 'undefined'])

export function tidy(expr: string): string {
  return expr
    .replace(/[−–—]/g, '-')
    .replace(/[×·⋅]/g, '*')
    .replace(/÷/g, '/')
    .replace(/ /g, ' ')
    .trim()
}

/** Free variable names in an expression (functions and constants excluded). */
export function freeVariables(expr: string): string[] {
  const names = new Set<string>()
  parse(tidy(expr)).traverse((node: any, path: string | null, parent: any) => {
    if (node.type !== 'SymbolNode') return
    if (parent?.type === 'FunctionNode' && path === 'fn') return
    if (!CONSTANTS.has(node.name)) names.add(node.name)
  })
  return [...names]
}

export function splitEquation(plain: string): [string, string] | null {
  const idx = plain.indexOf('=')
  if (idx < 0) return null
  return [plain.slice(0, idx).trim(), plain.slice(idx + 1).trim()]
}

const fmt = (n: number) => String(Number(n.toPrecision(8)))
const close = (a: number, b: number, tol = 1e-6) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b))

function numeric(expr: string, scope: Record<string, number> = {}): number {
  const v = evaluate(tidy(expr), scope)
  return typeof v === 'number' ? v : Number.NaN
}

/** f(v) for the left-minus-right form of an equation, or the expression itself. */
function makeF(plain: string, type: MathKind, variable: string): (v: number) => number {
  const sides = type === 'equation' ? splitEquation(plain) : null
  const expr = sides ? `(${sides[0]}) - (${sides[1]})` : plain
  const code = parse(tidy(expr)).compile()
  return (v: number) => {
    const out = code.evaluate({ [variable]: v })
    return typeof out === 'number' ? out : Number.NaN
  }
}

/** Real roots of f in [-50, 50] by sign-change scan + bisection. */
export function findRealRoots(f: (v: number) => number, lo = -50, hi = 50, step = 0.05): number[] {
  const roots: number[] = []
  const push = (r: number) => {
    if (!roots.some((x) => Math.abs(x - r) < 1e-5)) roots.push(r)
  }
  let prevX = lo
  let prevY = f(lo)
  for (let x = lo + step; x <= hi + 1e-9; x += step) {
    const y = f(x)
    if (Number.isFinite(prevY) && Number.isFinite(y)) {
      if (y === 0) push(x)
      else if (prevY * y < 0) {
        let a = prevX
        let b = x
        let fa = prevY
        for (let k = 0; k < 60; k++) {
          const m = (a + b) / 2
          const fm = f(m)
          if (fa * fm <= 0) b = m
          else {
            a = m
            fa = fm
          }
        }
        const r = (a + b) / 2
        // Reject jumps across a discontinuity such as 1/x or tan(x).
        if (Math.abs(f(r)) < 1e-6 * Math.max(1, Math.abs(r) ** 3)) push(r)
      }
    }
    prevX = x
    prevY = y
  }
  return roots.sort((a, b) => a - b)
}

/* ----------------------------- verification ----------------------------- */

export interface Verdict {
  verification: Verification
  note: string
}

const ok = (note: string): Verdict => ({ verification: 'verified', note })
const bad = (note: string): Verdict => ({ verification: 'mismatch', note })
const skip = (note: string): Verdict => ({ verification: 'unchecked', note })

const SAMPLE_POINTS = [-3.1, -1.7, -0.6, 0.4, 1.3, 2.2, 3.7, 5.1]

/** Check the AI's final answer against math.js. Never throws. */
export function verifyExplain(problem: { plainExpression: string; type: MathKind }, r: ExplainResult): Verdict {
  try {
    const plain = tidy(problem.plainExpression)

    if (r.answerKind === 'value') {
      if (r.answer.length !== 1) return skip('No single value to check.')
      if (freeVariables(plain).length) return skip('Expression has variables, so it has no single value.')
      const expected = numeric(plain)
      const got = numeric(r.answer[0])
      if (!Number.isFinite(expected) || !Number.isFinite(got)) return skip('Result is not a plain real number.')
      return close(expected, got)
        ? ok(`math.js evaluates the expression to ${fmt(expected)}.`)
        : bad(`math.js gets ${fmt(expected)} but the explanation ends with ${fmt(got)}.`)
    }

    if (r.answerKind === 'solutions') {
      if (r.answer.length === 0 || r.answer.some((a) => a.toLowerCase() === 'none')) {
        return skip('No real solutions were claimed, which is not auto-checked.')
      }
      const variable = r.variable || 'x'
      const sides = problem.type === 'equation' ? splitEquation(plain) : null
      const vars = freeVariables(sides ? `${sides[0]} + ${sides[1]}` : plain)
      if (vars.length > 1 || (vars.length === 1 && vars[0] !== variable)) {
        return skip('The equation has more than one variable, so it is not auto-checked.')
      }
      const f = makeF(plain, problem.type, variable)
      const claimed: number[] = []
      for (const a of r.answer) {
        const v = numeric(a)
        if (!Number.isFinite(v)) return skip(`Could not evaluate the solution "${a}".`)
        const residual = f(v)
        if (!Number.isFinite(residual) || Math.abs(residual) > 1e-6 * Math.max(1, Math.abs(v) ** 3)) {
          return bad(`Substituting ${variable} = ${fmt(v)} back in does not satisfy the equation.`)
        }
        claimed.push(v)
      }
      const missing = findRealRoots(f).find((root) => !claimed.some((c) => close(c, root, 1e-5)))
      if (missing !== undefined) return bad(`math.js also finds ${variable} = ${fmt(missing)}, which the answer leaves out.`)
      return ok(`Each solution was substituted back with math.js, and no other real roots were found between -50 and 50.`)
    }

    if (r.answerKind === 'equivalent') {
      if (problem.type === 'equation') return skip('Equivalence checks apply to expressions, not equations.')
      if (r.answer.length !== 1) return skip('No single result to compare.')
      const vars = [...new Set([...freeVariables(plain), ...freeVariables(r.answer[0])])]
      if (vars.length === 0) {
        const a = numeric(plain)
        const b = numeric(r.answer[0])
        if (!Number.isFinite(a) || !Number.isFinite(b)) return skip('Could not evaluate both forms.')
        return close(a, b) ? ok('Both forms evaluate to the same number.') : bad(`The forms evaluate to ${fmt(a)} and ${fmt(b)}.`)
      }
      let compared = 0
      for (let i = 0; i < SAMPLE_POINTS.length; i++) {
        const scope: Record<string, number> = {}
        vars.forEach((v, j) => (scope[v] = SAMPLE_POINTS[(i + j * 3) % SAMPLE_POINTS.length] + j * 0.37))
        const a = numeric(plain, scope)
        const b = numeric(r.answer[0], scope)
        if (!Number.isFinite(a) || !Number.isFinite(b)) continue
        compared++
        if (!close(a, b, 1e-6)) return bad('The original and the final form give different values at a test point.')
      }
      if (compared < 3) return skip('Too few valid test points to compare the two forms.')
      return ok(`The original and the final form match at ${compared} test points (checked with math.js).`)
    }

    return skip('This kind of answer cannot be checked automatically.')
  } catch {
    return skip('The answer could not be parsed by math.js.')
  }
}

/* ----------------------------- plotting ----------------------------- */

export interface PlotSpec {
  fn: string
  fnType: 'linear' | 'implicit'
  /** Plain-text hint shown under the graph. */
  note: string
}

/** Rewrite an expression into the syntax function-plot understands. */
export function normalizeForPlot(expr: string): string {
  const node = parse(tidy(expr)).transform((n: any, _path: string, parent: any) => {
    if (n.type === 'SymbolNode' && !(parent?.type === 'FunctionNode' && parent.fn === n)) {
      if (n.name === 'pi') return new ConstantNode(Math.PI)
      if (n.name === 'e') return new ConstantNode(Math.E)
    }
    return n
  })
  return node.toString({ implicit: 'show', parenthesis: 'auto' })
}

export function toPlotSpec(plain: string, type: MathKind): PlotSpec | null {
  try {
    const p = tidy(plain)
    const sides = type === 'equation' ? splitEquation(p) : null

    if (type === 'function') {
      const vars = freeVariables(p)
      if (vars.some((v) => v !== 'x')) return null
      return { fn: normalizeForPlot(p), fnType: 'linear', note: 'Scroll to zoom, drag to pan.' }
    }

    if (sides) {
      const [l, r] = sides
      const lv = freeVariables(l)
      const rv = freeVariables(r)
      const all = new Set([...lv, ...rv])
      if (l === 'y' && !rv.includes('y')) return { fn: normalizeForPlot(r), fnType: 'linear', note: 'Scroll to zoom, drag to pan.' }
      if (r === 'y' && !lv.includes('y')) return { fn: normalizeForPlot(l), fnType: 'linear', note: 'Scroll to zoom, drag to pan.' }
      if (all.has('x') && all.has('y') && all.size === 2) {
        return { fn: normalizeForPlot(`(${l}) - (${r})`), fnType: 'implicit', note: 'Curve where both sides are equal.' }
      }
      if (all.size === 1 && all.has('x')) {
        const fn = r === '0' ? l : `(${l}) - (${r})`
        return {
          fn: normalizeForPlot(fn),
          fnType: 'linear',
          note: 'Plotted as left side minus right side. Solutions are where the curve crosses the x-axis.',
        }
      }
      return null
    }

    const vars = freeVariables(p)
    if (vars.length === 1 && vars[0] === 'x') return { fn: normalizeForPlot(p), fnType: 'linear', note: 'Scroll to zoom, drag to pan.' }
    return null
  } catch {
    return null
  }
}

/** Pick a sensible initial viewport: 1:1 where possible, taller when the curve needs it. */
export function suggestDomains(fn: string, fnType: 'linear' | 'implicit', w: number, h: number) {
  const xHalf = 10
  const yHalfEqual = (xHalf * h) / w
  const x: [number, number] = [-xHalf, xHalf]
  if (fnType === 'implicit') return { x, y: [-yHalfEqual, yHalfEqual] as [number, number] }
  try {
    const code = parse(fn).compile()
    const ys: number[] = []
    for (let i = 0; i <= 400; i++) {
      const v = code.evaluate({ x: -xHalf + (2 * xHalf * i) / 400 })
      if (typeof v === 'number' && Number.isFinite(v)) ys.push(v)
    }
    if (ys.length < 10) return { x, y: [-yHalfEqual, yHalfEqual] as [number, number] }
    ys.sort((a, b) => a - b)
    let lo = ys[Math.floor(ys.length * 0.05)]
    let hi = ys[Math.floor(ys.length * 0.95)]
    lo = Math.min(lo, 0)
    hi = Math.max(hi, 0)
    const pad = Math.max((hi - lo) * 0.12, 0.5)
    lo = Math.max(lo - pad, -40)
    hi = Math.min(hi + pad, 40)
    const equalLo = -yHalfEqual
    const equalHi = yHalfEqual
    return { x, y: [Math.min(lo, equalLo), Math.max(hi, equalHi)] as [number, number] }
  } catch {
    return { x, y: [-yHalfEqual, yHalfEqual] as [number, number] }
  }
}
