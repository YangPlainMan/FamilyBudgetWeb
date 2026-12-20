import { useEffect, useRef } from 'react'

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * Minimal dialog accessibility for the full-screen modal pages:
 * - focuses the first focusable element (or the dialog itself) on open
 * - Escape calls onClose
 * - Tab / Shift+Tab stays inside the dialog
 * - focus returns to the trigger on close
 *
 * The callback is stored in a ref so inline onClose props do not re-run the
 * effect on every render (which would steal focus while typing).
 */
export function useDialogA11y<T extends HTMLElement = HTMLDivElement>(
  onClose: () => void
) {
  const ref = useRef<T | null>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    const root = ref.current
    if (root) {
      if (!root.hasAttribute('tabindex')) root.setAttribute('tabindex', '-1')
      const first = root.querySelector<HTMLElement>(FOCUSABLE)
      ;(first ?? root).focus({ preventScroll: true })
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onCloseRef.current()
        return
      }
      if (event.key !== 'Tab') return
      const node = ref.current
      if (!node) return
      const items = Array.from(
        node.querySelectorAll<HTMLElement>(FOCUSABLE)
      ).filter((el) => el.getClientRects().length > 0)
      if (items.length === 0) {
        event.preventDefault()
        node.focus()
        return
      }
      const first = items[0]
      const last = items[items.length - 1]
      const active = document.activeElement
      if (event.shiftKey) {
        if (active === first || !node.contains(active)) {
          event.preventDefault()
          last.focus()
        }
      } else if (active === last || !node.contains(active)) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      if (previous && document.contains(previous)) {
        previous.focus({ preventScroll: true })
      }
    }
  }, [])

  return ref
}
