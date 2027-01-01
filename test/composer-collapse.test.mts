import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  assertEightLocaleParity,
  createTestContext,
  installDomEnvironment,
  loadClientBundle,
} from '@miorin/dsh-plugin-test-kit'

const { plugin: { features: { 'composer-collapse': plugin } } } = loadClientBundle(new URL('../client.js', import.meta.url), {
  expectedId: '@miorin/dsh-mobile-utilities',
})

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1'
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15'

/** A test context paired with a minimal document style target on the given device. */
function fakeContext(t, userAgent) {
  const styles = []
  let styleRemoved = false
  const prevDocument = globalThis.document
  const prevNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  Object.defineProperty(globalThis, 'navigator', { value: { userAgent }, configurable: true, writable: true })
  globalThis.document = {
    createElement(tag) {
      return {
        tag,
        dataset: {},
        textContent: '',
        remove() {
          styleRemoved = true
        },
      }
    },
    head: {
      appendChild(element) {
        styles.push(element)
      },
    },
  }
  t.after(() => {
    if (prevDocument === undefined) delete globalThis.document
    else globalThis.document = prevDocument
    if (prevNavigator === undefined) Reflect.deleteProperty(globalThis, 'navigator')
    else Object.defineProperty(globalThis, 'navigator', prevNavigator)
  })
  const ctx = createTestContext({ activeLocale: 'zh' })
  return { ctx, styles, styleRemoved: () => styleRemoved }
}

test('declares the services it injects', () => {
  assert.ok(Array.isArray(plugin.inject), 'inject must be an array')
  assert.ok(plugin.inject.includes('locale'), 'the plugin registers locale labels')
  assert.ok(plugin.inject.includes('slots'), 'the plugin registers a composer slot entry')
})

test('registers locale labels, styles, and the composer dock on a phone, then releases them', t => {
  const { ctx, styles, styleRemoved } = fakeContext(t, IPHONE)
  plugin.apply(ctx)

  assert.equal(ctx.get('mobileComposerCollapse')?.version, 1, 'the first send can detect the capsule before dock mount')
  assert.ok(ctx.locale.hasNamespace('dsh-mobile-composer-collapse'), 'locale labels are registered under the plugin id')
  const labels = ctx.locale.getNamespace('dsh-mobile-composer-collapse')
  assertEightLocaleParity(labels)
  assert.equal(styles.length, 1, 'one plugin stylesheet is mounted')
  assert.match(styles[0].textContent, /data-dsh-mcc-state/, 'the stylesheet targets the collapse state')
  assert.match(styles[0].textContent, /data-dsh-mcc-collapsible/, 'the stylesheet collapses only the marked blocks')
  assert.match(styles[0].textContent, /dsh-mcc-preview/, 'the stylesheet styles the flat input preview')
  assert.match(styles[0].textContent, /data-dsh-mcc-keyboard/, 'the stylesheet shrinks the transcript above the keyboard')
  assert.match(styles[0].textContent, /transition:/, 'the stylesheet carries transitions')
  assert.equal(labels?.zh.expand, '展开输入框')
  assert.deepEqual(ctx.slots.get('conversation.composer.dock')?.options, {
    name: 'conversation.composer.dock',
    id: 'dsh-mobile-composer-collapse',
    order: 40,
    locale: 'dsh-mobile-composer-collapse',
  })

  ctx.disposeSync()
  assert.equal(ctx.get('mobileComposerCollapse'), undefined)
  assert.equal(ctx.locale.hasNamespace('dsh-mobile-composer-collapse'), false, 'disposing removes the locale namespace')
  assert.equal(ctx.slots.has('conversation.composer.dock'), false, 'disposing removes the slot entry')
  assert.equal(styleRemoved(), true, 'disposing removes the stylesheet')
  ctx.assertClean()
})

test('a computer keeps the native composer', t => {
  const { ctx, styles } = fakeContext(t, MAC)
  plugin.apply(ctx)
  assert.equal(ctx.get('mobileComposerCollapse'), undefined)
  assert.equal(styles.length, 0)
  assert.equal(ctx.slots.has('conversation.composer.dock'), false)
  assert.equal(ctx.activeEffectCount, 0)
})

test('only a trusted edit in this conversation can bypass background dismissal', t => {
  const dom = installDomEnvironment({
    fromUrl: import.meta.url,
    html: `<div data-conversation-content>
      <div data-composer-seat></div>
      <button data-dsh-composer-edit><span>Insert</span></button>
      <button>Other</button>
      <div data-conversation-content><button data-dsh-composer-edit>Nested</button></div>
    </div>`,
  })
  t.after(() => dom.restore())
  const seat = document.querySelector('[data-composer-seat]')
  const [local, other, nested] = document.querySelectorAll('button')
  const collapse = t.mock.fn()
  // Capture the listener so the test can distinguish trusted input from script clicks.
  const add = t.mock.method(document, 'addEventListener')
  const dispose = plugin.__test.bindExpandedInteractions(seat, document, collapse, () => false)
  t.after(dispose)
  const onClick = add.mock.calls.find(call => call.arguments[0] === 'click').arguments[1]
  const click = (target, isTrusted = true) => {
    const event = {
      type: 'click', target, isTrusted, prevented: false, stopped: false,
      preventDefault() { this.prevented = true },
      stopPropagation() { this.stopped = true },
    }
    const before = collapse.mock.callCount()
    onClick(event)
    return { prevented: event.prevented, stopped: event.stopped, collapses: collapse.mock.callCount() - before }
  }

  const background = { prevented: true, stopped: true, collapses: 1 }
  assert.deepEqual(click(local.firstChild), { prevented: false, stopped: false, collapses: 0 })
  assert.deepEqual(click(other), background)
  assert.deepEqual(click(nested), background)
  assert.deepEqual(click(local, false), background)
  seat.innerHTML = '<span data-voice-activity></span>'
  assert.deepEqual(click(local), { prevented: true, stopped: true, collapses: 0 })
})

test('expanded interactions collapse normally, yet keep composer open during voice activity', () => {
  class FakeElement {
    constructor(opts = {}) {
      this.matchesVoice = Boolean(opts.voice)
      this.matchesOverlay = Boolean(opts.overlay)
      this.matchesNonCollapsing = Boolean(opts.nonCollapsing)
      this.containsTarget = Boolean(opts.contains)
    }
    querySelector(selector) {
      if (selector === '[data-voice-activity]') return this.matchesVoice ? this : null
      return null
    }
    closest(selector) {
      if (selector.includes('[role="dialog"]') && this.matchesOverlay) return this
      if (selector.includes('[data-composer-card]') && this.matchesNonCollapsing) return this
      return null
    }
    contains(target) {
      return this.containsTarget || target === this
    }
    addEventListener(type, fn) { this.listeners.set(type, fn) }
    removeEventListener(type, fn) { if (this.listeners.get(type) === fn) this.listeners.delete(type) }
    listeners = new Map()
  }

  const prevElement = globalThis.Element
  globalThis.Element = FakeElement
  try {
    const docListeners = new Map()
    const doc = {
      addEventListener(type, fn, capture) { docListeners.set(`${type}:${capture}`, fn) },
      removeEventListener(type, fn, capture) {
        if (docListeners.get(`${type}:${capture}`) === fn) docListeners.delete(`${type}:${capture}`)
      },
    }
    const makeEvent = (extra = {}) => ({
      prevented: false,
      stopped: false,
      defaultPrevented: false,
      preventDefault() { this.prevented = true; this.defaultPrevented = true },
      stopPropagation() { this.stopped = true },
      ...extra,
    })

    const seat = new FakeElement({ voice: false })
    let collapsed = 0
    const dispose = plugin.__test.bindExpandedInteractions(seat, doc, () => { collapsed += 1 }, () => false)
    const onClick = docListeners.get('click:true')
    const onKeyDown = seat.listeners.get('keydown')

    assert.equal(plugin.__test.shouldCollapseOnMaskClick(seat), true)
    const escNormal = makeEvent({ key: 'Escape' })
    onKeyDown(escNormal)
    assert.equal(escNormal.prevented, true)
    assert.equal(escNormal.stopped, true)
    assert.equal(collapsed, 1)

    const outsideNormal = makeEvent({ target: new FakeElement() })
    onClick(outsideNormal)
    assert.equal(outsideNormal.prevented, true)
    assert.equal(outsideNormal.stopped, true)
    assert.equal(collapsed, 2)

    seat.matchesVoice = true
    assert.equal(plugin.__test.shouldCollapseOnMaskClick(seat), false)

    const escVoice = makeEvent({ key: 'Escape' })
    onKeyDown(escVoice)
    assert.equal(escVoice.prevented, false, 'voice controls receive Escape while active')
    assert.equal(escVoice.stopped, false, 'Escape propagates to document-level voice listeners')
    assert.equal(collapsed, 2)

    const outsideVoice = makeEvent({ target: new FakeElement() })
    onClick(outsideVoice)
    assert.equal(outsideVoice.prevented, true, 'outside click is swallowed behind active voice row')
    assert.equal(outsideVoice.stopped, true, 'outside click does not trigger background controls')
    assert.equal(collapsed, 2)

    const overlayClick = makeEvent({ target: new FakeElement({ overlay: true }) })
    onClick(overlayClick)
    assert.equal(overlayClick.prevented, false)
    assert.equal(overlayClick.stopped, false)
    assert.equal(collapsed, 2)

    seat.matchesVoice = false
    assert.equal(plugin.__test.shouldCollapseOnMaskClick(seat), true)
    dispose()
    assert.equal(docListeners.size, 0)
    assert.equal(seat.listeners.size, 0)
  } finally {
    if (prevElement === undefined) delete globalThis.Element
    else globalThis.Element = prevElement
  }
})

test('expanded composer resize button stays interactive inside the card while mask clicks still collapse', t => {
  const dom = installDomEnvironment({
    fromUrl: import.meta.url,
    html: `<div data-conversation-content>
      <div data-composer-seat data-dsh-mcc-state="expanded">
        <div data-composer-card data-composer-expanded data-composer-expandable>
          <div class="draft">
            <div data-input-scroll><div data-composer-input contenteditable="true"></div></div>
            <button type="button" aria-label="Collapse composer" aria-expanded="true"></button>
          </div>
        </div>
      </div>
      <div class="background"></div>
    </div>`,
  })
  t.after(() => dom.restore())
  const seat = document.querySelector<HTMLElement>('[data-composer-seat]')!
  const resizeButton = seat.querySelector<HTMLButtonElement>('button[aria-expanded="true"]')!
  const background = document.querySelector<HTMLElement>('.background')!
  const collapse = t.mock.fn()
  const dispose = plugin.__test.bindExpandedInteractions(seat, document, collapse, () => false)
  t.after(dispose)

  const resizeClick = new dom.window.MouseEvent('click', { bubbles: true, cancelable: true })
  resizeButton.dispatchEvent(resizeClick)
  assert.equal(resizeClick.defaultPrevented, false)
  assert.equal(collapse.mock.callCount(), 0)

  const bgClick = new dom.window.MouseEvent('click', { bubbles: true, cancelable: true })
  background.dispatchEvent(bgClick)
  assert.equal(bgClick.defaultPrevented, true)
  assert.equal(collapse.mock.callCount(), 1)
})
