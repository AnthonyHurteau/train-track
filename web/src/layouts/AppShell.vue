<script setup lang="ts">
/** Signed-in layout: page content + floating glass tab bar. Loads the library once. */
import { computed, onMounted, ref } from 'vue'
import { RouterView, useRoute } from 'vue-router'
import { motion } from 'motion-v'
import { CalendarDays, Dumbbell, House, ListChecks } from 'lucide-vue-next'
import { useLibrary } from '@/stores/library'
import { pageLeft } from '@/lib/pageLeave'
import { isDemo } from '@/lib/demo'
import { feel } from '@/lib/haptics'
import { t as tr } from '@/lib/i18n' // `t` is a tab in the template

const lib = useLibrary()
const route = useRoute()
const error = ref('')
const demo = isDemo()

const tabs = [
  { to: '/', key: 'nav.today' as const, icon: House, match: (p: string) => p === '/' },
  { to: '/workouts', key: 'nav.workouts' as const, icon: ListChecks, match: (p: string) => p.startsWith('/workouts') },
  { to: '/exercises', key: 'nav.exercises' as const, icon: Dumbbell, match: (p: string) => p.startsWith('/exercises') },
  { to: '/history', key: 'history' as const, icon: CalendarDays, match: (p: string) => p.startsWith('/history') },
]
const active = computed(() => tabs.findIndex((t) => t.match(route.path)))

async function load() {
  error.value = ''
  try {
    await lib.load()
  } catch {
    error.value = tr('shell.loadFailed')
  }
}
onMounted(load)
</script>

<template>
  <div class="ambient min-h-dvh">
    <!-- the demo: always in view, never in the way (Settings → Leave demo) -->
    <aside
      v-if="demo"
      :aria-label="tr('shell.demo')"
      class="pointer-events-none fixed inset-x-0 z-40 flex justify-center"
      style="top: max(0.375rem, env(safe-area-inset-top))"
    >
      <span class="glass rounded-full px-2.5 py-0.5 text-[11px] font-semibold tracking-wide text-accent-ink uppercase ring-1 ring-border" data-testid="demo-badge">{{ tr('shell.demoBadge') }}</span>
    </aside>
    <div v-if="error" class="grid min-h-dvh place-items-center px-6 text-center">
      <div>
        <p class="text-fg-muted">{{ error }}</p>
        <button class="mt-4 font-semibold text-accent-ink" @click="load">{{ tr('action.tryAgain') }}</button>
      </div>
    </div>
    <div v-else-if="!lib.loaded" class="mx-auto max-w-lg space-y-4 px-5 pt-20" aria-busy="true" :aria-label="tr('shell.loading')">
      <div v-for="i in 3" :key="i" class="h-28 animate-pulse rounded-[28px] bg-surface" :style="{ animationDelay: `${i * 120}ms` }" />
    </div>
    <RouterView v-else v-slot="{ Component, route: r }">
      <Transition
        mode="out-in"
        enter-active-class="motion-fade transition duration-300 ease-out"
        enter-from-class="opacity-0 motion-safe:translate-y-2"
        leave-active-class="motion-fade transition duration-150 ease-in"
        leave-to-class="opacity-0"
        @after-leave="pageLeft"
      >
        <component :is="Component" :key="r.path" />
      </Transition>
    </RouterView>

    <nav
      v-if="!route.meta.hideTabs"
      class="glass fixed inset-x-0 bottom-4 z-30 mx-auto flex w-[min(26rem,calc(100%-2rem))] rounded-[26px] p-1.5 shadow-xl ring-1 ring-border"
      style="bottom: max(1rem, env(safe-area-inset-bottom))"
      :aria-label="tr('shell.nav')"
    >
      <RouterLink
        v-for="(t, i) in tabs"
        :key="t.to"
        :to="t.to"
        class="relative flex flex-1 flex-col items-center gap-0.5 rounded-[20px] py-2 text-[11px] font-medium transition-colors"
        :class="active === i ? 'text-fg' : 'text-fg-muted hover:text-fg'"
        :aria-current="active === i ? 'page' : undefined"
        @click="active !== i && feel.select()"
      >
        <motion.span
          v-if="active === i"
          layout-id="tab-pill"
          class="absolute inset-0 rounded-[20px] bg-surface ring-1 ring-border"
          :transition="{ type: 'spring', stiffness: 420, damping: 34 }"
        />
        <component :is="t.icon" class="relative size-5" :class="active === i && 'text-accent-ink'" />
        <span class="relative">{{ tr(t.key) }}</span>
      </RouterLink>
    </nav>
  </div>
</template>
