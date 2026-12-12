/**
 * Page transitions are `out-in`: the old page fades out before the new one comes in. The router's scroll
 * reset has to wait for that, or the outgoing page (a long list, scrolled down) snaps to the top while
 * it is still on screen. The page `<Transition>`s call `pageLeft` from `@after-leave`; the router awaits
 * `pageLeave()`, which also gives up after `timeout` in case no transition runs.
 */
let waiting: (() => void)[] = []

export function pageLeft() {
  const w = waiting
  waiting = []
  for (const f of w) f()
}

export function pageLeave(timeout = 400): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer)
      resolve()
    }
    const timer = setTimeout(() => {
      waiting = waiting.filter((f) => f !== done)
      resolve()
    }, timeout)
    waiting.push(done)
  })
}
