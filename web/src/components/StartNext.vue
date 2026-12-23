<script setup lang="ts">
/**
 * From a screen with nothing to show yet: "Resume B · Legs" when a session is in progress, else
 * "Start A · Upper body", the rotation's next workout. Renders nothing when there is neither.
 */
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { Play } from 'lucide-vue-next'
import Button from '@/components/ui/Button.vue'
import { useLibrary } from '@/stores/library'
import { useTraining } from '@/stores/training'
import { useStartWorkout } from '@/lib/start'
import { workoutName } from '@/lib/workout-text'
import { t as tr } from '@/lib/i18n' // `t` is the training store here

const lib = useLibrary()
const t = useTraining()
const router = useRouter()
const { start } = useStartWorkout()
const resume = computed(() => (t.active ? t.workout : undefined))
const next = computed(() => lib.nextWorkout)
</script>

<template>
  <Button v-if="resume" class="w-full" @click="router.push('/session')">
    <Play class="size-4 fill-current" aria-hidden="true" />
    <span class="truncate">{{ tr('home.resume', { key: resume.key, name: workoutName(resume) }) }}</span>
  </Button>
  <Button v-else-if="next" class="w-full" @click="start(next.id)">
    <Play class="size-4 fill-current" aria-hidden="true" />
    <span class="truncate">{{ tr('home.startKey', { key: next.key, name: workoutName(next) }) }}</span>
  </Button>
</template>
