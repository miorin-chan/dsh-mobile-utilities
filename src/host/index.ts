import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-connection'
import { createLatestSseResponse, registerFetchRoute } from '@miorin/dsh-http-bridge/host'
import { ROWS_PATH, type Row } from '../lib/rows.js'

/** Publish only this bundle's active subpaths, including rows mounted after the Client connects. */
export function apply(ctx: Pick<Context, 'inject' | 'provide'>): void {
  const active = new Map<Row, symbol>()
  const listeners = new Set<() => void>()
  const notify = () => { for (const listener of listeners) listener() }
  ctx.provide('mobileUtilities', {
    activate(row: Row) {
      const token = Symbol(row)
      active.set(row, token)
      notify()
      return () => {
        if (active.get(row) !== token) return
        active.delete(row)
        notify()
      }
    },
  })
  ctx.inject(['connection'], (scope: Pick<Context, 'connection' | 'effect'>) => {
    registerFetchRoute(scope, {
      path: ROWS_PATH,
      methods: ['GET'],
      requestBody: 'buffered',
      description: 'mobile-utilities: active rows',
      handle: (_request, { signal }) => createLatestSseResponse({
        getFrame: () => ({ data: JSON.stringify([...active.keys()]) }),
        subscribe(listener) {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
      }, { signal }),
    })
  })
}
