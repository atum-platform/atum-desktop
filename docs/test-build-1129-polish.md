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
