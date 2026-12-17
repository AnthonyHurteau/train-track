/**
 * Keyboard for a radio group (WAI-ARIA APG): one Tab stop (the checked option, or the first when none is),
 * arrows move and choose (wrapping), Home/End go to the ends.
 */

/** `tabindex` of option `i` when `checked` is the checked one's index (-1: none). */
export const radioTab = (i: number, checked: number) => (i === (checked < 0 ? 0 : checked) ? 0 : -1)

/**
 * On the group's keydown: the option to go to from the focused one, focused and chosen (`choose(index)`);
 * other keys (and any with Alt/Ctrl/Meta: the browser's) are left alone. `manual`: arrows only move the
 * focus, Space/Enter (a click) chooses (for a choice that saves: one save, not one per key).
 * `preventScroll`: the group scrolls the chosen one into view itself.
 */
export function radioKey(e: KeyboardEvent, choose: (index: number) => void, opts: { manual?: boolean; preventScroll?: boolean } = {}) {
  if (e.altKey || e.ctrlKey || e.metaKey) return
  const group = e.currentTarget as HTMLElement
  const options = [...group.querySelectorAll<HTMLElement>('[role="radio"]')]
  const at = options.indexOf(e.target as HTMLElement)
  if (at < 0 || !options.length) return
  const n = options.length
  const to =
    e.key === 'ArrowRight' || e.key === 'ArrowDown' ? (at + 1) % n
    : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? (at - 1 + n) % n
    : e.key === 'Home' ? 0
    : e.key === 'End' ? n - 1
    : -1
  if (to < 0) return
  e.preventDefault()
  options[to]!.focus({ preventScroll: opts.preventScroll })
  if (!opts.manual) choose(to)
}
