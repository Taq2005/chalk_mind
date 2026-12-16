/** Tiny localStorage cache for AI responses. Never throws. */
const PREFIX = 'chalkmind:cache:v1:'

interface Entry<T> {
  v: T
  t: number
}

export function cacheGet<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(PREFIX + key)
    if (!raw) return null
    return (JSON.parse(raw) as Entry<T>).v
  } catch {
    return null
  }
}

export function cacheSet<T>(key: string, value: T): void {
  const payload = JSON.stringify({ v: value, t: Date.now() } satisfies Entry<T>)
  try {
    localStorage.setItem(PREFIX + key, payload)
  } catch {
    // Storage full: drop the oldest half of our entries and retry once.
    try {
      pruneOldest()
      localStorage.setItem(PREFIX + key, payload)
    } catch {
      /* give up silently; caching is only an optimisation */
    }
  }
}

function pruneOldest() {
  const entries: { k: string; t: number }[] = []
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i)
    if (!k || !k.startsWith(PREFIX)) continue
    try {
      entries.push({ k, t: (JSON.parse(localStorage.getItem(k) || '{}') as Entry<unknown>).t || 0 })
    } catch {
      entries.push({ k, t: 0 })
    }
  }
  entries.sort((a, b) => a.t - b.t)
  entries.slice(0, Math.max(1, Math.ceil(entries.length / 2))).forEach((e) => localStorage.removeItem(e.k))
}

export const convertKey = (imageHash: string) => `convert:${imageHash}`
export const explainKey = (hash: string) => `explain:${hash}`
