import { useEffect } from 'react'
import { X } from 'lucide-react'

type Row = [label: string, keys: string[]]

const GROUPS: { title: string; rows: Row[] }[] = [
  {
    title: 'Maths tools',
    rows: [
      ['Insert matrix', ['M']],
      ['Insert equation', ['E']],
      ['Insert graph', ['G']],
      ['Show this panel', ['?']],
    ],
  },
  {
    title: 'Drawing',
    rows: [
      ['Select', ['V']],
      ['Pan', ['H']],
      ['Pen', ['D']],
      ['Eraser', ['X']],
      ['Text', ['T']],
      ['Rectangle', ['R']],
      ['Ellipse', ['O']],
      ['Arrow', ['A']],
      ['Line', ['L']],
    ],
  },
  {
    title: 'Edit',
    rows: [
      ['Undo', ['Ctrl', 'Z']],
      ['Redo', ['Ctrl', 'Shift', 'Z']],
      ['Select all', ['Ctrl', 'A']],
      ['Duplicate', ['Ctrl', 'D']],
      ['Delete', ['Del']],
      ['Stop editing', ['Esc']],
    ],
  },
  {
    title: 'Matrices and equations',
    rows: [
      ['Next cell down', ['Enter']],
      ['Move between cells', ['←', '↑', '↓', '→']],
      ['Select two matrices', ['Shift', 'Click']],
      ['Edit an equation', ['Double-click']],
    ],
  },
]

/** The "?" panel. Opens as a modal and closes on Esc, "?" or a click outside. */
export function ShortcutsPanel({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === '?') {
        e.preventDefault()
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', on, true)
    return () => window.removeEventListener('keydown', on, true)
  }, [onClose])

  return (
    <div
      className="cm-ui cm-backdrop"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="cm-panel cm-modal" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts" style={{ width: 'min(680px, 100%)' }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' }}>
          <div>
            <h2>Keyboard shortcuts</h2>
            <p className="cm-modal-sub">Single keys work whenever you are not typing in a box.</p>
          </div>
          <button type="button" className="cm-icon-btn" aria-label="Close" onClick={onClose} autoFocus>
            <X size={17} />
          </button>
        </div>
        <ul className="cm-keys">
          {GROUPS.flatMap((g) => [
            <li key={g.title} className="cm-keys-head">
              {g.title}
            </li>,
            ...g.rows.map(([label, keys]) => (
              <li key={g.title + label}>
                <span>{label}</span>
                <span>
                  {keys.map((k) => (
                    <kbd className="cm-key" key={k}>
                      {k}
                    </kbd>
                  ))}
                </span>
              </li>
            )),
          ])}
        </ul>
      </div>
    </div>
  )
}
