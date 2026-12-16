import { useEffect, useRef, useState } from 'react'
import { getIndexBetween, useEditor, useValue, type Editor, type TLPageId } from 'tldraw'
import { ArrowLeft, ArrowRight, MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react'
import { visitedPages } from '../lib/persist'

const MAX_NAME = 40

/** Move a page so it sits at `position` among the other pages (0 = first). */
export function movePage(editor: Editor, id: TLPageId, position: number) {
  const others = editor.getPages().filter((p) => p.id !== id)
  const at = Math.max(0, Math.min(position, others.length))
  const below = others[at - 1]?.index
  const above = others[at]?.index
  editor.markHistoryStoppingPoint('move-page')
  editor.updatePage({ id, index: getIndexBetween(below, above) })
}

/** Open a page; the first time it is opened in a session, frame whatever is on it. */
export function openPage(editor: Editor, id: TLPageId) {
  editor.setCurrentPage(id)
  if (!visitedPages.has(id)) {
    visitedPages.add(id)
    if (editor.getCurrentPageShapeIds().size > 0) editor.zoomToFit({ animation: { duration: 0 } })
  }
}

export function PageTabs() {
  const editor = useEditor()
  const pages = useValue('pages', () => editor.getPages().map((p) => ({ id: p.id, name: p.name })), [editor])
  const currentId = useValue('currentPage', () => editor.getCurrentPageId(), [editor])

  const [renaming, setRenaming] = useState<TLPageId | null>(null)
  const [draft, setDraft] = useState('')
  const [menu, setMenu] = useState<{ id: TLPageId; x: number; y: number } | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [dragId, setDragId] = useState<TLPageId | null>(null)
  const [drop, setDrop] = useState<{ id: TLPageId; side: 'before' | 'after' } | null>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const cancelRename = useRef(false)
  const dropRef = useRef<{ id: TLPageId; side: 'before' | 'after' } | null>(null)
  const suppressClick = useRef(false)
  const activeRef = useRef<HTMLButtonElement>(null)

  // Keep the active tab in view when there are many.
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [currentId, pages.length])

  useEffect(() => {
    if (!menu) return
    const close = (e: Event) => {
      if (e.type === 'keydown' && (e as KeyboardEvent).key !== 'Escape') return
      if (e.type === 'pointerdown' && menuRef.current?.contains(e.target as Node)) return
      setMenu(null)
      setConfirmDelete(false)
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', close)
    }
  }, [menu])

  const addPage = () => {
    let n = pages.length + 1
    const names = new Set(pages.map((p) => p.name))
    while (names.has(`Page ${n}`)) n++
    editor.markHistoryStoppingPoint('new-page')
    editor.createPage({ name: `Page ${n}` })
    const created = editor.getPages().find((p) => p.name === `Page ${n}`)
    if (created) {
      visitedPages.add(created.id)
      editor.setCurrentPage(created.id)
    }
  }

  const startRename = (id: TLPageId) => {
    const page = pages.find((p) => p.id === id)
    if (!page) return
    setMenu(null)
    setDraft(page.name)
    cancelRename.current = false
    setRenaming(id)
  }

  const commitRename = () => {
    if (!renaming) return
    if (cancelRename.current) {
      setRenaming(null)
      return
    }
    const name = draft.trim().slice(0, MAX_NAME)
    const page = pages.find((p) => p.id === renaming)
    if (name && page && name !== page.name) {
      editor.markHistoryStoppingPoint('rename-page')
      editor.renamePage(renaming, name)
    }
    setRenaming(null)
  }

  const removePage = (id: TLPageId) => {
    if (pages.length <= 1) return
    const idx = pages.findIndex((p) => p.id === id)
    editor.markHistoryStoppingPoint('delete-page')
    if (id === currentId) {
      const next = pages[idx + 1] ?? pages[idx - 1]
      openPage(editor, next.id)
    }
    editor.deletePage(id)
    setMenu(null)
    setConfirmDelete(false)
  }

  const shift = (id: TLPageId, by: -1 | 1) => {
    const idx = pages.findIndex((p) => p.id === id)
    movePage(editor, id, idx + by)
    setMenu(null)
  }

  /** Drag a tab with the pointer (mouse, pen or touch) to reorder it. */
  const startDrag = (e: React.PointerEvent, id: TLPageId) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('.cm-tab-more')) return
    const sx = e.clientX
    const sy = e.clientY
    let moving = false
    const onMove = (ev: PointerEvent) => {
      if (!moving) {
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6) return
        moving = true
        setDragId(id)
      }
      const el = (document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null)?.closest<HTMLElement>('[data-pid]')
      const over = el?.getAttribute('data-pid') as TLPageId | null | undefined
      if (!el || !over || over === id) {
        dropRef.current = null
        setDrop(null)
        return
      }
      const r = el.getBoundingClientRect()
      const next = { id: over, side: ev.clientX < r.left + r.width / 2 ? ('before' as const) : ('after' as const) }
      dropRef.current = next
      setDrop((d) => (d?.id === next.id && d.side === next.side ? d : next))
    }
    const finish = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
      const target = dropRef.current
      dropRef.current = null
      if (moving) {
        suppressClick.current = true
        window.setTimeout(() => (suppressClick.current = false), 0)
        if (target) {
          const others = pages.filter((q) => q.id !== id)
          const at = others.findIndex((q) => q.id === target.id)
          if (at >= 0) movePage(editor, id, target.side === 'before' ? at : at + 1)
        }
      }
      setDragId(null)
      setDrop(null)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
  }

  const menuIdx = menu ? pages.findIndex((p) => p.id === menu.id) : -1

  return (
    <div className="cm-ui cm-pages">
      <div className="cm-panel cm-pagebar" role="tablist" aria-label="Pages">
        <div className="cm-tabs">
          {pages.map((p) => {
            const active = p.id === currentId
            if (renaming === p.id) {
              return (
                <input
                  key={p.id}
                  className="cm-tab-rename"
                  aria-label="Page name"
                  value={draft}
                  maxLength={MAX_NAME}
                  autoFocus
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) => setDraft(e.target.value)}
                  onBlur={() => window.setTimeout(commitRename, 0)}
                  onKeyDown={(e) => {
                    e.stopPropagation()
                    if (e.key === 'Enter') commitRename()
                    if (e.key === 'Escape') {
                      cancelRename.current = true
                      setRenaming(null)
                    }
                  }}
                />
              )
            }
            return (
              <button
                key={p.id}
                ref={active ? activeRef : undefined}
                type="button"
                role="tab"
                aria-selected={active}
                className="cm-tab"
                data-page={p.name}
                data-active={active}
                data-dragging={dragId === p.id}
                data-drop={drop?.id === p.id ? drop.side : undefined}
                data-pid={p.id}
                onPointerDown={(e) => startDrag(e, p.id)}
                onClick={() => {
                  if (!suppressClick.current) openPage(editor, p.id)
                }}
                onDoubleClick={() => startRename(p.id)}
                title={active ? 'Double-click to rename' : p.name}
              >
                <span>{p.name}</span>
                {active ? (
                  <span
                    role="button"
                    tabIndex={0}
                    className="cm-tab-more"
                    aria-label={`Page options for ${p.name}`}
                    aria-haspopup="menu"
                    onClick={(e) => {
                      e.stopPropagation()
                      const r = e.currentTarget.getBoundingClientRect()
                      setConfirmDelete(false)
                      setMenu((m) => (m ? null : { id: p.id, x: Math.min(r.left, window.innerWidth - 190), y: r.bottom + 6 }))
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        e.stopPropagation()
                        ;(e.currentTarget as HTMLElement).click()
                      }
                    }}
                    onDoubleClick={(e) => e.stopPropagation()}
                  >
                    <MoreHorizontal size={15} />
                  </span>
                ) : null}
              </button>
            )
          })}
        </div>
        <button type="button" className="cm-icon-btn cm-addtab" aria-label="Add page" title="Add page" onClick={addPage}>
          <Plus size={17} />
        </button>
      </div>

      {menu ? (
        <div ref={menuRef} className="cm-ui cm-panel cm-menu" role="menu" style={{ left: menu.x, top: menu.y }}>
          <button type="button" role="menuitem" onClick={() => startRename(menu.id)}>
            <Pencil size={15} /> Rename
          </button>
          <button type="button" role="menuitem" disabled={menuIdx <= 0} onClick={() => shift(menu.id, -1)}>
            <ArrowLeft size={15} /> Move left
          </button>
          <button type="button" role="menuitem" disabled={menuIdx < 0 || menuIdx >= pages.length - 1} onClick={() => shift(menu.id, 1)}>
            <ArrowRight size={15} /> Move right
          </button>
          <hr />
          <button
            type="button"
            role="menuitem"
            className="cm-danger"
            disabled={pages.length <= 1}
            title={pages.length <= 1 ? 'A board needs at least one page' : undefined}
            onClick={() => (confirmDelete ? removePage(menu.id) : setConfirmDelete(true))}
          >
            <Trash2 size={15} /> {confirmDelete ? 'Click again to delete' : 'Delete page'}
          </button>
        </div>
      ) : null}
    </div>
  )
}
