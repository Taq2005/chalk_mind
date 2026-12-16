import { useEffect, useState } from 'react'
import { useEditor, useValue } from 'tldraw'
import { Check, FlaskConical, Moon, Sun } from 'lucide-react'

export const THEME_KEY = 'chalkmind:theme'
export const SAVED_EVENT = 'chalkmind:saved'

function Logo() {
  return (
    <svg width="28" height="28" viewBox="0 0 32 32" fill="none" aria-hidden>
      <rect width="32" height="32" rx="8" fill="var(--cm-panel-2)" />
      <path d="M21.5 9.5H11.2l5.6 6.5-5.8 6.5h10.8" stroke="var(--cm-chalk)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function TopBar({ onDemo, demoBusy }: { onDemo: () => void; demoBusy: boolean }) {
  const editor = useEditor()
  const dark = useValue('dark', () => editor.getColorMode() === 'dark', [editor])
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    let t: number | undefined
    const on = () => {
      setSaved(true)
      window.clearTimeout(t)
      t = window.setTimeout(() => setSaved(false), 1600)
    }
    window.addEventListener(SAVED_EVENT, on)
    return () => {
      window.removeEventListener(SAVED_EVENT, on)
      window.clearTimeout(t)
    }
  }, [])

  const toggleTheme = () => {
    const next = dark ? 'light' : 'dark'
    try {
      localStorage.setItem(THEME_KEY, next)
    } catch {
      /* ignore */
    }
    editor.user.updateUserPreferences({ colorScheme: next })
  }

  return (
    <div className="cm-ui cm-topbar">
      <div className="cm-panel cm-brand">
        <Logo />
        <span className="cm-brand-name">
          Chalk<span>Mind</span>
        </span>
      </div>
      <div className="cm-panel cm-actions">
        <button type="button" className="cm-btn cm-btn-ghost" onClick={onDemo} disabled={demoBusy} title="Add worked examples that run without any AI quota">
          <FlaskConical size={16} /> Load demo board
        </button>
        <button
          type="button"
          className="cm-btn cm-btn-ghost"
          onClick={toggleTheme}
          aria-label={dark ? 'Switch to light board' : 'Switch to dark chalkboard'}
          title={dark ? 'Light board' : 'Dark chalkboard'}
        >
          {dark ? <Sun size={17} /> : <Moon size={17} />}
        </button>
        <span className="cm-saved" data-show={saved} aria-live="polite">
          <Check size={13} /> Saved
        </span>
      </div>
    </div>
  )
}
