/**
 * Matrix maths for ChalkMind. Cells are stored as the strings the teacher typed ("1/2", "sqrt(2)", "-3"),
 * evaluated with math.js, and computed with math.js (det, inv, multiply, add, transpose, eigs).
 * math.js has no rank function, so rank uses Gaussian elimination below.
 */
import { add, det, eigs, evaluate, inv, multiply, transpose } from 'mathjs'
import { tidy } from './mathcheck'

export const MAX_DIM = 6

export type Cells = string[][]

export interface MatrixInput {
  name: string
  cells: Cells
}

export interface MatrixOutput {
  name: string
  cells: Cells
}

/** An impossible operation. The message is written for a teacher and shown in a toast. */
export class MatrixError extends Error {}

export const dims = (c: Cells): [number, number] => [c.length, c[0]?.length ?? 0]

/* ------------------------------ cells <-> numbers ------------------------------ */

export function evalCell(raw: string, where: string): number {
  const s = tidy(raw ?? '')
  if (s === '') return 0 // an empty cell counts as 0
  let v: unknown
  try {
    v = evaluate(s)
  } catch {
    throw new MatrixError(`${where} isn't a number: “${raw}”. Use digits, fractions like 1/2, or expressions like sqrt(2).`)
  }
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    throw new MatrixError(`${where} isn't a real number: “${raw}”.`)
  }
  return v
}

export function toNumbers(m: MatrixInput): number[][] {
  return m.cells.map((row, i) => row.map((c, j) => evalCell(c, `Matrix ${m.name}, row ${i + 1} column ${j + 1}`)))
}

/** Show a number the way a teacher would write it: integer, small fraction, or a short decimal. */
export function formatNumber(n: number): string {
  if (!Number.isFinite(n)) return String(n)
  const scale = 1 + Math.abs(n)
  if (Math.abs(n - Math.round(n)) < 1e-9 * scale) return String(Math.round(n) || 0)
  for (let q = 2; q <= 1000; q++) {
    const p = Math.round(n * q)
    if (Math.abs(n - p / q) < 1e-9 * scale) return `${p}/${q}`
  }
  return String(Number(n.toPrecision(6)))
}

export function formatComplex(re: number, im: number): string {
  if (Math.abs(im) < 1e-9 * (1 + Math.abs(re))) return formatNumber(re)
  const imAbs = Math.abs(im)
  const imText = Math.abs(imAbs - 1) < 1e-9 ? 'i' : `${formatNumber(imAbs)}i`
  const reText = Math.abs(re) < 1e-9 ? '' : formatNumber(re)
  const sign = im < 0 ? '-' : reText ? '+' : ''
  return `${reText}${sign}${imText}`
}

const toCells = (m: number[][]): Cells => m.map((row) => row.map(formatNumber))
const wrap = (name: string) => (/[\s+×−-]/.test(name) ? `(${name})` : name)

export const makeCells = (rows: number, cols: number): Cells =>
  Array.from({ length: rows }, () => Array.from({ length: cols }, () => ''))

export function flatToCells(flat: string[], rows: number, cols: number): Cells {
  return Array.from({ length: rows }, (_, i) => Array.from({ length: cols }, (_, j) => flat[i * cols + j] ?? ''))
}

export const cellsToFlat = (c: Cells): string[] => c.flat()

/** Keep what the teacher already typed when the grid grows or shrinks. */
export function resizeCells(flat: string[], oldRows: number, oldCols: number, rows: number, cols: number): string[] {
  const old = flatToCells(flat, oldRows, oldCols)
  return Array.from({ length: rows }, (_, i) => Array.from({ length: cols }, (_, j) => old[i]?.[j] ?? '')).flat()
}

/* ------------------------------ rank (Gaussian elimination) ------------------------------ */

export function rankOf(a: number[][]): number {
  const m = a.map((r) => [...r])
  const rows = m.length
  const cols = m[0]?.length ?? 0
  const maxAbs = Math.max(1, ...m.flat().map(Math.abs))
  const tol = 1e-10 * maxAbs * Math.max(rows, cols)
  let rank = 0
  for (let c = 0; c < cols && rank < rows; c++) {
    let pivot = rank
    for (let r = rank + 1; r < rows; r++) if (Math.abs(m[r][c]) > Math.abs(m[pivot][c])) pivot = r
    if (Math.abs(m[pivot][c]) <= tol) continue
    ;[m[rank], m[pivot]] = [m[pivot], m[rank]]
    for (let r = rank + 1; r < rows; r++) {
      const f = m[r][c] / m[rank][c]
      for (let k = c; k < cols; k++) m[r][k] -= f * m[rank][k]
    }
    rank++
  }
  return rank
}

/* ------------------------------ operations ------------------------------ */

function needSquare(what: string, m: MatrixInput) {
  const [r, c] = dims(m.cells)
  if (r !== c) {
    throw new MatrixError(`${what} needs a square matrix, but ${m.name} is ${r}×${c} (${r} rows, ${c} columns).`)
  }
  return r
}

export function addMatrices(a: MatrixInput, b: MatrixInput): MatrixOutput {
  const [ar, ac] = dims(a.cells)
  const [br, bc] = dims(b.cells)
  if (ar !== br || ac !== bc) {
    throw new MatrixError(
      `Can't add ${a.name} (${ar}×${ac}) and ${b.name} (${br}×${bc}). Matrices must be the same size to be added.`,
    )
  }
  const sum = add(toNumbers(a), toNumbers(b)) as number[][]
  return { name: `${wrap(a.name)} + ${wrap(b.name)}`, cells: toCells(sum) }
}

export function multiplyMatrices(a: MatrixInput, b: MatrixInput): MatrixOutput {
  const [ar, ac] = dims(a.cells)
  const [br, bc] = dims(b.cells)
  if (ac !== br) {
    throw new MatrixError(
      `Can't multiply ${a.name} × ${b.name}: ${a.name} is ${ar}×${ac} and ${b.name} is ${br}×${bc}. ` +
        `The number of columns in ${a.name} (${ac}) must equal the number of rows in ${b.name} (${br}).`,
    )
  }
  const product = multiply(toNumbers(a), toNumbers(b)) as number[][]
  return { name: `${wrap(a.name)} × ${wrap(b.name)}`, cells: toCells(product) }
}

export function determinant(m: MatrixInput): MatrixOutput {
  needSquare('A determinant', m)
  const d = det(toNumbers(m)) as number
  return { name: `det(${m.name})`, cells: [[formatNumber(d)]] }
}

export function inverse(m: MatrixInput): MatrixOutput {
  const n = needSquare('An inverse', m)
  const nums = toNumbers(m)
  if (rankOf(nums) < n) {
    throw new MatrixError(`${m.name} is singular (its determinant is 0), so it has no inverse.`)
  }
  const out = inv(nums) as number[][]
  if (out.flat().some((v) => !Number.isFinite(v))) {
    throw new MatrixError(`${m.name} is singular (its determinant is 0), so it has no inverse.`)
  }
  return { name: `${wrap(m.name)}⁻¹`, cells: toCells(out) }
}

export function transposeMatrix(m: MatrixInput): MatrixOutput {
  return { name: `${wrap(m.name)}ᵀ`, cells: toCells(transpose(toNumbers(m)) as number[][]) }
}

export function rank(m: MatrixInput): MatrixOutput {
  return { name: `rank(${m.name})`, cells: [[String(rankOf(toNumbers(m)))]] }
}

export function eigenvalues(m: MatrixInput): MatrixOutput {
  needSquare('Eigenvalues need', m)
  const nums = toNumbers(m)
  let values: unknown[]
  try {
    const res = eigs(nums as never, { eigenvectors: false } as never) as unknown as { values: unknown }
    const raw = res.values as unknown
    values = Array.isArray(raw) ? raw : ((raw as { toArray?: () => unknown[] }).toArray?.() ?? [])
  } catch {
    throw new MatrixError(`Couldn't find the eigenvalues of ${m.name}. Try a different matrix.`)
  }
  if (values.length === 0) throw new MatrixError(`Couldn't find the eigenvalues of ${m.name}.`)

  const parts = values.map((v) => {
    if (typeof v === 'number') return { re: v, im: 0 }
    const c = v as { re: number; im: number }
    return { re: c.re, im: c.im }
  })
  parts.sort((x, y) => x.re - y.re || x.im - y.im)
  return { name: `eigenvalues of ${m.name}`, cells: parts.map((p) => [formatComplex(p.re, p.im)]) }
}
