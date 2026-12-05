# Desktop P0-B: people directory failures and poll/place localization

| Requested outcome | State |
| --- | --- |
| People directory failures are said plainly (never "no matches"), with Retry | Implemented locally (branch `feat/p0-desktop-b-directory-error-l10n`). Installed Desktop and live homeserver checks are still pending. |
| Poll and place dialogs, rows and composer items in all five desktop locales | Implemented locally. Installed Desktop checks are still pending. |

## Cross-family R1 review (`review-p0-desktop-b-20261205-r1`, HOLD): three P1 fixes

1. **When Find and the directory both fail, the pickers keep the directory's recovery.**
   `person-search.tsx` and `group-picker.tsx` used to hide the directory's
   `PeopleDirectoryNotice` (rate limit with its delay, plus **Try again**) whenever the exact
   `@handle` Find had also failed. Now both notices render independently. Find's failure stays
   under Find (`data-matrix-person-find-failed` / `data-group-picker-find-failed`). The Group
   Picker also keeps its **Find @name on Atum** row after a failed lookup, so Find can be run again.
2. **Native directory refusals keep their recovery class across the SDK seam.**
   `searchMatrixPeople` (`people-search-sdk.ts`) now sorts a homeserver failure into one of four
   fixed codes, using the shared `matrixPeopleSearchFailureCode` (`shared/matrix-people-search.ts`):
   `429` / `M_LIMIT_EXCEEDED` becomes `matrix_people_search_limit:retry_after_ms=<n>` (the delay
   comes from the SDK's `getRetryAfterMs()`, meaning the `Retry-After` header and then the body's
   `retry_after_ms`, capped at 1 h). `401` / `M_UNKNOWN_TOKEN` / `M_MISSING_TOKEN` becomes
   `matrix_people_search_authentication`. Anything else becomes `matrix_people_search_unavailable`.
   `sdk-error-code.ts` lets exactly these codes through (a strict regex; server text never
   crosses). `main-people-search.ts` turns them into `{ ok: false, error: 'limit',
   retryAfterSeconds }` or `{ ok: false, error: 'authentication' }` through
   `matrixPeopleSearchRefusal`. `people.ts` already turned those into
   `rateLimited(seconds)` / `signedOut`. The two older callers of `searchPeopleDirectory`
   (`roster-global-search.ts`, `team-space/invite-sheet.tsx`) still get an array on success and
   a rejection on failure.
3. **Places sent from Desktop read in the reader's language.** Desktop's `locationSend`
   (`sdk.ts`, unchanged) writes the body `Location: lat,lon`. `rich-row.tsx`
   (`matrixLocationLabel`) treats that body, a bare `geo:`/coordinate pair, and the
   `Location geo:… at …` form as fallback text, and shows the localized `copy.place(coordinates)`
   instead. The five locales are en `Location:`, vi `Vị trí:`, ja `位置情報:`, zh / zh-hant `位置：`.
   A sender's own caption (for example `Meet here` or `Location: Cà phê Giảng`) shows as written.
   An empty body still falls back to `copy.openLocation`.

## Cross-family R2 review (HOLD): two P1 fixes

1. **Rate-limit countdowns now tick down.** A rate limit now stores a deadline when its answer
   arrives (`retryAt = now + retryAfterSeconds`, from `retryDeadline`). The shared
   `useRetrySeconds` hook in `person-search.tsx` ticks once a second until that deadline, then
   stops. `SearchRefusalText` renders it, and both pickers use it for the directory notice and for
   Find's own failure. The text counts down (30 s, 20 s, …). At 0 it says the new
   `rateLimitOver` ("You can search again now.", in all five locales) and **Try again** stays.
   A new rate-limit answer, for example after Retry, restarts the countdown. Unmounting or the
   deadline passing clears the timer.
2. **Real captions are kept.** `rich-row.tsx` now localizes only exact machine-generated bodies:
   `Location: <lat>,<lon>` (Atum's `locationSend`), a bare `geo:` URI, a bare `lat,lon`, and
   Element's `Location geo:… at <ISO-8601 UTC time>`. Prose such as
   `10.5,106.4 at the main entrance`, `Location: 10.5,106.4 near the gate`, or
   `Location geo:10.5,106.4 at the main entrance` shows as written.

## Cross-family R3 review (HOLD): one P1 fix

- **Exact-email Find keeps the server's retry delay.** In Add contacts, the automatic email
  lookup (`lookupPersonByEmail`) used to settle without a deadline. A `limit` refusal with
  `retryAfterSeconds: 30` therefore showed "Try again in a moment." instead of counting down. Every
  Find path now settles through `finishedLookup` (`person-search.tsx`): email and `@handle` in
  Add contacts, and `@handle` in Group Picker. So a rate limit always carries its `retryAt` and
  counts 30 → 20 → `rateLimitOver`. Group Picker has no email lookup.

## Cross-family R4 review (HOLD): one P1 fix

- **A Find that lands after the query changed no longer picks anyone.** In Add Members
  (`group-picker.tsx`), typing `@lan`, clicking Find, then changing the text to `mai` used to let
  the late answer call `remember`. That added `@lan` to the selected members, so **Add** could
  invite the wrong person. The bug was already on `origin/main`. Both pickers now keep the query
  on screen in a ref (`queryNow`). A Find answers only while it is the newest lookup *and* its own
  query is still shown. A late answer is dropped: it selects no one and writes no answer. It also
  clears its own "Searching…", so Find is offered again (enabled) if that text comes back.
  `person-search.tsx` applies the same rule to both its email and `@handle` lookups, through
  `settles(mine)`.

## Cross-family R5 review (HOLD): one P1 fix

- **Typing the same text again no longer brings back an old Find.** R4 compared the query as a
  string. So `@lan` → Find (pending) → `mai` → `@lan` let the first lookup through: Group Picker
  selected Lan, and Add contacts showed Lan with **Message**, for both `@handle` and exact email.
  Both pickers now go back to `origin/main`'s rule. Every text change starts a new lookup
  generation, which stops older lookups from counting. The change happens in a `useLayoutEffect`
  on `query`, during the commit, so no answer can arrive between render and reset. It also resets
  Find to idle, so no "Searching…" is left behind. A Find answers only if its generation is still
  the newest. The R4 string-comparison guard (`queryNow`) is removed.

The P0-Desktop-A files (`sdk.ts`, `message.ts`, `rich-media.ts`, `media.ts`, `shared/matrix.ts`,
`shared/matrix-rich-content.ts`, `ipc-policy.ts`) were not changed.

## Verification (Node 24.21.0)

- `npm --prefix apps/desktop run check:lint` exits 0 (0 errors; the 5316 warnings were already there).
- `npm --prefix apps/desktop run test:ui:parallel -- <15 P0-B and related suites>`: 15 files, 244 tests passed.
- `npx vitest run --project electron electron/matrix/main-people-search.test.ts electron/matrix/main-aliases.test.ts`: 2 files, 22 tests passed.
- The new picker and location regression tests fail against the previous commit (`7c3fb914`) and
  pass with these fixes.
- R2 (Node 24.21.0): `check:lint` exits 0 (0 errors). The 12 required `test:ui:parallel` files
  pass (174 tests). The electron `main-people-search` test passes (11 tests). The R2 countdown
  and caption regression tests fail against `d17122bf` (9 failures) and pass with the fixes.
- R3 (Node 24.21.0): `check:lint` exits 0 (0 errors). The 12 required `test:ui:parallel` files
  pass (175 tests). The electron `main-people-search` test passes (11 tests). The email countdown
  regression test fails against `9a49c724` ("Try again in a moment.") and passes with the fix.
- R4 (Node 24.21.0): `check:lint` exits 0 (0 errors, 5332 warnings, the same as R3; no new
  warnings). The 12 required `test:ui:parallel` files pass (177 tests). The electron
  `main-people-search` test passes (11 tests). The stale-Find regression tests in both pickers fail
  against `747b3c0b` (the late answer picks `@lan` / shows it) and pass with the fix.
- R5 (Node 24.21.0): `check:lint` exits 0 (0 errors, 5332 warnings; the per-file counts for the
  four touched files match the previous commit). The 12 required `test:ui:parallel` files pass
  (180 tests). The electron `main-people-search` test passes (11 tests). `contact-invites`,
  `roster-create`, `conversation-controls` and the Find/@name/welcome cases in `app.test.tsx` also
  pass. The three `@lan → mai → @lan` regression tests (Group Picker `@handle`, Add contacts
  `@handle` and exact email) fail against `4b37eb14` and pass with the fix.
