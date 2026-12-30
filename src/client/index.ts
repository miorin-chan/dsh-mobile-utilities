import type { Context, Fiber } from '@deepseek-ai/cordis'
import { isPhone } from '@miorin/dsh-client-micro-ui/device'
import { subscribeSse } from '@miorin/dsh-http-bridge/client'
import { ROWS, ROWS_PATH, type Row } from '../lib/rows.js'
import * as fullSidebar from './full-sidebar.js'
import * as iosTopClearance from './ios-top-clearance.js'
import * as swipeBack from './swipe-back.js'
import * as composerFocus from './composer-focus.js'
import * as composerCollapse from './composer-collapse/index.js'

export const features = {
  'full-sidebar': fullSidebar,
  'ios-top-clearance': iosTopClearance,
  'swipe-back': swipeBack,
  'composer-focus': composerFocus,
  'composer-collapse': composerCollapse,
} satisfies Record<Row, { apply(ctx: Context): void }>

function readRows(data: string): Set<Row> | undefined {
  let value: unknown
  try { value = JSON.parse(data) } catch { return }
  if (!Array.isArray(value) || !value.every(id => typeof id === 'string' && Object.hasOwn(features, id))) return
  return new Set(value)
}

export function apply(ctx: Pick<Context, 'effect' | 'logger' | 'registry'>): void {
  if (!isPhone(navigator)) return
  ctx.effect(() => {
    const mounted = new Map<Row, Fiber>()
    let closed = false
    const subscription = subscribeSse(ROWS_PATH, {
      onEvent({ data }) {
        const rows = readRows(data)
        if (closed || !rows) return
        for (const row of ROWS) {
          const fiber = mounted.get(row)
          if (rows.has(row)) {
            if (!fiber) mounted.set(row, ctx.registry.use(features[row]))
          } else if (fiber) {
            mounted.delete(row)
            void fiber.dispose().catch(error => ctx.logger.error(error))
          }
        }
      },
    })
    // Cordis owns child fibers and disposes them with the parent.
    return () => {
      closed = true
      subscription.close()
    }
  }, 'mobile-utilities: active rows')
}
