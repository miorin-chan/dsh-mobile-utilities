import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createTestContext, loadClientBundle } from '@miorin/dsh-plugin-test-kit'

const bundle = loadClientBundle(new URL('../client.js', import.meta.url), {
  expectedId: '@miorin/dsh-mobile-utilities',
})

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1'
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15'

/**
 * Install a minimal fake `document` and the device's `navigator` for style-element tests without `jsdom`.
 * @returns The appended style elements and a descriptor restorer.
 */
function installStyleDocument(userAgent) {
  const styles = []
  const prevDocument = Object.getOwnPropertyDescriptor(globalThis, 'document')
  const prevNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  Object.defineProperty(globalThis, 'navigator', { value: { userAgent }, configurable: true, writable: true })
  Object.defineProperty(globalThis, 'document', {
    value: {
      createElement() {
        const element = {
          dataset: {},
          textContent: '',
          remove() {
            const at = styles.indexOf(element)
            if (at >= 0) styles.splice(at, 1)
          },
        }
        return element
      },
      head: {
        appendChild(element) {
          styles.push(element)
        },
      },
    },
    configurable: true,
    writable: true,
  })
  return {
    styles,
    restore() {
      if (prevDocument !== undefined) Object.defineProperty(globalThis, 'document', prevDocument)
      else Reflect.deleteProperty(globalThis, 'document')
      if (prevNavigator !== undefined) Object.defineProperty(globalThis, 'navigator', prevNavigator)
      else Reflect.deleteProperty(globalThis, 'navigator')
    },
  }
}

test('widens the drawer on a phone and leaves wide layouts alone', async (t) => {
  const doc = installStyleDocument(IPHONE)
  const ctx = createTestContext()
  t.after(async () => {
    try {
      await ctx.dispose()
    } finally {
      doc.restore()
    }
  })

  bundle.plugin.features['full-sidebar'].apply(ctx)
  assert.equal(bundle.id, '@miorin/dsh-mobile-utilities')
  assert.equal(doc.styles.length, 1)
  const css = doc.styles[0].textContent
  assert.match(css, /\[data-sidebar-drawer\] > \[data-sidebar-mask\] \+ \*/)
  assert.match(css, /\[data-sidebar-drawer\] \[data-slot='sidebar'\] > \[role='dialog'\]/)
  assert.match(css, /width: 100% !important/)
  assert.match(css, /transition-property: --dsh-scrollbar-thumb, --dsh-scrollbar-thumb-hover !important/)
  assert.match(css, /\[data-sidebar-drawer\] \[data-sidebar-mask\]/)
  assert.match(css, /opacity: 0 !important/)
  assert.match(css, /transition: none !important/)
  assert.doesNotMatch(css, /:has\(/, 'avoid WebKit :has() invalidation during the drawer transition')
  assert.doesNotMatch(css, /@media/, 'the host drawer marker, not a width query, scopes the rule')
  assert.equal(ctx.activeEffectCount, 1)

  await ctx.dispose()
  ctx.assertClean()
  assert.equal(doc.styles.length, 0, 'unloading removes the style')
})

test('a computer keeps the native drawer even in a narrow window', (t) => {
  const doc = installStyleDocument(MAC)
  t.after(() => { doc.restore() })
  const ctx = createTestContext()
  bundle.plugin.features['full-sidebar'].apply(ctx)
  assert.equal(doc.styles.length, 0)
  assert.equal(ctx.activeEffectCount, 0)
})
