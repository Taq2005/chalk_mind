import { useEffect, useRef } from 'react'

export interface ShortcutHandlers {
  matrix: () => void
  equation: () => void
  graph: () => void
  eraser: () => void
  help: () => void
}

/** True when the key press belongs to a text field, so typing "m" in a matrix cell never inserts a matrix. */
function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (!el || !el.tagName) return false
  const tag = el.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'MATH-FIELD') return true
  return el.isContentEditable || !!el.closest?.('math-field, [contenteditable="true"]')
}

/**
 * ChalkMind's own single-key shortcuts. They run in the capture phase so they win over tldraw's built-ins
 * (tldraw uses E for the eraser; ChalkMind uses E for equations and moves the eraser to X).
 */
export function useShortcuts(handlers: ShortcutHandlers, enabled: boolean) {
  const ref = useRef(handlers)
  ref.current = handlers

  useEffect(() => {
    if (!enabled) return
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.repeat) return
      if (isTyping(e.target)) return
      if (e.ctrlKey || e.metaKey || e.altKey) return

      let run: (() => void) | null = null
      if (e.key === '?') run = ref.current.help
      else if (!e.shiftKey) {
        const k = e.key.toLowerCase()
        if (k === 'm') run = ref.current.matrix
        else if (k === 'e') run = ref.current.equation
        else if (k === 'g') run = ref.current.graph
        else if (k === 'x') run = ref.current.eraser
      }
      if (!run) return
      e.preventDefault()
      e.stopPropagation()
      run()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [enabled])
}
