import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import RotationSheet from './RotationSheet.vue'
import { useLibrary } from '@/stores/library'
import { mockFetch } from '@/__tests__/helpers'
import { block, exercise, rotations, workout } from '@/__tests__/fixtures'
import type { Rotations } from '@/lib/types'

let wrapper: VueWrapper | undefined
afterEach(() => {
  wrapper?.unmount()
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

async function open(rotationId: string | null, set: Rotations = rotations(['w1', 'w2'], 1)) {
  const pinia = createPinia()
  setActivePinia(pinia)
  const lib = useLibrary()
  lib.exercises = [exercise('a')]
  lib.workouts = [workout([block(['a'])], { id: 'w1', key: 'A', name: 'Push' }), workout([block(['a'])], { id: 'w2', key: 'B', name: 'Pull' })]
  lib.rotations = set
  lib.loaded = true
  wrapper = mount(RotationSheet, { props: { open: false, rotationId }, global: { plugins: [pinia] }, attachTo: document.body })
  await wrapper.setProps({ open: true })
  await flushPromises()
  return { lib, dialog: () => document.querySelector<HTMLElement>('[role="dialog"]')! }
}
const buttonWith = (root: ParentNode, text: string) => [...root.querySelectorAll('button')].find((b) => b.textContent?.includes(text))!
const click = async (el: Element) => {
  ;(el as HTMLElement).click()
  await flushPromises()
}
const lastCall = (calls: { url: string; init: RequestInit }[]) => {
  const c = calls.at(-1)!
  return { what: `${c.init.method} ${c.url}`, body: c.init.body ? JSON.parse(c.init.body as string) : undefined }
}

describe('RotationSheet', () => {
  it('the only rotation: renamed, no switch and no delete', async () => {
    const { dialog } = await open('main')
    expect(dialog().textContent).toContain('This is your active rotation')
    expect(dialog().querySelector('[role="switch"]')).toBeNull()
    expect(buttonWith(dialog(), 'Delete rotation')).toBeUndefined()
    const input = dialog().querySelector('input')!
    input.value = '  Strength '
    input.dispatchEvent(new Event('input'))
    const calls = mockFetch({ status: 200, body: rotations(['w1', 'w2'], 1) })
    await click(buttonWith(dialog(), 'Save'))
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    // the pointer untouched is left out: a session saved meanwhile on another device may have moved it on
    expect(lastCall(calls)).toEqual({ what: 'PUT /api/rotations/main', body: { name: 'Strength', order: ['w1', 'w2'] } })
  })

  it('sends the pointer when the user picks the next workout', async () => {
    const { dialog } = await open('main')
    await click(buttonWith(dialog(), 'Push'))
    const calls = mockFetch({ status: 200, body: rotations(['w1', 'w2'], 0) })
    await click(buttonWith(dialog(), 'Save'))
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    expect(lastCall(calls).body).toEqual({ name: 'Main', order: ['w1', 'w2'], pointer: 0 })
  })

  it('a new one: numbered name, added after the others, made active when asked', async () => {
    const { dialog } = await open(null)
    expect(dialog().textContent).toContain('New rotation')
    expect(dialog().querySelector('input')!.value).toBe('Rotation 2')
    expect(buttonWith(dialog(), 'Save').disabled).toBe(true) // empty
    await click(buttonWith(dialog(), 'Pull'))
    await click(dialog().querySelector('[role="switch"]')!)
    const calls = mockFetch({ status: 200, body: rotations(['w1']) })
    await click(buttonWith(dialog(), 'Save'))
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    const { what, body } = lastCall(calls)
    expect(what).toMatch(/^PUT \/api\/rotations\/r[a-z0-9]{6}$/)
    expect(body).toEqual({ name: 'Rotation 2', order: ['w2'], pointer: 0, active: true })
  })

  it('deletes one of several, after asking; the API error shows', async () => {
    const two: Rotations = { active: 'main', rotations: [...rotations(['w1']).rotations, { id: 'x', name: 'Light', order: ['w2'], pointer: 0 }] }
    const { dialog } = await open('main', two)
    const calls = mockFetch({ status: 409, body: { error: 'in_use', message: "the last rotation can't be deleted", reason: 'last_rotation', vars: {} } })
    await click(buttonWith(dialog(), 'Delete rotation'))
    await click(buttonWith(dialog(), 'Keep it'))
    await click(buttonWith(dialog(), 'Delete rotation'))
    expect(calls).toHaveLength(0)
    expect(dialog().textContent).toContain('Delete “Main”?')
    await click([...dialog().querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Delete')!)
    await vi.waitFor(() => expect(dialog().textContent).toContain('The last rotation can’t be deleted.'))
    expect(lastCall(calls).what).toBe('DELETE /api/rotations/main')
  })

  it('row buttons name the workout; Move up keeps focus at the top; removing moves focus to the next row', async () => {
    const { dialog } = await open('main', rotations(['w1', 'w2', 'w1'], 0))
    const byLabel = (l: string) => dialog().querySelector<HTMLButtonElement>(`[aria-label="${l}"]`)!
    // the workout twice: its day tells the rows apart
    expect(byLabel('Move Pull up')).not.toBeNull()
    expect(byLabel('Remove Push (Day 1)')).not.toBeNull()
    const up = byLabel('Move Pull up')
    up.focus()
    await click(up)
    // now first: still focused, aria-disabled (not disabled), a press does nothing
    expect(document.activeElement).toBe(up)
    expect(up.getAttribute('aria-disabled')).toBe('true')
    expect(up.disabled).toBe(false)
    await click(up)
    expect([...dialog().querySelectorAll('li [aria-label^="Remove"]')].map((b) => b.getAttribute('aria-label'))).toEqual([
      'Remove Pull', 'Remove Push (Day 2)', 'Remove Push (Day 3)',
    ])
    const remove = byLabel('Remove Pull')
    remove.focus()
    await click(remove)
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Remove Push (Day 1)')
  })
})
