export type MathKind = 'equation' | 'function' | 'expression'

/** What handwriting conversion can detect. */
export type ConvertKind = MathKind | 'matrix'

export interface ConvertResult {
  latex: string
  plainExpression: string
  type: ConvertKind
  /** Only for type "matrix": the cells row by row, as the teacher wrote them ("1", "-2", "1/2"). */
  rows?: string[][]
}

export interface Step {
  latex: string
  text: string
}

export type AnswerKind = 'value' | 'solutions' | 'equivalent' | 'none'

export interface ExplainResult {
  steps: Step[]
  answerKind: AnswerKind
  answer: string[]
  variable: string
}

/** 'verified' = math.js agrees, 'mismatch' = math.js disagrees, 'unchecked' = could not be checked. */
export type Verification = 'verified' | 'mismatch' | 'unchecked'

export interface VerifiedExplain extends ExplainResult {
  verification: Verification
  /** Short human-readable note about the check (shown in the badge tooltip). */
  verificationNote: string
}
