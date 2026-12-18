// The install-dialog screenshots (public/screenshots/, listed in public/manifest.webmanifest), from the real
// app via headless Chrome (CDP over Node's built-in WebSocket; no extra dependencies).
//
// 1. rm -rf ../.data, then start the API: cd ../api && cargo run --bin local
// 2. serve a production build: pnpm build && npx vite preview --port 4173
// 3. pnpm screenshots   (signs in as the local admin; sets its password, so wipe ../.data afterwards)
//
// Sizes must stay as the manifest declares them (pwa/manifest.test.ts checks).
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const BASE = 'http://localhost:4173'
const outDir = fileURLToPath(new URL('../public/screenshots/', import.meta.url))
const phone = { w: 390, h: 844, scale: 2, mobile: true }
const desktop = { w: 1280, h: 800, scale: 1 }
// the squat shots wait for the bottom of the rep (Lower 3 s)
const shots = [
  { name: 'narrow-today', path: '/', ...phone },
  { name: 'narrow-exercise', path: '/exercises/goblet-squat', ...phone, wait: 5000 },
  { name: 'narrow-workout', path: '/workouts/a', ...phone },
  { name: 'wide-today', path: '/', ...desktop },
  { name: 'wide-exercise', path: '/exercises/goblet-squat', ...desktop, wait: 5000 },
]
const cred = readFileSync(fileURLToPath(new URL('../../.data/admin-password.txt', import.meta.url)), 'utf8')
const password = /password: (\S+)/.exec(cred)[1]
const NEW_PW = 'screenshot-pass-123456'
const H = { 'content-type': 'application/json', 'x-requested-with': 'train-track' }

async function login() {
  for (const pw of [password, NEW_PW]) {
    const r = await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: H, body: JSON.stringify({ username: 'admin', password: pw }) })
    if (!r.ok) continue
    const token = /tt_session=([^;]+)/.exec(r.headers.get('set-cookie'))[1]
    const me = await r.json()
    if (me.mustChangePassword) {
      const c = await fetch(`${BASE}/api/auth/password`, {
        method: 'POST', headers: { ...H, cookie: `tt_session=${token}` },
        body: JSON.stringify({ currentPassword: pw, newPassword: NEW_PW }),
      })
      if (!c.ok) throw new Error('password change failed ' + c.status)
    }
    return token
  }
  throw new Error('login failed')
}

const token = await login()
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', '--remote-debugging-port=9333', `--user-data-dir=${mkdtempSync(join(tmpdir(), 'cdp-'))}`, '--lang=en-US', '--accept-lang=en-US',
  '--no-first-run', '--hide-scrollbars', '--force-color-profile=srgb', 'about:blank',
], { stdio: 'ignore' })
// always stop Chrome, even when a step fails (else it keeps port 9333 and the session cookie)
try {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  let wsUrl
  for (let i = 0; i < 50 && !wsUrl; i++) {
    await sleep(200)
    try {
      const list = await (await fetch('http://127.0.0.1:9333/json/list')).json()
      wsUrl = list.find((t) => t.type === 'page')?.webSocketDebuggerUrl
    } catch {}
  }
  const ws = new WebSocket(wsUrl)
  await new Promise((r) => ws.addEventListener('open', r, { once: true }))
  let id = 0
  const pending = new Map()
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data)
    if (m.id && pending.has(m.id)) {
      const { res, rej } = pending.get(m.id)
      pending.delete(m.id)
      m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result)
    }
  })
  const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })) })

  await send('Network.enable')
  await send('Network.setCookie', { name: 'tt_session', value: token, url: BASE, httpOnly: true, sameSite: 'Strict' })
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }, { name: 'prefers-reduced-motion', value: 'no-preference' }] })
  for (const s of shots) {
    await send('Emulation.setDeviceMetricsOverride', { width: s.w, height: s.h, deviceScaleFactor: s.scale, mobile: !!s.mobile })
    await send('Page.navigate', { url: BASE + s.path })
    await sleep(s.wait ?? 3500)
    const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
    writeFileSync(join(outDir, `${s.name}.png`), Buffer.from(data, 'base64'))
    console.log('captured', s.name)
  }
  ws.close()
} finally {
  chrome.kill()
}
