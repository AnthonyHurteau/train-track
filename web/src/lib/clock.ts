import { getCurrentScope, onScopeDispose, ref } from 'vue'

/** `now` (epoch ms), updated every animation frame (or every `everyMs`) while running. */
export function useClock(opts: { everyMs?: number; immediate?: boolean } = {}) {
  const now = ref(Date.now())
  let raf = 0
  let timer: ReturnType<typeof setInterval> | undefined
  const frame = () => {
    now.value = Date.now()
    raf = requestAnimationFrame(frame)
  }
  function resume() {
    pause()
    now.value = Date.now()
    if (opts.everyMs) timer = setInterval(() => (now.value = Date.now()), opts.everyMs)
    else raf = requestAnimationFrame(frame)
  }
  function pause() {
    cancelAnimationFrame(raf)
    clearInterval(timer)
    timer = undefined
  }
  if (opts.immediate !== false) resume()
  if (getCurrentScope()) onScopeDispose(pause)
  return { now, pause, resume }
}
