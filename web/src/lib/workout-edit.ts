/**
 * In-place edits on a workout draft. They mutate so Vue keeps object identity,
 * which keeps list keys (see `keyOf`) stable and lets <TransitionGroup> animate moves.
 */
import { toRaw } from 'vue'
import { t } from './i18n'
import type { Block, BlockItem, Exercise, Workout } from './types'
import { workoutName } from './workout-text'

const keys = new WeakMap<object, string>()
let seq = 0
/** Stable per-object key for v-for. */
export function keyOf(obj: object): string {
  const raw = toRaw(obj)
  let k = keys.get(raw)
  if (!k) keys.set(raw, (k = `k${++seq}`))
  return k
}

function move<T>(list: T[], from: number, to: number): boolean {
  if (from < 0 || from >= list.length || to < 0 || to >= list.length || from === to) return false
  const [x] = list.splice(from, 1)
  list.splice(to, 0, x!)
  return true
}

export function moveBlock(w: Workout, index: number, dir: -1 | 1): boolean {
  return move(w.blocks, index, index + dir)
}

/**
 * Move an item up/down. Inside a block it swaps with its neighbour; at the edge it
 * crosses into the adjacent block (as a single item, never joining a superset).
 */
export function moveItem(w: Workout, bi: number, ii: number, dir: -1 | 1): boolean {
  const block = w.blocks[bi]
  if (!block) return false
  if (move(block.items, ii, ii + dir)) return true
  const target = bi + dir
  if (target < 0 || target >= w.blocks.length) return false
  if (block.items.length === 1) return moveBlock(w, bi, dir)
  const [item] = block.items.splice(ii, 1)
  w.blocks.splice(dir === 1 ? bi + 1 : bi, 0, { ...block, items: [item!] })
  return true
}

/** Merge block `bi + 1` into block `bi` (makes or extends a superset). */
export function linkWithNext(w: Workout, bi: number): boolean {
  const a = w.blocks[bi]
  const b = w.blocks[bi + 1]
  if (!a || !b) return false
  a.items.push(...b.items)
  a.rounds = Math.max(a.rounds, b.rounds)
  w.blocks.splice(bi + 1, 1)
  return true
}

/** Split block `bi` after item `ii`: items after it become their own block. */
export function unlinkAfter(w: Workout, bi: number, ii: number): boolean {
  const block = w.blocks[bi]
  if (!block || ii < 0 || ii >= block.items.length - 1) return false
  const rest = block.items.splice(ii + 1)
  w.blocks.splice(bi + 1, 0, { ...block, items: rest })
  return true
}

export function removeItem(w: Workout, bi: number, ii: number): boolean {
  const block = w.blocks[bi]
  if (!block || !block.items[ii]) return false
  block.items.splice(ii, 1)
  if (block.items.length === 0) w.blocks.splice(bi, 1)
  return true
}

export function removeBlock(w: Workout, bi: number): boolean {
  return w.blocks.splice(bi, 1).length === 1
}

/** A sensible starting target for a newly added exercise. */
export function defaultItem(ex: Exercise): BlockItem {
  return ex.tracking === 'time' ? { exerciseId: ex.id, durationSec: 30 } : { exerciseId: ex.id, repMin: 10, repMax: 12 }
}

export function addExercise(w: Workout, ex: Exercise): Block {
  const block: Block = { kind: 'main', rounds: 3, restSec: 75, items: [defaultItem(ex)] }
  // Keep finishers last.
  const firstFinisher = w.blocks.findIndex((b) => b.kind === 'finisher')
  if (firstFinisher === -1) w.blocks.push(block)
  else w.blocks.splice(firstFinisher, 0, block)
  return block
}

/** Switch an item between rep range, to-failure and timed. */
export function setTargetMode(item: BlockItem, mode: 'range' | 'failure' | 'time') {
  delete item.repMin
  delete item.repMax
  delete item.toFailure
  delete item.durationSec
  if (mode === 'range') Object.assign(item, { repMin: 10, repMax: 12 })
  else if (mode === 'failure') item.toFailure = true
  else item.durationSec = 30
}

export function targetMode(item: BlockItem): 'range' | 'failure' | 'time' {
  return item.durationSec !== undefined ? 'time' : item.toFailure ? 'failure' : 'range'
}

export function cloneWorkout(w: Workout): Workout {
  return structuredClone(toRaw(w))
}

/** Body for "Duplicate": same content, new name and key, no server fields. */
export function duplicateInput(w: Workout, existingKeys: string[]) {
  const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = cloneWorkout(w)
  let key = rest.key
  // a key is 1 to 3 characters (API): the number takes the place of the last letters
  const chars = [...rest.key]
  for (let n = 2; existingKeys.includes(key); n++) key = `${chars.slice(0, Math.max(0, 3 - String(n).length)).join('')}${n}`
  // one name for every language: the copy's
  if (rest.fr) delete rest.fr.name
  if (rest.fr && !Object.keys(rest.fr).length) delete rest.fr
  return { ...rest, key, name: t('workout.copyName', { name: workoutName(w) }) }
}

/**
 * JSON-equal check used for the unsaved-changes bar. Reads through the reactive
 * proxies (no toRaw) so a computed that calls this tracks every field.
 */
export function sameWorkout(a: Workout, b: Workout): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}
