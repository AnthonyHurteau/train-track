<script setup lang="ts">
/** Streak and month totals, then two swipe tabs: the session calendar (a month at a time) and Progress. */
import { computed, onMounted, ref } from 'vue'
import Sheet from '@/components/ui/Sheet.vue'
import { motion } from 'motion-v'
import { useRoute, useRouter } from 'vue-router'
import { CalendarDays, ChevronLeft, ChevronRight, Flame, TrendingUp } from 'lucide-vue-next'
import KeyBadge from '@/components/KeyBadge.vue'
import SessionSheet from '@/components/history/SessionSheet.vue'
import ProgressPanel from '@/components/history/ProgressPanel.vue'
import SwipeTabs from '@/components/ui/SwipeTabs.vue'
import { useTraining } from '@/stores/training'
import { useLibrary } from '@/stores/library'
import { byDay, dayKey, monthGrid, weekStreak } from '@/lib/history'
import { formatClock, summarize } from '@/lib/session'
import type { SessionLog } from '@/lib/types'
import { date as fmtDate, list, t as tr } from '@/lib/i18n' // `t` is the training store here
import UserMenu from '@/components/UserMenu.vue'
import EmptyState from '@/components/ui/EmptyState.vue'
import { loggedName } from '@/lib/workout-text'
import StartNext from '@/components/StartNext.vue'

const t = useTraining()
const lib = useLibrary()
const route = useRoute()
const router = useRouter()
type Tab = 'calendar' | 'progress'
const TABS = computed(() => [
  { value: 'calendar' as const, label: tr('history.calendar'), icon: CalendarDays },
  { value: 'progress' as const, label: tr('history.progress'), icon: TrendingUp },
])
/** In the URL, so coming back from an exercise page lands on the same tab. */
const tab = computed<Tab>({
  get: () => (route.query.tab === 'progress' ? 'progress' : 'calendar'),
  set: (v) => void router.replace({ query: { ...route.query, tab: v === 'calendar' ? undefined : v } }),
})
const error = ref('')
onMounted(() => t.loadLogs(true).catch(() => (error.value = tr('history.loadFailed'))))

const today = new Date()
const cursor = ref({ y: today.getFullYear(), m: today.getMonth() })
const dir = ref(1)
function shift(n: number) {
  dir.value = n
  const d = new Date(cursor.value.y, cursor.value.m + n, 1)
  cursor.value = { y: d.getFullYear(), m: d.getMonth() }
}
const isCurrentMonth = computed(() => cursor.value.y === today.getFullYear() && cursor.value.m === today.getMonth())
const monthLabel = computed(() => fmtDate(new Date(cursor.value.y, cursor.value.m, 1), { month: 'long', year: 'numeric' }))
const monthName = computed(() => fmtDate(new Date(cursor.value.y, cursor.value.m, 1), { month: 'long' }))
const weeks = computed(() => monthGrid(cursor.value.y, cursor.value.m))
const days = computed(() => byDay(t.logs))
const todayKey = dayKey(Date.now() / 1000)
/** Monday first, narrow (2024-01-01 was a Monday). */
const weekdays = computed(() => Array.from({ length: 7 }, (_, i) => fmtDate(new Date(2024, 0, 1 + i), { weekday: 'narrow' })))

const inMonth = computed(() =>
  t.logs.filter((l) => {
    const d = new Date(l.startedAt * 1000)
    return d.getFullYear() === cursor.value.y && d.getMonth() === cursor.value.m
  }),
)
/** No session ever: the calendar fades behind a word on what goes there. */
/** A workout to start (or resume) from the empty states. */
const canStart = computed(() => !!(t.active && t.workout) || !!lib.nextWorkout)
const none = computed(() => t.logsLoaded && !t.logs.length && !error.value)
const streak = computed(() => weekStreak(t.logs))
const monthMinutes = computed(() => Math.round(inMonth.value.reduce((s, l) => s + (l.endedAt - l.startedAt), 0) / 60))
const open = ref<SessionLog | null>(null)
const keyOf = (d: Date) => dayKey(d.getTime() / 1000)
/** A day with several sessions: a short list to pick one from (one session opens straight away). */
const dayPick = ref<{ date: Date; logs: SessionLog[] } | null>(null)
/** Its own flag: the list stays as it was while the sheet slides out. */
const pickOpen = ref(false)
function openDay(d: Date) {
  const logs = days.value.get(keyOf(d)) ?? []
  if (logs.length > 1) {
    dayPick.value = { date: d, logs: [...logs].sort((a, b) => a.startedAt - b.startedAt) }
    pickOpen.value = true
  }
  else if (logs[0]) open.value = logs[0]
}
function pick(l: SessionLog) {
  pickOpen.value = false
  open.value = l
}
/** Last month is reachable; there's nothing after this one (kept focusable at the end: see `Switch`). */
function nextMonth() {
  if (!isCurrentMonth.value) shift(1)
}
</script>

<template>
  <main class="mx-auto max-w-lg px-5 pt-6 pb-32">
    <header class="flex items-center justify-between">
      <h1 class="font-display text-3xl font-bold">{{ tr('history') }}</h1>
      <UserMenu />
    </header>

    <div class="mt-5 grid grid-cols-3 gap-3">
      <div class="rounded-2xl bg-bg-elev p-3 ring-1 ring-border">
        <p class="flex items-center gap-1 font-display text-2xl font-bold"><Flame class="size-5 text-accent-ink" />{{ streak }}</p>
        <p class="text-xs text-fg-muted">{{ tr('history.streak', { n: streak }) }}</p>
      </div>
      <div class="rounded-2xl bg-bg-elev p-3 ring-1 ring-border">
        <p class="tabular font-display text-2xl font-bold">{{ inMonth.length }}</p>
        <p class="text-xs text-fg-muted">{{ tr('history.inMonth', { n: inMonth.length }) }}</p>
      </div>
      <div class="rounded-2xl bg-bg-elev p-3 ring-1 ring-border">
        <p class="tabular font-display text-2xl font-bold">{{ monthMinutes }}</p>
        <p class="text-xs text-fg-muted">{{ tr('history.minutes', { n: monthMinutes }) }}</p>
      </div>
    </div>

    <SwipeTabs v-model="tab" :tabs="TABS" :label="tr('history.tabs')" class="mt-4">
      <template #calendar>
        <section class="relative overflow-hidden rounded-[28px] bg-bg-elev ring-1 ring-border">
          <div class="p-4 transition duration-500" :class="none && 'opacity-25 blur-[1.5px]'" :inert="none || undefined" :aria-hidden="none || undefined">
          <header class="mb-3 flex items-center justify-between">
            <button class="grid size-10 place-items-center rounded-xl text-fg-muted transition hover:bg-surface hover:text-fg" :aria-label="tr('history.prevMonth')" @click="shift(-1)">
              <ChevronLeft class="size-5" />
            </button>
            <h2 class="font-display font-semibold">{{ monthLabel }}</h2>
            <button
              class="grid size-10 place-items-center rounded-xl text-fg-muted transition hover:bg-surface hover:text-fg aria-disabled:cursor-default aria-disabled:opacity-30 aria-disabled:hover:bg-transparent aria-disabled:hover:text-fg-muted"
              :aria-disabled="isCurrentMonth || undefined"
              :aria-label="tr('history.nextMonth')"
              @click="nextMonth"
            >
              <ChevronRight class="size-5" />
            </button>
          </header>
          <div class="grid grid-cols-7 gap-1 text-center text-[11px] text-fg-muted">
            <span v-for="(w, i) in weekdays" :key="i">{{ w }}</span>
          </div>
          <motion.div
            :key="`${cursor.y}-${cursor.m}`"
            class="mt-1 grid grid-cols-7 gap-1"
            :initial="{ opacity: 0, x: 24 * dir }"
            :animate="{ opacity: 1, x: 0 }"
            :transition="{ type: 'spring', stiffness: 320, damping: 30 }"
          >
            <template v-for="(week, wi) in weeks" :key="wi">
              <template v-for="(d, di) in week" :key="`${wi}-${di}`">
                <span v-if="!d" />
                <button
                  v-else-if="days.get(keyOf(d))"
                  class="relative grid aspect-square place-items-center rounded-xl bg-gradient-accent font-display text-sm font-bold text-white shadow-glow transition active:scale-95"
                  @click="openDay(d)"
                >
                  <span aria-hidden="true">{{ days.get(keyOf(d))!.map((l) => l.workoutKey).join('') }}</span>
                  <span class="absolute top-1 left-1.5 text-[9px] font-medium opacity-75" aria-hidden="true">{{ d.getDate() }}</span>
                  <span class="sr-only">{{ tr('history.dayLabel', { date: fmtDate(d, { weekday: 'long', day: 'numeric', month: 'long' }), names: list(days.get(keyOf(d))!.map((l) => loggedName(l, lib.workoutById))) }) }}</span>
                </button>
                <span
                  v-else
                  class="tabular grid aspect-square place-items-center rounded-xl text-sm"
                  :class="keyOf(d) === todayKey ? 'font-semibold text-accent-ink ring-1 ring-accent/60' : 'text-fg-muted'"
                >
                  {{ d.getDate() }}
                </span>
              </template>
            </template>
          </motion.div>
          </div>
          <div v-if="none" class="absolute inset-0 grid place-items-center">
            <EmptyState compact :icon="CalendarDays" :title="tr('history.emptyTitle')" :body="tr('history.emptyBody')">
              <template v-if="canStart" #default><StartNext /></template>
            </EmptyState>
          </div>
        </section>

        <p v-if="error" class="mt-6 text-center text-fg-muted">{{ error }}</p>
        <section v-else class="mt-6 space-y-2">
          <p v-if="t.logsLoaded && t.logs.length && !inMonth.length" class="py-8 text-center text-sm text-fg-muted">{{ tr('history.noneIn', { month: monthName }) }}</p>
          <motion.button
            v-for="(l, i) in inMonth"
            :key="l.id"
            class="flex w-full items-center gap-3 rounded-2xl bg-bg-elev p-3 text-left ring-1 ring-border transition hover:ring-accent/50"
            :initial="{ opacity: 0, y: 10 }"
            :animate="{ opacity: 1, y: 0 }"
            :transition="{ delay: Math.min(i, 8) * 0.04 }"
            @click="open = l"
          >
            <KeyBadge :letter="l.workoutKey || '?'" size="sm" />
            <span class="min-w-0 flex-1">
              <span class="block truncate font-semibold">{{ loggedName(l, lib.workoutById) }}</span>
              <span class="block text-xs text-fg-muted">
                {{ fmtDate(l.startedAt * 1000, { weekday: 'short', day: 'numeric', month: 'short' }) }}
                · {{ formatClock(l.endedAt - l.startedAt) }} · {{ tr('history.sets', { n: summarize(l.entries).sets }) }}
              </span>
            </span>
            <ChevronRight class="size-4 text-fg-muted" />
          </motion.button>
        </section>
      </template>
      <template #progress>
        <p v-if="error" class="mt-6 text-center text-fg-muted">{{ error }}</p>
        <ProgressPanel v-else :logs="t.logs" :loaded="t.logsLoaded">
          <template v-if="canStart" #empty-action><StartNext /></template>
        </ProgressPanel>
      </template>
    </SwipeTabs>
    <Sheet v-model:open="pickOpen" :title="dayPick ? fmtDate(dayPick.date, { weekday: 'long', day: 'numeric', month: 'long' }) : ''" :description="tr('history.pickSession')">
      <ul v-if="dayPick" class="space-y-2 pb-4">
        <li v-for="l in dayPick.logs" :key="l.id">
          <button class="flex w-full items-center gap-3 rounded-2xl bg-surface p-3 text-left ring-1 ring-border transition hover:ring-accent/50 active:scale-[0.99]" @click="pick(l)">
            <KeyBadge :letter="l.workoutKey || '?'" size="sm" />
            <span class="min-w-0 flex-1">
              <span class="block truncate font-semibold">{{ loggedName(l, lib.workoutById) }}</span>
              <span class="block text-xs text-fg-muted">
                {{ fmtDate(l.startedAt * 1000, { hour: '2-digit', minute: '2-digit' }) }}
                · {{ formatClock(l.endedAt - l.startedAt) }} · {{ tr('history.sets', { n: summarize(l.entries).sets }) }}
              </span>
            </span>
            <ChevronRight class="size-4 text-fg-muted" aria-hidden="true" />
          </button>
        </li>
      </ul>
    </Sheet>
    <SessionSheet :log="open" @close="open = null" />
  </main>
</template>
