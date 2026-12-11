<script setup lang="ts">
import { cva } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const button = cva(
  'relative inline-flex select-none items-center justify-center gap-2 overflow-hidden rounded-2xl font-semibold tracking-tight transition-all duration-200 ease-[var(--ease-spring)] active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        primary:
          'bg-gradient-accent text-white shadow-glow hover:brightness-110 before:absolute before:inset-0 before:bg-gradient-to-b before:from-white/25 before:to-transparent before:opacity-60',
        secondary: 'bg-surface text-fg ring-1 ring-border hover:ring-accent/50',
        ghost: 'text-fg-muted hover:bg-surface hover:text-fg',
      },
      size: { sm: 'h-9 px-3 text-sm', md: 'h-12 px-5', lg: 'h-14 px-6 text-lg', icon: 'size-11' },
    },
    defaultVariants: { variant: 'primary', size: 'md' },
  },
)
type Props = {
  variant?: 'primary' | 'secondary' | 'ghost'
  size?: 'sm' | 'md' | 'lg' | 'icon'
  class?: string; type?: 'button' | 'submit'; disabled?: boolean; loading?: boolean }
const props = withDefaults(defineProps<Props>(), { type: 'button' })
</script>

<template>
  <button :type="props.type" :disabled="disabled || loading" :class="cn(button({ variant, size }), props.class)">
    <span v-if="loading" class="size-5 animate-spin rounded-full border-2 border-current border-t-transparent" />
    <span class="relative inline-flex items-center gap-2"><slot /></span>
  </button>
</template>
