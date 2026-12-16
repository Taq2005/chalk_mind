/** Multi-function graph helpers: parsing what the teacher types, and finding roots and intersections with math.js. */
import { parse } from 'mathjs'
import { splitEquation, suggestDomains, tidy, toPlotSpec } from './mathcheck'

export const MAX_FNS = 6

export interface GraphFn {
  /** math.js expression: y = f(x) for linear, or "left - right" (= 0) for implicit curves. */
  expr: string
  kind: 'linear' | 'implicit'
  /** LaTeX shown in the legend. */
  tex: string
  /** What the teacher typed, to show again in the editor. */
  src?: string
}

const TEX = { parenthesis: 'auto', implicit: 'hide' } as const
const texOf = (expr: string) => parse(expr).toTex(TEX)

/** "x^2", "sin(x)", "y = 2x+1", "f(x) = x^2" or "x^2 + y^2 = 9" -> a GraphFn, or a readable error. */
export function parseFnInput(text: string): { fn: GraphFn } | { error: string } {
  const t = tidy(text).replace(/\s+/g, ' ').trim()
  if (!t) return { error: 'Type a function, like x^2 or sin(x).' }
  try {
    const prefixed = /^(?:y|[fgh]\(x\))\s*=\s*(.+)$/.exec(t)
    const body = prefixed ? prefixed[1] : t
    const hasEq = body.includes('=')
    const spec = toPlotSpec(body, hasEq ? 'equation' : 'function')
    if (!spec) return { error: "Can't plot that. Use x for functions, or x and y for curves like x^2+y^2=9." }

    // Make sure math.js can really evaluate it (catches unknown names such as "foo(x)").
    const code = parse(spec.fn).compile()
    const probe = code.evaluate({ x: 1, y: 1 })
    if (typeof probe !== 'number' && typeof probe !== 'object') return { error: "Can't read that expression." }

    if (spec.fnType === 'linear') {
      return { fn: { expr: spec.fn, kind: 'linear', tex: `y=${texOf(spec.fn)}`, src: t } }
    }
    const sides = splitEquation(body)
    const tex = sides ? `${texOf(sides[0])}=${texOf(sides[1])}` : texOf(spec.fn)
    return { fn: { expr: spec.fn, kind: 'implicit', tex, src: t } }
  } catch {
    return { error: "Can't read that expression. Check brackets and use * or a space for multiplication." }
  }
}

/** Text to show back in the editor input. */
export const fnInputText = (f: GraphFn) => f.src ?? (f.kind === 'implicit' ? `${f.expr} = 0` : f.expr)

/* ------------------------------ roots and intersections ------------------------------ */

type Fn = (x: number) => number

export function compileLinear(expr: string): Fn | null {
  try {
    const code = parse(expr).compile()
    return (x: number) => {
      const v = code.evaluate({ x })
      return typeof v === 'number' ? v : Number.NaN
    }
  } catch {
    return null
  }
}

/** Where f crosses zero on [lo, hi]: sign changes (bisection) and touching points such as the double root of x^2. */
export function findCrossings(f: Fn, lo: number, hi: number, n = 2400): number[] {
  const step = (hi - lo) / n
  const xs: number[] = []
  const ys: number[] = []
  for (let i = 0; i <= n; i++) {
    const x = lo + step * i
    xs.push(x)
    ys.push(f(x))
  }
  const found: number[] = []
  const push = (x: number) => {
    if (!found.some((r) => Math.abs(r - x) < Math.max(step * 1.5, 1e-7))) found.push(x)
  }

  for (let i = 0; i <= n; i++) {
    if (ys[i] === 0) push(xs[i])
  }
  for (let i = 0; i < n; i++) {
    const y0 = ys[i]
    const y1 = ys[i + 1]
    if (!Number.isFinite(y0) || !Number.isFinite(y1) || y0 === 0 || y1 === 0 || y0 * y1 > 0) continue
    let a = xs[i]
    let b = xs[i + 1]
    let fa = y0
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
    // A jump across an asymptote (1/x, tan x) is not a root.
    if (Math.abs(f(r)) <= 1e-6 * Math.max(1, Math.abs(y0), Math.abs(y1))) push(r)
  }
  // Touching points: |f| has a local minimum that reaches zero without changing sign.
  for (let i = 1; i < n; i++) {
    const a = Math.abs(ys[i - 1])
    const b = Math.abs(ys[i])
    const c = Math.abs(ys[i + 1])
    if (![a, b, c].every(Number.isFinite) || b === 0 || b > a || b > c) continue
    let l = xs[i - 1]
    let r = xs[i + 1]
    for (let k = 0; k < 80; k++) {
      const m1 = l + (r - l) / 3
      const m2 = r - (r - l) / 3
      if (Math.abs(f(m1)) < Math.abs(f(m2))) r = m2
      else l = m1
    }
    const xm = (l + r) / 2
    if (Math.abs(f(xm)) <= 1e-9 * Math.max(1, a, c)) push(xm)
  }
  return found.sort((p, q) => p - q)
}

export interface Poi {
  x: number
  y: number
  type: 'root' | 'intersection'
  /** Indices of the functions that meet here. */
  fns: number[]
}

/** Roots of each function and intersections between pairs of functions, scanned over [lo, hi]. */
export function findPois(fns: GraphFn[], lo: number, hi: number): Poi[] {
  const compiled = fns.map((f) => (f.kind === 'linear' ? compileLinear(f.expr) : null))
  const out: Poi[] = []
  const near = (x: number, y: number) =>
    out.some((p) => Math.abs(p.x - x) < (hi - lo) * 1e-4 && Math.abs(p.y - y) < (hi - lo) * 1e-4)

  for (let i = 0; i < compiled.length; i++) {
    for (let j = i + 1; j < compiled.length; j++) {
      const fi = compiled[i]
      const fj = compiled[j]
      if (!fi || !fj) continue
      for (const x of findCrossings((t) => fi(t) - fj(t), lo, hi)) {
        const y = fi(x)
        if (Number.isFinite(y) && !near(x, y)) out.push({ x, y, type: 'intersection', fns: [i, j] })
      }
    }
  }
  compiled.forEach((f, i) => {
    if (!f) return
    for (const x of findCrossings(f, lo, hi)) {
      if (!near(x, 0)) out.push({ x, y: 0, type: 'root', fns: [i] })
    }
  })
  return out.sort((a, b) => a.x - b.x).slice(0, 24)
}

/** A readable coordinate such as (2, 0) or (-1/2, 3). */
export const formatPoint = (p: { x: number; y: number }) => {
  // Decimals read better than odd fractions here (6.2832, not 3927/625).
  const f = (n: number) => (Math.abs(n) < 1e-9 ? '0' : String(Number(n.toPrecision(5))))
  return `(${f(p.x)}, ${f(p.y)})`
}

/* ------------------------------ viewport ------------------------------ */

/** A starting viewport that fits every function: x in [-10, 10], y wide enough for the tallest curve. */
export function suggestDomainsMulti(fns: GraphFn[], w: number, h: number): { x: [number, number]; y: [number, number] } {
  let x: [number, number] = [-10, 10]
  let lo = Infinity
  let hi = -Infinity
  for (const f of fns) {
    const d = suggestDomains(f.expr, f.kind, w, h)
    x = d.x
    lo = Math.min(lo, d.y[0])
    hi = Math.max(hi, d.y[1])
  }
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return suggestDomains('x', 'linear', w, h)
  return { x, y: [lo, hi] }
}

export const round2 = (n: number) => Math.round(n * 100) / 100
