import { nextTick } from 'vue'
import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs))

/**
 * A deep copy of plain JSON data (what the API sends), reactive or not: `structuredClone` throws on a Vue
 * proxy, and `toRaw` only unwraps the top level (a nested array can still be one).
 */
export const copyData = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T

/**
 * Runs a reorder (move up/down) and puts keyboard focus back on the control that had it: a keyed list
 * moves the row's node, and a node moved in the DOM loses focus (it would fall to the page, out of a sheet).
 */
export function keepFocus<T>(change: () => T): T {
  const el = typeof document === 'undefined' ? null : (document.activeElement as HTMLElement | null)
  const out = change()
  if (el && el !== document.body)
    void nextTick(() => {
      if (el.isConnected && document.activeElement !== el) el.focus()
    })
  return out
}
