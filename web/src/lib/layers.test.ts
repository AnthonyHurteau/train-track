import { describe, expect, it } from 'vitest'
import { layers, type LayerBell, type LayerPart } from './layers'
import { BUILT_IN } from '@/animations'
import { bells, figureFor, poseAlong, solve3 } from './rig'

const part = (key: string, depth: number, group?: string): LayerPart => ({ key, depth, group })
const flat = (ls: ReturnType<typeof layers<LayerPart, LayerBell>>) =>
  ls.flatMap((l) => (l.kind === 'bell' ? [l.key] : l.parts.flatMap((p, i) => [...l.under.filter((u) => u.before === i).map((u) => u.bell.key), p.key])))

describe('layers', () => {
  const body = [part('uarm-l', 1, 'arm-l'), part('farm-l', 2, 'arm-l'), part('trunk', 5, 'core'), part('leg-l', 5.1, 'core')]

  it('groups consecutive parts of a group into one run', () => {
    const ls = layers(body, [])
    expect(ls.map((l) => (l.kind === 'run' ? l.parts.map((p) => p.key) : l.key))).toEqual([['uarm-l', 'farm-l'], ['trunk', 'leg-l']])
  })

  it('a held bell wraps its hand whatever its own depth: back half just before the forearm, front half after the run', () => {
    for (const depth of [-10, 1.5, 5.05, 50]) {
      const ls = layers(body, [
        { key: 'b-back', depth, hand: 'farm-l', half: 'back' },
        { key: 'b-front', depth, hand: 'farm-l', half: 'front' },
      ])
      expect(flat(ls)).toEqual(['uarm-l', 'b-back', 'farm-l', 'b-front', 'trunk', 'leg-l'])
      // the arm stays one run (one silhouette), the back half drawn inside it
      expect(ls[0]).toMatchObject({ kind: 'run', under: [{ before: 1 }] })
    }
  })

  it('a bell not held in one hand (goblet) is sorted by depth', () => {
    expect(flat(layers(body, [{ key: 'goblet', depth: 3 }]))).toEqual(['uarm-l', 'farm-l', 'goblet', 'trunk', 'leg-l'])
  })
})

describe('dumbbells through a rep', () => {
  // the bells used to sort by their own depth and hop over and under the hand (and the trunk) mid-rep
  it.each(['bent-over-row', 'romanian-deadlift', 'biceps-curl', 'lateral-raise', 'floor-press'])('%s: the draw order never changes', (id) => {
    const s = BUILT_IN[id]!
    for (const view of s.views ?? ['side', 'quarter']) {
      const orders = new Set<string>()
      for (let i = 0; i <= 100; i++) {
        const f = figureFor(s, solve3(poseAlong(s.keyframes, i / 100)), view, { x: 114, y: 206 })
        const bs = bells(f.body, s.dumbbell!.grip, s.dumbbell!.handle).flatMap((b) => {
          const hand = b.key.replace('bell-', 'farm-')
          return [{ key: `${b.key}-back`, depth: 0, hand, half: 'back' as const }, { key: `${b.key}-front`, depth: 0, hand, half: 'front' as const }]
        })
        orders.add(flat(layers(f.parts, bs)).join(' '))
      }
      if (id === 'bent-over-row' || id === 'romanian-deadlift') expect([...orders], view).toHaveLength(1)
      else expect(orders.size, view).toBeLessThanOrEqual(2) // body parts may legitimately cross (curl: forearm over upper arm)
    }
  })
})
