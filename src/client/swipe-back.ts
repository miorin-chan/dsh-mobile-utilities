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
  // A browser tab with history behind it belongs to the system gesture.
  const standalone = (window.navigator as Navigator & { standalone?: boolean }).standalone === true
    || matchesMedia('(display-mode: standalone)', window)
  const backEnabled = standalone || window.history.length <= 1
  let start: { x: number; y: number; close: boolean } | null = null

  const frame = () => document.querySelector('[data-sidebar-drawer]')
  const drawerOpen = (el: Element) => !el.hasAttribute('data-sidebar-collapsed')
  // DSH marks the open session drawer as a modal. It is a swipe target,
  // while other visible dialogs and menus still take priority.
  const overlayOpen = () => [...document.querySelectorAll('[aria-modal="true"], [role="menu"]')]
    .some((element) => !element.matches('[data-shortcut-modal="sidebar"]') && visible(element))

  const back = (el: Element) => {
    if (drawerOpen(el)) {
      ctx.layout.toggleSidebar()
      return
    }
    if (ctx.layout.panelInfo.getSnapshot().activePanelId !== null) {
      const panel = el.querySelector('[data-global-panel]:not([data-global-panel="false"])')
      if (panel !== null && !backWithinPanel(panel)) ctx.layout.selectPanel(null)
      return
    }
    if (!el.hasAttribute('data-rightbar-collapsed')) {
      ctx.sidebarRight.toggleExpanded()
      return
    }
    ctx.layout.toggleSidebar()
  }

  const reset = () => { start = null }

  const onStart = (event: TouchEvent) => {
    reset()
    if (event.touches.length !== 1) return
    const el = frame()
    if (el === null || overlayOpen()) return
    const touch = event.touches[0]
    // An open drawer accepts dismissal from anywhere, in either direction.
    const close = drawerOpen(el)
    if (!close && (!backEnabled || touch.clientX > EDGE)) return
    start = { x: touch.clientX, y: touch.clientY, close }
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
    const travel = start.close ? Math.abs(dx) : dx
    // Yield the rest of a scroll or wrong-way edge swipe, even if it turns later.
    if (travel < -LOCK || dy > SLOP || (dy > LOCK && dy >= Math.abs(dx) * AXIS_RATIO)) {
      reset()
      return
    }
    if (travel <= LOCK || travel < dy * AXIS_RATIO) return
    event.preventDefault()
    if (travel >= DISTANCE) {
      const close = start.close
      reset()
      const el = frame()
      if (el !== null && drawerOpen(el) === close && !overlayOpen()) back(el)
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
