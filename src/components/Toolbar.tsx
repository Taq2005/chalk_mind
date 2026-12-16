import { useEffect, useRef, useState, type ReactNode } from 'react'
import { GeoShapeGeoStyle, useEditor, useValue } from 'tldraw'
import {
  ArrowUpRight,
  Circle,
  Eraser,
  Grid3x3,
  Hand,
  LassoSelect,
  LineChart,
  Minus,
  MousePointer2,
  Pencil,
  Pi,
  Redo2,
  Shapes,
  Square,
  Type,
  Undo2,
} from 'lucide-react'

function Tool(props: {
  label: string
  shortcut?: string
  active?: boolean
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}) {
  const { label, shortcut, active, disabled, onClick, children } = props
  return (
    <button
      type="button"
      className="cm-tool"
      data-active={!!active}
      disabled={disabled}
      title={shortcut ? `${label} (${shortcut})` : label}
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
    >
      {children}
    </button>
  )
}

export function Toolbar({
  lassoActive,
  onLasso,
  onMatrix,
  onEquation,
  onGraph,
}: {
  lassoActive: boolean
  onLasso: () => void
  onMatrix: () => void
  onEquation: () => void
  onGraph: () => void
}) {
  const editor = useEditor()
  const tool = useValue('tool', () => editor.getCurrentToolId(), [editor])
  const canUndo = useValue('canUndo', () => editor.getCanUndo(), [editor])
  const canRedo = useValue('canRedo', () => editor.getCanRedo(), [editor])
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const close = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [open])

  const use = (id: string) => {
    setOpen(false)
    editor.setCurrentTool(id)
  }
  const pickShape = (kind: 'rectangle' | 'ellipse' | 'arrow' | 'line') => {
    setOpen(false)
    if (kind === 'arrow' || kind === 'line') {
      editor.setCurrentTool(kind)
    } else {
      editor.setStyleForNextShapes(GeoShapeGeoStyle, kind)
      editor.setCurrentTool('geo')
    }
  }
  const active = (id: string) => !lassoActive && tool === id
  const shapeActive = !lassoActive && (tool === 'geo' || tool === 'arrow' || tool === 'line')

  return (
    <div className="cm-ui cm-panel cm-toolbar" role="toolbar" aria-label="Drawing tools">
      <Tool label="Select" shortcut="V" active={active('select')} onClick={() => use('select')}>
        <MousePointer2 size={19} />
      </Tool>
      <Tool label="Pan" shortcut="H" active={active('hand')} onClick={() => use('hand')}>
        <Hand size={19} />
      </Tool>
      <div className="cm-sep" />
      <Tool label="Pen" shortcut="D" active={active('draw')} onClick={() => use('draw')}>
        <Pencil size={19} />
      </Tool>
      <Tool label="Eraser" shortcut="X" active={active('eraser')} onClick={() => use('eraser')}>
        <Eraser size={19} />
      </Tool>
      <Tool label="Text" shortcut="T" active={active('text')} onClick={() => use('text')}>
        <Type size={19} />
      </Tool>
      <div ref={wrapRef} style={{ position: 'relative' }}>
        <Tool label="Shapes" active={shapeActive || open} onClick={() => setOpen((o) => !o)}>
          <Shapes size={19} />
        </Tool>
        {open ? (
          <div className="cm-ui cm-panel cm-popover">
            <Tool label="Rectangle" shortcut="R" onClick={() => pickShape('rectangle')}>
              <Square size={18} />
            </Tool>
            <Tool label="Ellipse" shortcut="O" onClick={() => pickShape('ellipse')}>
              <Circle size={18} />
            </Tool>
            <Tool label="Arrow" shortcut="A" onClick={() => pickShape('arrow')}>
              <ArrowUpRight size={18} />
            </Tool>
            <Tool label="Line" shortcut="L" onClick={() => pickShape('line')}>
              <Minus size={18} />
            </Tool>
          </div>
        ) : null}
      </div>
      <div className="cm-sep" />
      <Tool label="Lasso: loop your handwriting to select it" active={lassoActive} onClick={onLasso}>
        <LassoSelect size={19} />
      </Tool>
      <div className="cm-sep" />
      <Tool label="Insert matrix" shortcut="M" onClick={onMatrix}>
        <Grid3x3 size={19} />
      </Tool>
      <Tool label="Insert equation" shortcut="E" onClick={onEquation}>
        <Pi size={19} />
      </Tool>
      <Tool label="Insert graph" shortcut="G" onClick={onGraph}>
        <LineChart size={19} />
      </Tool>
      <div className="cm-sep" />
      <Tool label="Undo" shortcut="Ctrl Z" disabled={!canUndo} onClick={() => editor.undo()}>
        <Undo2 size={19} />
      </Tool>
      <Tool label="Redo" shortcut="Ctrl Shift Z" disabled={!canRedo} onClick={() => editor.redo()}>
        <Redo2 size={19} />
      </Tool>
    </div>
  )
}
