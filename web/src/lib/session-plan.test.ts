import { describe, expect, it } from 'vitest'
import { MAX_LOG_ENTRIES, MAX_LOG_SETS, PlanEditor, planOf, stepsOf, type Live } from './session-plan'
import { block, exercise } from '@/__tests__/fixtures'
import type { Block, LoggedSet } from './types'

const BLOCKS: Block[] = [
  block(['bike'], { kind: 'warmup', rounds: 1, restSec: 0 }),
  block(['a', 'b'], { rounds: 3, restSec: 75 }),
  block(['p'], { rounds: 2, restSec: 60 }),
  block(['f'], { kind: 'finisher', rounds: 1, restSec: 0 }),
]

/** A session with its first `n` steps logged. */
function live(n: number, blocks = BLOCKS): Live {
  const plan = planOf(blocks)
  const done: Record<number, LoggedSet> = {}
  stepsOf(plan).slice(0, n).forEach((s, i) => (done[i] = { round: s.round, reps: 10 + i }))
  return { plan, done, index: n }
}
const editor = (l: Live) => new PlanEditor(l, stepsOf(l.plan).map((s) => s.key))
/** Steps as "exercise+round", logged ones marked with ✓, the current one with ▶. */
function view(l: Live | null) {
  if (!l) return null
  return stepsOf(l.plan).map((s, i) => `${i === l.index ? '▶' : ''}${s.exerciseId}${s.round}${l.done[i] ? '✓' : ''}`).join(' ')
}
const uid = (l: Live, bi: number, ex: string) => l.plan[bi]!.items.find((it) => it.exerciseId === ex)!.uid

describe('session plan', () => {
  it('starts as the saved workout', () => {
    expect(view(live(3))).toBe('bike1✓ a1✓ b1✓ ▶a2 b2 a3 b3 p1 p2 f1')
    expect(stepsOf(live(0).plan).map((s) => s.restAfter)).toEqual([30, 0, 75, 0, 75, 0, 90, 60, 90, 0])
  })

  it('removing an exercise ends it after its last logged round; logged sets stay', () => {
    const l = live(3)
    const e = editor(l)
    const out = e.remove(1, uid(l, 1, 'b'))!
    expect(view(out)).toBe('bike1✓ a1✓ b1✓ ▶a2 a3 p1 p2 f1')
    expect(out.done[2]).toEqual(l.done[2])
    // a2 is now the last of its round: it rests the block's rest
    expect(stepsOf(out.plan)[3]!.restAfter).toBe(75)
  })

  it('one never logged goes altogether, and an emptied block with it', () => {
    const l = live(1)
    const out = editor(l).remove(2, uid(l, 2, 'p'))!
    expect(view(out)).toBe('bike1✓ ▶a1 b1 a2 b2 a3 b3 f1')
    expect(out.plan).toHaveLength(3)
  })

  it('removing the current exercise goes on with the next step', () => {
    const l = live(3) // at a2
    expect(view(editor(l).remove(1, uid(l, 1, 'a')))).toBe('bike1✓ a1✓ b1✓ ▶b2 b3 p1 p2 f1')
  })

  it("swapping does the new exercise from now on, keeping the old one's reps", () => {
    const l = live(3)
    const out = editor(l).swap(1, uid(l, 1, 'a'), exercise('c'))!
    expect(view(out)).toBe('bike1✓ a1✓ b1✓ ▶c2 b2 c3 b3 p1 p2 f1')
    expect(stepsOf(out.plan)[3]!.target).toMatchObject({ exerciseId: 'c', repMin: 10, repMax: 12, from: 2 })
    // not logged yet: replaced in place
    const fresh = live(1)
    expect(view(editor(fresh).swap(1, uid(fresh, 1, 'b'), exercise('c')))).toBe('bike1✓ ▶a1 c1 a2 c2 a3 c3 p1 p2 f1')
    // the same exercise: nothing to do
    expect(editor(l).swap(1, uid(l, 1, 'a'), exercise('a'))).toBeNull()
  })

  it('a timed exercise swapped in gets a duration', () => {
    const l = live(1)
    const out = editor(l).swap(1, uid(l, 1, 'a'), exercise('plank', { tracking: 'time' }))!
    expect(stepsOf(out.plan)[1]!.target).toMatchObject({ exerciseId: 'plank', durationSec: 30 })
    expect(stepsOf(out.plan)[1]!.target.repMin).toBeUndefined()
  })

  it('adding to a superset joins from its current round', () => {
    expect(view(editor(live(3)).add(1, exercise('c')))).toBe('bike1✓ a1✓ b1✓ ▶a2 b2 c2 a3 b3 c3 p1 p2 f1')
    // mid-round: still this round, after what's left of it
    expect(view(editor(live(4)).add(1, exercise('c')))).toBe('bike1✓ a1✓ b1✓ a2✓ ▶b2 c2 a3 b3 c3 p1 p2 f1')
    // a finished block takes no more
    expect(editor(live(7)).add(1, exercise('c'))).toBeNull()
  })

  it('a new block goes after what has started and before the finisher', () => {
    expect(view(editor(live(3)).addBlock(exercise('c')))).toBe('bike1✓ a1✓ b1✓ ▶a2 b2 a3 b3 p1 p2 c1 c2 c3 f1')
    // everything before the finisher done: still before it
    expect(view(editor(live(9)).addBlock(exercise('c')))).toMatch(/p2✓ ▶c1 c2 c3 f1$/)
    // the finisher done too: after it
    expect(view(editor(live(10)).addBlock(exercise('c')))).toMatch(/f1✓ ▶c1 c2 c3$/)
  })

  it('rounds go up to 20 and down to the last logged one', () => {
    const l = live(4) // a2 logged
    const e = editor(l)
    expect(e.minRounds(1)).toBe(2)
    expect(view(e.setRounds(1, 2))).toBe('bike1✓ a1✓ b1✓ a2✓ ▶b2 p1 p2 f1')
    expect(view(e.setRounds(1, 4))).toBe('bike1✓ a1✓ b1✓ a2✓ ▶b2 a3 b3 a4 b4 p1 p2 f1')
    expect(e.setRounds(1, 1)).toBeNull()
    expect(e.setRounds(1, 21)).toBeNull()
    expect(e.setRounds(1, 3)).toBeNull() // no change
  })

  it('reordering a superset changes the rounds still to do; logged sets stay put', () => {
    const l = live(3)
    const out = editor(l).move(1, uid(l, 1, 'b'), -1)!
    expect(view(out)).toBe('bike1✓ b1✓ a1✓ ▶b2 a2 b3 a3 p1 p2 f1')
    expect(Object.values(out.done).map((s) => s.reps)).toEqual([10, 12, 11]) // b1 then a1, each with its own set
    expect(editor(l).move(1, uid(l, 1, 'a'), -1)).toBeNull() // already first
  })

  it('moves only blocks not started, past others not started', () => {
    const l = live(3)
    const e = editor(l)
    expect(view(e.moveBlock(2, 1))).toBe('bike1✓ a1✓ b1✓ ▶a2 b2 a3 b3 f1 p1 p2')
    expect(e.moveBlock(2, -1)).toBeNull() // block 1 has started
    expect(e.moveBlock(1, 1)).toBeNull() // block 1 has started
    expect(e.moveBlock(3, 1)).toBeNull() // nothing after it
  })

  it('removing a block drops what is left of it', () => {
    const l = live(4)
    expect(view(editor(l).removeBlock(1))).toBe('bike1✓ a1✓ b1✓ a2✓ ▶p1 p2 f1')
    expect(view(editor(l).removeBlock(2))).toBe('bike1✓ a1✓ b1✓ a2✓ ▶b2 a3 b3 f1')
    expect(editor(l).removeBlock(0)).toBeNull() // finished
  })

  it('never leaves nothing to do (that is "finish and save")', () => {
    const l = live(9) // only f1 left
    expect(editor(l).removeBlock(3)).toBeNull()
    expect(editor(l).remove(3, uid(l, 3, 'f'))).toBeNull()
  })

  it('goes on at the first step not done, even from a step gone back to', () => {
    const l = { ...live(3), index: 1 } // went back to a1
    expect(view(editor(l).add(1, exercise('c')))).toBe('bike1✓ a1✓ b1✓ ▶a2 b2 c2 a3 b3 c3 p1 p2 f1')
  })

  it('edits stack: each works from the plan the last one made', () => {
    let l = live(3)
    l = editor(l).swap(1, uid(l, 1, 'a'), exercise('c'))!
    l = editor(l).remove(1, uid(l, 1, 'b'))!
    l = editor(l).setRounds(1, 4)!
    expect(view(l)).toBe('bike1✓ a1✓ b1✓ ▶c2 c3 c4 p1 p2 f1')
    // the plan survives a JSON round trip (it lives in localStorage)
    expect(view(JSON.parse(JSON.stringify(l)))).toBe(view(l))
  })

  it('what the editor shows: open items, current round, finished blocks', () => {
    const l = live(4)
    const e = editor(l)
    expect([e.current(0), e.current(1), e.current(2)]).toEqual([2, 2, 1])
    expect([e.finished(0), e.finished(1), e.started(1), e.started(2)]).toEqual([true, false, true, false])
    expect(e.open(1).map((o) => o.item.exerciseId)).toEqual(['a', 'b'])
    expect(e.open(0)).toEqual([])
    const ended = editor(e.remove(1, uid(l, 1, 'b'))!)
    expect(ended.open(1).map((o) => o.item.exerciseId)).toEqual(['a'])
  })

  it("an exercise done for good can't be swapped or removed, and isn't listed", () => {
    const l = live(6) // a3 logged, at b3: the last round
    const e = editor(l)
    expect(e.open(1).map((o) => o.item.exerciseId)).toEqual(['b'])
    expect(e.swap(1, uid(l, 1, 'a'), exercise('c'))).toBeNull()
    expect(e.remove(1, uid(l, 1, 'a'))).toBeNull()
  })

  it('mid-round: a swapped exercise done this round lists only its replacement', () => {
    const l = live(4) // a2 logged, at b2
    const out = editor(l).swap(1, uid(l, 1, 'a'), exercise('c'))!
    expect(view(out)).toBe('bike1✓ a1✓ b1✓ a2✓ ▶b2 c3 b3 p1 p2 f1')
    const e = editor(out)
    expect(e.open(1).map((o) => o.item.exerciseId)).toEqual(['c', 'b'])
    // fewer rounds: c never runs, so it isn't listed
    const shorter = e.setRounds(1, 2)!
    expect(view(shorter)).toBe('bike1✓ a1✓ b1✓ a2✓ ▶b2 p1 p2 f1')
    expect(editor(shorter).open(1).map((o) => o.item.exerciseId)).toEqual(['b'])
  })

  it('one exercise once per round of a block (a log has one entry per exercise and block)', () => {
    const l = live(3)
    const e = editor(l)
    expect(e.add(1, exercise('a'))).toBeNull()
    expect(e.swap(1, uid(l, 1, 'b'), exercise('a'))).toBeNull()
    // in rounds that don't overlap it's fine: a is back after it was swapped out
    const swapped = editor(l).swap(1, uid(l, 1, 'a'), exercise('c'))!
    const back = editor(swapped).swap(1, swapped.plan[1]!.items.find((i) => i.exerciseId === 'c')!.uid, exercise('a'))!
    expect(view(back)).toBe('bike1✓ a1✓ b1✓ ▶a2 b2 a3 b3 p1 p2 f1')
  })
})

describe('a session the API can still save', () => {
  const ids = (p: string, n: number) => Array.from({ length: n }, (_, i) => `${p}${i}`)

  it(`refuses an edit past ${MAX_LOG_SETS} sets`, () => {
    const full = (k: number) => Array.from({ length: k }, (_, b) => block(ids(`x${b}-`, 8), { rounds: 20 }))
    let l = live(1, full(3)) // 480 sets
    l = editor(l).addBlock(exercise('c'))!
    l = editor(l).setRounds(3, 20)!
    for (const id of ['d', 'e', 'f', 'g', 'h']) l = editor(l).add(3, exercise(id))!
    expect(stepsOf(l.plan)).toHaveLength(MAX_LOG_SETS)
    const e = editor(l)
    expect([e.tooBig, e.add(3, exercise('i')), e.tooBig]).toEqual([false, null, true])
    const e2 = editor(editor(l).setRounds(3, 19)!)
    expect(e2.setRounds(0, 20)).toBeNull() // already 20: nothing to change, not too big
    expect(e2.tooBig).toBe(false)

    // a workout already past it: what makes it smaller still goes, nothing makes it bigger
    const over = live(1, full(4))
    expect(editor(over).addBlock(exercise('c'))).toBeNull()
    expect(editor(over).removeBlock(3)).not.toBeNull()
  })

  it(`refuses an edit past ${MAX_LOG_ENTRIES} exercises (one per block)`, () => {
    const l = live(1, ids('x', MAX_LOG_ENTRIES).map((id) => block([id], { rounds: 2 })))
    const e = editor(l)
    expect(e.addBlock(exercise('c'))).toBeNull()
    expect(e.tooBig).toBe(true)
    // a swap after a logged round is one more entry too
    expect(editor(l).swap(0, uid(l, 0, 'x0'), exercise('c'))).toBeNull()
    expect(editor(l).swap(1, uid(l, 1, 'x1'), exercise('c'))).not.toBeNull() // nothing logged: replaced
  })
})
