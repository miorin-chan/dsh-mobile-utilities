# Mobile utilities

[简体中文](README.zh.md)

Use the full width of a phone to read session titles, navigate by swiping and decide when the keyboard opens.
Tablets and computers retain their usual layout, even in narrow windows.

## Install and migrate

If you use a standalone package below, note your choices and remove it before adding this bundle.
The switches reuse the same row IDs.
Check your choices again after installation.

Build the checkout with `pnpm install --frozen-lockfile`, then select this directory in **Plugins** > **Add plugin**.
Open **Mobile utilities** and leave its main switch on while choosing individual features.
Turning off the main switch suspends all five together.

| Switch | Default | Former package in the `@miorin` scope |
| --- | --- | --- |
| Full-width mobile sidebar | On | `dsh-mobile-full-sidebar` |
| iOS top clearance | On | `dsh-ios-top-clearance` |
| Swipe back | On | `dsh-mobile-swipe-back` |
| Tap to focus | Off | `dsh-mobile-composer-focus` |
| Collapse composer | Off | `dsh-mobile-composer-collapse` |

The full-width drawer covers the backdrop.
Close it with the sidebar button, `Esc` or a swipe in either direction.
With the drawer closed, swipe right from the left edge to go back one level or open the session list.
Browser tabs with history keep the system back gesture.
Top clearance applies only to the iPhone Home Screen app up to 767 pixels wide.

**Tap to focus** lets you read before typing.
**Collapse composer** shows a one-line draft preview in existing chats.
Tap the preview to edit. The first tap outside closes the field without activating the underlying control.
Drafts, attachments and the bottom status strip stay available.

Run `pnpm test` and `pnpm run check` after editing.
See [project documentation](docs/README.md) for browser checks.
