import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Tldraw, useEditor, useToasts, type Box, type Editor, type TLShapeId } from 'tldraw'
import { getAssetUrls } from '@tldraw/assets/selfHosted'
import { customShapeUtils } from './shapes'
import {
  convertSelection,
  explainEquation,
  insertGraph,
  insertMatrix,
  plotEquation,
  runMatrixOp,
  selectInsidePolygon,
  submitEquation,
  type Ctx,
  type Notice,
} from './actions'
import { EDIT_EQUATION_EVENT, type EquationShape } from './shapes/EquationShape'
import { restore, startAutosave, visitedPages, SAVE_FAILED_EVENT, V1_KEY, INDEX_KEY } from './lib/persist'
import { useShortcuts } from './shortcuts'
import { loadDemo } from './demo'
import { Toolbar } from './components/Toolbar'
import { ContextBar } from './components/ContextBar'
import { LassoLayer } from './components/LassoLayer'
import { THEME_KEY, TopBar } from './components/TopBar'
import { GraphPanel } from './components/GraphPanel'
import { EquationDialog } from './components/EquationDialog'
import { PageTabs } from './components/PageTabs'
import { ShortcutsPanel } from './components/ShortcutsPanel'
import { EmptyHint, InkBusy, ZoomPill } from './components/Overlays'

// Fonts, icons and translations are copied to /public/tldraw-assets (see scripts/), so the board
// never depends on cdn.tldraw.com and no bundler asset imports are needed.
const assetUrls = getAssetUrls({ baseUrl: '/tldraw-assets' })
const LICENSE = (import.meta.env.VITE_TLDRAW_LICENSE_KEY as string | undefined) || undefined

// Hide tldraw's own chrome; ChalkMind draws its own floating toolbar and menus.
const components = {
  Toolbar: null,
  MenuPanel: null,
  MainMenu: null,
  PageMenu: null,
  NavigationPanel: null,
  ZoomMenu: null,
  Minimap: null,
  HelpMenu: null,
  QuickActions: null,
  ActionsMenu: null,
  TopPanel: null,
  SharePanel: null,
  DebugPanel: null,
  DebugMenu: null,
}

/** Restore the board and theme, then autosave every page separately. */
function handleMount(editor: Editor) {
  let theme: 'dark' | 'light' = 'dark'
  try {
    if (localStorage.getItem(THEME_KEY) === 'light') theme = 'light'
  } catch {
    /* ignore */
  }
  editor.user.updateUserPreferences({ colorScheme: theme })

  let migratedFromV1 = false
  try {
    const hadV2 = !!localStorage.getItem(INDEX_KEY)
    const restored = restore(editor)
    migratedFromV1 = restored && !hadV2 && !!localStorage.getItem(V1_KEY)
    if (restored && editor.getCurrentPageShapeIds().size > 0) editor.zoomToFit({ animation: { duration: 0 } })
  } catch (err) {
    // A corrupt or incompatible save must never block the app from opening.
    console.warn('ChalkMind: could not restore the saved board', err)
  }
  visitedPages.clear()
  visitedPages.add(editor.getCurrentPageId())

  return startAutosave(editor, { migratedFromV1 })
}

function ChalkLayer() {
  const editor = useEditor()
  const toasts = useToasts()
  const toastRef = useRef(toasts.addToast)
  toastRef.current = toasts.addToast

  const [lasso, setLasso] = useState(false)
  const [converting, setConverting] = useState<Box | null>(null)
  const [explaining, setExplaining] = useState<Set<TLShapeId>>(() => new Set())
  const [demoBusy, setDemoBusy] = useState(false)
  const [eqDialog, setEqDialog] = useState<{ editId: TLShapeId | null; initial: string } | null>(null)
  const [help, setHelp] = useState(false)

  const notify = useCallback((n: Notice) => {
    toastRef.current({ title: n.title, description: n.description, severity: n.severity })
  }, [])

  const ctx = useMemo<Ctx>(
    () => ({
      editor,
      notify,
      setConverting,
      setExplaining: (id, on) =>
        setExplaining((prev) => {
          const next = new Set(prev)
          if (on) next.add(id)
          else next.delete(id)
          return next
        }),
    }),
    [editor, notify],
  )

  // The equation dialog and shortcuts panel own the keyboard while open, so tldraw must not react to keys.
  const modalOpen = !!eqDialog || help
  const openEquation = useCallback(
    (editId: TLShapeId | null = null) => {
      let initial = ''
      if (editId) {
        const shape = editor.getShape(editId) as EquationShape | undefined
        if (!shape) return
        initial = shape.props.latex
      }
      editor.blur()
      // Both double-click and edit-start can fire for one gesture; only the first opens the dialog.
      setEqDialog((open) => open ?? { editId, initial })
    },
    [editor],
  )
  const closeEquation = useCallback(() => {
    setEqDialog(null)
    editor.focus()
  }, [editor])

  useEffect(() => {
    const on = (e: Event) => openEquation((e as CustomEvent<{ id: TLShapeId }>).detail.id)
    window.addEventListener(EDIT_EQUATION_EVENT, on)
    return () => window.removeEventListener(EDIT_EQUATION_EVENT, on)
  }, [openEquation])

  // Tell the teacher if the browser refuses to store the board (private window, full disk, oversized page).
  useEffect(() => {
    const on = () =>
      notify({
        title: "Couldn't save your board",
        description: "The browser's storage is full or blocked. Your work is still on screen; keep this tab open.",
        severity: 'warning',
      })
    window.addEventListener(SAVE_FAILED_EVENT, on)
    return () => window.removeEventListener(SAVE_FAILED_EVENT, on)
  }, [notify])

  useShortcuts(
    {
      matrix: () => insertMatrix(ctx),
      equation: () => openEquation(null),
      graph: () => insertGraph(ctx),
      eraser: () => {
        setLasso(false)
        editor.setCurrentTool('eraser')
      },
      help: () => setHelp((h) => !h),
    },
    !modalOpen && !lasso,
  )

  const toggleLasso = () => {
    if (lasso) return setLasso(false)
    editor.selectNone()
    editor.setCurrentTool('select')
    setLasso(true)
  }

  const finishLasso = useCallback(
    (poly: { x: number; y: number }[] | null) => {
      setLasso(false)
      if (!poly) return
      const ids = selectInsidePolygon(editor, poly)
      if (ids.length === 0) {
        notify({ title: 'Nothing inside that loop', description: 'Draw the loop all the way around your handwriting.', severity: 'info' })
        return
      }
      editor.setCurrentTool('select')
      editor.select(...ids)
    },
    [editor, notify],
  )

  const demo = async () => {
    setDemoBusy(true)
    try {
      await loadDemo(editor)
    } catch {
      notify({ title: "Couldn't load the demo board", description: 'Please try again.', severity: 'error' })
    } finally {
      setDemoBusy(false)
    }
  }

  return (
    <>
      <TopBar onDemo={demo} demoBusy={demoBusy} />
      <EmptyHint hidden={lasso} onDemo={demo} demoBusy={demoBusy} />
      <ContextBar
        hidden={lasso}
        converting={!!converting}
        explaining={explaining}
        onConvert={() => void convertSelection(ctx)}
        onPlot={(id) => plotEquation(ctx, id)}
        onExplain={(id) => void explainEquation(ctx, id)}
        onMatrixOp={(op) => runMatrixOp(ctx, op)}
      />
      <GraphPanel />
      <PageTabs />
      <InkBusy bounds={converting} />
      {lasso ? <LassoLayer onFinish={finishLasso} /> : null}
      <Toolbar
        lassoActive={lasso}
        onLasso={toggleLasso}
        onMatrix={() => insertMatrix(ctx)}
        onEquation={() => openEquation(null)}
        onGraph={() => insertGraph(ctx)}
      />
      <ZoomPill onHelp={() => setHelp(true)} />
      {eqDialog ? (
        <EquationDialog
          key={eqDialog.editId ?? 'new'}
          initial={eqDialog.initial}
          editing={!!eqDialog.editId}
          onClose={closeEquation}
          onSubmit={(latex) => {
            submitEquation(ctx, latex, eqDialog.editId)
            closeEquation()
          }}
        />
      ) : null}
      {help ? <ShortcutsPanel onClose={() => setHelp(false)} /> : null}
    </>
  )
}

export default function App() {
  return (
    <div style={{ position: 'fixed', inset: 0 }}>
      <Tldraw licenseKey={LICENSE} assetUrls={assetUrls} shapeUtils={customShapeUtils} components={components} onMount={handleMount}>
        <ChalkLayer />
      </Tldraw>
    </div>
  )
}
