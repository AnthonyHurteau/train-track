<script setup lang="ts">
import { RouterView } from 'vue-router'
import { MotionConfig } from 'motion-v'
import { pageLeft } from '@/lib/pageLeave'
</script>

<template>
  <!-- the device's reduced-motion setting, everywhere: moves (transforms, layout) jump, fades stay -->
  <MotionConfig reduced-motion="user">
    <RouterView v-slot="{ Component, route }">
      <Transition
        mode="out-in"
        enter-active-class="motion-fade transition duration-300 ease-out"
        enter-from-class="opacity-0 motion-safe:translate-y-2"
        leave-active-class="motion-fade transition duration-150 ease-in"
        leave-to-class="opacity-0"
        @after-leave="pageLeft"
      >
        <component :is="Component" :key="route.matched[0]?.path ?? route.path" />
      </Transition>
    </RouterView>
  </MotionConfig>
  <!-- installed on iOS: a bar behind the status bar's clock, so scrolled content never runs under it -->
  <div class="glass pointer-events-none fixed inset-x-0 top-0 z-[60] h-[env(safe-area-inset-top,0px)]" aria-hidden="true" />
</template>
