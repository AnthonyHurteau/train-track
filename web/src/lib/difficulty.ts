/** The 0–5 effort scale logged per set, shared by the slider and the history. */
export const DIFFICULTY_LABELS = ['Effortless', 'Easy', 'Moderate', 'Hard', 'Very hard', 'Max effort'] as const
const HUES = [150, 125, 95, 65, 40, 22]

/** Green (effortless) → red (max effort). */
export function difficultyColor(d: number): string {
  return `oklch(0.7 0.19 ${HUES[Math.min(5, Math.max(0, Math.round(d)))]})`
}
export function difficultyLabel(d: number): string {
  return DIFFICULTY_LABELS[Math.min(5, Math.max(0, Math.round(d)))]!
}
/** The whole scale as a CSS gradient, for tracks. */
export const DIFFICULTY_GRADIENT = `linear-gradient(90deg, ${HUES.map((_, i) => difficultyColor(i)).join(', ')})`
