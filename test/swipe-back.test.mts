import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { JSDOM } from 'jsdom'
import { createTestContext, loadClientBundle } from '@miorin/dsh-plugin-test-kit'

const bundle = loadClientBundle(new URL('../client.js', import.meta.url), {
  expectedId: '@miorin/dsh-mobile-utilities',
})

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1'
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15'

const cleanups: Array<() => void> = []
afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.()
})

function installGlobals(globals: Record<string, unknown>) {
  const previous = new Map<string, PropertyDescriptor | undefined>()
  for (const [key, value] of Object.entries(globals)) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key))
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true })
  }
  return () => {
    for (const [key, descriptor] of previous) {
      if (descriptor !== undefined) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  }
}

function fixture({ panel = 'plugins', drawerOpen = false, rightOpen = false, history = 1, standalone = false, userAgent = IPHONE, pluginPanel }: {
  panel?: string | null
  drawerOpen?: boolean
  rightOpen?: boolean
  history?: number
  standalone?: boolean
  userAgent?: string
  pluginPanel?: Element
} = {}) {
  const actions: string[] = []
  const listeners = new Map<string, (event?: any) => void>()
  const element = { getClientRects: () => [{}] }
  const state: {
    panel: string | null
    history: number
    session: string | undefined
    drawerOpen: boolean
    rightOpen: boolean
    overlay: boolean
    pages: string[]
    disabled?: boolean
    missingButton?: boolean
  } = { panel, history, session: 'chat', drawerOpen, rightOpen, overlay: false, pages: [] }
  const button = Object.assign({}, element, {
    click() { actions.push(`back:${state.pages.pop()}`) },
    closest: () => null,
    matches: () => state.disabled === true,
  })
  const view = { ...element, querySelector: () => state.missingButton ? null : button }
  const plugins = {
    querySelectorAll: () => state.pages.length ? [view] : [],
    querySelector: () => null,
  }
  class KeyboardEvent {
    type: string
    constructor(key: string, options: Record<string, unknown>) { this.type = key; Object.assign(this, options) }
  }
  const schedules = { querySelector: () => state.pages.length ? { ...element, dispatchEvent(event: Record<string, unknown>) {
    assert.equal(event.type, 'keydown')
    assert.equal(event.key, 'Escape')
    assert.equal(event.bubbles, true)
    actions.push(`back:${state.pages.pop()}`)
  } } : null }
  const main = { querySelector: (selector: string) => ({ '[data-plugin-panel]': state.panel === 'plugins' ? pluginPanel ?? plugins : null,
    '[data-testid="task-manager-page"]': state.panel === 'schedules' ? schedules : null })[selector] ?? null }
  const frame = {
    // Fullscreen tools occupy no grid column, even while visible.
    hasAttribute: (name: string) => name === 'data-sidebar-collapsed' ? !state.drawerOpen : name === 'data-rightbar-collapsed',
    querySelector: () => main,
  }
  const drawerModal = { ...element, matches: (selector: string) => selector === '[data-shortcut-modal="sidebar"]' }
  const overlay = { ...element, matches: () => false }
  const document = {
    querySelector: () => frame,
    querySelectorAll: (selector: string) => {
      assert.equal(selector, '[aria-modal="true"], [role="menu"]')
      return [...(state.drawerOpen ? [drawerModal] : []), ...(state.overlay ? [overlay] : [])]
    },
    addEventListener: (name: string, listener: (event?: any) => void) => listeners.set(name, listener),
    removeEventListener: (name: string) => listeners.delete(name),
  }
  const restoreGlobals = installGlobals({
    document,
    KeyboardEvent,
    window: {
      innerWidth: 390,
      navigator: { standalone, userAgent },
      matchMedia: () => ({ matches: false }),
      history: { get length() { return state.history } },
      getComputedStyle: () => ({ visibility: 'visible' }),
    },
  })
  const ctx = createTestContext({
    includeClientServices: false,
    services: {
      layout: {
        panelInfo: { getSnapshot: () => ({ activePanelId: state.panel }) },
        selectPanel: (panelId: string | null) => { state.panel = panelId; actions.push('conversation') },
        toggleSidebar: () => { state.drawerOpen = !state.drawerOpen; actions.push('drawer') },
      },
      sidebarRight: {
        mounted: { getSnapshot: () => state.panel === null ? state.session : undefined },
        isExpanded: () => state.rightOpen,
        toggleExpanded() {
          assert.ok(state.session && state.panel === null)
          state.rightOpen = !state.rightOpen
          actions.push('rightbar')
        },
      },
    },
  })
  bundle.plugin.features['swipe-back'].apply(ctx)
  let disposed = false
  const dispose = () => {
    if (disposed) return
    disposed = true
    ctx.disposeSync()
    ctx.assertClean()
    restoreGlobals()
  }
  cleanups.push(dispose)
  const start = (x = 5) => {
    listeners.get('touchstart')?.({ touches: [{ clientX: x, clientY: 0 }] })
    return (dx: number, dy = 0, { fingers = 1, cancelable = true } = {}) => {
      let prevented = false
      listeners.get('touchmove')?.({
        touches: Array.from({ length: fingers }, () => ({ clientX: x + dx, clientY: dy })),
        cancelable,
        preventDefault() { prevented = true },
      })
      return prevented
    }
  }
  return { actions, state, listeners, dispose, start, swipe({ x = 5, dx = 55, dy = 0 } = {}) {
    const move = start(x)
    move(dx, dy)
    move(dx, dy)
    listeners.get('touchend')?.()
  } }
}

test('drawer scrolling stays native even when a vertical gesture turns sideways', () => {
  const { actions, start } = fixture({ drawerOpen: true })
  const move = start(180)
  assert.equal(move(-9, 35), false)
  assert.equal(move(-80, 35), false)
  assert.deepEqual(actions, [])
})

test('the drawer ignores a right swipe until a new gesture starts', () => {
  const { actions, start } = fixture({ drawerOpen: true })
  assert.equal(start(180)(80), false)
  const right = start(180)
  assert.equal(right(18), false)
  assert.equal(right(-80), false)
  assert.deepEqual(actions, [])

  const left = start(180)
  assert.equal(left(8, 1), false)
  assert.equal(left(-50, 44), false)
  assert.deepEqual(actions, [])
  assert.equal(left(-80, 44), true)
  assert.deepEqual(actions, ['drawer'])
})

test('turning vertical, touch cancellation and a second finger each abandon a pending swipe', () => {
  const { actions, start, listeners } = fixture({ drawerOpen: true })
  const turn = start(180)
  assert.equal(turn(-18, 3), true)
  assert.equal(turn(-19, -40), false)
  assert.equal(turn(-80, -40), false)
  const cancel = start(180)
  assert.equal(cancel(-20), true)
  listeners.get('touchcancel')?.()
  assert.equal(cancel(-60), false)
  const pinch = start(180)
  assert.equal(pinch(-20), true)
  assert.equal(pinch(-60, 0, { fingers: 2 }), false)
  assert.equal(pinch(-80), false)
  assert.deepEqual(actions, [])
})

test('native scrolling cannot turn into navigation after move events stop being cancelable', () => {
  const { actions, start } = fixture({ drawerOpen: true })
  const move = start(180)
  assert.equal(move(-9, 35, { cancelable: false }), false)
  assert.equal(move(-70, 30, { cancelable: false }), false)
  const diagonal = start(180)
  assert.equal(diagonal(-12, 14, { cancelable: false }), false)
  assert.equal(diagonal(-90, 30), false)
  assert.deepEqual(actions, [])
})

test('the left edge tolerates jitter but rejects a deliberate left swipe until the next gesture', () => {
  const { actions, start } = fixture({ panel: null })
  const left = start(20)
  assert.equal(left(-13, 2), false)
  assert.equal(left(60), false)
  assert.deepEqual(actions, [])
  const right = start(20)
  assert.equal(right(-3, 2), false)
  assert.equal(right(0, 4), false)
  assert.equal(right(18, 4), true)
  assert.equal(right(55, 6), true)
  assert.deepEqual(actions, ['drawer'])
})

test('one swipe returns one Plugins level before returning to the conversation', () => {
  const { actions, state, swipe, dispose, listeners } = fixture()
  state.pages.push('bundle', 'row')
  swipe()
  assert.deepEqual(actions, ['back:row'])
  swipe()
  swipe()
  swipe()
  assert.deepEqual(actions, ['back:row', 'back:bundle', 'conversation', 'drawer'])
  dispose()
  assert.equal(listeners.size, 0)
})

test('compact plugin details use the native list button outside the detail, after any row breadcrumb', () => {
  const dom = new JSDOM(`<section data-plugin-panel><div data-plugin-body><div data-compact="true">
    <div class="a_detailPane"><div class="a_mobileBar"><button class="a_back"></button></div>
      <div><div data-plugin-row-detail><button class="b_crumb"></button></div></div>
    </div></div></div></section>`)
  cleanups.push(() => dom.window.close())
  const pluginPanel = dom.window.document.querySelector('section')!
  const { actions, swipe } = fixture({ pluginPanel })
  const clicks: string[] = []
  for (const node of pluginPanel.querySelectorAll('*')) {
    node.getClientRects = () => node.closest('[hidden]') ? [] : [{}]
    if (node.matches('button')) node.addEventListener('click', () => { clicks.push(node.className) })
  }
  swipe()
  const detail = pluginPanel.querySelector('[data-plugin-row-detail]')!
  detail.replaceChildren()
  detail.removeAttribute('data-plugin-row-detail')
  detail.setAttribute('data-plugin-detail', 'example')
  swipe()
  assert.deepEqual(clicks, ['b_crumb', 'a_back'])
  pluginPanel.querySelector('.a_detailPane')!.setAttribute('hidden', '')
  swipe()
  assert.deepEqual(actions, ['conversation'])
})

test('a touch screen on a computer keeps its own gestures', () => {
  const { actions, listeners, swipe } = fixture({ userAgent: MAC, drawerOpen: true })
  swipe()
  assert.equal(listeners.size, 0)
  assert.deepEqual(actions, [])
})

test('market detail uses its own return control and a modal blocks the gesture', () => {
  const { actions, state, swipe } = fixture({ history: 3, standalone: true })
  state.pages.push('market')
  state.overlay = true
  swipe()
  state.overlay = false
  state.missingButton = true
  swipe()
  state.missingButton = false
  state.disabled = true
  swipe()
  assert.deepEqual(actions, [])
  state.disabled = false
  swipe()
  assert.deepEqual(actions, ['back:market'])
})

test('Schedules detail uses the page Escape handler before the panel closes', () => {
  const { actions, state, swipe } = fixture({ panel: 'schedules' })
  state.pages.push('schedule')
  swipe()
  assert.deepEqual(actions, ['back:schedule'])
  swipe()
  assert.deepEqual(actions, ['back:schedule', 'conversation'])
})

test('the right edge opens tools once, leaving the middle and far edge of fullscreen tools alone', () => {
  const { actions, start, state } = fixture({ panel: null, standalone: true, history: 3 })
  assert.equal(start(369)(-80), false)
  const outward = start(370)
  assert.equal(outward(12), false)
  assert.equal(outward(-70), false)
  const inward = start(370)
  assert.equal(inward(-50), true)
  assert.equal(inward(-100), false)
  assert.equal(state.rightOpen, true)
  assert.equal(start(200)(80), false)
  assert.equal(start(385)(-80), false)
  assert.deepEqual(actions, ['rightbar'])
})

test('opening tools requires a current conversation and yields to panels and browser navigation', () => {
  const { state, start, actions } = fixture()
  assert.equal(start(385)(-60), false)
  state.panel = null
  state.session = undefined
  assert.equal(start(385)(-60), false)
  state.session = 'chat'
  state.history = 2
  assert.equal(start(385)(-60), false)
  assert.deepEqual(actions, [])
})

test('a pending edge swipe cannot toggle a different session or reverse a native sidebar change', () => {
  const { state, start, actions } = fixture({ panel: null })
  const changeSession = start(385)
  state.session = 'other'
  changeSession(-60)
  const open = start(385)
  state.rightOpen = true
  open(-60)
  const close = start(5)
  state.rightOpen = false
  close(60)
  const interrupted = start(385)
  state.overlay = true
  assert.equal(interrupted(-60), false)
  assert.deepEqual(actions, [])
})

test('drawer dismissal, right sidebar, and system history retain their priorities', () => {
  const system = fixture({ history: 2, drawerOpen: true })
  system.state.overlay = true
  system.swipe({ x: 180, dx: -55 })
  assert.deepEqual(system.actions, [])
  system.state.overlay = false
  system.swipe({ x: 180, dx: -55 })
  assert.equal(system.start()(55), false)
  assert.deepEqual(system.actions, ['drawer'])
  const chat = fixture({ panel: null, rightOpen: true })
  assert.equal(chat.start(21)(55), false)
  assert.equal(chat.start()(90, 46), false)
  assert.equal(chat.start()(-55), false)
  assert.deepEqual(chat.actions, [])
  chat.swipe()
  chat.swipe()
  assert.deepEqual(chat.actions, ['rightbar', 'drawer'])
})
