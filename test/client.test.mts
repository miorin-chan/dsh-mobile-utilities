import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { Context } from '@deepseek-ai/cordis'
import { installDomEnvironment, loadClientBundle } from '@miorin/dsh-plugin-test-kit'
import * as host from '../index.js'
import { ROWS, ROWS_PATH } from '../lib/rows.js'

const pkg = '@miorin/dsh-mobile-utilities'
const { plugin } = loadClientBundle(new URL('../client.js', import.meta.url), { expectedId: pkg })
const rows = JSON.parse(readFileSync(new URL('../atlas/settings.json', import.meta.url), 'utf8')).items

test('the five Atlas switches resolve to the corresponding Host and Client rows', async () => {
  const patch = readFileSync(new URL('../cordis.patch.yml', import.meta.url), 'utf8')
  const ids = ['dsh-mobile-full-sidebar', 'dsh-ios-top-clearance', 'dsh-swipe-back', 'dsh-mobile-composer-focus', 'dsh-mobile-composer-collapse']
  assert.deepEqual(Object.keys(plugin.features), ROWS)
  assert.deepEqual(rows.map(row => row.id), ['surface', ...ROWS])
  for (const [i, id] of ROWS.entries()) {
    const item = rows[i + 1]
    assert.equal(item.row, `./${id}`)
    assert.deepEqual(item.options.find(option => option.id === 'on').requires, [{ item: `${pkg}#surface`, option: 'on' }])
    assert.deepEqual(item.flags.platforms, ['mobile'])
    assert.equal(!!item.flags.workflowImpact, id.startsWith('composer-'))
    const block = patch.split('    - id: ').find(block => block.startsWith(`${ids[i]}\n`))
    assert.ok(block?.includes(`name: '${pkg}/${id}'`))
    assert.equal(block.includes('disabled: true'), id.startsWith('composer-'))
    const ctx = new Context()
    const registrations = new Set<string>()
    ctx.provide('mobileUtilities', { activate(row: string) {
      registrations.add(row)
      return () => { registrations.delete(row) }
    } })
    const row = ctx.use(await import(`${pkg}/${id}`))
    await row
    assert.deepEqual([...registrations], [id])
    await row.dispose()
    assert.equal(registrations.size, 0)
    await ctx.fiber.dispose()
  }
})

function setGlobal(t, name: string, value: unknown) {
  const before = Object.getOwnPropertyDescriptor(globalThis, name)
  Object.defineProperty(globalThis, name, { value, configurable: true })
  t.after(() => {
    if (before) Object.defineProperty(globalThis, name, before)
    else Reflect.deleteProperty(globalThis, name)
  })
}

const phone = { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) Mobile/15E148', standalone: true }

test('the root opens no connection outside phones', async t => {
  setGlobal(t, 'navigator', { userAgent: 'Mozilla/5.0 (iPad; CPU OS 18_2 like Mac OS X) Mobile/15E148' })
  const requests = t.mock.fn()
  setGlobal(t, '__DSH_TRANSPORT__', { fetch: requests })
  const client = new Context()
  await client.use(plugin)
  assert.equal(requests.mock.callCount(), 0)
  await client.fiber.dispose()
})

test('live Host toggles change only the matching Client scope and release the stream on disposal', async t => {
  const server = new Context()
  const client = new Context()
  const dom = installDomEnvironment({ fromUrl: import.meta.url })
  const styles = () => [...dom.document.head.querySelectorAll('style')]
  let route
  let signal
  server.provide('connection', { fetch: { register(entry) {
    route = entry
    return () => { route = undefined }
  } } })
  setGlobal(t, 'navigator', phone)
  setGlobal(t, '__DSH_TRANSPORT__', { fetch(path, init) {
    assert.equal(path, ROWS_PATH)
    assert.equal(path, route.path)
    signal = init.signal
    return route.fetch(new Request(`http://localhost${path}`, init))
  } })
  t.after(async () => {
    await client.fiber.dispose()
    await server.fiber.dispose()
    dom.restore()
  })
  const sidebar = server.use(await import(`${pkg}/full-sidebar`))
  await sidebar
  const root = server.use(host)
  await root
  const page = client.use(plugin)
  await page
  await setImmediate()
  const [original] = styles()
  assert.equal(styles().length, 1)
  assert.match(original.textContent, /data-sidebar-drawer/)
  const clearance = server.use(await import(`${pkg}/ios-top-clearance`))
  await clearance
  await setImmediate()
  assert.equal(styles().length, 2)
  assert.ok(styles()[0] === original)
  await sidebar.dispose()
  await setImmediate()
  assert.equal(styles().length, 1)
  assert.match(styles()[0].textContent, /padding-top: 16px/)
  await page.dispose()
  assert.equal(styles().length, 0)
  assert.ok(signal.aborted)
  await root.dispose()
  assert.equal(route, undefined)
  await clearance.dispose()
})

test('corrupt snapshots cannot partially switch features or activate arbitrary keys', async t => {
  const dom = installDomEnvironment({ fromUrl: import.meta.url })
  const client = new Context()
  let stream
  setGlobal(t, 'navigator', phone)
  setGlobal(t, '__DSH_TRANSPORT__', { fetch: async () => new Response(new ReadableStream({
    start(controller) { stream = controller },
  }), { headers: { 'content-type': 'text/event-stream' } }) })
  t.after(async () => {
    await client.fiber.dispose()
    dom.restore()
  })
  await client.use(plugin)
  async function emit(data: string) {
    stream.enqueue(new TextEncoder().encode(`data: ${data}\n\n`))
    await setImmediate()
  }
  await emit('["full-sidebar","full-sidebar"]')
  const original = dom.document.querySelector('style')
  assert.ok(original)
  for (const data of ['{', 'null', '["__proto__"]', '["ios-top-clearance",1]']) {
    await emit(data)
    assert.equal(dom.document.querySelectorAll('style').length, 1)
    assert.ok(dom.document.querySelector('style') === original)
  }
  await emit('[]')
  assert.ok(!dom.document.querySelector('style'))
})
