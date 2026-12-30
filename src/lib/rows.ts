import type { Context } from '@deepseek-ai/cordis'

export const ROWS_PATH = '/api/dsh-mobile-utilities.rows'
export const ROWS = ['full-sidebar', 'ios-top-clearance', 'swipe-back', 'composer-focus', 'composer-collapse'] as const
export type Row = typeof ROWS[number]

declare module '@deepseek-ai/cordis' {
  interface Context {
    mobileUtilities: { activate(row: Row): () => void }
  }
}

/** Reattach a still-enabled row when the user re-enables the package root. */
export function registerRow(row: Row) {
  return (ctx: Pick<Context, 'inject'>): void => {
    ctx.inject(['mobileUtilities'], (scope: Pick<Context, 'mobileUtilities' | 'effect'>) => {
      scope.effect(() => scope.mobileUtilities.activate(row), `mobile-utilities: ${row}`)
    })
  }
}
