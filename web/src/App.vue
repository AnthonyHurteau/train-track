<script setup lang="ts">
import { RouterView } from 'vue-router'
import { pageLeft } from '@/lib/pageLeave'
</script>

<template>
  <RouterView v-slot="{ Component, route }">
    <Transition
      mode="out-in"
      enter-active-class="transition duration-300 ease-out"
      enter-from-class="opacity-0 translate-y-2"
      leave-active-class="transition duration-150 ease-in"
      leave-to-class="opacity-0"
      @after-leave="pageLeft"
    >
      <component :is="Component" :key="route.matched[0]?.path ?? route.path" />
    </Transition>
  </RouterView>
  <!-- installed on iOS: a bar behind the status bar's clock, so scrolled content never runs under it -->
  <div class="glass pointer-events-none fixed inset-x-0 top-0 z-[60] h-[env(safe-area-inset-top,0px)]" aria-hidden="true" />
</template>
