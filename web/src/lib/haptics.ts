/** Vibration where supported (Android), plus short tones so iOS gets a cue too. */
let ctx: AudioContext | undefined

export function buzz(pattern: number | number[]) {
  try {
    navigator.vibrate?.(pattern)
  } catch {
    /* unsupported */
  }
}

/** Call from a user gesture once so later tones may play (iOS unlocks audio on tap). */
export function unlockAudio() {
  try {
    ctx ??= new AudioContext()
    if (ctx.state === 'suspended') void ctx.resume()
  } catch {
    ctx = undefined
  }
}

export function tone(freq = 880, ms = 120, gain = 0.08) {
  if (!ctx || ctx.state !== 'running') return
  const t = ctx.currentTime
  const osc = ctx.createOscillator()
  const g = ctx.createGain()
  osc.type = 'sine'
  osc.frequency.value = freq
  g.gain.setValueAtTime(0, t)
  g.gain.linearRampToValueAtTime(gain, t + 0.01)
  g.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000)
  osc.connect(g).connect(ctx.destination)
  osc.start(t)
  osc.stop(t + ms / 1000 + 0.02)
}

/** Cues of a countdown: 3-2-1, the end, and the small ones around it. */
export const cue = {
  tick: () => (tone(660, 90), buzz(30)),
  /** The end of a timed set. */
  done: () => (tone(988, 160), setTimeout(() => tone(1318, 220), 170), buzz([80, 60, 160])),
  /** Two quick taps as the ring refills, then a long one with the burst (~300 ms in), each with a tone. */
  go: () => (tone(988, 140), setTimeout(() => tone(1318, 240), 300), buzz([24, 60, 24, 190, 150])),
  /** A workout done: two taps and a long one as the medal lands, a rising three-note chime. */
  finish: () => (
    tone(784, 120), setTimeout(() => tone(988, 120), 110), setTimeout(() => tone(1318, 300), 220), buzz([20, 50, 20, 60, 240])
  ),
  /** A rest skipped: one light tap. */
  skip: () => buzz(12),
  /** ±15 s: the lightest tap. */
  nudge: () => buzz(8),
}

/**
 * Touches, lighter than any cue: a step of a number, a choice made (a tab, a weight, a switch), a limit
 * reached (a stepper at its end), a line crossed (a sheet dragged far enough to close).
 */
export const feel = {
  step: () => buzz(6),
  select: () => buzz(10),
  edge: () => buzz([8, 40, 8]),
  cross: () => buzz(12),
}
