/** Stable hash used for cache keys. SHA-256 where available, FNV-1a otherwise. */
function toHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('')
}

function fnv1a(bytes: Uint8Array): string {
  let h = 0x811c9dc5
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i]
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(16).padStart(8, '0')
}

export async function hashBytes(data: ArrayBuffer): Promise<string> {
  try {
    if (globalThis.crypto?.subtle) return toHex(await globalThis.crypto.subtle.digest('SHA-256', data))
  } catch {
    /* fall through */
  }
  return `f${fnv1a(new Uint8Array(data))}`
}

export async function hashText(text: string): Promise<string> {
  return hashBytes(new TextEncoder().encode(text).buffer as ArrayBuffer)
}

export async function hashBlob(blob: Blob): Promise<string> {
  return hashBytes(await blob.arrayBuffer())
}
