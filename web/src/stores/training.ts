/** Logs, the plate inventory, and the session in progress (kept in localStorage so a reload resumes it). */
import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import { api, ApiError, isStale } from '@/lib/api'
import { ACTIVE_KEY, buildEntries } from '@/lib/session'
import { PlanEditor, planOf, stepsOf, type Live, type PlanBlock } from '@/lib/session-plan'
import type { LoggedSet, PlateInventory, Rotations, SessionLog, Workout } from '@/lib/types'
import { useAuth } from './auth'
import { useLibrary } from './library'
import { clearAlarm } from '@/lib/rest-alerts'
import { isDemo, sessionStore } from '@/lib/demo'

interface ActiveSession {
  workoutId: string
  /** Epoch seconds. */
  startedAt: number
  index: number
  done: Record<number, LoggedSet>
  /** Epoch ms when the current rest ends, or null. */
  restUntil: number | null
  restTotal: number
  /** Who started it (absent on sessions saved before this was added). */
  user?: string
  /**
   * This session's plan: the saved workout's, frozen at the start (logged sets are by step index: a workout
   * edited meanwhile mustn't move them), then changed on the go. Absent on sessions saved before it was frozen.
   */
  plan?: PlanBlock[]
  /** Changed on the go. Absent on older sessions: then a plan means it was edited. */
  edited?: boolean
  /** The workout's letter and name at the start: the session goes on (and is saved under them) if it is deleted meanwhile. */
  workoutKey?: string
  workoutName?: string
  /** Epoch seconds of the last set logged (not skipped): where a session left open too long ends. */
  lastSetAt?: number
}

export { ACTIVE_KEY }

/** The API's longest session (`SessionLog::validate`). */
export const MAX_SESSION_SEC = 6 * 3600

/**
 * When a session ends: now, unless that's past the longest the API takes (left open overnight, say): then
 * at its last logged set, within that length (a session from before `lastSetAt` existed: at the longest).
 */
export function sessionEnd(a: Pick<ActiveSession, 'startedAt' | 'lastSetAt'>, now = Math.floor(Date.now() / 1000)): number {
  const latest = a.startedAt + MAX_SESSION_SEC
  const end = now <= latest ? now : Math.min(a.lastSetAt ?? latest, latest)
  return Math.max(a.startedAt, end)
}

const isRecord = (v: unknown) => !!v && typeof v === 'object' && !Array.isArray(v)

/**
 * The saved session in progress, unless another account started it (a shared device, no sign-out). One that
 * isn't a session (an older or damaged one: what it has done not a record, its plan not a list) is dropped.
 */
function readActive(user: string | undefined): ActiveSession | null {
  try {
    const v = JSON.parse(sessionStore().getItem(ACTIVE_KEY) ?? 'null')
    if (!(v && typeof v.workoutId === 'string' && typeof v.index === 'number' && isRecord(v.done))) return null
    if (v.plan !== undefined && !Array.isArray(v.plan)) return null
    return v.user && user && v.user !== user ? null : v
  } catch {
    return null
  }
}

/** The newest logs, shown at once; then the rest by pages of `PAGE` (the API's most). */
const FIRST_PAGE = 200
const PAGE = 500

export const useTraining = defineStore('training', () => {
  const lib = useLibrary()
  const auth = useAuth()
  const logs = ref<SessionLog[]>([])
  const logsLoaded = ref(false)
  /** Every log is in (the older pages too): records are over the whole history only then. */
  const logsAll = ref(false)
  const inventory = ref<PlateInventory | null>(null)
  const active = ref<ActiveSession | null>(readActive(auth.me?.username))

  watch(
    active,
    (v) => (v ? sessionStore().setItem(ACTIVE_KEY, JSON.stringify(v)) : sessionStore().removeItem(ACTIVE_KEY)),
    { deep: true },
  )
  // Another tab (the installed app and the browser, say) moved the session on, or ended it: followed here, so
  // neither writes over the other's progress. (The demo keeps its session in this tab's sessionStorage.)
  if (typeof window !== 'undefined')
    window.addEventListener('storage', (e) => {
      if ((e.key !== ACTIVE_KEY && e.key !== null) || isDemo()) return
      // ended there, else its session; one this tab can't take (another account's, damaged) is left alone
      const ended = sessionStore().getItem(ACTIVE_KEY) === null
      const there = ended ? null : readActive(auth.me?.username)
      if (ended || there) active.value = there
    })

  const saved = computed(() => (active.value ? lib.workoutById.get(active.value.workoutId) : undefined))
  /**
   * The session's workout: the saved one, else (deleted meanwhile, on another device) the letter and name it
   * started under, with its own plan. Undefined for an older session whose workout is gone: it can't go on.
   */
  const workout = computed<Pick<Workout, 'id' | 'key' | 'name' | 'fr'> | undefined>(() => {
    const a = active.value
    if (!a) return undefined
    if (saved.value) return saved.value
    return a.plan?.length && a.workoutKey && a.workoutName ? { id: a.workoutId, key: a.workoutKey, name: a.workoutName } : undefined
  })
  /** What this session does: its own (frozen) plan, else (an older session) the saved workout's. */
  const plan = computed<PlanBlock[]>(() => active.value?.plan ?? (saved.value ? planOf(saved.value.blocks) : []))
  const steps = computed(() => stepsOf(plan.value))
  const edited = computed(() => active.value?.edited ?? !!active.value?.plan)
  /** Edits for the session in progress (null without one). */
  const editor = computed(() => (active.value ? new PlanEditor({ plan: plan.value, done: active.value.done, index: active.value.index }, steps.value.map((s) => s.key)) : null))
  /** Applies an edit made with `editor`; false if it didn't apply. A rest under way keeps going. */
  function applyEdit(next: Live | null): boolean {
    const a = active.value
    if (!a || !next) return false
    Object.assign(a, { plan: next.plan, done: next.done, index: next.index, edited: true })
    return true
  }
  const step = computed(() => (active.value ? steps.value[active.value.index] : undefined))
  const finished = computed(() => !!active.value && active.value.index >= steps.value.length)

  /** Counts changes made here to the logs: a load that started before one would undo it. */
  let logEdits = 0
  /** Logs deleted here: an older page asked for before the delete mustn't bring one back. */
  const deleted = new Set<string>()
  /** Bumped by each load: older pages of a load replaced since are dropped. */
  let loads = 0
  async function loadLogs(force = false) {
    if (logsLoaded.value && !force) {
      // an older page failed (offline, throttled): asked for again by the next screen that wants the history
      if (!logsAll.value && !paging && logs.value.length) void loadOlder(logs.value.at(-1)!.id, loads)
      return
    }
    const before = logEdits
    let more = false // a page cut short by size (`x-more`): not the end
    const got = await api.get<SessionLog[]>(`/logs?limit=${FIRST_PAGE}`, { more: (m) => (more = m) })
    // a save or delete made here meanwhile: this answer predates it, so ask again (the server has it now)
    if (logEdits !== before) return loadLogs(true)
    logs.value = got
    logsLoaded.value = true
    logsAll.value = !got.length || (got.length < FIRST_PAGE && !more)
    const load = ++loads // the older pages of an earlier load stop here
    if (!logsAll.value) void loadOlder(got.at(-1)!.id, load)
  }
  /** The rest of the history, page by page, oldest last (a failure leaves it partial: `logsAll` stays false). */
  let paging = false
  async function loadOlder(after: string, load: number) {
    paging = true
    try {
      for (;;) {
        let more = false
        const page = await api.get<SessionLog[]>(`/logs?limit=${PAGE}&before=${encodeURIComponent(after)}`, { more: (m) => (more = m) }).catch(() => null)
        if (load !== loads || !page) return
        const known = new Set(logs.value.map((l) => l.id))
        logs.value = [...logs.value, ...page.filter((l) => !deleted.has(l.id) && !known.has(l.id))]
        if (!page.length || (page.length < PAGE && !more)) return void (logsAll.value = true)
        after = page.at(-1)!.id
      }
    } finally {
      if (load === loads) paging = false
    }
  }
  async function loadInventory() {
    inventory.value ??= await api.get<PlateInventory>('/equipment')
  }
  /** `inv.updatedAt`: the version it was made from. Another device saved since: refused, and reloaded. */
  async function saveInventory(inv: PlateInventory) {
    try {
      inventory.value = await api.put<PlateInventory>('/equipment', inv)
    } catch (e) {
      if (isStale(e)) inventory.value = await api.get<PlateInventory>('/equipment').catch(() => inventory.value)
      throw e
    }
  }

  function start(workoutId: string) {
    // a rest left pending in an earlier session (left with "keep it for later") won't end here: no alert
    if (active.value?.restUntil) void clearAlarm()
    const w = lib.workoutById.get(workoutId)
    active.value = {
      workoutId, startedAt: Math.floor(Date.now() / 1000), index: 0, done: {}, restUntil: null, restTotal: 0, user: auth.me?.username,
      ...(w ? { plan: planOf(w.blocks), edited: false, workoutKey: w.key, workoutName: w.name } : {}),
    }
  }

  function advance(rest: number) {
    const a = active.value!
    a.index++
    a.restTotal = rest
    a.restUntil = rest > 0 && a.index < steps.value.length ? Date.now() + rest * 1000 : null
  }

  function logSet(set: LoggedSet) {
    const a = active.value
    if (!a || !step.value) return
    a.done[a.index] = { ...set, round: step.value.round }
    a.lastSetAt = Math.floor(Date.now() / 1000)
    advance(step.value.restAfter)
  }

  function skip() {
    const a = active.value
    if (!a || !step.value) return
    a.done[a.index] = { round: step.value.round, skipped: true }
    advance(0)
  }

  function back() {
    const a = active.value
    if (!a || a.index === 0) return
    a.index--
    a.restUntil = null
  }

  function endRest() {
    if (active.value) active.value.restUntil = null
  }
  function addRest(sec: number) {
    const a = active.value
    if (!a?.restUntil) return
    a.restUntil = Math.max(Date.now(), a.restUntil + sec * 1000)
    a.restTotal = Math.max(1, a.restTotal + sec)
  }

  function discard() {
    if (active.value?.restUntil) void clearAlarm()
    active.value = null
  }

  /** Saves the session (advancing the active rotation if it was due) and clears it. Null if nothing was logged. */
  async function finish(): Promise<SessionLog | null> {
    const a = active.value
    if (!a || !workout.value) return null
    const entries = buildEntries(steps.value, a.done)
    if (!entries.some((e) => e.sets.some((s) => !s.skipped))) {
      active.value = null
      return null
    }
    const { key: workoutKey, name: workoutName } = workout.value
    let saved: SessionLog
    for (let tries = 1; ; tries++) {
      const body = {
        workoutId: a.workoutId,
        // used by the server only if the workout is gone
        workoutKey,
        workoutName,
        startedAt: a.startedAt,
        endedAt: sessionEnd(a),
        entries,
      }
      try {
        const res = await api.post<{ log: SessionLog; rotations: Rotations }>('/logs?advance=true', body)
        saved = res.log
        lib.setRotations(res.rotations)
        break
      } catch (e) {
        // Another session (another device) was saved with this start: logs are keyed by it, so this one
        // starts a second later (kept, so a retry of that save is known for what it is).
        if (e instanceof ApiError && e.code === 'log_exists' && tries < 5) {
          a.startedAt++
          continue
        }
        // Already saved by an earlier attempt whose response was lost.
        if (!(e instanceof ApiError && e.status === 409 && e.code === 'conflict')) throw e
        await Promise.all([loadLogs(true), lib.load(true)])
        active.value = null
        return logs.value.find((l) => l.startedAt === a.startedAt) ?? null
      }
    }
    logEdits++
    logs.value = [saved, ...logs.value.filter((l) => l.id !== saved.id)]
    active.value = null
    return saved
  }

  async function deleteLog(id: string) {
    await api.del(`/logs/${id}`)
    logEdits++
    deleted.add(id)
    logs.value = logs.value.filter((l) => l.id !== id)
  }

  return {
    deleteLog, logs, logsLoaded, logsAll, inventory, active, workout, plan, steps, step, finished, edited, editor, applyEdit,
    loadLogs, loadInventory, saveInventory, start, logSet, skip, back, endRest, addRest, discard, finish,
  }
})
