// Renders the figure to an HTML sheet for screenshots (no browser needed to draw it):
//   RENDER_OUT=/abs/out.html VIEWS=side,quarter [AT=0.01,1.5,3.2] [MAPS=0] [TRAIL=1] pnpm --filter web render:figure && scripts/shot.sh /abs/out.html /abs/out.png
// Rows: the goblet squat at top / middle / bottom per view, then three muscle maps.
// EX=biceps-curl,lateral-raise: those built-ins instead (with their muscles from the seed program), one
// row each; AT then defaults to the start, middle and end of the lowering.
// HANDZOOM=40 frames the near hand, 40 units wide. NOBELL=1 leaves the dumbbells out, to see the hands. CELL=520 draws each cell that many px wide (default 350) for close-ups; the sheet grows to fit.
// PLATES=2,1,1 draws the bells with those plates per side. FIXED=12.5 draws fixed hex bells of that weight.
import { mount } from '@vue/test-utils'
import { readFileSync, writeFileSync } from 'node:fs'
import { it } from 'vitest'
import ExerciseAnimation from '@/components/ExerciseAnimation.vue'
import FigureSvg from '@/components/FigureSvg.vue'
import MuscleMap from '@/components/MuscleMap.vue'
import { BUILT_IN } from '@/animations'
import { bells, figure, figureFor, frameAt, frameBox, loopFrame, poseAlong, solve3, type Vec } from '@/lib/rig'

const OUT = process.env.RENDER_OUT!
const VIEWS = (process.env.VIEWS ?? 'side,front').split(',') as ('side' | 'quarter' | 'rear' | 'front')[]
/** Seconds into the rep to draw (tempo 3-1-1-0: 0 top, 3 bottom). */
const AT = (process.env.AT ?? '0.01,1.5,3.2').split(',').map(Number)
const MAPS = process.env.MAPS !== '0'
/** TRAIL=1: also draw the frames with the weight's motion trail (only shown while playing in the app). */
const TRAIL = process.env.TRAIL === '1'
/** PLATES=2,1,1: draw the bells with these plates per side (kg, inside out), as in a workout set. */
const PLATES = process.env.PLATES !== undefined ? process.env.PLATES.split(',').filter(Boolean).map(Number) : undefined
/** FIXED=12.5: draw fixed hex dumbbells of this weight instead. */
/** HANDZOOM=40: frame each cell on the near hand, this many units wide. */
const HANDZOOM = process.env.HANDZOOM ? Number(process.env.HANDZOOM) : undefined
const FIXED = process.env.FIXED ? Number(process.env.FIXED) : undefined
const TONES = '--fig-hi:color-mix(in oklch, var(--fg) 20%, var(--bg-elev));--fig-lo:color-mix(in oklch, var(--fg) 13%, var(--bg-elev));--fig-muscle:color-mix(in oklch, var(--fg) 36%, var(--bg-elev));--fig-groove:color-mix(in oklch, var(--fg) 9%, var(--bg-elev))'
it('renders', () => {
  const spec = BUILT_IN['goblet-squat']!
  const cells: string[] = []
  let n = 0
  const pre = (html: string) => html.replace(/(id="|url\(#|href="#)([^")]+)/g, (_m, a, b) => `${a}f${n}-${b}`)
  const EX = process.env.EX?.split(',')
  if (EX) {
    const seed = JSON.parse(readFileSync('../api/seed/program.json', 'utf8')) as { exercises: { id: string; muscles: { main: string[]; helps: string[] } }[] }
    for (const id of EX) {
      // NOBELL=1: leave the dumbbells out (to see the hands)
      const s = process.env.NOBELL === '1' ? { ...BUILT_IN[id]!, dumbbell: undefined } : BUILT_IN[id]!
      const t = s.tempo ?? { down: 2, pauseBottom: 0, up: 1, pauseTop: 0 }
      const muscles = seed.exercises.find((e) => e.id === id)!.muscles
      cells.push(`<div class="h">${id}</div>`)
      for (const view of VIEWS)
        for (const at of process.env.AT ? AT : [0.01, t.down / 2, t.down + 0.02]) {
          n++
          let html = mount(ExerciseAnimation, { props: { spec: s, view, at, timeline: false, muscles: muscles as never, plates: PLATES, fixedKg: FIXED } }).html()
          if (HANDZOOM) {
            // a box this many units wide around the near hand
            const origin = view === 'side' ? { x: 116, y: 206 } : view === 'quarter' ? { x: 114, y: 206 } : { x: 120, y: 206 }
            const f = figureFor(s, solve3(poseAlong(s.keyframes, (s.loop ? loopFrame(s.loop, at) : frameAt(t, at)).depth)), view, origin)
            const h = f.place(f.body.left.hand)
            const w = HANDZOOM
            html = html.replace(/viewBox="[^"]*"/, `viewBox="${h.x - w / 2} ${h.y - (w * 1.19) / 2} ${w} ${w * 1.19}"`)
          }
          cells.push(`<div class="c">${pre(html)}</div>`)
        }
      if (TRAIL && s.dumbbell)
        for (const view of VIEWS)
          for (const at of process.env.AT ? AT : [t.down * 0.5, t.down + t.pauseBottom + t.up * 0.5]) {
            n++
            const origin = view === 'side' ? { x: 116, y: 206 } : view === 'quarter' ? { x: 114, y: 206 } : { x: 120, y: 206 }
            const layout = (sec: number) => figureFor(s, solve3(poseAlong(s.keyframes, frameAt(t, sec).depth)), view, origin)
            const pts: Vec[][] = []
            for (let i = 0; i < 16; i++) {
              const f = layout(at - i * 0.035)
              bells(f.body, s.dumbbell.grip, s.dumbbell.handle).forEach((b, j) => (pts[j] ??= []).push(f.place(b.center)))
            }
            const trails = pts.map((p) => p.slice(1).map((q, i) => ({ a: p[i]!, b: q, o: (1 - i / 16) * 0.55, w: 7 * (1 - i / 16) + 1 })))
            const fig = layout(at)
            const glow = muscles.main.map((m) => ({ muscle: m, strength: 0.8 }))
            const svg = mount(FigureSvg, { props: { fig, view, bells: bells(fig.body, s.dumbbell.grip, s.dumbbell.handle), trails, glow: glow as never, viewBox: frameBox(s, view, origin) } }).html()
            cells.push(`<div class="c" style="${TONES}">${pre(svg)}</div>`)
          }
    }
  } else for (const view of VIEWS)
    for (const at of AT) {
      n++
      const w = mount(ExerciseAnimation, { props: { spec, view, at, timeline: false, muscles: { main: ['quads', 'glutes'], helps: ['abs'] }, plates: PLATES, fixedKg: FIXED } })
      cells.push(`<div class="c">${pre(w.html())}</div>`)
    }
  if (TRAIL && !EX)
    for (const view of VIEWS)
      for (const at of AT) {
        n++
        const layout = (t: number) => figure(solve3(poseAlong(spec.keyframes, frameAt(spec.tempo!, t).depth)), view, 'feet', view === 'side' ? { x: 116, y: 206 } : view === 'quarter' ? { x: 114, y: 206 } : { x: 120, y: 206 })
        const pts: Vec[] = []
        for (let i = 0; i < 16; i++) {
          const f = layout(at - i * 0.035)
          pts.push(f.place(bells(f.body, 'goblet')[0]!.center))
        }
        const trail = pts.slice(1).map((p, i) => ({ a: pts[i]!, b: p, o: (1 - i / 16) * 0.55, w: 7 * (1 - i / 16) + 1 }))
        const fig = layout(at)
        const tones = '--fig-hi:color-mix(in oklch, var(--fg) 20%, var(--bg-elev));--fig-lo:color-mix(in oklch, var(--fg) 13%, var(--bg-elev));--fig-muscle:color-mix(in oklch, var(--fg) 36%, var(--bg-elev));--fig-groove:color-mix(in oklch, var(--fg) 9%, var(--bg-elev))'
        const svg = mount(FigureSvg, { props: { fig, view, bells: bells(fig.body, 'goblet'), trails: [trail], glow: [{ muscle: 'quads', strength: 0.8 }, { muscle: 'glutes', strength: 0.8 }], viewBox: '34 18 172 204' } }).html()
        cells.push(`<div class="c" style="${tones}">${pre(svg)}</div>`)
      }
  if (MAPS && !EX) for (const [main, helps] of [[['quads', 'glutes'], ['abs', 'lowerBack']], [['chest', 'triceps'], ['frontDelts']], [['lats', 'biceps'], ['rearDelts', 'forearmFlexors']]] as const) {
    n++
    cells.push(`<div class="m">${pre(mount(MuscleMap, { props: { main: [...main], helps: [...helps] } }).html())}</div>`)
  }
  const cell = Number(process.env.CELL ?? 350)
  const css = `
  :root{--bg:oklch(0.13 0.008 280);--bg-elev:oklch(0.17 0.01 280);--fg:oklch(0.96 0.005 80);--fg-muted:#999;--accent:oklch(0.72 0.19 45);--accent-2:oklch(0.66 0.22 18);--fig-hi:color-mix(in oklch, var(--fg) 80%, var(--bg));--fig-lo:color-mix(in oklch, var(--fg) 48%, var(--bg))}
  body{margin:0;background:var(--bg);display:flex;flex-wrap:wrap;gap:8px;padding:8px;width:${Math.max(1080, cell * 3 + 30)}px;font:12px sans-serif;color:#999}
  .c{width:${cell}px}.h{width:100%;font-size:14px;color:#ccc}.m{width:350px;background:var(--bg-elev)}svg{width:100%}button{background:none;border:0;padding:0;display:block;width:100%}figure{margin:0}
  .grid{display:grid;grid-template-columns:1fr 1fr;gap:8px}ul{display:none}`
  writeFileSync(OUT, `<!doctype html><style>${css}</style>${cells.join('')}`)
})
