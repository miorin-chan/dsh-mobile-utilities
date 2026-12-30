/**
 * Browser half of `dsh-mobile-composer-collapse`.
 *
 * Collapses the active main conversation's composer into the native add-button
 * footprint and expands it behind a transparent mask. It acts on phones only:
 * tablets and computers, narrow windows included, keep the native composer.
 *
 * The DSH composer has no public slot for changing its shell's layout, so the
 * component uses the host's stable `data-composer-*` hooks and public theme
 * tokens. It stays fail-safe: when the main composer is absent, nothing is
 * rendered or attached.
 */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import type {} from '@deepseek-ai/dsh-client-ui-slots'
import { isPhone } from '@miorin/dsh-client-micro-ui/device'
import { mountPluginStyle } from '@miorin/dsh-client-micro-ui/style'
import { bindExpandedInteractions, ComposerCollapse, shouldCollapseOnMaskClick } from './composer-collapse.js'
import { LABELS, NS } from './locale.js'
import { STYLES } from './styles.js'

const SLOT = 'conversation.composer.dock'

export const inject = ['locale', 'slots'] satisfies (keyof Context)[]
type PluginContext = Pick<Context, (typeof inject)[number] | 'effect' | 'provide'>
export const __test = { bindExpandedInteractions, shouldCollapseOnMaskClick }

export function apply(ctx: PluginContext): void {
  if (!isPhone(navigator)) return

  // The first message can land before the active conversation's dock mounts.
  ctx.effect(() => ctx.provide('mobileComposerCollapse', { version: 1 }), `${NS}: mobile layout`)
  ctx.effect(() => ctx.locale.register(NS, LABELS), `${NS}: locale`)

  ctx.effect(() => mountPluginStyle(NS, STYLES), `${NS}: styles`)

  ctx.effect(() => ctx.slots.inject(SLOT, () => ctx.slots.register({
    name: SLOT,
    id: NS,
    order: 40,
    locale: NS,
  }, ComposerCollapse)), `${NS}: composer dock`)
}
