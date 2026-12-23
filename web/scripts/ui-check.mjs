// Checks the real app in headless Chrome, driven through the demo (no API, no account): one Chrome for the
// whole run, a production build served by vite preview on a spare port. CDP over Node's built-in WebSocket.
//
//   pnpm build first (it serves dist/). In Claude Code, run outside the sandbox (Chrome, a local port).
//
//   node scripts/ui-check.mjs axe [--light] [--dark] [--accents]     (no look given: both)
//       axe-core on every screen (SCREENS below); prints each violation, exits 1 if any. Each screen must be
//       reached first (its path, and the demo badge where the demo runs), or the run fails.
//       --accents: also each accent palette (light) on the screens with accent text.
//   node scripts/ui-check.mjs run <out-dir> [--light] [--empty] [--fr] <step>...   (--fr: the app in French; steps stay English)
//       Steps, in order: a button's aria-label or visible text (taps it; ~text matches a part of it) ·
//       go:/path · wait:ms · scroll:y · shot:name (PNG) · axe:name (a violation makes the run exit 1) ·
//       slide:label@0.2 or slide:label@0.2>0.8 (a real finger on a slider: tap, drag; prints its value) · eval:js (prints the result) · burst:name:button[@ms] (clicks it and keeps ~12 frames over a second,
//       from ms after the click, laid out in <name>-sheet.png; button js=<code> runs that instead) · reset (a fresh demo, the run's options kept).
//
// Note: axe can't work out contrast over gradients or layered translucency; those count as "incomplete"
// and are listed (not failed): a clean run means no contrast violation axe could measure.
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const WEB = fileURLToPath(new URL('..', import.meta.url))
const AXE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')
const PHONE = { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }
const ACCENTS = ['ember', 'ocean', 'jade', 'iris', 'berry']

/**
 * Every screen the sweep checks: how to reach it from a fresh demo (on Today), and where that lands (the
 * path, checked before axe runs). `empty`: the demo without history; `demo: false`: signed out.
 */
const SCREENS = {
  login: { demo: false, steps: [], at: '/login' },
  today: { steps: [], at: '/' },
  'today-empty': { empty: true, steps: [], at: '/' },
  workouts: { steps: ['go:/workouts'], at: '/workouts' },
  workout: { steps: ['go:/workouts/a'], at: '/workouts/a' },
  'workout-edit': { steps: ['go:/workouts/a', 'Edit'], at: '/workouts/a', sel: 'main h1.sr-only' },
  exercises: { steps: ['go:/exercises'], at: '/exercises' },
  exercise: { steps: ['go:/exercises/goblet-squat'], at: '/exercises/goblet-squat' },
  'exercise-edit': { steps: ['go:/exercises/goblet-squat', 'Edit'], at: '/exercises/goblet-squat', sel: 'main form h1' },
  'exercise-new': { steps: ['go:/exercises/new'], at: '/exercises/new' },
  history: { steps: ['go:/history'], at: '/history' },
  progress: { steps: ['go:/history', 'Progress'], at: '/history', sel: '[data-progress-row]' },
  'history-empty': { empty: true, steps: ['go:/history'], at: '/history' },
  'progress-empty': { empty: true, steps: ['go:/history', 'Progress'], at: '/history' },
  menu: { steps: ['Settings'], at: '/', sel: '[role="dialog"] #menu-look' },
  session: { steps: ['Start workout'], at: '/session' },
  'session-howto': { steps: ['Start workout', 'How to'], at: '/session' },
  'plan-sheet': { steps: ['Start workout', 'Plan of this session'], at: '/session' },
  'edit-sheet': { steps: ['Start workout', 'Edit this session'], at: '/session' },
  rest: { steps: ['Start workout', 'Skip this set', 'Skip this set', 'Log set'], at: '/session', sel: '[aria-label="Rest"]' },
  'leave-sheet': { steps: ['Start workout', 'Leave session'], at: '/session' },
  'session-done': { steps: ['Start workout', 'Log', 'Skip the rest', 'Leave session', 'Finish and save now', 'wait:1500'], at: '/session', sel: 'main h2, main h1' },
}
/** Screens with accent-coloured text, checked in every palette with --accents. */
const ACCENT_SCREENS = ['today', 'exercise', 'history', 'session']

/**
 * --fr: steps still name buttons in English; each is looked up in `src/lib/i18n/en.ts` and tried as its French
 * words (`fr.ts`), every key with that English (then the English itself: a name that isn't translated).
 */
let french = false
const MESSAGES = (() => {
  const read = (lang) => {
    const text = readFileSync(join(fileURLToPath(new URL('..', import.meta.url)), `src/lib/i18n/${lang}.ts`), 'utf8')
    const out = new Map()
    for (const m of text.matchAll(/^\s*'([\w.]+)':\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"),?\s*$/gm)) out.set(m[1], (m[2] ?? m[3]).replace(/\\(.)/g, '$1'))
    return out
  }
  return { en: read('en'), fr: read('fr') }
})()
function inLanguage(label) {
  if (!french) return [label]
  const part = label.startsWith('~') ? '~' : ''
  const en = label.slice(part.length)
  const fr = [...MESSAGES.en].filter(([, v]) => v === en).map(([k]) => MESSAGES.fr.get(k)).filter(Boolean)
  return [...new Set([...fr, en])].map((x) => part + x)
}

/** A selector with each `aria-label="…"` in the app's language: one selector per French candidate. */
function labelSelectors(sel) {
  const m = /aria-label="([^"]+)"/.exec(sel)
  return m ? inLanguage(m[1]).map((l) => sel.replace(m[0], `aria-label="${l.replace(/"/g, '\\"')}"`)) : [sel]
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const freePort = () =>
  new Promise((res, rej) => {
    const s = createServer()
    s.listen(0, () => {
      const { port } = s.address()
      s.close(() => res(port))
    })
    s.on('error', rej)
  })

/** Children and temp folders to clean up however the script ends. */
const cleanup = []
process.on('exit', () => cleanup.forEach((fn) => { try { fn() } catch {} }))
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => process.exit(130))
process.on('unhandledRejection', (e) => {
  console.error(e instanceof Error ? e.message : e)
  process.exit(1)
})

/** vite preview straight from its bin (no npx in between, so the kill reaches the server); resolves once it answers. */
async function startPreview() {
  for (let attempt = 0; attempt < 3; attempt++) {
    const port = await freePort()
    let err = ''
    const vite = spawn(process.execPath, [join(WEB, 'node_modules/vite/bin/vite.js'), 'preview', '--port', String(port), '--strictPort'], { cwd: WEB, stdio: ['ignore', 'ignore', 'pipe'] })
    vite.stderr.on('data', (d) => (err += d))
    cleanup.push(() => vite.kill())
    const base = `http://localhost:${port}`
    for (let i = 0; i < 100 && vite.exitCode === null; i++) {
      await sleep(100)
      if (await fetch(base).then((r) => r.ok, () => false)) return base
    }
    vite.kill()
    if (!/in use|EADDRINUSE/i.test(err)) throw new Error(`vite preview did not start${err ? `:\n${err}` : ' (is dist/ built? pnpm build)'}`)
  }
  throw new Error('vite preview: no free port')
}

async function main() {
  const [mode, ...rest] = process.argv.slice(2)
  if (mode !== 'axe' && mode !== 'run') {
    console.log('usage: ui-check.mjs axe [--light] [--dark] [--accents] [--fr] | run <out-dir> [--light] [--empty] [--fr] <step>...')
    process.exit(2)
  }
  const flags = new Set(rest.filter((a) => a.startsWith('--')))
  const args = rest.filter((a) => !a.startsWith('--'))

  const base = await startPreview()
  const cdp = await freePort()
  const profile = mkdtempSync(join(tmpdir(), 'ui-check-'))
  // the app follows the device's language: English unless --fr (steps tap by English labels)
  french = flags.has('--fr')
  const lang = french ? 'fr-FR' : 'en-US'
  const chrome = spawn(CHROME, [
    '--headless=new', `--remote-debugging-port=${cdp}`, `--user-data-dir=${profile}`, `--lang=${lang}`, `--accept-lang=${lang}`,
    '--no-first-run', '--hide-scrollbars', '--force-color-profile=srgb', 'about:blank',
  ], { stdio: 'ignore' })
  cleanup.push(() => chrome.kill(), () => rmSync(profile, { recursive: true, force: true }))

  const page = await connect(cdp, base)
  if (mode === 'axe') process.exitCode = await sweep(page, flags)
  else {
    const [out, ...steps] = args
    if (!out) throw new Error('run: give an output directory')
    const dir = resolve(out)
    mkdirSync(dir, { recursive: true })
    page.options = { light: flags.has('--light'), empty: flags.has('--empty') }
    await page.fresh(page.options)
    for (const s of steps) await page.step(s, dir)
    process.exitCode = page.violations ? 1 : 0
  }
}

/** The axe sweep: every screen, in the looks asked for. Returns the exit code. */
async function sweep(page, flags) {
  const looks = [flags.has('--dark') && 'dark', flags.has('--light') && 'light'].filter(Boolean)
  if (!looks.length) looks.push('dark', 'light')
  const runs = looks.flatMap((look) => Object.keys(SCREENS).map((name) => ({ name, look, accent: undefined })))
  if (flags.has('--accents')) for (const a of ACCENTS.slice(1)) for (const name of ACCENT_SCREENS) runs.push({ name, look: 'light', accent: a })
  let failed = 0
  let unsure = 0
  for (const r of runs) {
    const s = SCREENS[r.name]
    const label = `${r.name} (${r.look}${r.accent ? `, ${r.accent}` : ''})`
    await page.fresh({ light: r.look === 'light', empty: !!s.empty, demo: s.demo !== false })
    for (const st of s.steps) await page.step(st)
    if (r.accent) await page.accent(r.accent)
    await page.expect(s.at, s.sel, label)
    const { violations: v, incomplete } = await page.axe()
    unsure += incomplete
    const note = incomplete ? `  (${incomplete} contrast not measurable)` : ''
    if (!v.length) {
      console.log(`ok    ${label}${note}`)
      continue
    }
    failed++
    console.log(`FAIL  ${label}${note}`)
    for (const x of v) {
      console.log(`      ${x.id} [${x.impact}] ${x.help} (${x.count})`)
      for (const n of x.nodes) console.log(`        ${n.target}  ${n.summary}`)
    }
  }
  console.log(failed ? `\n${failed} of ${runs.length} screens with violations` : `\nall ${runs.length} screens clean`)
  if (unsure) console.log(`${unsure} elements' contrast could not be measured by axe (gradients, translucent layers): check those by eye`)
  return failed ? 1 : 0
}

async function connect(cdpPort, base) {
  let wsUrl
  for (let i = 0; i < 50 && !wsUrl; i++) {
    await sleep(200)
    try {
      wsUrl = (await (await fetch(`http://127.0.0.1:${cdpPort}/json/list`)).json()).find((t) => t.type === 'page')?.webSocketDebuggerUrl
    } catch {}
  }
  if (!wsUrl) throw new Error('Chrome did not start (in Claude Code: run outside the sandbox)')
  const ws = new WebSocket(wsUrl)
  await new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error('Chrome: no DevTools connection')), 10000)
    ws.addEventListener('open', () => (clearTimeout(t), res()), { once: true })
    ws.addEventListener('error', () => (clearTimeout(t), rej(new Error('Chrome: DevTools connection failed'))), { once: true })
  })
  let id = 0
  const pending = new Map()
  const listeners = new Set()
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data)
    if (m.id && pending.has(m.id)) {
      const { res, rej } = pending.get(m.id)
      pending.delete(m.id)
      m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result)
    } else listeners.forEach((fn) => fn(m))
  })
  // Chrome gone: fail every call waiting on it rather than hang
  ws.addEventListener('close', () => {
    for (const { rej } of pending.values()) rej(new Error('Chrome closed the DevTools connection'))
    pending.clear()
  })
  const send = (method, params = {}) =>
    new Promise((res, rej) => {
      if (ws.readyState !== WebSocket.OPEN) return rej(new Error('Chrome is not connected'))
      const i = ++id
      pending.set(i, { res, rej })
      ws.send(JSON.stringify({ id: i, method, params }))
    })
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
    return r.result.value
  }
  // after a click: the animations it starts (springs ~0.3–0.5 s)
  const settle = (ms = 600) => sleep(ms)
  /** Loads a path and waits for the app to draw it (fonts in, a heading or a form); fails if it doesn't. */
  const navigate = async (path) => {
    const r = await send('Page.navigate', { url: base + path })
    if (r.errorText) throw new Error(`${path}: ${r.errorText}`)
    for (let i = 0; i < 60; i++) {
      await sleep(100)
      const ready = await evaluate(`document.readyState === 'complete' && document.fonts.status === 'loaded' && !!document.querySelector('main h1, main h2, form')`).catch(() => false)
      if (ready) return sleep(450)
    }
    throw new Error(`${path}: the app did not draw a page in 6 s`)
  }
  let atOrigin = false
  /**
   * Taps the first visible, enabled button, link or tab named `text` (its aria-label, or its visible text:
   * innerText, so screen-reader-only text doesn't count). `~text`: one whose visible text contains it.
   */
  const click = (text) =>
    evaluate(`(() => {
      const raw = ${JSON.stringify(text)}
      const part = raw.startsWith('~')
      const t = part ? raw.slice(1) : raw
      const usable = (b) => !b.disabled && b.getAttribute('aria-disabled') !== 'true' && b.getClientRects().length > 0
        && !b.closest('[inert], [aria-hidden="true"]')
      const name = (b) => b.innerText.replace(/\\s+/g, ' ').trim()
      const b = [...document.querySelectorAll('button, a, [role="tab"]')].filter(usable)
        .find((b) => (part ? name(b).includes(t) : b.getAttribute('aria-label') === t || name(b) === t))
      if (!b) return false
      // a tap: press and release, then the click (the stepper steps on the press)
      const r = b.getBoundingClientRect()
      const at = { bubbles: true, cancelable: true, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2, pointerId: 1, pointerType: 'touch', isPrimary: true }
      b.dispatchEvent(new PointerEvent('pointerdown', at))
      b.dispatchEvent(new PointerEvent('pointerup', at))
      b.click()
      return true
    })()`)
  const shot = async (file) => {
    const { data } = await send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(file, Buffer.from(data, 'base64'))
  }

  await send('Page.enable')
  await send('Emulation.setDeviceMetricsOverride', PHONE)

  const page = {
    eval: evaluate,
    options: {},
    violations: 0,
    /** A fresh tab state: the look, then the demo (with or without history), or signed out. */
    async fresh({ light = false, empty = false, demo = true } = {}) {
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: light ? 'light' : 'dark' }, { name: 'prefers-reduced-motion', value: 'no-preference' }] })
      // storage is per origin: be on the app once, then each fresh start is a single load
      if (!atOrigin) await navigate('/login')
      atOrigin = true
      await evaluate('sessionStorage.clear(); localStorage.clear()')
      if (!demo) return navigate('/login')
      // the demo flag, as `startDemo` sets it (lib/demo.ts): '1', or 'empty' for no history
      await evaluate(`sessionStorage.setItem('tt.demo', ${JSON.stringify(empty ? 'empty' : '1')})`)
      await navigate('/')
      if (!(await evaluate(`!!document.querySelector('[data-testid="demo-badge"]')`))) throw new Error('the demo did not start')
      if ((await evaluate(`document.documentElement.classList.contains('dark')`)) === light) throw new Error(`the app is not in ${light ? 'light' : 'dark'} mode`)
    },
    /**
     * Switches the palette (the demo applies its own saved look on load, so this comes after), then waits out
     * the colour fades (html 0.3 s, buttons 0.2 s) so axe reads the settled colours.
     */
    async accent(accent) {
      await evaluate(`document.documentElement.dataset.accent = ${JSON.stringify(accent)}`)
      await sleep(700)
      if ((await evaluate('document.documentElement.dataset.accent')) !== accent) throw new Error(`accent ${accent} did not stay`)
    },
    /** Fails the run unless the app is at `path` (and shows `sel`, when given). */
    async expect(path, sel, label = path) {
      const at = await evaluate('location.pathname')
      if (at !== path) throw new Error(`${label}: ended at ${at}, not ${path}`)
      // --fr: an aria-label in the selector is the English one; any of its French words will do
      const sels = sel ? (french ? labelSelectors(sel) : [sel]) : []
      if (sel && !(await evaluate(`${JSON.stringify(sels)}.some((x) => !!document.querySelector(x))`))) throw new Error(`${label}: no ${sels.join(' / ')}`)
    },
    async axe() {
      await evaluate(`window.axe ? 0 : ((0, eval)(${JSON.stringify(AXE)}), 0)`)
      return evaluate(`axe.run(document, { resultTypes: ['violations', 'incomplete'] }).then((r) => ({
        violations: r.violations.map((v) => ({
          id: v.id, impact: v.impact, help: v.help, count: v.nodes.length,
          nodes: v.nodes.slice(0, 5).map((n) => ({ target: n.target.join(' '), summary: n.failureSummary.split('\\n').slice(1, 2).join(' ').trim().slice(0, 200) })),
        })),
        incomplete: r.incomplete.filter((v) => v.id === 'color-contrast').reduce((s, v) => s + v.nodes.length, 0),
      }))`)
    },
    async step(s, dir) {
      const [kind, ...more] = s.split(':')
      const arg = more.join(':')
      if (kind === 'go') {
        await navigate(arg)
        return page.expect(arg.split('?')[0])
      }
      if (kind === 'wait') return sleep(Number(arg))
      if (kind === 'scroll') return evaluate(`window.scrollTo(0, ${Number(arg)})`).then(() => settle(500))
      if (kind === 'reset') return page.fresh(page.options)
      if (kind === 'eval') return console.log(await evaluate(arg))
      if (kind === 'shot') return shot(join(dir, `${arg}.png`)).then(() => console.log(`shot  ${arg}.png`))
      if (kind === 'axe') {
        const { violations: v } = await page.axe()
        page.violations += v.length
        return console.log(`axe   ${arg}: ${v.map((x) => `${x.id}(${x.count})`).join(' ') || 'clean'}`)
      }
      if (kind === 'slide') return slide(arg)
      if (kind === 'burst') return burst(more[0], more.slice(1).join(':'), dir)
      if (!(await clickAny(inLanguage(s)))) throw new Error(`no usable button "${inLanguage(s).join('" / "')}" on ${await evaluate('location.pathname')}`)
      await settle()
    },
  }

  /** Taps the first of these labels that names a usable button. */
  async function clickAny(labels) {
    for (const l of labels) if (await click(l)) return true
    return false
  }

  /**
   * A real finger (hit-tested, `touch-action` and scrolling apply, unlike the taps above) on a slider:
   * `label@0.2` taps at 20 % of its width, `label@0.2>0.8` drags. Prints its value; fails if something covers it.
   */
  async function slide(spec) {
    const [, text, from, to] = /^(.*)@([\d.]+)(?:>([\d.]+))?$/.exec(spec) ?? []
    if (!text) throw new Error(`slide: give label@0.2 or label@0.2>0.8, not "${spec}"`)
    const find = `[...document.querySelectorAll('[role="slider"]')].find((e) => ${JSON.stringify(inLanguage(text))}.includes(e.getAttribute('aria-label')) && !e.closest('[inert]'))`
    const box = await evaluate(`(async () => {
      const el = ${find}
      if (!el) return null
      el.scrollIntoView({ block: 'center', behavior: 'instant' })
      await new Promise((r) => setTimeout(r, 300))
      const r = el.getBoundingClientRect()
      const at = document.elementFromPoint(r.x + r.width * ${from}, r.y + r.height / 2)
      return { x: r.x, y: r.y + r.height / 2, w: r.width, before: el.getAttribute('aria-valuenow'), over: el.contains(at) ? '' : (at?.outerHTML ?? 'nothing').slice(0, 160) }
    })()`)
    if (!box) throw new Error(`no usable slider "${text}"`)
    if (box.over) throw new Error(`slider "${text}" is covered by ${box.over}`)
    const point = (f) => [{ x: box.x + box.w * f, y: box.y }]
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(Number(from)) })
    if (to) for (let i = 1; i <= 8; i++) {
      await sleep(16)
      await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: point(Number(from) + ((Number(to) - Number(from)) * i) / 8) })
    }
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await settle()
    const after = await evaluate(`${find}?.getAttribute('aria-valuenow')`)
    console.log(`slide ${spec}: ${box.before} → ${after}`)
  }

  /**
   * Clicks a button and keeps the frames of the next second (~65 ms apart), laid out in one sheet.
   * `button@ms`: the second starts that long after the click (a motion that comes later).
   */
  async function burst(name, spec, dir) {
    const [, text, from = '0'] = /^(.*?)(?:@(\d+))?$/.exec(spec)
    const off = Number(from)
    const frames = []
    const onFrame = (m) => {
      if (m.method !== 'Page.screencastFrame') return
      frames.push({ t: Date.now(), data: m.params.data })
      send('Page.screencastFrameAck', { sessionId: m.params.sessionId }).catch(() => {})
    }
    listeners.add(onFrame)
    await send('Page.startScreencast', { format: 'jpeg', quality: 85 })
    await sleep(300)
    const t0 = Date.now()
    // js=<code>: runs it instead of a tap (a drag, say)
    const clicked = text.startsWith('js=') ? (await evaluate(text.slice(3)), true) : await clickAny(inLanguage(text))
    await sleep(clicked ? 1100 + off : 0)
    await send('Page.stopScreencast')
    listeners.delete(onFrame)
    if (!clicked) throw new Error(`no usable button "${text}"`)
    const kept = []
    for (const f of frames) if (f.t >= t0 + off - 50 && (!kept.length || f.t - kept.at(-1).t >= 60)) kept.push(f)
    const files = kept.slice(0, 12).map((f, i) => {
      const file = `${name}-${String(i).padStart(2, '0')}-${f.t - t0}ms.jpg`
      writeFileSync(join(dir, file), Buffer.from(f.data, 'base64'))
      return { file, ms: f.t - t0 }
    })
    // the contact sheet: the frames in a grid, screenshot by the same Chrome, then back to the app
    const html = join(dir, `${name}-sheet.html`)
    writeFileSync(html, `<html><body style="margin:0;background:#fff;font:12px sans-serif;display:grid;grid-template-columns:repeat(6,1fr);gap:6px;padding:6px">${files
      .map((f) => `<figure style="margin:0"><figcaption>${f.ms} ms</figcaption><img src="${encodeURIComponent(f.file)}" style="width:100%"></figure>`).join('')}</body></html>`)
    const back = await evaluate('location.pathname + location.search')
    await send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 1250, deviceScaleFactor: 1, mobile: false })
    await send('Page.navigate', { url: pathToFileURL(html).href })
    await sleep(800)
    await shot(join(dir, `${name}-sheet.png`))
    await send('Emulation.setDeviceMetricsOverride', PHONE)
    await navigate(back) // the demo and the session in progress live in sessionStorage: they're still there
    console.log(`burst ${name}: ${files.length} frames → ${name}-sheet.png`)
  }

  return page
}

// exit explicitly: the cleanup runs on 'exit', and the children would otherwise keep the process alive
main().then(
  () => process.exit(process.exitCode ?? 0),
  (e) => {
    console.error(e instanceof Error ? e.message : e)
    process.exit(1)
  },
)
