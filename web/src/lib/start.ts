/** Starting a workout from any screen: asks before replacing an unfinished session, then opens it. */
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { useTraining } from '@/stores/training'

export function useStartWorkout() {
  const router = useRouter()
  const training = useTraining()
  /** True once leaving for /session (Home hides its "resume" card meanwhile, or it flashes). */
  const starting = ref(false)
  function start(id: string) {
    if (training.active && !confirm('Discard the unfinished session and start a new one?')) return
    starting.value = true
    training.start(id)
    void router.push('/session')
  }
  return { starting, start }
}
