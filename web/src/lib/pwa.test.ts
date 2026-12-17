import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { _reset, registerServiceWorker, takeUpdate } from './pwa'

class FakeTarget {
  private handlers = new Map<string, Set<() => void>>()
  addEventListener(type: string, h: () => void) {
    if (!this.handlers.has(type)) this.handlers.set(type, new Set())
    this.handlers.get(type)!.add(h)
  }
  emit(type: string) {
    for (const h of this.handlers.get(type) ?? []) h()
  }
}

class FakeWorker extends FakeTarget {
  postMessage = vi.fn()
  constructor(public state = 'installing') {
    super()
  }
  become(state: string) {
    this.state = state
    this.emit('statechange')
  }
}

function setup({ controller = true, waiting = null as FakeWorker | null } = {}) {
  const reg = Object.assign(new FakeTarget(), { waiting, installing: null as FakeWorker | null, update: vi.fn(async () => {}) })
  const container = Object.assign(new FakeTarget(), {
    controller: controller ? {} : null,
    register: vi.fn(async () => reg),
  })
  return { reg, container: container as unknown as ServiceWorkerContainer & FakeTarget, raw: container }
}

/** Whether an update was waiting: taken (the page load it starts is done at once: its fallback timer then does nothing). */
function waiting(container: ServiceWorkerContainer & FakeTarget) {
  const taken = takeUpdate('/', container)
  container.emit('controllerchange')
  return taken
}

describe('pwa updates', () => {
  let assign: ReturnType<typeof vi.fn>
  beforeEach(() => {
    _reset()
    assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, assign })
  })
  afterEach(() => vi.useRealTimers())

  it('registers /sw.js', async () => {
    const { container, raw } = setup()
    await registerServiceWorker(container)
    expect(raw.register).toHaveBeenCalledWith('/sw.js')
  })

  it('a version found installing becomes the waiting update once installed', async () => {
    const { reg, container } = setup()
    await registerServiceWorker(container)
    const w = new FakeWorker()
    reg.installing = w
    reg.emit('updatefound')
    expect(waiting(container)).toBe(false)
    w.become('installed')
    expect(waiting(container)).toBe(true)
  })

  it('a version already waiting at load counts too', async () => {
    const { container } = setup({ waiting: new FakeWorker('installed') })
    await registerServiceWorker(container)
    expect(waiting(container)).toBe(true)
  })

  it('the first install is not an update', async () => {
    const { reg, container } = setup({ controller: false })
    await registerServiceWorker(container)
    const w = new FakeWorker()
    reg.installing = w
    reg.emit('updatefound')
    w.become('installed')
    expect(waiting(container)).toBe(false)
  })

  it('checks for a deploy when the app comes back to the foreground', async () => {
    const { reg, container } = setup()
    await registerServiceWorker(container)
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    document.dispatchEvent(new Event('visibilitychange'))
    expect(reg.update).toHaveBeenCalled()
  })

  it('no update waiting: navigation goes on in the app', () => {
    const { container } = setup()
    expect(takeUpdate('/history', container)).toBe(false)
    expect(assign).not.toHaveBeenCalled()
  })

  it('on the next page change, activates the update and loads the target page fresh', async () => {
    const w = new FakeWorker('installed')
    const { container } = setup({ waiting: w })
    await registerServiceWorker(container)
    expect(takeUpdate('/history?tab=progress', container)).toBe(true)
    expect(w.postMessage).toHaveBeenCalledWith('skip-waiting')
    expect(assign).not.toHaveBeenCalled()
    container.emit('controllerchange')
    expect(assign).toHaveBeenCalledExactlyOnceWith('/history?tab=progress')
    expect(waiting(container), 'taken once').toBe(false)
  })

  it('loads the page anyway if the new version never takes over', async () => {
    vi.useFakeTimers()
    const { container } = setup({ waiting: new FakeWorker('installed') })
    await registerServiceWorker(container)
    takeUpdate('/', container, 1500)
    vi.advanceTimersByTime(1500)
    container.emit('controllerchange')
    expect(assign).toHaveBeenCalledExactlyOnceWith('/')
  })
})
