import { byLabel, bySel, chatNode, clickControl, fixtureText, pointerAway, sendDraft, type Pilot } from '@miorin/dsh-plugin-shots'

const drawer = bySel('[data-shortcut-modal="sidebar"]')

export default {
  viewport: { width: 390, height: 844, mobile: true, deviceScaleFactor: 2 },
  locales: ['zh', 'en'],
  scenes: [{
    id: 'main',
    async capture(page, { locale, pick }) {
      const { prompt, reply, title } = fixtureText(locale)
      if (!await page.eval(`Boolean(${chatNode(reply)})`)) {
        await sendDraft(page, prompt)
        await page.waitFor(`Boolean(${chatNode(reply)}) && !(${byLabel(pick('停止', 'Stop'))}) && document.body.innerText.includes(${JSON.stringify(title)})`)
        await page.eval('document.activeElement instanceof HTMLElement && document.activeElement.blur()')
        await clickControl(page, byLabel(pick('打开侧边栏', 'Open sidebar')), 'Open sidebar')
      }
      await pointerAway(page)
      const witness = await page.waitFor(`(() => {
        const box = (${drawer})?.getBoundingClientRect()
        return box && box.left === 0 && box.width === innerWidth && (${drawer}).innerText.includes(${JSON.stringify(title)})
          ? { width: box.width, viewport: innerWidth } : false
      })()`)
      return { finder: 'document.documentElement', padding: 0, witness }
    },
  }],
} satisfies Pilot
