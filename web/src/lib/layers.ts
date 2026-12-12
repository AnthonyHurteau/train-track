/**
 * Draw order for a figure: body parts back to front, consecutive parts of a group as one run (one
 * silhouette), and the dumbbells.
 *
 * A dumbbell held in one hand is layered around that hand, not by its own depth: its centre sits in the
 * fist, level with the forearm, so depth alone flips it over and under the hand (and the trunk, for a far
 * hand hanging by the body) partway through a rep. Its far half (the plates beyond the grip, and the grip)
 * draws inside the arm's run just before the forearm, its near half right after the run: the fist always
 * sits between the plates. A bell not held in one hand (goblet) is sorted by depth.
 */
export interface LayerPart {
  key: string
  depth: number
  group?: string
}
export interface LayerBell {
  key: string
  depth: number
  /** The part (forearm, with the hand) this bell is held in. */
  hand?: string
  half?: 'back' | 'front'
}
export type Run<P, B> = {
  kind: 'run'
  key: string
  parts: P[]
  /** Back halves of bells, each drawn just before the part at index `before`. */
  under: { before: number; bell: B }[]
}
export type Layer<P, B> = Run<P, B> | { kind: 'bell'; key: string; bell: B }

export function layers<P extends LayerPart, B extends LayerBell>(parts: P[], bells: B[]): Layer<P, B>[] {
  const keys = new Set(parts.map((p) => p.key))
  const held = (b: B) => b.hand !== undefined && keys.has(b.hand)
  const sorted = [
    ...parts.map((part) => ({ part, bell: undefined as B | undefined, depth: part.depth })),
    ...bells.filter((b) => !held(b)).map((bell) => ({ part: undefined as P | undefined, bell, depth: bell.depth })),
  ].sort((a, b) => a.depth - b.depth)
  const out: Layer<P, B>[] = []
  for (const it of sorted) {
    if (it.bell) {
      out.push({ kind: 'bell', key: it.bell.key, bell: it.bell })
      continue
    }
    const part = it.part!
    const last = out.at(-1)
    if (last?.kind === 'run' && part.group && last.parts[0]!.group === part.group) last.parts.push(part)
    else out.push({ kind: 'run', key: part.key, parts: [part], under: [] })
  }
  for (const b of bells.filter(held)) {
    const at = out.findIndex((l) => l.kind === 'run' && l.parts.some((p) => p.key === b.hand))
    const run = out[at] as Run<P, B>
    if (b.half === 'front') out.splice(at + 1, 0, { kind: 'bell', key: b.key, bell: b })
    else run.under.push({ before: run.parts.findIndex((p) => p.key === b.hand), bell: b })
  }
  return out
}

/** The forearm part holding a one-hand bell (`bell-l` → `farm-l`, and a gripper's `bell-l:spring` too); none for a goblet. */
export const handOf = (bellKey: string): string | undefined => /^bell-[lr](:|$)/.test(bellKey) ? `farm-${bellKey[5]}` : undefined
/** Whether a bell piece from `k0` to `k1` along the handle is on the camera's side of the grip (`toward`: handle · view). */
export const nearSide = (k0: number, k1: number, toward: number): boolean => (k0 + k1) * toward > 0
