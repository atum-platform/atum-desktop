# Test build 0.20.55 (1129) polish (2026-11-29)

The owner's feedback on the installed test build 0.20.55 (1129), fixed on branch
`fix/test-build-1129-polish` (base `origin/main`).

## 1. The search scope lives in the roster's filter menu

Owner: "whats this plain chat - private thing? Shouldn't it be inside the filter menu? Not out raw on
the roster panel like this, ugly".

- **Cause.** The roster's message search has two scopes (plain chats, and the private chats this
  device holds). `app.tsx` drew them as a row of two pill buttons under the search field.
- **Fix.** The row is gone. `MatrixRosterFilterButton` takes `searchScope` / `onSearchScopeChange`
  and draws a second radio group, "Search in", under the filters: Plain chats, Private · This device.
  The funnel shows as active (and its name says so) while the private scope is on. The menu opens
  even when no filter has data, because the scope is always there.
- **Tests.** `roster-filter-button.test.tsx` (the scope group, its pick, the active trigger);
  `app.test.tsx` roster search (no raw row; the private search is picked from the menu).

## 2a. The branded model monikers are retired everywhere in the desktop

Owner: "Didn't we retire the nguyet thuc line of monikers?" (11-27 RETIRE-BRANDED-MODEL-NAMES: use
the models' real names).

- **Cause.** The desktop's own sources still carried the monikers, so every surface that names an
  Atum model before (or without) a server label drew one: `shared/matrix-models.ts`
  `MATRIX_MODEL_LINEUP` (the chip, the picker rows, the card's Model row, the placement view, the
  wire label), `src/lib/model-status-label.ts` (the older compact menu), `atum-managed-model-access.ts`,
  the relay line's fallback name in `relay-chrome.tsx`, the shelf "costs more than" line in
  `model-picker-copy.ts`, and the ACP adapter's `acp_adapter/model_labels.py`. A home option's wire
  label from another Mac's older build could also carry one into the picker.
- **Fix.** Real names, one table: `nguyet-thuc` → **GPT-6 Luna**, `nhat-thuc` → **GPT-6.1 Terra**,
  the announced flagship → **Sonnet 5.5**; the retired `binh-minh` alias reads GPT-6 Luna (the
  gateway serves it as Luna). The aliases stay as ids, for stored selections. The picker's Atum rows
  always use the window's own name, never another Mac's wire label. The older compact menu lists
  `binh-minh` once (as GPT-6 Luna) when `nguyet-thuc` is listed too, so it never shows two "GPT-6 Luna"
  rows. i18n never held the names (checked).
- **Tests.** `shared/matrix-models.test.ts` (no lineup name, product name or wire label matches a
  retired moniker; the two real names), and the existing suites updated to the real names:
  model picker, sections, shelf, popover, preferences, card Model row, agent home, relay chrome and
  view, subscription fallback line, managed model banner, compact menu, placement view and
  participant, cloud model choice, model destinations, `tests/acp_adapter/test_atum_model_lineup.py`.
  The device-protocol contract fixtures are the server's contract and stay as they are.

## 2b. The launch holds for Work; no plan name or warning until Work's providers answer

Owner: "shouldn't we keep Work loading behind loading screen in the beginning until it's up so users
don't get this confusing kind of blip?" The test build showed the old default name for a few seconds,
then plan error marks.

- **Cause.** The installed log shows the window's readiness gate passing at 01:43:24, Work's view
  starting at 01:43:53 (its prewarm waits until the load drops, `main-work.ts` `canPrewarm`) and
  `providers-ready` at 01:44:03. Until Work's providers answer, `main-work.ts` has no native plans,
  so `relay.readPlans` answers `published: false, plans: {}`: the chip fell back to the Atum default
  name and greyed the selected plan (the red mark, "plan unavailable"). Nothing in the window knew
  Work was still starting; `providers-ready` was only logged.
- **Fix.**
  - Main: `MatrixWorkProjection.plansReady` (shared/matrix-work.ts), from a new
    `WorkSurfaceParts.plansReady()` that is true once the running server's providers were read
    (`currentNativePlans`). That first read already republishes (`planStatusChanged`).
  - Renderer: `workPlansSettled()` / `useWorkPlansSettled()` in `src/app/work/store.ts`. Only a Work
    known to be starting holds anything back (no Work, off, unavailable, or an unread projection
    settle at once), with a 60 s grace so a chip never stays blank.
  - The model chip (`model-picker.tsx` `chipUnknown`) shows a neutral pulse, no name, no mark and no
    warning until Work's plans are settled and the agent's plan read has landed; a pick in flight
    still names itself, and a failed read falls back as before. The card's cloud Model row does the
    same (`trigger({ loading: true })`).
  - The launch screen (`startup-screen.tsx`) also waits for a starting Work, at most
    `MATRIX_LAUNCH_WORK_WAIT_MS` (15 s) once the chats are ready. A reload over an open window never
    brings the launch back for Work alone.
- **Tests.** `src/app/work/store.test.ts` (`workPlansSettled`), `electron/work/surface/surface.test.ts`
  (`plansReady` and its republish), `startup-screen.test.tsx` (the hold and its cap),
  `model-picker.test.tsx` (no name, mark or warning while Work starts; the plan's name once it answers).

## 3. Every agent shows where it works

Owner: "some agents showing 'working from where' icons, some not". Raymond, Alfred and Axe showed none.

- **Cause.** `agent-place.ts` answered "unknown" (no icon) when two or more Macs that serve the
  selected plan were on, because the cloud picks one per turn and no relay receipt or turn event the
  desktop receives names the Mac (checked: `WorkRelayTurnChrome`, the relay receipt and
  `work_selection_read` carry no machine; docs/agent-place-icon-1128.md lists the server field that
  would). It was also unknown when the plan came with no Mac list.
- **Fix.** Main marks this Mac's own row in the plan's Mac list (`WorkRelayMachine.thisMac`, from
  `createOwnerRelay`'s new `thisDevice`). With several serving Macs on, the icon is this Mac when it
  is one of them; otherwise a new `macs` place, T3's generic Mac glyph with "Working on your Macs"
  ("…which are off" and dimmed when every one is off), translated into vi, ja, zh, zh-Hant. A plan
  with no Mac list is "your Macs" too. Cloud agents keep the cloud. The "Mac that served the latest
  turn" step is not built: the desktop receives no such fact today.
- **Tests.** `agent-place.test.ts` (this Mac among two; neither; all off; no Mac list; the words),
  `agent-place-icon.test.tsx` (the generic Mac and its label after the read; nothing after a failed
  read), `agent-title-place.test.tsx` (this Mac; your Macs), `relay.test.ts` (`thisMac`). The dev
  fixture (`agent-place-entry.tsx`) gained the two two-Mac assistants for the screenshots.
