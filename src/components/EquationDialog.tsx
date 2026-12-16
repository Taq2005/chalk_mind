import { useEffect, useRef, useState } from 'react'
import { Check } from 'lucide-react'

interface Props {
  /** LaTeX to start from ('' for a new equation). */
  initial: string
  editing: boolean
  onSubmit: (latex: string) => void
  onClose: () => void
}

// MathLive is large, so it loads the first time the dialog opens. Its fonts are served from /mathlive-fonts
// (copied by scripts/copy-tldraw-assets.mjs), so nothing is fetched from a CDN.
let mathliveReady: Promise<unknown> | null = null
function loadMathlive() {
  mathliveReady ??= import('mathlive').then((m) => {
    m.MathfieldElement.fontsDirectory = '/mathlive-fonts'
    m.MathfieldElement.soundsDirectory = null
    return m
  })
  return mathliveReady as Promise<typeof import('mathlive')>
}

/** "Insert equation": a MathLive field that places or updates a KaTeX equation shape. */
export function EquationDialog({ initial, editing, onSubmit, onClose }: Props) {
  const hostRef = useRef<HTMLDivElement>(null)
  const fieldRef = useRef<HTMLElement & { value: string; getValue(f?: string): string } | null>(null)
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  const [empty, setEmpty] = useState(!initial.trim())
  const submitRef = useRef(onSubmit)
  const closeRef = useRef(onClose)
  submitRef.current = onSubmit
  closeRef.current = onClose

  const read = () => (fieldRef.current ? fieldRef.current.getValue('latex').trim() : '')
  const submit = () => {
    const latex = read()
    if (latex) submitRef.current(latex)
  }

  useEffect(() => {
    let cancelled = false
    let field: HTMLElement | null = null
    const focusTimers: number[] = []
    loadMathlive()
      .then((m) => {
        if (cancelled || !hostRef.current) return
        const mf = new m.MathfieldElement()
        mf.setAttribute('aria-label', 'Equation')
        mf.defaultMode = 'math'
        mf.smartFence = true
        mf.value = initial
        mf.addEventListener('input', () => setEmpty(!mf.getValue('latex').trim()))
        mf.addEventListener('keydown', (e: KeyboardEvent) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault()
            e.stopPropagation()
            submit()
          } else if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            closeRef.current()
          }
        })
        hostRef.current.appendChild(mf)
        field = mf
        fieldRef.current = mf as unknown as typeof fieldRef.current
        setReady(true)
        // Focus after the element is attached. A double-click on the board makes tldraw take focus back a moment
        // later, so keep claiming it for a short while unless the teacher has clicked elsewhere in the dialog.
        const claim = () => {
          if (!mf.isConnected) return
          const a = document.activeElement
          if (a === mf || (a && a.closest('.cm-modal') && a !== document.body && a.tagName !== 'DIV')) return
          mf.focus()
        }
        requestAnimationFrame(claim)
        for (const ms of [60, 180, 400]) focusTimers.push(window.setTimeout(claim, ms))
      })
      .catch(() => setFailed(true))
    return () => {
      cancelled = true
      focusTimers.forEach((t) => window.clearTimeout(t))
      field?.remove()
      fieldRef.current = null
    }
    // The dialog is mounted fresh for each open; `initial` is only read once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div
      className="cm-ui cm-backdrop"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="cm-panel cm-modal" role="dialog" aria-modal="true" aria-label={editing ? 'Edit equation' : 'Insert equation'}>
        <h2>{editing ? 'Edit equation' : 'Insert equation'}</h2>
        <p className="cm-modal-sub">
          Type with your keyboard: <kbd className="cm-key">/</kbd> makes a fraction, <kbd className="cm-key">^</kbd> a power,{' '}
          <kbd className="cm-key">sqrt</kbd> a square root. Or open the maths keyboard in the field.
        </p>
        <div className="cm-mathbox" ref={hostRef} data-ready={ready}>
          {!ready && !failed ? <span className="cm-modal-hint" style={{ padding: 16, display: 'block' }}>Loading the equation editor…</span> : null}
          {failed ? <span className="cm-modal-hint" style={{ padding: 16, display: 'block' }}>The equation editor could not load. Check your connection and try again.</span> : null}
        </div>
        <div className="cm-modal-actions">
          <span className="cm-modal-hint">
            <kbd className="cm-key">Enter</kbd> to {editing ? 'save' : 'insert'} · <kbd className="cm-key">Esc</kbd> to cancel
          </span>
          <span style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="cm-btn cm-btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button type="button" className="cm-btn cm-btn-primary" disabled={!ready || empty} onClick={submit}>
              <Check size={16} strokeWidth={2.6} /> {editing ? 'Save' : 'Insert'}
            </button>
          </span>
        </div>
      </div>
    </div>
  )
}
