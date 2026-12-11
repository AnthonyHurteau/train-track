<script setup lang="ts">
import { Moon, Sun, MonitorSmartphone } from 'lucide-vue-next'
import { AnimatePresence, motion } from 'motion-v'
import { useTheme } from '@/lib/theme'
const { mode, cycle } = useTheme()
const icons = { light: Sun, dark: Moon, system: MonitorSmartphone }
</script>

<template>
  <button
    class="relative grid size-11 place-items-center rounded-2xl text-fg-muted ring-1 ring-border transition hover:text-fg hover:ring-accent/50"
    :aria-label="`Theme: ${mode}. Tap to change`"
    @click="cycle"
  >
    <AnimatePresence mode="wait">
      <motion.span
        :key="mode"
        :initial="{ rotate: -90, scale: 0.4, opacity: 0 }"
        :animate="{ rotate: 0, scale: 1, opacity: 1 }"
        :exit="{ rotate: 90, scale: 0.4, opacity: 0 }"
        :transition="{ type: 'spring', stiffness: 500, damping: 28 }"
        class="absolute"
      >
        <component :is="icons[mode]" class="size-5" />
      </motion.span>
    </AnimatePresence>
  </button>
</template>
