import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import { isPhone } from '@miorin/dsh-client-micro-ui/device'
import { matchesMedia } from '@miorin/dsh-client-micro-ui/media'

export const inject = ['layout', 'sidebarRight'] satisfies (keyof Context)[]
type PluginContext = Pick<Context, (typeof inject)[number] | 'effect'>

const EDGE = 20
const DISTANCE = 50
const SLOP = 45
const LOCK = 8
const AXIS_RATIO = 1.5

type Swipe = 'close-drawer' | 'open-drawer' | 'back-panel' | 'open-tools' | 'close-tools'

const PLUGIN_DETAIL = '[data-plugin-detail], [data-plugin-row-detail], [data-plugin-item-detail], [data-plugin-section-detail], [data-market-detail]'
// The shipped Plugins page has no back service. Match its own button within the
// appropriate view by CSS module local name, independent of build hash and locale.
const PLUGIN_CRUMB = 'button:is([class$="_crumb"], [class*="_crumb "])'
// MyPluginsWorkspace places the compact list control above the whole detail pane.
const PLUGIN_LIST_BACK = '[data-compact="true"] :is([class$="_mobileBar"], [class*="_mobileBar "]) > button'

function visible(element: Element): boolean {
  return element.getClientRects().length > 0 && window.getComputedStyle(element).visibility === 'visible'
}

/** Handle a nested page, including one whose return control is temporarily unavailable. */
function backWithinPanel(panel: Element): boolean {
  const plugins = panel.querySelector('[data-plugin-panel]')
  if (plugins !== null) {
    const detail = [...plugins.querySelectorAll(PLUGIN_DETAIL)].find(visible)
    const button = detail?.querySelector<HTMLButtonElement>(PLUGIN_CRUMB)
      ?? plugins.querySelector<HTMLButtonElement>(PLUGIN_LIST_BACK)
      ?? plugins.querySelector<HTMLButtonElement>(`[data-plugin-body] > [role="tabpanel"] > :first-child > ${PLUGIN_CRUMB}`)
    if (button !== null && visible(button)) {
      if (!button.matches(':disabled, [aria-disabled="true"]') && !button.closest('[inert], [aria-hidden="true"]')) {
        button.click()
      }
      return true
    }
    return detail !== undefined
  }

  // Schedules already treats Escape as return from a task or its create form.
  // It only consumes that key while handling a nested view.
  const schedules = panel.querySelector('[data-testid="task-manager-page"]')
  if (schedules === null) return false
  const detail = schedules.querySelector('aside[tabindex="-1"]')
  if (detail === null || !visible(detail)) return false
  detail.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  return true
}

export function apply(ctx: PluginContext): void {
  if (!isPhone(window.navigator)) return
  const standalone = (window.navigator as Navigator & { standalone?: boolean }).standalone === true
    || matchesMedia('(display-mode: standalone)', window)

  const frame = () => document.querySelector('[data-sidebar-drawer]')
  const drawerOpen = (el: Element) => !el.hasAttribute('data-sidebar-collapsed')
  // DSH marks the open session drawer as a modal. It is a swipe target,
  // while other visible dialogs and menus still take priority.
  const overlayOpen = () => [...document.querySelectorAll('[aria-modal="true"], [role="menu"]')]
    .some((element) => !element.matches('[data-shortcut-modal="sidebar"]') && visible(element))

  const gesture = (el: Element, x: number, y: number) => {
    const rightEdge = x >= window.innerWidth - EDGE
    const atEdge = x <= EDGE || rightEdge
    // History can grow while the plugin is running. Reserve both edges for the browser.
    if (atEdge && !standalone && window.history.length > 1) return null
    const drawer = drawerOpen(el)
    if (!atEdge && !drawer) return null

    const session = ctx.sidebarRight.mounted.getSnapshot()
    const panel = ctx.layout.panelInfo.getSnapshot().activePanelId
    let action: Swipe
    if (drawer) action = 'close-drawer'
    else if (rightEdge) {
      if (panel !== null || session === undefined || ctx.sidebarRight.isExpanded()) return null
      action = 'open-tools'
    } else if (panel !== null) action = 'back-panel'
    else {
      // Fullscreen tools do not reserve a grid column, even when expanded.
      action = ctx.sidebarRight.isExpanded() ? 'close-tools' : 'open-drawer'
    }
    return { x, y, session, panel, action }
  }

  const perform = (el: Element, action: Swipe) => {
    switch (action) {
      case 'close-drawer':
      case 'open-drawer':
        ctx.layout.toggleSidebar()
        break
      case 'open-tools':
      case 'close-tools':
        ctx.sidebarRight.toggleExpanded()
        break
      case 'back-panel': {
        const panel = el.querySelector('[data-global-panel]:not([data-global-panel="false"])')
        if (panel !== null && !backWithinPanel(panel)) ctx.layout.selectPanel(null)
        break
      }
    }
  }

  let start: ReturnType<typeof gesture> = null

  const reset = () => { start = null }

  const onStart = (event: TouchEvent) => {
    reset()
    if (event.touches.length !== 1) return
    const el = frame()
    if (el === null || overlayOpen()) return
    const touch = event.touches[0]
    start = gesture(el, touch.clientX, touch.clientY)
  }

  const onMove = (event: TouchEvent) => {
    if (start === null) return
    if (event.touches.length !== 1 || !event.cancelable) {
      reset()
      return
    }
    const touch = event.touches[0]
    const dx = touch.clientX - start.x
    const dy = Math.abs(touch.clientY - start.y)
    const travel = start.action === 'close-drawer' || start.action === 'open-tools' ? -dx : dx
    // Yield the rest of a scroll or wrong-way swipe, even if it turns later.
    if (travel < -LOCK || dy > SLOP || (dy > LOCK && dy >= Math.abs(dx) * AXIS_RATIO)) {
      reset()
      return
    }
    if (travel <= LOCK || travel < dy * AXIS_RATIO) return
    const el = frame()
    const current = el && gesture(el, start.x, start.y)
    if (!el || !current || current.action !== start.action || current.session !== start.session
        || current.panel !== start.panel || overlayOpen()) {
      reset()
      return
    }
    event.preventDefault()
    if (travel >= DISTANCE) {
      reset()
      perform(el, current.action)
    }
  }

  ctx.effect(() => {
    document.addEventListener('touchstart', onStart, { capture: true, passive: true })
    document.addEventListener('touchmove', onMove, { capture: true, passive: false })
    document.addEventListener('touchend', reset, { capture: true, passive: true })
    document.addEventListener('touchcancel', reset, { capture: true, passive: true })
    return () => {
      document.removeEventListener('touchstart', onStart, true)
      document.removeEventListener('touchmove', onMove, true)
      document.removeEventListener('touchend', reset, true)
      document.removeEventListener('touchcancel', reset, true)
    }
  }, 'dsh-mobile-swipe-back: edge swipe')
}
