/**
 * Per-page autosave.
 *
 * Every page of the board is stored under its own localStorage key, so one huge page cannot stop the others from
 * saving, and only the pages that changed are written.
 *
 *   chalkmind:v2:index        { v, current, pages: [{ id, name }] }   (order = tab order)
 *   chalkmind:v2:page:<id>    { v, schema, records }                  (the page, its shapes, bindings and assets)
 *
 * Boards saved by Phase 1 (one key, chalkmind:board:v1) are migrated the first time they are opened.
 */
import { getSnapshot, loadSnapshot, type Editor, type TLPageId, type TLRecord } from 'tldraw'

export const V1_KEY = 'chalkmind:board:v1'
export const INDEX_KEY = 'chalkmind:v2:index'
export const PAGE_PREFIX = 'chalkmind:v2:page:'
export const SAVED_EVENT = 'chalkmind:saved'
export const SAVE_FAILED_EVENT = 'chalkmind:save-failed'
const MAX_PAGE_BYTES = 4_500_000

/** Pages the teacher has already looked at in this session; a page opened for the first time is zoomed to fit. */
export const visitedPages = new Set<string>()

interface IndexFile {
  v: 2
  current: string
  pages: { id: string; name: string }[]
}
interface PageFile {
  v: 2
  schema: unknown
  records: TLRecord[]
}

const read = (key: string): unknown => {
  try {
    const raw = localStorage.getItem(key)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

/** Every record that belongs to one page: the page, its shapes (at any depth), their bindings and assets. */
function recordsForPage(editor: Editor, pageId: TLPageId): TLRecord[] {
  const out: TLRecord[] = []
  const page = editor.store.get(pageId)
  if (!page) return out
  const doc = editor.store.get('document:document' as never)
  if (doc) out.push(doc as TLRecord)
  out.push(page as TLRecord)

  const shapeIds = new Set<string>()
  const assetIds = new Set<string>()
  const walk = (parentId: string) => {
    for (const id of editor.getSortedChildIdsForParent(parentId as never)) {
      const shape = editor.getShape(id)
      if (!shape) continue
      shapeIds.add(shape.id)
      out.push(shape as TLRecord)
      const assetId = (shape.props as { assetId?: string | null }).assetId
      if (assetId) assetIds.add(assetId)
      walk(shape.id)
    }
  }
  walk(pageId)

  for (const b of editor.store.allRecords()) {
    if (b.typeName === 'binding') {
      const binding = b as unknown as { fromId: string; toId: string }
      if (shapeIds.has(binding.fromId) || shapeIds.has(binding.toId)) out.push(b)
    }
  }
  for (const id of assetIds) {
    const asset = editor.store.get(id as never)
    if (asset) out.push(asset as TLRecord)
  }
  return out
}

/** Load whatever was saved: v2 pages if present, else the Phase 1 board. Returns true when something was restored. */
export function restore(editor: Editor): boolean {
  const index = read(INDEX_KEY) as IndexFile | null
  if (index && index.v === 2 && Array.isArray(index.pages) && index.pages.length > 0) {
    const merged: Record<string, TLRecord> = {}
    const schema = editor.store.schema
    let loaded = 0
    for (const { id } of index.pages) {
      const file = read(PAGE_PREFIX + id) as PageFile | null
      if (!file || !Array.isArray(file.records)) continue
      const store: Record<string, TLRecord> = {}
      for (const r of file.records) store[r.id] = r
      try {
        const migrated = schema.migrateStoreSnapshot({ store, schema: file.schema as never })
        if (migrated.type === 'success') {
          Object.assign(merged, migrated.value)
          loaded++
        }
      } catch {
        /* skip a page that cannot be read; the others still open */
      }
    }
    if (loaded > 0) {
      loadSnapshot(editor.store, { document: { store: merged, schema: schema.serialize() } as never })
      const ids = new Set(editor.getPages().map((p) => p.id as string))
      const current = ids.has(index.current) ? (index.current as TLPageId) : editor.getPages()[0].id
      editor.setCurrentPage(current)
      return true
    }
  }

  const v1 = read(V1_KEY)
  if (v1) {
    loadSnapshot(editor.store, { document: v1 as never })
    return true
  }
  return false
}

/** Start autosaving. Returns a cleanup function. */
export function startAutosave(editor: Editor, opts: { migratedFromV1: boolean }): () => void {
  const dirty = new Set<string>()
  const lastWritten = new Map<string, string>()
  let indexJson = ''
  let timer: number | undefined
  let failedOnce = false
  let migrating = opts.migratedFromV1

  // On the first run after upgrading, write every page.
  if (opts.migratedFromV1) for (const p of editor.getPages()) dirty.add(p.id)

  const markCurrent = () => dirty.add(editor.getCurrentPageId())

  const save = () => {
    window.clearTimeout(timer)
    try {
      const pages = editor.getPages()
      const alive = new Set(pages.map((p) => p.id as string))

      for (const id of [...dirty]) {
        if (!alive.has(id)) {
          dirty.delete(id)
          continue
        }
        const json = JSON.stringify({ v: 2, schema: editor.store.schema.serialize(), records: recordsForPage(editor, id as TLPageId) })
        if (json.length > MAX_PAGE_BYTES) throw new Error('page too large')
        if (lastWritten.get(id) !== json) {
          localStorage.setItem(PAGE_PREFIX + id, json)
          lastWritten.set(id, json)
        }
        dirty.delete(id)
      }

      const nextIndex = JSON.stringify({
        v: 2,
        current: editor.getCurrentPageId(),
        pages: pages.map((p) => ({ id: p.id, name: p.name })),
      } satisfies IndexFile)
      if (nextIndex !== indexJson) {
        localStorage.setItem(INDEX_KEY, nextIndex)
        indexJson = nextIndex
      }

      // Forget pages that were deleted.
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i)
        if (key && key.startsWith(PAGE_PREFIX) && !alive.has(key.slice(PAGE_PREFIX.length))) {
          localStorage.removeItem(key)
          lastWritten.delete(key.slice(PAGE_PREFIX.length))
        }
      }

      // The Phase 1 copy is only removed once its pages have been safely written in the new format.
      if (migrating && dirty.size === 0) {
        migrating = false
        localStorage.removeItem(V1_KEY)
      }

      failedOnce = false
      window.dispatchEvent(new Event(SAVED_EVENT))
    } catch {
      // Storage full, blocked, or a page is too big. Keep the dirty set so the next change retries.
      if (!failedOnce) window.dispatchEvent(new Event(SAVE_FAILED_EVENT))
      failedOnce = true
    }
  }

  const schedule = () => {
    window.clearTimeout(timer)
    timer = window.setTimeout(save, 500)
  }

  const stopDocument = editor.store.listen(
    (entry) => {
      markCurrent()
      const { added, updated, removed } = entry.changes
      const touch = (r: TLRecord) => {
        if (r.typeName === 'page') dirty.add(r.id)
        else if (r.typeName === 'shape' && String(r.parentId).startsWith('page:')) dirty.add(String(r.parentId))
      }
      Object.values(added).forEach(touch)
      Object.values(updated).forEach(([, to]) => touch(to))
      Object.values(removed).forEach(touch)
      schedule()
    },
    { scope: 'document', source: 'user' },
  )
  // Switching pages is session state, but the index remembers which page was open.
  const stopSession = editor.store.listen(
    (entry) => {
      const changed = Object.values(entry.changes.updated).some(([, to]) => to.typeName === 'instance')
      if (changed) schedule()
    },
    { scope: 'session' },
  )

  const flush = () => save()
  window.addEventListener('pagehide', flush)
  schedule()

  return () => {
    stopDocument()
    stopSession()
    window.clearTimeout(timer)
    window.removeEventListener('pagehide', flush)
  }
}

/** Used by tests and the demo: a plain snapshot of everything, for debugging. */
export const debugSnapshot = (editor: Editor) => getSnapshot(editor.store).document
