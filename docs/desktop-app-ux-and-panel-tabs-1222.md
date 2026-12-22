# App chats and the app panel: five fixes (OR-EXT-6)

Branch `feat/desktop-app-chat-ux-and-panel-tabs`, from `feat/app-panel-context`
at `a8d4a439f49e9de958d11cf65729f35e695ffde2` (PR #418).

## What changed

1. **An app row in Chats says what the app is.** With no message and no setup
   state to show, the row's second line is the app's catalog subtitle in the
   person's language. The time stays with a real last message only.
   `src/matrix/roster-conversations.tsx`
2. **Opening an app chat no longer blinks.** A `bot_api` app's chat is found
   without an accepted consent, as such an app never asks for one. A chat Atum
   has just created belongs to its app from the moment it is asked for, so it is
   never listed as a separate "Empty room" while its members arrive.
   `src/matrix/roster-conversations.tsx`, `src/matrix/app-bot-dm.ts`,
   `src/matrix/sdk.ts`
3. **Connect works from the panel's Atum connection screen.** Offered to a
   `bot_api` app with an `external_account`, when a fresh read says
   `never_linked` or `unlinked` and the chat draws no setup card. It runs the
   existing native link (`bridge.connection`), always with the person's own
   confirmation, never `autoConfirm`, and then reads the connection and the
   permission again. `src/matrix/app-bots/manage-sections.tsx`,
   `account-state.ts`, `setup-reach.ts`, `panel-copy.ts`
4. **The panel is a pinned root tab with ordinary tabs beside it.** The strip is
   always there. The app's own tab is first, stays in sight, shows the app's
   avatar and name and has no ×. Every page, from the list, a shortcut or a chat
   chip, is an ordinary closable tab, one per route. The page dropdown, the More
   menu and the merged title row are gone; a slim bar over a page holds Back,
   Forward, Reload and Open in browser. `src/matrix/app-bots/page-tabs.ts` (new),
   `panel.tsx`, `panel.css`, `src/matrix/workbench.tsx`,
   `src/app/atum/workspace-surface.tsx`
5. **The app's page has the panel's round corners.** The native view is drawn
   above the window, so the card's CSS cannot clip it. `AtumAppView` now reports
   the card's computed corner radius with its bounds, and main sets it on the
   `WebContentsView`. The host behind the corners is already painted in the
   page's or the panel's own ground. `src/app/atum/app-view.tsx`,
   `shared/app-view/ipc.ts`, `electron/app-view/controller.ts`

## How page tabs share one view

Main still keeps one live view per account, generation and app, and every page
still opens through a signed launch. The workbench holds the tabs and the
selection. The panel holds which page the one view has.

- **Root tab:** the view goes off screen (`overlayActive`) and stays loaded. Its
  tab brings it back with no launch.
- **Another page's tab:** that page is launched in the same view. The view waits
  off screen until main has been asked, so the page just left is not drawn.
- **A browser, document or new tab, or the panel closed:** the view is closed, as
  before, and the page launches again when its tab is chosen.
- **A tab closed:** its left page is selected, else the root. The view closes
  with the last page.
- **A fresh menu:** a page the app no longer offers loses its tab. A page once
  opened as an account or settings page stays signed-only.

## States

| State | Panel | Page named to the chat |
|---|---|---|
| Root tab, menu loading / failed / empty | identity and placeholders / notice with Retry / one line | none |
| Root tab, app not linked | Connect, as before | none |
| Root tab with pages open | home; their tabs stay | none, at once |
| Page tab, opening / slow / offline / failed | progress line / notice / offline line / one action | none |
| Page tab, ready | page and bar | that page |
| Another page's tab chosen | progress line | none until the new page answers |
| Browser, document or new tab; panel hidden; tab closed | as chosen | none, at once |
| Account, version or app changed, or the bot paused | root tab, page tabs closed | none |

| Connection read (fix 3) | Connection screen |
|---|---|
| Loading, stale or failed | no Connect |
| Linked | Disconnect, as before |
| `never_linked` / `unlinked`, `bot_api`, no setup card in the chat | Connect / Reconnect here, then confirm or cancel |
| Same, but the chat has a setup card | hand-off to the chat, as before |
| App unavailable | the unavailable line |

| Host card (fix 5) | Native corners |
|---|---|
| Panel card (`--atum-r-panel`, 14 px) | 14 px times the window's zoom, at most half the view |
| Square card, or a view outside the panel | 0 |
| View replaced after linking | set again on the new view |

## Known limits

- Going from one page tab to another launches the page again, so its scroll and
  unsaved input are lost. Keeping both alive needs more than one view per app.
- `setBorderRadius` rounds all four corners. Under the bar the two upper ones
  show the host's ground.
- The platform's source has no chat-permission check on a confirmed link (only
  on the automatic one), so Connect is offered without it. That was read in the
  migrations, not tried against the live platform.
- `ja`, `zh` and `zh-hant` read the new connecting words in English.
- Nothing here was run in an installed Mac app.

## Verification

On 2026-12-22, Node 22, the shared 8 GB Mac mini, one command at a time, from
`apps/desktop`. The full suite was not run.

| Check | Result |
|---|---|
| `vitest --project ui src/matrix/app-bots` | 26 files, 448 passed |
| `vitest --project ui src/app/atum` with `workbench`, `panel-context`, `person-info-panel`, `sdk-room-projection`, `agent-desk` | 19 files, 477 passed, 1 failed: `agent-desk` expected its pinned tab inside the scrolling part of the strip |
| `vitest --project ui src/matrix/agent-desk.test.tsx`, after correcting that expectation | 48 passed |
| `vitest --project ui` on `roster-conversations`, `sdk-app-bot-dm` | 247 passed |
| `vitest --project ui src/matrix/app.test.tsx -t "panel\|bot chat\|app chat\|side panel\|official bot\|Connect"` | 36 passed, 608 not selected |
| `vitest --project electron electron/app-view` with `app-workspace`, `app-host-composition`, `ui-preload`, `shared/app-panel-context` | 435 passed, 1 skipped (runs only inside Electron) |
| `NODE_OPTIONS=--max-old-space-size=4096 npm run typecheck --workspace apps/desktop` (repository root) | passed: boundary check and all three projects |
| `npm run matrix:build --workspace apps/desktop` (repository root) | passed |
| `eslint` on the changed files | no errors; style warnings, as elsewhere in these files |

Panel tests render `AppBotPanel` under a small tab strip,
`src/matrix/app-bots/panel-host.test-support.tsx`. The real strip and its
selection are tested in `src/matrix/workbench.test.tsx`.

## R-UX review, 2026-12-22

- The roster used to guess that every newly seen bare room belonged to the
  first pending bot. Each bot DM now carries a random request id under
  `io.atum.app_bot.dm` in Matrix creation content. Only this device's pending
  request and the owner's create event can match it. This is a display hint
  until the create response or normal state marker arrives. A server omitting
  the hint may briefly show a bare room. Direct selection also requires a
  complete participant list with the owner and the bot.
- The app-wide native connection slot could expose another room's confirmation.
  Panel Connect, Confirm and Cancel now send the management binding and a
  per-attempt `panelFlowId`. Main checks the live binding, matches the attempt,
  and rechecks the original binding at network dispatch. The id is for UI
  correlation only. The native authorization and callback credentials stay in
  main. Confirmation retires any in-flight permission read before reconciliation.
- The root tab discards late context revisions so selecting the same page again
  waits for main to name it. Tests cover switching rooms, devices and account
  generations. Full-frame and drawer hosts request square native views. The
  radius cap uses whole DIPs even for odd dimensions and invalid zoom factors.

Before the review commit, `VITEST_MAX_WORKERS=2 npx vitest run` in
`apps/desktop` passed 752 tests across the following 13 files. The first SDK
run exposed a Matrix crypto variable shadowing Web Crypto. The passing run
uses `globalThis.crypto` for the creation id.

```text
electron/matrix/app-connection.test.ts electron/matrix/app-manage-target.test.ts
electron/matrix/ui-preload.test.ts electron/matrix/app-workspace.test.ts
electron/app-view/controller.test.ts src/matrix/conversations.test.ts
src/matrix/app-bots/panel-slices.test.tsx src/matrix/app-bots/panel.test.tsx
src/matrix/roster-conversations.test.tsx src/matrix/sdk-app-bot-dm.test.ts
src/app/atum/app-view.test.tsx src/app/atum/workspace-surface.test.tsx
src/matrix/workbench.test.tsx
```
