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
    drawerOpen: boolean
    rightOpen: boolean
    overlay: boolean
    pages: string[]
    disabled?: boolean
    missingButton?: boolean
  } = { panel, drawerOpen, rightOpen, overlay: false, pages: [] }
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
    hasAttribute: (name: string) => name === 'data-sidebar-collapsed' ? !state.drawerOpen : !state.rightOpen,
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
      navigator: { standalone, userAgent },
      matchMedia: () => ({ matches: false }),
      history: { length: history },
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
      sidebarRight: { toggleExpanded: () => { state.rightOpen = false; actions.push('rightbar') } },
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
  return { actions, state, listeners, dispose, swipe({ x = 5, dx = 55, dy = 0 } = {}) {
    listeners.get('touchstart')?.({ touches: [{ clientX: x, clientY: 0 }] })
    const event = { touches: [{ clientX: x + dx, clientY: dy }], cancelable: true, preventDefault() {} }
    listeners.get('touchmove')?.(event)
    listeners.get('touchmove')?.(event)
    listeners.get('touchend')?.()
  } }
}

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

test('drawer dismissal, right sidebar, and system history retain their priorities', () => {
  const system = fixture({ history: 2, drawerOpen: true })
  system.state.overlay = true
  system.swipe({ x: 180, dx: -55 })
  assert.deepEqual(system.actions, [])
  system.state.overlay = false
  system.swipe({ x: 180, dx: -55 })
  system.swipe()
  assert.deepEqual(system.actions, ['drawer'])
  const chat = fixture({ panel: null, rightOpen: true })
  chat.swipe({ x: 60 })
  chat.swipe({ dy: 70 })
  chat.swipe({ dx: -55 })
  assert.deepEqual(chat.actions, [])
  chat.swipe()
  chat.swipe()
  assert.deepEqual(chat.actions, ['rightbar', 'drawer'])
})
