/**
 * Turn the LaTeX a teacher types in MathLive into a math.js expression, so the equation can be
 * plotted, explained and verified. Anything unsupported returns null; the equation is then still
 * shown (typeset) but Plot it / auto-checking are skipped.
 */
import { parse } from 'mathjs'
import type { MathKind } from './types'

class Unsupported extends Error {}

const FUNCS: Record<string, string> = {
  sin: 'sin', cos: 'cos', tan: 'tan', sec: 'sec', csc: 'csc', cot: 'cot',
  arcsin: 'asin', arccos: 'acos', arctan: 'atan', sinh: 'sinh', cosh: 'cosh', tanh: 'tanh',
  ln: 'log', log: 'log10', exp: 'exp',
}
const KNOWN = new Set([
  ...Object.values(FUNCS), 'sqrt', 'nthRoot', 'abs', 'pi', 'e',
])
const IGNORED = new Set(['left', 'right', 'displaystyle', 'quad', 'qquad', 'limits'])

function readGroup(s: string, i: number): [string, number] {
  let depth = 0
  for (let j = i; j < s.length; j++) {
    if (s[j] === '{') depth++
    else if (s[j] === '}') {
      depth--
      if (depth === 0) return [s.slice(i + 1, j), j + 1]
    }
  }
  throw new Unsupported('unbalanced braces')
}

const skipSpaces = (s: string, i: number) => {
  while (s[i] === ' ') i++
  return i
}

function convert(s: string): string {
  let out = ''
  let i = 0
  let absOpen = false

  while (i < s.length) {
    const c = s[i]

    if (c === '\\') {
      const m = /^\\([A-Za-z]+)/.exec(s.slice(i))
      if (!m) {
        const next = s[i + 1]
        i += 2
        if (next === '{' || next === '}') throw new Unsupported('set braces')
        continue // spacing such as \, \; \!
      }
      const cmd = m[1]
      i += m[0].length

      if (IGNORED.has(cmd)) continue

      if (cmd === 'frac' || cmd === 'dfrac' || cmd === 'tfrac') {
        i = skipSpaces(s, i)
        if (s[i] !== '{') throw new Unsupported('frac')
        const [a, j] = readGroup(s, i)
        const k = skipSpaces(s, j)
        if (s[k] !== '{') throw new Unsupported('frac')
        const [b, l] = readGroup(s, k)
        out += ` ((${convert(a)})/(${convert(b)})) `
        i = l
        continue
      }

      if (cmd === 'sqrt') {
        i = skipSpaces(s, i)
        let degree: string | null = null
        if (s[i] === '[') {
          const end = s.indexOf(']', i)
          if (end < 0) throw new Unsupported('sqrt')
          degree = convert(s.slice(i + 1, end))
          i = end + 1
        }
        i = skipSpaces(s, i)
        if (s[i] !== '{') throw new Unsupported('sqrt')
        const [inner, j] = readGroup(s, i)
        out += degree ? ` nthRoot(${convert(inner)}, ${degree}) ` : ` sqrt(${convert(inner)}) `
        i = j
        continue
      }

      if (cmd in FUNCS) {
        out += ` ${FUNCS[cmd]}`
        const j = skipSpaces(s, i)
        const nc = s[j]
        if (nc === '(') {
          i = j // the "(" is emitted by the main loop
        } else if (nc === '{') {
          const [inner, k] = readGroup(s, j)
          out += `(${convert(inner)})`
          i = k
        } else if (nc === '^') {
          throw new Unsupported('power on function')
        } else {
          const mm = /^[A-Za-z0-9.]+/.exec(s.slice(j))
          if (!mm) throw new Unsupported('function argument')
          out += `(${mm[0]})`
          i = j + mm[0].length
        }
        continue
      }

      if (cmd === 'cdot' || cmd === 'times') { out += ' * '; continue }
      if (cmd === 'div') { out += ' / '; continue }
      if (cmd === 'pi') { out += ' pi '; continue }
      if (cmd === 'mathrm' || cmd === 'mathit' || cmd === 'operatorname') {
        i = skipSpaces(s, i)
        if (s[i] !== '{') throw new Unsupported(cmd)
        const [inner, j] = readGroup(s, i)
        out += inner
        i = j
        continue
      }
      throw new Unsupported(cmd)
    }

    if (c === '{') {
      const [inner, j] = readGroup(s, i)
      out += `(${convert(inner)})`
      i = j
      continue
    }
    if (c === '_') {
      const nx = s[i + 1]
      if (nx === '{') {
        const [inner, j] = readGroup(s, i + 1)
        out += `_${convert(inner).replace(/[^A-Za-z0-9]/g, '')}`
        i = j
      } else {
        out += `_${nx ?? ''}`
        i += 2
      }
      continue
    }
    if (c === '|') {
      out += absOpen ? ')' : ' abs('
      absOpen = !absOpen
      i++
      continue
    }
    out += c
    i++
  }
  if (absOpen) throw new Unsupported('abs')
  return out
}

/** xy -> x*y, but leave function names and constants alone. */
function splitLetters(plain: string): string {
  return plain.replace(/[A-Za-z]+(?:_[A-Za-z0-9]+)?/g, (tok) =>
    KNOWN.has(tok) || tok.includes('_') || tok.length === 1 ? tok : tok.split('').join('*'),
  )
}

const norm = (s: string) => parse(s).toString({ implicit: 'show', parenthesis: 'auto' })
const isFunctionName = (t: string) => t === 'y' || /^[fgh]\(x\)$/.test(t.replace(/\s/g, ''))

export interface ParsedLatex {
  plain: string
  kind: MathKind
}

export function latexToPlain(latex: string): ParsedLatex | null {
  try {
    // \left( and \right) only change bracket size, so drop them before converting.
    const src = latex
      .replace(/−/g, '-')
      .replace(/\\(?:left|right)(?![A-Za-z])/g, '')
      .trim()
    if (!src) return null
    const plain = splitLetters(convert(src)).replace(/\s+/g, ' ').trim()
    if (/[<>≤≥]/.test(plain)) return null

    const eq = plain.split('=')
    if (eq.length > 2) return null
    if (eq.length === 2) {
      const l = eq[0].trim()
      const r = eq[1].trim()
      if (!l || !r) return null
      const nl = norm(l)
      const nr = norm(r)
      if (isFunctionName(l) && !isFunctionName(r)) return { plain: nr, kind: 'function' }
      if (isFunctionName(r) && !isFunctionName(l)) return { plain: nl, kind: 'function' }
      return { plain: `${nl} = ${nr}`, kind: 'equation' }
    }
    return { plain: norm(plain), kind: 'expression' }
  } catch {
    return null
  }
}
