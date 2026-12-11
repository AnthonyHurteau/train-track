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

/** 3-2-1 tick and the final cue of a countdown. */
export const cue = {
  tick: () => (tone(660, 90), buzz(30)),
  done: () => (tone(988, 160), setTimeout(() => tone(1318, 220), 170), buzz([80, 60, 160])),
}
