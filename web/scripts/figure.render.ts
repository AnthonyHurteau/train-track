// Renders the figure to an HTML sheet for screenshots (no browser needed to draw it):
//   RENDER_OUT=/abs/out.html VIEWS=side,front pnpm --filter web render:figure && scripts/shot.sh /abs/out.html /abs/out.png
// Rows: the goblet squat at top / middle / bottom per view, then three muscle maps.
import { mount } from '@vue/test-utils'
import { writeFileSync } from 'node:fs'
import { it } from 'vitest'
import ExerciseAnimation from '@/components/ExerciseAnimation.vue'
import MuscleMap from '@/components/MuscleMap.vue'
import { BUILT_IN } from '@/animations'

const OUT = process.env.RENDER_OUT!
const VIEWS = (process.env.VIEWS ?? 'side,front').split(',') as ('side' | 'front')[]
it('renders', () => {
  const spec = BUILT_IN['goblet-squat']!
  const cells: string[] = []
  let n = 0
  const pre = (html: string) => html.replace(/(id="|url\(#|href="#)([^")]+)/g, (_m, a, b) => `${a}f${n}-${b}`)
  for (const view of VIEWS)
    for (const at of [0.01, 1.5, 3.2]) {
      n++
      const w = mount(ExerciseAnimation, { props: { spec, view, at, timeline: false, muscles: { main: ['quads', 'glutes'], helps: ['abs'] } } })
      cells.push(`<div class="c">${pre(w.html())}</div>`)
    }
  for (const [main, helps] of [[['quads', 'glutes'], ['abs', 'lowerBack']], [['chest', 'triceps'], ['frontDelts']], [['lats', 'biceps'], ['rearDelts', 'forearmFlexors']]] as const) {
    n++
    cells.push(`<div class="m">${pre(mount(MuscleMap, { props: { main: [...main], helps: [...helps] } }).html())}</div>`)
  }
  const css = `
  :root{--bg:oklch(0.13 0.008 280);--bg-elev:oklch(0.17 0.01 280);--fg:oklch(0.96 0.005 80);--fg-muted:#999;--accent:oklch(0.72 0.19 45);--accent-2:oklch(0.66 0.22 18);--fig-hi:color-mix(in oklch, var(--fg) 80%, var(--bg));--fig-lo:color-mix(in oklch, var(--fg) 48%, var(--bg))}
  body{margin:0;background:var(--bg);display:flex;flex-wrap:wrap;gap:8px;padding:8px;width:1080px;font:12px sans-serif;color:#999}
  .c{width:350px}.m{width:350px;background:var(--bg-elev)}svg{width:100%}button{background:none;border:0;padding:0;display:block;width:100%}figure{margin:0}
  .grid{display:grid;grid-template-columns:1fr 1fr;gap:8px}ul{display:none}`
  writeFileSync(OUT, `<!doctype html><style>${css}</style>${cells.join('')}`)
})
