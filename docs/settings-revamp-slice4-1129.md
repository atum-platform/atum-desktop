# One Settings window, slice 4 (November 29)

> **Superseded in part (2026-12-07):** `REQ-SETTINGS-STREAMLINE-01` moves the trip into main, adds the `request` exit
> (`closeSettings`, `settings-trip-ended`) beside this slice's `leaveSettings` (now the `legacy` path for Work 0.1.31), adds
> Providers & models and renames "More Work settings" to "All Work preferences". See
> `apps/desktop/docs/settings-streamline-2026-12-07.md`.

Owner request SETTINGS-REVAMP-1127. Plan of record: `docs/plans/2026-11-27-settings-revamp.md` on the atum-app branch
`docs/settings-revamp`. Earlier slices: `docs/settings-revamp-slice1-1129.md`, `-slice2-1129.md`, `-slice3-1129.md`.
The owner approved the plan and mockups on November 27. On November 29 they said "go with your judgement on settings"
and asked for full speed.

Plan row 4: *Native Work/Code route handoff, shared appearance bridge and native provider/model entry.* Acceptance: test
with Work installed, Work off, offline and an older sidecar; Back to the same Chat draft or Work thread; no duplicate
sign-in, notification or keyboard handler. **The native provider and model-visibility entry is not in this slice.**
Another lane is rewriting the model picker (see "What the picker part needs" below).

## What changed

| Area | Before | Now |
| --- | --- | --- |
| Settings › Work › a Work page | Main **loaded** `/settings/<page>` into the Work view. The page reloaded, the open thread's in-memory state went with it, and nothing led back to Atum's Settings. | Main routes the **same live view** in place: T3's router (TanStack browser history) wraps `history.pushState` and routes on it, so nothing reloads. The open thread stays loaded behind the page. A view that is not Atum's Work shell (no `window.atumWorkCommands`, an older runtime) still gets the page load, as before. |
| Way back (mockup st-11) | None. | The Work page shows one **"← Work settings"** row above the view while the trip is open and the view is on one of its Settings routes. Back steps the view to the entry it showed before the trip's first page (Navigation API `traverseTo`), then reopens Settings › Work. If Settings had been opened over a chat, Back reopens it over that chat, so Close lands on the chat with its draft. |
| Trip end | n/a | Each of these ends the trip: leaving Work, Work turning off, the view going away (offline or crashed), or the person leaving T3's Settings pages inside the view. Main follows the view's own `did-navigate` / `did-navigate-in-page` events and reports `settingsRoute: true` in the projection while the view is on `/settings/...`. |
| Chat draft across screens | A normal chat's composer kept its draft only while mounted. Opening Work (or any Work page from Settings) and coming back emptied it. Only Team Space and Notes rooms synced drafts. | Every box keeps its draft in the window's existing in-memory draft map while closed. Only `draftTarget` rooms still sync to account data, so no new draft leaves the window. Account switch and room leave clear it as before. |
| Settings › Work rows | Threads & composer · Appearance · Shortcuts · More Work settings. | **Colors and text size** ("Shared with Chat, in Appearance.") → App › Appearance, then Threads & composer · **Appearance details** · Shortcuts · More Work settings. Work's page still holds its canvas, editor and terminal details. |

New words are in `src/matrix/settings-index-copy.ts`, in all five locales.

## Contract (desktop only, no Work runtime change)

- `shared/matrix-work.ts`: request `{ kind: 'leaveSettings' }` → boolean; bridge `leaveSettings?()`; projection
  `settingsRoute?: true`. The renderer still never sends a path or URL; `openSettings` names a page from the closed list.
- `electron/work/sidecar/host.ts`: `routeSettings(page)` and `returnToEntry(entry)` run fixed scripts
  (`workSettingsRouteScript`, `workEntryReturnScript`) in the bound owner view only. The account and incarnation checks are
  the same ones `runCommand` already uses. `settingsRouteChanged` comes from the view's navigation events.
- `electron/work/surface/surface.ts`: one pending Settings page, opened once the view is painted. One trip per view;
  a second page in the same trip keeps the first entry, so Back always returns to the thread the trip left.
- Renderer: `$workSettingsTrip` (`src/matrix/settings-requests.ts`), `useWorkSettingsTrip` / `WorkSettingsBack`
  (`src/app/work/work-settings-trip.tsx`).

## How each acceptance case behaves

| Case | Behaviour | Proof |
| --- | --- | --- |
| Work installed, Atum shell | In-place route, no load, one view (`openOwnerView` once, guest unchanged). Back returns to the first entry. | `surface.test.ts` "routes in place…"; `host.test.ts` routing in a bound view and the scripts run in a VM |
| Older sidecar (no shell bridge) | Page load as before. The entry is still recorded, so Back still returns (via a document traversal). | `surface.test.ts` "an older Work runtime…"; `host.test.ts` "leaves an older or foreign page alone" |
| Offline or view gone mid-call | Routing throws → falls back to the load; Back has nothing to step and only reopens Settings. View unavailable ends the trip. | `surface.test.ts` "a view that cannot be routed…"; `work-screen.test.tsx` "drops the trip when the view goes away" |
| Work off | Settings › Work shows the one Devices & Macs row; `openSettingsPage` does nothing; turning Work off mid-trip closes the view and ends the trip. | `surface.test.ts` "Work off…", "…the view closing ends the trip"; `settings-index.test.tsx` |
| Same Chat draft | Real window: type a draft, avatar → Settings › Work › Threads & composer → Work page → "Work settings" → Settings › Work → Close → the draft is there. | `app.test.tsx` "hands Settings › Work to Work's own page…" |
| No duplicate sign-in, notification or keyboard handler | The `<webview>` element is never remounted (same key; only its top edge moves under the Back row), and in-place routing never reloads the document, so T3 does not sign in again or re-register listeners. The Back is a button; no new global key handler. | `work-screen.test.tsx` (same element), `surface.test.ts` (one view, no load) |

## Shared appearance bridge: what is native and what remains

The single setting is App › Appearance (System/Light/Dark and text size). The skin is the Atum palette.

- **Light / dark**: the shell already pins `nativeTheme.themeSource` to the person's choice (`window.ts`). The embedded
  Work view's `prefers-color-scheme` follows it, and T3 follows that while its own mode is System, which is its default.
- **Text size**: the Work guest starts at the host's zoom factor (`electron-view.ts`). Electron's `<webview>` guest delegate
  follows its embedder's later zoom changes. This has not been checked on an installed build yet; slice 5's installed
  proof should change the text size with Work open.
- **Skin**: the Atum Work build bundles the Atum palette and paints it whenever no theme resolves.
- **Remaining (needs the Work runtime, another home)**: an explicit Light or Dark chosen *inside* Work's own Appearance page
  still wins in that view. T3's native fix is its environment appearance: `t3_theme_set` with `appearance`
  (`apps/server/src/mcp/toolkits/theme/handlers.ts`, adopted once per set by `useDefaultTheme.ts`). The desktop has no
  client for that tool today, and adding one is new machinery, so it waits for a contract decision: either the desktop
  calls `t3_theme_set { appearance }` when App › Appearance changes, or the Atum build hides T3's color-scheme and theme
  rows in the embedded view and links back to App › Appearance. Settings › Work already points shared choices at App ›
  Appearance.

## Decisions

- **History API, not a new Work hook.** The shipped Work client's router wraps `history.pushState` (confirmed in the
  installed `work-runtime` bundle). That is the native, already-shipped way to route the SPA from outside, and it works
  on every runtime that has the Atum shell. Detection is `window.atumWorkCommands`, which the same root route installs.
- **Plan connect keeps its page load.** Only Settings pages route in place. The provider connect screen is the sign-in
  path; changing it is out of scope.
- **Host-drawn Back, like a Workplace side trip.** It uses the same breadcrumb styling as `workplace.tsx`. It works
  without any Work runtime change and matches mockup st-11.
- **Back returns to the trip's first entry.** Pages visited inside Work's Settings stay in T3's own history (its own
  Back and the window's ← → still step through them). The host Back is "done with Work settings".
- **Drafts stay window-local.** Normal chats were deliberately not synced to account data, which the server stores
  unencrypted. Widening that was not on the table; the existing in-memory bridge already does what the return path needs.
- **The Work view's own Settings gear** (inside T3) opening Atum's Settings › Work, and T3's own in-page Back at its
  Settings root, need Work runtime changes (atum-work). They are not in this desktop slice.

## What the picker part needs (once `fix/agent-picker-parity-1129` lands)

Plan row 4's remaining half: "Change native model visibility for one instance; both eligible pickers reflect it while a
running thread retains its selection." Once the picker lane lands:

1. Add `providers` to `WORK_SETTINGS_PAGES` with an optional instance (`/settings/providers?instanceId=<plan>`). The
   instance id comes from the closed `WORK_LOCAL_PLANS` list, never caller text. Route it through `routeSettings`, so it
   gets the same in-place handoff and "Work settings" Back. The existing `localPlanAction(plan, 'manage')` path still
   loads the page; fold it into the same route.
2. Settings › Connections › AI plans: each plan row's "Manage" opens that instance's native page through the trip.
   The trip then needs a `section` field so Back returns to Connections, not Work.
3. Visibility source of truth is T3's per-instance model visibility (keyed by environment, provider instance and stable
   slug, per the real-model-names migration). The Atum picker must read it from Work's plan publication
   (`readAgentPlans` → `plans[plan].models`), not keep its own copy.
4. Tests: hide one model for one instance → both the Atum picker and T3's picker drop it; a running thread keeps its
   selected model.

## Checks (local, 11-29)

See the commit message for the final table. Mac-job and Hermes-runner suites (`mac-job-runner`, `mac-job-startup`,
`conversation/jobs`) fail in this worktree only because it has no `.venv` (`spawn …/.venv/bin/python ENOENT`). They do
not touch this slice.

## Evidence

Screenshots are in the lane's evidence folder (kept outside the repo, `settings-revamp-s4-1129/`), 1440 × 900 @2x, light
and dark: Settings › Work (on, off, absent), the trip's Work page with "← Work settings", Back landing on Settings › Work
over the chat, and Colors and text size landing on Appearance. The design playground has no Work runtime, so the Work
page body under the Back is empty there. `shoot.mjs` in that folder reproduces them. It needs the known scratch Vite
alias for `node:net`, which was deleted after use.
