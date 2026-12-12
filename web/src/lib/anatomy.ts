/**
 * Anatomy chart for the muscle map: a standing body seen from the front and the back, drawn as
 * separate muscle shapes (like an anatomy plate) over a body silhouette.
 *
 * Shapes are authored for the figure's half at x ≥ 0 (centre line x = 0, y down, head top 0,
 * soles 200) and mirrored. Points go through a closed Catmull-Rom spline, so corners come out soft.
 */
import { smoothClosed, type Vec } from './rig'
import type { Muscle } from './types'

export type ChartView = 'front' | 'back'
type Pts = [number, number][]

/** One shape: `mirror` (default) draws it on both sides; `centre` shapes are already whole. */
interface Shape {
  pts: Pts
  centre?: boolean
}

// ── Silhouette ──────────────────────────────────────────────────────────────

const HEAD: Pts = [[0, 0.4], [4.6, 1.2], [7.6, 4], [8.9, 9], [8.7, 14], [7.6, 18.4], [5.6, 22], [3, 24.2], [0, 24.9]]
const EAR: Pts = [[8.4, 9.6], [9.9, 9.8], [10.3, 12.4], [9.6, 15.2], [8.4, 15.6]]
const NECK: Pts = [[0, 19], [5, 19], [5.4, 24.5], [6.6, 29], [0, 31]]
const TORSO: Pts = [
  [0, 27], [6.6, 27.6], [11.6, 30], [17, 32.4], [21, 34.2], [21.6, 40], [19.6, 46], [18.2, 52], [17.4, 58], [16.3, 66],
  [15, 74], [14.7, 80], [15.6, 87], [17.2, 94], [18, 101], [16, 108], [8, 108], [0, 107],
]
const UPPER_ARM: Pts = [
  [18, 36], [22.4, 33.4], [25.6, 36.6], [26.8, 43], [27, 51], [27.4, 59], [27.8, 67], [27.6, 75], [21.4, 76], [20.8, 68],
  [19.8, 60], [18.6, 52], [18, 44],
]
const FOREARM: Pts = [
  [21.2, 72], [27.8, 72], [29.8, 78], [31, 86], [32, 94], [32.4, 101], [28, 102], [27, 96], [25.4, 89], [23, 82], [21.4, 77],
]
const HAND_FRONT: Pts = [[27.4, 99.6], [32.6, 99.6], [34, 104], [34.8, 110], [34.4, 116], [32.8, 120.6], [30.6, 121.4], [28.6, 119.6], [27.6, 113], [27, 106]]
const THUMB_FRONT: Pts = [[33.2, 102.6], [35.2, 104.4], [36.4, 108.6], [35.6, 111.4], [34.2, 109.4]]
const HAND_BACK: Pts = [[27.4, 99.6], [32.6, 99.6], [34, 104.4], [34.6, 110.4], [34, 116.4], [32.4, 120.8], [30.2, 121.4], [28.4, 119.4], [27.4, 113], [26.8, 106]]
const LEG: Pts = [
  [9, 94], [17.4, 95], [18.6, 103], [18.4, 112], [17.4, 122], [16, 132], [14.8, 141], [15, 148], [15.8, 155], [15.9, 162],
  [14.8, 170], [13, 179], [12, 186], [11.8, 191], [13, 196.4], [14.2, 199.4], [13, 201], [7.2, 201.2], [5.8, 199.6], [6.2, 195],
  [6.6, 190], [6.2, 183], [5, 174], [3.8, 164], [3.6, 156], [4.4, 149], [4.6, 143], [3.8, 134], [2.6, 124], [1.4, 114], [0.6, 107],
]

// ── Muscles ─────────────────────────────────────────────────────────────────

/** Shapes per muscle and view. Muscles missing from a view are not visible from it. */
const FRONT: Partial<Record<Muscle, Shape[]>> = {
  traps: [{ pts: [[5.4, 23.6], [7.4, 27], [12, 29.8], [17.6, 32.4], [14.6, 33.2], [9.6, 32.2], [6.4, 30.6], [5.2, 27.6]] }],
  chest: [{ pts: [[1.2, 35.2], [7.4, 33.8], [13.6, 34], [18.6, 36.4], [20.6, 40.4], [19.4, 45.2], [17.4, 50], [13.6, 53], [7.6, 54], [2.8, 52.8], [1.2, 48]] }],
  frontDelts: [{ pts: [[17.6, 33], [21.4, 33.6], [23.2, 37.4], [23.4, 43.4], [22.4, 49.2], [20.6, 46], [19.6, 40.4]] }],
  sideDelts: [{ pts: [[22.2, 33.4], [25, 35.2], [26.6, 40], [26.6, 46.6], [25.4, 51.4], [23.6, 52.4], [24.2, 45.6], [24, 38.6]] }],
  biceps: [{ pts: [[19.4, 50], [23.8, 49.4], [26, 54], [26.6, 62], [26.4, 70], [24.8, 73.6], [22.2, 72.8], [20.6, 66], [19.4, 58]] }],
  triceps: [{ pts: [[26.4, 52], [27.6, 56.4], [28, 63], [27.6, 70.4], [27, 63.4], [26.8, 57]] }],
  lats: [{ pts: [[18, 51.4], [18.9, 54.6], [17.9, 60.6], [16.7, 64.4], [16.6, 58.4]] }],
  forearmExtensors: [{ pts: [[26.6, 73], [28.6, 73.4], [30.6, 79.4], [31.6, 87], [31.6, 94], [29.8, 87.4], [27.8, 80]] }],
  forearmFlexors: [{ pts: [[21.4, 73], [25.8, 73.4], [28.2, 80], [29.8, 88], [31.2, 97], [29, 100.4], [27, 95], [24.6, 88], [22.4, 80]] }],
  grip: [{ pts: [[28, 100.8], [32.4, 100.8], [33.4, 105.6], [32.4, 109.6], [29.8, 110.2], [28.2, 106.2]] }],
  abs: [
    { pts: [[1, 55.6], [7, 55.6], [7.6, 61.6], [1, 62.2]] },
    { pts: [[1, 63.8], [7.6, 63.4], [7.9, 70.2], [1, 70.4]] },
    { pts: [[1, 72], [7.9, 71.8], [7.8, 79.2], [1, 79.4]] },
    { pts: [[1, 81], [7.6, 80.8], [6.8, 89.4], [4.6, 96], [1, 99.4]] },
  ],
  obliques: [
    { pts: [[9.2, 57.6], [14.6, 56.6], [16.4, 62.6], [15.4, 70.6], [14.4, 78], [15, 85.6], [13.6, 91.2], [9.6, 95.4], [8.8, 88], [9.6, 78], [9.6, 67.6]] },
  ],
  hipFlexors: [{ pts: [[5, 98.6], [9.6, 96.6], [14.8, 97.6], [16.4, 101.4], [12.6, 104.4], [7.6, 104.6], [5.2, 102]] }],
  quads: [
    // vastus lateralis, rectus femoris, vastus medialis
    { pts: [[13.4, 103.4], [17.8, 104.4], [18.6, 112], [17.8, 122], [16.4, 132], [15, 140], [13.6, 143], [12.6, 136], [12.8, 122], [13, 110]] },
    { pts: [[8, 104.4], [12.2, 104], [12.8, 112], [12.4, 124], [11.6, 136], [10.4, 141.4], [9.2, 140], [8.2, 128], [7.4, 116]] },
    { pts: [[4.6, 122.4], [7.4, 122.6], [9.2, 132], [9.6, 141.6], [7.2, 144.6], [4.8, 141], [3.9, 132]] },
  ],
  calves: [
    { pts: [[4.2, 148.4], [7, 149.4], [7.6, 160], [7, 170], [5.6, 176], [4.4, 170], [3.7, 158]] },
    { pts: [[13.6, 148.4], [15.4, 152.4], [15.8, 160], [14.9, 170], [13.4, 176], [13.1, 162]] },
  ],
}

const BACK: Partial<Record<Muscle, Shape[]>> = {
  traps: [{ pts: [[0.8, 22.6], [5, 24.2], [7.6, 28.4], [13, 30.8], [19.4, 33.6], [16, 36.6], [10.6, 38.6], [7, 42], [4.4, 50], [2.4, 59.6], [0.8, 64]] }],
  upperBack: [{ pts: [[8.6, 41.2], [12, 38.8], [17, 37.8], [19.8, 40.2], [19.6, 46], [17.2, 51.6], [12.4, 53.4], [8.8, 51], [6.6, 47]] }],
  rearDelts: [{ pts: [[16.6, 34.4], [21.2, 34.4], [24, 38.4], [23.8, 44], [21.6, 47.2], [20, 41]] }],
  sideDelts: [{ pts: [[21.8, 33.8], [24.8, 35.4], [26.6, 40.2], [26.4, 47], [25, 51.6], [23.2, 50.4], [24.6, 44], [24.4, 38.4]] }],
  triceps: [
    { pts: [[19.8, 48.8], [23.4, 47.8], [26.4, 52.8], [27.4, 60.8], [26.8, 68.8], [25, 72.6], [23, 70.4], [21.4, 63.6], [20, 56]] },
  ],
  lats: [{ pts: [[6, 52.6], [10.4, 54.6], [17.4, 52], [19.4, 50.6], [18.6, 57.6], [17, 64.4], [15.4, 71.6], [13.6, 77.6], [9.4, 83.6], [4.6, 86], [4.2, 74], [4.6, 62]] }],
  lowerBack: [{ pts: [[1.2, 65.6], [4.4, 64], [5.6, 72], [5.8, 82], [5.2, 91.6], [1.2, 95.6]] }],
  obliques: [{ pts: [[15, 73.4], [15.8, 80.6], [16.8, 89.6], [12.4, 91.6], [10, 87.8], [13.6, 80]] }],
  glutes: [
    { pts: [[7.6, 90.6], [13.8, 90.4], [16.8, 95.6], [13, 94], [7, 93]] },
    { pts: [[1.2, 96.6], [6, 94.2], [12.6, 95], [16.8, 99.4], [17.8, 106.2], [16.2, 114], [11.2, 118.6], [5, 118.2], [1.2, 115.2]] },
  ],
  hamstrings: [
    { pts: [[10.4, 119], [17, 115], [18.2, 122.4], [17, 134], [15, 144], [12.6, 147.4], [10.6, 140], [10, 128]] },
    { pts: [[1.6, 117.6], [9.4, 119.4], [9.6, 130], [9.2, 141], [7, 147.4], [4.4, 143], [3, 132], [2, 124]] },
  ],
  calves: [
    { pts: [[3.7, 148.4], [9.4, 147.6], [9.8, 158], [9, 168], [6.8, 172.6], [4.4, 166], [3.6, 156]] },
    { pts: [[10.2, 147.6], [15, 148.4], [16, 156], [15.2, 166], [12.6, 172], [10.5, 166], [9.9, 156]] },
    { pts: [[5.8, 173.4], [8.2, 172.2], [10.6, 172.4], [13, 172.4], [12.4, 179.6], [10.4, 184], [7.6, 184], [6.2, 178.4]] },
  ],
  forearmExtensors: [{ pts: [[21.8, 72.4], [25.8, 72.2], [28.6, 80], [30.4, 89.6], [31.2, 98.8], [28.8, 100], [26.6, 92], [24, 84], [22, 78]] }],
  forearmFlexors: [{ pts: [[26.6, 72.6], [27.8, 73.2], [29.6, 79.6], [31, 87], [31.4, 94], [30.4, 90], [28.6, 81.6]] }],
  grip: [{ pts: [[27.8, 101], [32.4, 101], [33.6, 106.6], [33.2, 112], [29, 112.4], [27.8, 107]] }],
}

/** Shapes that are body but no tracked muscle: drawn in the muscle tone so the plate reads as anatomy. */
const NEUTRAL: Record<ChartView, Shape[]> = {
  front: [
    // adductors, tibialis, kneecap, sartorius-ish strip
    { pts: [[1, 106], [7, 105.4], [7, 114], [6.4, 120.6], [4.2, 125.6], [2.6, 120], [1.2, 112]] },
    { pts: [[8.6, 151.4], [12.6, 151.4], [12.5, 164], [11.4, 180], [9.6, 181], [8.8, 165]] },
    { pts: [[7.8, 142], [11.8, 142], [12.6, 146], [11.2, 149.6], [8.4, 149.6], [7.2, 146]] },
  ],
  back: [
    // adductor from behind, achilles
    { pts: [[1.2, 117], [2.4, 119.6], [2.8, 126.4], [1.6, 124]] },
    { pts: [[8, 184.8], [10.2, 184.8], [10.4, 192], [8, 192]] },
  ],
}

/** Faint form lines drawn over the muscles (pec fibres, knee, collarbones). */
const LINES: Record<ChartView, Pts[]> = {
  front: [
    [[2, 31.6], [7, 30.8], [12, 31.4], [17, 32.8]],
    [[3.6, 38], [10, 39.6], [16.4, 43]],
    [[3.4, 44], [10, 45.8], [15.6, 48]],
  ],
  back: [
    [[0, 66], [0, 94]],
    [[10.4, 136], [10.2, 147]],
  ],
}

/** Heart shape for `cardio`, on the figure's left chest (viewer's right in the front view). */
const HEART = 'M7.6,44.6c-1.6,-2.6 -5.4,-2 -5.4,1c0,2.6 3,4.6 5.4,6.4c2.4,-1.8 5.4,-3.8 5.4,-6.4c0,-3 -3.8,-3.6 -5.4,-1Z'

// ── Paths ───────────────────────────────────────────────────────────────────

const mirrorPts = (p: Pts): Pts => p.map(([x, y]) => [-x, y])
const toVec = (p: Pts): Vec[] => p.map(([x, y]) => ({ x, y }))
/** A half outline (from the centre line back to it) closed into one whole shape. */
const whole = (half: Pts): string => {
  const back = mirrorPts(half).reverse()
  const pts = [...half, ...back.filter(([x]) => Math.abs(x) > 1e-6)]
  return smoothClosed(toVec(pts))
}
const both = (p: Pts): string[] => [smoothClosed(toVec(p)), smoothClosed(toVec(mirrorPts(p)))]
const shapePaths = (s: Shape): string[] => (s.centre ? [whole(s.pts)] : both(s.pts))
const openPath = (p: Pts) => p.map(([x, y], i) => `${i ? 'L' : 'M'}${x},${y}`).join('')

export interface Chart {
  /** Silhouette pieces, drawn as one outlined union. */
  body: string[]
  /** Unlit body shapes in the muscle tone. */
  neutral: string[]
  muscles: { muscle: Muscle; paths: string[] }[]
  lines: string[]
  heart: string
}

export function chart(view: ChartView): Chart {
  const map = view === 'front' ? FRONT : BACK
  const hand = view === 'front' ? [...both(HAND_FRONT), ...both(THUMB_FRONT)] : both(HAND_BACK)
  return {
    body: [whole(HEAD), ...both(EAR), whole(NECK), whole(TORSO), ...both(UPPER_ARM), ...both(FOREARM), ...hand, ...both(LEG)],
    neutral: NEUTRAL[view].flatMap(shapePaths),
    muscles: (Object.entries(map) as [Muscle, Shape[]][]).map(([muscle, shapes]) => ({ muscle, paths: shapes.flatMap(shapePaths) })),
    lines: LINES[view].flatMap((p) => [openPath(p), openPath(mirrorPts(p))]),
    heart: HEART,
  }
}

/** Muscles that can be shown on the chart from a view (cardio shows as a heart on the front). */
export function chartMuscles(view: ChartView): Muscle[] {
  const m = Object.keys(view === 'front' ? FRONT : BACK) as Muscle[]
  return view === 'front' ? [...m, 'cardio'] : m
}

/**
 * How strongly each muscle shows, 0..1. Main muscles get full strength, helpers a lighter shade;
 * `weights` (e.g. weekly volume) override both.
 */
export function muscleWeights(main: Muscle[], helps: Muscle[], weights?: Partial<Record<Muscle, number>>): Map<Muscle, number> {
  const out = new Map<Muscle, number>()
  for (const m of helps) out.set(m, 0.4)
  for (const m of main) out.set(m, 1)
  for (const [m, w] of Object.entries(weights ?? {}) as [Muscle, number][]) out.set(m, Math.min(1, Math.max(0, w)))
  return out
}
