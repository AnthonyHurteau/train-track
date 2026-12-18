<script setup lang="ts">
import { Moon, Sun } from 'lucide-vue-next'
import { AnimatePresence, motion } from 'motion-v'
import { useTheme } from '@/lib/theme'
import { t } from '@/lib/i18n'
const { isDark, toggle } = useTheme()
</script>

<template>
  <button
    class="relative grid size-11 place-items-center rounded-2xl text-fg-muted ring-1 ring-border transition hover:text-fg hover:ring-accent/50"
    :aria-label="isDark ? t('theme.toLight') : t('theme.toDark')"
    @click="toggle"
  >
    <AnimatePresence mode="wait">
      <motion.span
        :key="isDark ? 'dark' : 'light'"
        :initial="{ rotate: -90, scale: 0.4, opacity: 0 }"
        :animate="{ rotate: 0, scale: 1, opacity: 1 }"
        :exit="{ rotate: 90, scale: 0.4, opacity: 0 }"
        :transition="{ type: 'spring', stiffness: 500, damping: 28 }"
        class="absolute"
      >
        <component :is="isDark ? Moon : Sun" class="size-5" />
      </motion.span>
    </AnimatePresence>
  </button>
</template>
