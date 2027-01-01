// Run in default-workspace after building the plugins listed in docs/README.md.
import assert from 'node:assert/strict'
import { appendFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { fixtureText, sendMessage } from '../../../packages/dsh-plugin-shots/dist/index.js'
import { runDisposableWebProfile } from '../../../tools/dsh-web-drive/lib/harness.mts'
import { byLabel, bySel, dismissWelcomeNotice, selectTextRange, type Page } from '../../../tools/dsh-web-drive/lib/page.mts'

interface Frame {
  readonly phase: string
  readonly state?: string
  readonly gap?: number
  readonly topGap?: number
  readonly previewHeight?: number
  readonly visible: boolean
  readonly seatHeight: number
  readonly cardTransform: string
  readonly focused: boolean
  readonly flightTop: number | null
  readonly bubbleTop: number | null
}

// Sample after all animation callbacks, so each measurement describes what the browser paints.
const record = `(() => {
  const frames = window.__composerFrames = []
  const observe = () => {
    if (window.__composerFrames !== frames) return
    const observer = new ResizeObserver(() => {
      observer.disconnect()
      const view = document.querySelector('[data-conversation-variant="main"]')
      const seat = view.querySelector('[data-composer-seat]')
      const card = seat.querySelector('[data-composer-card]')
      const preview = seat.querySelector('.dsh-mcc-preview')
      const box = preview?.getBoundingClientRect()
      const dock = seat.querySelector('[data-composer-dock]').getBoundingClientRect()
      const bounds = seat.getBoundingClientRect()
      const flight = document.querySelector('.dsh-fmm-box')
      const bubble = view.querySelector('[data-message-bubble]')
      frames.push({
        phase: view.dataset.contentPhase, state: seat.dataset.dshMccState,
        gap: box && dock.top - box.bottom, topGap: box && box.top - bounds.top,
        previewHeight: box?.height, seatHeight: bounds.height,
        visible: !!preview && preview.checkVisibility({ opacityProperty: true, visibilityProperty: true }),
        cardTransform: card.style.transform, focused: card.contains(document.activeElement),
        flightTop: flight?.querySelector('.dsh-fmm-text') ? flight.getBoundingClientRect().top : null,
        bubbleTop: bubble?.getBoundingClientRect().top ?? null,
      })
    })
    observer.observe(document.documentElement)
    requestAnimationFrame(observe)
  }
  requestAnimationFrame(observe)
})()`

const reply = 'Here is the reply for testing.'
const root = resolve(import.meta.dirname, '..')

function enableComposerRows(...rows: ('focus' | 'collapse')[]) {
  return async ({ home }: { home: string }) => {
    const patch = rows.map(row => `- id: dsh-mobile-composer-${row}\n  disabled: false\n`).join('')
    await appendFile(resolve(home, 'profiles/web/cordis.patch.yml'), patch)
  }
}

const ready = `!!document.querySelector('style[data-plugin="dsh-mobile-composer-collapse"]')`

async function verifyFirstMessage(page: Page) {
  await page.eval(record)
  await sendMessage(page, fixtureText().prompt)
  await page.waitFor(`document.body.innerText.includes(${JSON.stringify(reply)}) && !document.querySelector('.dsh-fmm-box')`)
  // Include frames after the animation has relinquished all inline styles.
  await wait(350)
  const frames = await page.eval(`(() => { const f = window.__composerFrames; delete window.__composerFrames; return f })()`) as Frame[]
  const active = frames.filter(frame => frame.phase === 'active')
  const flying = active.filter(frame => frame.flightTop !== null)
  assert.ok(frames.some(frame => frame.phase === 'hero'))
  assert.ok(active.length > 0)
  for (const frame of active) {
    assert.equal(frame.state, 'collapsed')
    assert.ok(frame.gap !== undefined && Math.abs(frame.gap) < 1, `gap above status strip: ${frame.gap}px`)
    assert.ok(frame.topGap !== undefined && Math.abs(frame.topGap) < 1, `unexpected space above the preview: ${frame.topGap}px`)
    assert.equal(frame.previewHeight, 40)
    assert.equal(frame.visible, true, 'the preview stays visible from the first active frame')
    assert.equal(frame.cardTransform, '', 'the real card never flies over the preview')
    assert.equal(frame.focused, false, 'the hidden composer releases focus')
  }
  assert.ok(flying.length >= 8, 'the first message still flies')
  const landing = flying.at(-1)!
  assert.ok(flying[0].flightTop! > landing.flightTop! + 20, 'the text travels up from the hero')
  assert.ok(landing.bubbleTop !== null && Math.abs(landing.flightTop! - landing.bubbleTop) < 1, 'the text reaches the bubble')
  assert.equal(active.at(-1)!.flightTop, null)
  return { flightFrames: flying.length, first: active[0].gap, last: active.at(-1)!.gap, seat: active.at(-1)!.seatHeight }
}

const focused = `document.activeElement.matches('[data-composer-input]')`
const state = `document.querySelector('[data-composer-seat]')?.dataset.dshMccState`

async function tap(page: Page, target: string) {
  // Wait for the turn tail to settle before computing the touch coordinates.
  await page.waitFor(`(async () => {
    const button = ${target}
    if (!button) return false
    const { x, y, width, height } = button.getBoundingClientRect()
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    return button.contains(document.elementFromPoint(x + width / 2, y + height / 2))
  })()`)
  const point = await page.center(target)
  assert.ok(point, 'the action is visible')
  await page.session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] })
  await page.session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
}

async function verifyQuoteAndRestore(page: Page) {
  await selectTextRange(page, 'Here', 'reply', { selector: '[data-chat-flow]' })
  await tap(page, byLabel('引用文本'))
  const hasQuote = `document.querySelector('[data-composer-quote]')?.textContent.includes('Here is the reply')`
  await page.waitFor(hasQuote)
  assert.equal(await page.eval(`${state} === 'expanded' && ${focused}`), true, 'a single tap expands and focuses the editor')
  await page.waitFor(`!document.querySelector('[data-dsh-mcc-clip]')`)
  await page.session.send('Input.insertText', { text: 'draft-check' })
  await page.waitFor(`document.querySelector('[data-composer-input]')?.textContent.includes('draft-check')`)
  await page.key('Escape')
  const preview = `document.querySelector('.dsh-mcc-preview')?.textContent.includes('draft-check')`
  await page.waitFor(`${state} === 'collapsed' && ${preview}`)
  await page.eval(`window.__beforeComposerReload = true`)
  await page.reload()
  await page.waitFor(`!window.__beforeComposerReload && ${hasQuote} && ${preview}`)
  assert.equal(await page.eval(`${state} === 'collapsed' && !${focused}`), true, 'restoring the same draft keeps reading mode')
}

for (const [theme, width, height] of [['light', 390, 844], ['dark', 320, 700]] as const) {
  test(`first message, quote and draft restore (${theme}, ${width}px)`, () => runDisposableWebProfile({
    prefix: 'dsh-mobile-composer-',
    plugins: [root, resolve(root, '../dsh-first-message-motion')],
    theme,
    viewport: { width, height, mobile: true, deviceScaleFactor: 2 },
    environment: { model: { reply, replyDelayMs: 500 }, seed: enableComposerRows('collapse') },
  }, async ({ page }) => {
    await dismissWelcomeNotice(page)
    await page.waitFor(ready)
    const geometry = await verifyFirstMessage(page)
    await verifyQuoteAndRestore(page)
    console.log(theme, width, geometry)
  }))
}

// The same draft writer calls focus in both cases. Only an actual tap should open the keyboard.
test('delayed fill, suggestion tap and caret', () => runDisposableWebProfile({
  prefix: 'dsh-mobile-suggestions-',
  plugins: [root, resolve(root, '../dsh-next-actions')],
  viewport: { width: 390, height: 844, mobile: true, deviceScaleFactor: 2 },
  environment: {
    model: { reply },
    async seed(fixture) {
      await enableComposerRows('collapse', 'focus')(fixture)
      // The mock model calls named tools directly. Use DSH's native tool registry for this scenario.
      await appendFile(resolve(fixture.home, 'profiles/web/cordis.patch.yml'),
        '- id: agent-preset-registry\n  config:\n    default: standard\n    legacyEnabled: true\n')
    },
  },
}, async ({ page }) => {
  await dismissWelcomeNotice(page)
  await page.waitFor(ready)
  const suggestions = [{ label: 'First', prompt: 'Background draft' }, { label: 'Second', prompt: 'Edit this draft' }]
  await sendMessage(page, `!tool suggest_next_actions ${JSON.stringify({ context: 'Continue?', suggestions })}`)
  await page.waitFor(`document.body.innerText.includes(${JSON.stringify(reply)}) && document.querySelectorAll('.dshna-chip').length === 2`)
  await page.eval(`setTimeout(() => document.querySelector('.dshna-chip').click(), 0)`)
  await page.waitFor(`document.querySelector('.dsh-mcc-preview')?.textContent.includes('Background draft')`)
  assert.equal(await page.eval(`${state} === 'collapsed' && !${focused}`), true, 'a delayed fill stays collapsed')
  await tap(page, bySel('.dshna-chip[title="Edit this draft"]'))
  const text = `document.querySelector('[data-composer-input]').textContent`
  await page.waitFor(`${text} === 'Edit this draft'`)
  assert.equal(await page.eval(`${state} === 'expanded' && ${focused}`), true, 'a tap restores focus')
  await page.waitFor(`!document.querySelector('[data-dsh-mcc-clip]')`)

  // The card's context is still background. Only a suggestion edits the composer.
  await tap(page, bySel('.dshna-head'))
  await page.waitFor(`${state} === 'collapsed' && !${focused}`)
  await tap(page, bySel('.dsh-mcc-preview'))
  await page.waitFor(`${state} === 'expanded' && ${focused} && !document.querySelector('[data-dsh-mcc-clip]')`)
  await page.eval(`{
    window.__editorBlurred = false
    document.activeElement.addEventListener('blur', () => { window.__editorBlurred = true }, { once: true })
  }`)
  for (const { prompt } of suggestions) {
    await tap(page, bySel(`.dshna-chip[title="${prompt}"]`))
    await page.waitFor(`${state} === 'collapsed' || ${text} === ${JSON.stringify(prompt)}`)
    assert.equal(await page.eval(`${state} === 'expanded' && ${focused}`), true, `tapping ${prompt} keeps editing`)
    assert.equal(await page.eval(text), prompt)
  }
  await page.session.send('Input.insertText', { text: '!' })
  await page.waitFor(`${text} === 'Edit this draft!'`)
  await tap(page, bySel('.dshna-chip[title="Background draft"]'))
  const edited = 'Edit this draft!\n\nBackground draft'
  await page.waitFor(`${text} === ${JSON.stringify(edited)}`)
  assert.equal(await page.eval('window.__editorBlurred'), false, 'changing suggestions never blurs the editor')

  await page.key('Escape')
  await page.waitFor(`document.activeElement.matches('.dsh-mcc-preview')`)
  const retained = await page.eval(`new Promise(resolve => setTimeout(() => {
    const preview = document.activeElement
    document.querySelector('.dshna-chip[title="Edit this draft"]').click()
    resolve(document.activeElement === preview)
  }, 0))`)
  assert.equal(retained, true, 'a fill during collapse must not take focus from the preview')
  await page.waitFor(`document.querySelector('.dsh-mcc-preview')?.textContent.endsWith('Edit this draft')`)
  await tap(page, bySel('.dsh-mcc-preview'))
  await page.waitFor(`${state} === 'expanded' && ${focused}`)
  assert.equal(await page.eval(text), `${edited}\n\nEdit this draft`)
}))
