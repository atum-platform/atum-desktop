# Agent place icon: where an assistant is working (2026-11-28)

The owner asked on 2026-11-28 to bring back the old icon that shows where an assistant is working: the cloud, the Mac mini, a MacBook. With relay this is usually clear from the model, plan and relay in use. The icon should match the per-Mac machine icons in the agent model picker (desktop #164).

Branch `feat/agent-place-icon`, based on `train/desktop-1128` (PR #179), because #164's machine icons are only on the train so far.

## What the owner sees

- **Roster rows.** A small icon sits at the bottom right of each assistant's row (round 3, below; it first sat right after the name). It shows a cloud, a Mac mini, a laptop, a Mac Studio, or T3's generic desktop for any other Mac.
- **Window title bar.** The same icon follows the open assistant's name in the chat's title bar, before its title ("Atum ☁ Chief of staff"). It shows for cloud-only assistants too (round 2, below).
- **Assistant card.** The same icon appears beside the name, after the main-agent badge.
- **No text.** The row and the header show only the icon. Hovering shows a tooltip: "Working in the cloud", "Working on Mac mini", or "Works on Mac mini, which is off". Screen readers hear the same words through `aria-describedby`, because the row's and the header's buttons are named by the assistant's name. The words are translated into vi, ja, zh and zh-Hant.
- **Same look as the picker.** The icon set, muted ink, 1.75 stroke and 14 px size all come from `machine-icon.tsx`. An offline Mac is dimmed to 40%, as in the picker's machine rows.
- **Unknown means no icon.** Nothing is drawn while the place is unknown. The window never shows a guess.

Renders come from the dev fixture `apps/desktop/agent-place-fixture.html`, made with `scripts/agent-place-shots.mjs`. They show the real roster component and the real header layout leaf, with four cloud assistants: one on an Atum model, one on a Claude plan through the Mac mini, one on a ChatGPT plan through a MacBook Air, and one whose only Mac (a Mac Studio) is off.

- [light](agent-place-icon-1128/agent-place-light.png), [dark](agent-place-icon-1128/agent-place-dark.png)
- Tooltip: [light](agent-place-icon-1128/agent-place-tooltip-light.png), [dark](agent-place-icon-1128/agent-place-tooltip-dark.png)

## The "old icon"

The old icon came from private atum-app `50adf8a4a09`, "fix(desktop): cloud/computer agent-home icon and a Kit popover", 2026-11-01. It sat in the title bar. A cloud meant the cloud and a computer meant a Mac, using Phosphor `Cloud` / `DeviceDesktop` in `agent-home-control.tsx` `PlaceIcon`. The icon was dimmed when the Mac was unreachable, and a moving dot showed during a move.

The public repo's `293b202d`, "feat(desktop): hide Mac-era UI for cloud-only assistants", 2026-11-11, removed the settled icon. It now appears only during a Mac-to-cloud move (`agentHomeTitleIconShown`).

That icon described the agent's *home*. In the cloud-only world every home is the cloud, so the place that changes now is where the *turns* run. That is why the new icon reads the relay route instead.

## Round 2: the window title bar (2026-11-28)

The owner asked the same day: "i think 'where agent live' icon should be in title bar next to its name in chat too - like we used to have before right?" Round 1's "chat header" already sat inside the title bar's leaf (`AtumMainHeaderSurface`), but its screenshots were mock cards. Round 2 makes the title bar's place one slot and proves it in the real window.

- **One slot, one icon.** `MatrixAgentTitlePlace` in `agent-home-control.tsx` is the title bar's place, right after the name. It reuses the old home control instead of a parallel component. While a Mac home or a Mac-to-cloud move still needs the D1 popover (`agentHomeTitleIconShown`), the icon is that popover's trigger, drawn with round 1's glyph, with the moving dot. Otherwise it is round 1's plain icon with its tooltip. The old control is gone from the right-hand actions, so there are never two icons.
- **Cloud-only assistants too.** `293b202d` hid the settled home icon for cloud-only assistants. The place icon no longer depends on that: a cloud assistant shows the cloud, or the Mac its plan relays through.
- **Where it sits.** The old icon (`50adf8a4a09`) was an icon button at the right end of the title bar. The owner remembers it "next to its name", so it now follows the name. The name's button still opens the card. The icon and the title sit just outside that button, so the move-era trigger can be its own button and isn't nested inside another one. The popover opens from the start edge.
- **Labels.** Same words: "Working in the cloud", "Working on Mac mini", "…which is off". The name's button is described by them (`aria-describedby`) when the icon is the plain one. The move-era trigger keeps its own label. Unknown draws nothing.
- **Fix found on the way.** A plan read that began before the snapshot bound the account was retired by the binding and never retried, so the icon could stay empty. The window's first snapshot (`atumMatrix.snapshot()`) now binds the account as the subscription does. `useAgentPlace` also reads again in each new session (`agentPlansSession()`).

Screens from the full window playground (`matrix-playground.html?scenario=chat&agentPlace=cloud|mini|laptop|off`, made with `scripts/agent-place-titlebar-shots.mjs`). Each one is the real title bar with the tooltip open:

- Cloud: [light](agent-place-icon-1128/titlebar-cloud-light.png), [dark](agent-place-icon-1128/titlebar-cloud-dark.png)
- Mac mini: [light](agent-place-icon-1128/titlebar-mac-mini-light.png), [dark](agent-place-icon-1128/titlebar-mac-mini-dark.png)
- MacBook Pro: [light](agent-place-icon-1128/titlebar-macbook-light.png), [dark](agent-place-icon-1128/titlebar-macbook-dark.png)

The full window has not loaded in a plain browser since #149, because `shared/browser/policy.ts` imports Node's `net`. The shot script answers that one module with an empty stub through request interception. Product code is unchanged.

## Round 3: the roster row's bottom right (2026-11-29)

The owner asked on 2026-11-29: "on roster panel the macbook/mini/cloud icon should be on bottom right of its row, so below the notification nudge - be careful with the layout, for example the preview text line on the roster rows".

Before this round the unread badge sat at the right end of the row's *second* line, beside the preview, and the icon followed the name. "Below the notification nudge" needs the badge above the icon, so assistant rows now swap the two corners:

- **Line 1:** the name on the left; the working atom (while a turn runs) and the unread badge on the right.
- **Line 2:** the preview on the left; the place icon in a trailing slot at the right edge. The slot is as wide as a one-digit badge and shares its right edge, so the icon sits centred under a dot or a single digit and right-aligned under a wider count.
- **The preview truncates before the icon**, ellipsis intact: it keeps `min-w-0 flex-1 truncate` and the slot is `shrink-0`.
- **No preview:** the second line still shows, holding only the icon in its corner. **No badge:** the icon keeps the same corner.
- **Unknown place:** the row keeps its old layout (badge on the second line, no empty line) until the place is read, so nothing jumps to an empty second line and back.
- **People, groups and apps are unchanged**: no place, badge at the end of the preview's line.
- Tooltip, `aria-describedby` and the hidden label are unchanged. The title bar's and the card's icon are unchanged.

Code: `RosterLines` in `roster-conversations.tsx` takes an optional `place`; only `RosterAgentLines`, which reads the place with `useAgentPlace`, passes it. Renders from the dev fixture (`agent-place-fixture.html`, now with long previews, a count, a mention, a dot, and a row with neither a preview nor a badge), made with `scripts/roster-place-shots.mjs`. The script also checks the real layout at 1280 and 1440 px in both themes: the preview ends before the icon (and is truncated where long), the icon sits on the preview's line, and it sits under the badge with the same right edge.

- [light](agent-place-icon-1128/roster-corner-light.png), [dark](agent-place-icon-1128/roster-corner-dark.png)

| Check | Result |
| --- | --- |
| `npx vitest run src/matrix/agent-place-icon.test.tsx src/matrix/roster-conversations.test.tsx` | 2 files pass. New: the place in the second line's trailing slot after a truncating preview, the badge moved to line 1; no badge; no preview; unknown place keeps the old layout; people, groups and an app row unchanged |
| `npx vitest run src/matrix` | 448 files pass, 6354 tests pass. 10 files cannot import the uninstalled `@assistant-ui/react-streamdown` (known, local only). 1 test, `sdk-host-queue.test.ts`, which imports nothing from the roster, fails with `matrix_not_ready` |
| The 10 blocked files with streamdown stubbed out (throwaway config) | 32 markdown, greeting and mention tests fail because the stub renders plain text. The same 32 fail with the base `roster-conversations.tsx` |
| Layout geometry, `scripts/roster-place-shots.mjs` (1280/1440, light/dark) | every assistant row passes |
| `npm run typecheck` parts: boundary, renderer, consumer-browser, electron | pass, except the known streamdown errors (and the 3 `shiki-highlighter` errors that come from its missing type) |
| `npx eslint` on touched files | 0 errors. The remaining warnings are pre-existing padding warnings on untouched lines |

## Where the place comes from (one source of truth)

`src/matrix/agent-place.ts` holds one pure rule. It needs no new server field. The inputs are state the window already holds:

1. **Agent home.** An assistant whose home is a Mac (`MatrixAgentView.home.lives`, atum.agent-home/2.1) is working on that Mac. The icon is dimmed while `placement.reachability` is asleep or offline.
2. **Retired local paths are unknown.** If this Mac answers for the assistant (`macRole: 'answering'`), or the assistant is not on the cloud route, the place is unknown. These are the retired local paths, and the renderer has no reliable name for this Mac.
3. **No plan selection means the cloud.** This covers a cloud assistant on an Atum model or a connected model, where `work_selection_read` returns `selection: null`.
4. **A plan selection means the serving Mac.** The window takes the Mac that serves the selected plan *model*. That is `WorkAgentPlans.machines[plan]` from `work_subscription_read` facts, joined in `electron/work/surface/relay.ts` by #164. Allowed-Mac consent and per-Mac model lists are already applied there. The rule then picks:
   - the one serving Mac that is on;
   - otherwise, if every serving Mac is off, the only serving Mac there is, dimmed;
   - otherwise nothing. Two or more Macs that are on is ambiguous, because the cloud picks one per turn.
5. **Read state.** Before the plan read settles, or after it fails, the place is unknown.

The data path is the pickers' own shared store, `agent-plans-store.ts`, keyed `account:<user>` + principal. That is the same entry the composer chip, the card's Model row and the agent desk use, so a pick made in any picker moves the icon at once, including a pick still in flight. `useAgentPlace` (`agent-place-icon.tsx`) starts one `readAgentPlans` for a cloud assistant that has no entry yet, so an assistant whose chat was never opened still shows its place. It reads once per agent per change of Work's plan facts (`planStatusRevision` or the Work view state), however many surfaces draw it.

`main.log`'s `agent actions … place=cloud|local` line was considered and not used. It comes from `answering`, which says *cloud route* for every cloud agent, including one relaying through a Mac. It is a log, not a window input.

## Server field that would remove the ambiguity (not built)

When two or more Macs that serve the plan are on, the window cannot know which one ran the turn. The relay receipt has no machine. The exact addition would be:

- **Platform.** The relay operation, `status.openOperation` and the terminal receipt, carries the `deviceServiceId` of the Mac that accepted the turn. `work_selection_read` would return the latest one as `lastServedBy: { deviceServiceId, at }`.
- **Desktop.** `agentPlace` would prefer `lastServedBy` when it names one of the plan's serving Macs, and keep today's rule otherwise.

This is optional. Most owners have one Mac per plan, and today's rule already covers that case exactly.

## Files

- `apps/desktop/src/matrix/agent-place.ts`: the rule (pure).
- `apps/desktop/src/matrix/agent-place-copy.ts`: the tooltip and screen-reader words, in five locales.
- `apps/desktop/src/matrix/agent-place-icon.tsx`: `useAgentPlace`, `AgentPlaceIcon` and `AgentPlaceFor`, which reuse `MachineIcon` plus lucide's `CloudIcon` at the same stroke.
- `roster-conversations.tsx` (the row's `place` slot at its bottom right, via `RosterAgentLines`, and `aria-describedby`), `agent-home-control.tsx` (`MatrixAgentTitlePlace`, the title bar's one slot), `app.tsx` (mounts it after the name) and `assistant-card/assistant-card.tsx` (the name line).
- Dev only, never bundled: `agent-place-fixture.html`, `src/matrix/playground/agent-place-entry.tsx`, `src/matrix/playground/agent-place-fixtures.ts` (`?agentPlace=`), `scripts/agent-place-shots.mjs`, `scripts/agent-place-titlebar-shots.mjs` and `scripts/roster-place-shots.mjs`.

## Verification

| Check | Result |
| --- | --- |
| `npx vitest run src/matrix/agent-place.test.ts src/matrix/agent-place-icon.test.tsx` | 17 passed |
| Neighbouring suites: roster, assistant card, app, model picker, plans store, agent home | 15 files, 882 passed |
| `npm run typecheck` (boundary, renderer, consumer-browser, electron) | pass |
| `npx eslint` on touched files | 0 errors. The warnings are pre-existing padding warnings on untouched lines |
| Renderer brand gate: the three renderer Vite builds as in `build-matrix-candidate.mjs`, then `node scripts/renderer-brand.mjs <out>` | "Atum branding verified in all three desktop renderers", rc 0 |
| `python3 scripts/public_guard.py --base origin/train/desktop-1128 --head HEAD` | rc 0 |

The full signed candidate build was not run. This is a public repo with free CI, so only a quick local sanity pass was run.

### Round 2 (title bar)

| Check | Result |
| --- | --- |
| `npx vitest run src/matrix/agent-title-place.test.tsx src/matrix/agent-place-icon.test.tsx src/matrix/agent-place.test.ts` | 24 passed. Covers the title bar's cloud, Mac mini, MacBook, off and unknown cases, the move-era trigger as the one icon, and the account-binding re-read |
| `npx vitest run src/matrix/app.test.tsx src/matrix/assistant-card` | 11 files, 650 passed, including the window title bar test |
| Neighbouring suites: agent home, cloud-only, plans store, roster, playground fixtures | 8 files, 166 passed |
| `npm run typecheck` parts (boundary, renderer, consumer-browser, electron) | pass. Round 1's dev fixture `agent-place-entry.tsx` needed `leadsRow`/`reserveOverlay`/`scopeKey` against the train |
| `npx eslint` on touched files | 0 errors, and no warnings on changed lines |
| Renderer brand gate, as round 1 | "Atum branding verified in all three desktop renderers", rc 0 |
| `python3 scripts/public_guard.py --base origin/train/desktop-1128 --head HEAD` | rc 0 |

## Later: Mac choice (2026-12-03)

The icon no longer guesses "this Mac" when two serving Macs are online. It follows the agent's `io.atum.served` receipt
(agent-turns/1.7), else the Mac the owner chose, else the platform's Automatic order. The tooltips are now short: "Mac mini ·
Automatic", "MacBook Pro · asleep", "Cloud · MacBook Pro asleep". See `apps/desktop/docs/mac-choice-2026-12-03.md`.
