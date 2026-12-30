/**
 * Browser half of `dsh-mobile-full-sidebar`.
 *
 * In DSH's narrow-screen drawer layout the left sidebar overlays the main
 * column as an absolutely positioned drawer. The host still sizes it from the
 * stored sidebar preference (280px by default), capped at viewport - 48px, so
 * a phone leaves a strip of the conversation visible behind the open session
 * list. This plugin widens that drawer to the frame width on phones. A narrow
 * window on a computer keeps the native drawer.
 *
 * The user-controllable sidebar width belongs to the layout package's grid
 * tracks (`dsh-client-ui-layout`); no slot or service exposes the rendered
 * drawer width. The host does publish the drawer mode as
 * `data-sidebar-drawer` on the frame and renders the drawer mask immediately
 * before the sidebar column; inside the column, a `<div data-slot="sidebar">`
 * wraps the `role="dialog"` sidebar root. Both boxes carry inline widths
 * (AppFrame.tsx and SidebarRoot.tsx, DSH 0.3.0-rc.4).
 *
 * The sidebar column is addressed as the mask's adjacent sibling instead of
 * through `:has()` on the column's subtree: WebKit can briefly drop a `:has()`
 * match while attributes inside that subtree change during the opening
 * transition, which flashes the native narrow width before the full width
 * returns. SidebarRoot also turns on a width transition while the drawer
 * opens; with both widths fixed here, keeping that transition would let a
 * stale inline width animate on the first open. The full-width drawer covers
 * the frame at rest, so the native drawer mask has no conversation left to
 * dim; its fade-in would instead darken the incoming screen before the drawer
 * covers it, so its opacity and transition are suppressed. The host still
 * renders the mask, and the column selector depends on it, but the open drawer
 * covers it: users close the drawer with the collapse button or Escape, not by
 * tapping outside. The stylesheet overrides only these boxes and only while the
 * drawer marker is present, so wide layouts keep their native tracks and drag
 * behavior.
 *
 * Fail-safe: when the markers are absent the selectors match nothing and DSH
 * keeps its shipped widths. The stylesheet is owned by one `ctx.effect` and
 * removed when the plugin is disabled.
 */
import type { Context } from '@deepseek-ai/cordis'
import { isPhone } from '@miorin/dsh-client-micro-ui/device'
import { mountPluginStyle } from '@miorin/dsh-client-micro-ui/style'

const STYLES = `
/* Widen the drawer column and the sidebar root it holds to the frame. The
   root's inline width comes from SidebarRoot; the column's from AppFrame. */
[data-sidebar-drawer] > [data-sidebar-mask] + *,
[data-sidebar-drawer] [data-slot='sidebar'] > [role='dialog'] {
  width: 100% !important;
}
/* Keep scrollbar fades but drop SidebarRoot's opening width transition, so a
   stale inline width can never animate while the drawer opens. */
[data-sidebar-drawer] [data-slot='sidebar'] > [role='dialog'] {
  transition-property: --dsh-scrollbar-thumb, --dsh-scrollbar-thumb-hover !important;
}
/* The open full-width drawer covers the mask, so only its darkening fade over
   the incoming conversation would show. Suppress that fade. */
[data-sidebar-drawer] [data-sidebar-mask] {
  opacity: 0 !important;
  transition: none !important;
}
`

export function apply(ctx: Pick<Context, 'effect'>): void {
  if (!isPhone(navigator)) return
  ctx.effect(() => mountPluginStyle('dsh-mobile-full-sidebar', STYLES), 'dsh-mobile-full-sidebar: full-width drawer')
}
