import { cacheGet, cacheSet, convertKey, explainKey } from './cache'
import { hashBlob, hashText } from './hash'
import type { ConvertResult, ExplainResult, MathKind } from './types'

export class AiError extends Error {
  code: string
  retryAfter?: number
  constructor(message: string, code = 'UPSTREAM', retryAfter?: number) {
    super(message)
    this.name = 'AiError'
    this.code = code
    this.retryAfter = retryAfter
  }
}

async function post<T>(body: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch('/api/ai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  } catch {
    throw new AiError("Couldn't reach the AI. Check your connection and try again.", 'NETWORK')
  }

  const text = await res.text()
  let json: any = null
  try {
    json = JSON.parse(text)
  } catch {
    /* not JSON */
  }

  if (!res.ok || !json) {
    if (json?.error) throw new AiError(json.error, json.code, json.retryAfter)
    if (res.status === 404) {
      throw new AiError(
        'The AI backend was not found. Run the app with `vercel dev` (or deploy it) so /api/ai exists. The demo board works without it.',
        'NO_BACKEND',
      )
    }
    throw new AiError('The AI returned something unexpected. Please try again.', 'UPSTREAM')
  }
  return json as T
}

export interface Cached<T> {
  result: T
  cached: boolean
}

/** Handwriting image -> LaTeX. Cached by a hash of the image bytes. */
export async function convertImage(blob: Blob): Promise<Cached<ConvertResult>> {
  const key = convertKey(await hashBlob(blob))
  const hit = cacheGet<ConvertResult>(key)
  if (hit) return { result: hit, cached: true }

  const image = await blobToBase64(blob)
  const result = await post<ConvertResult>({ action: 'convert', image, mimeType: blob.type || 'image/png' })
  cacheSet(key, result)
  return { result, cached: false }
}

export function normalizeForKey(plain: string): string {
  return plain.replace(/\s+/g, '').toLowerCase()
}

export async function explainKeyFor(type: MathKind, plain: string): Promise<string> {
  return explainKey(await hashText(`${type}|${normalizeForKey(plain)}`))
}

/** Equation -> ordered steps. Cached by a hash of the expression. */
export async function explainProblem(args: {
  latex: string
  plainExpression: string
  type: MathKind
}): Promise<Cached<ExplainResult>> {
  const key = await explainKeyFor(args.type, args.plainExpression)
  const hit = cacheGet<ExplainResult>(key)
  if (hit) return { result: hit, cached: true }

  const result = await post<ExplainResult>({ action: 'explain', ...args })
  cacheSet(key, result)
  return { result, cached: false }
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new AiError("Couldn't read that selection as an image.", 'IMAGE'))
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
    reader.readAsDataURL(blob)
  })
}
