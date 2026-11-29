# Phone export, wave 4l: chat parity words (phone #119)

Phone PR atum-mobile-client #119 (`feat/chat-parity-phone`) names 65 distinct copy keys (111 literals)
that its pin (`a13e7275`, wave 4f) doesn't carry. Its `tests/test_copy_keys_in_pin.py` fails on them. This
wave gives the phone the words that desktop owns, and it records where each phone key now comes from.

Branch `feat/mobile-export-wave4l-chat-parity`, from desktop main `a2f13858` (#185, wave 4k). Producer
inputs are on atum-app `chore/mobile-export-wave4l-keys`, which starts from wave 4k's `8bc04fd3`. The
record is in `wave4l/README.md` there. Both branches are local only. They have not been pushed.

## Where the 65 keys come from

| Group | Keys | Route |
|---|---|---|
| Already on desktop main | 13 | No export work. They shipped after the phone's pin (waves 4g–4k), so a repin to this wave resolves them. |
| Notification menu (`shared/matrix-notification-copy.ts`) | 2 | Exported as is (`notifications`, `failed`). |
| Message search (`roster-message-results`) | 15 | The table moved into a copy module the producer can read. **Phone renames the prefix.** |
| Phone trust (`shared.matrix-phone-trust-copy.copy.*`) | 35 | 13 map to existing desktop keys (route a). 22 are phone-only and now live in the new `shared/matrix-phone-trust-copy.ts` (route b). |

### Already on main (13, no change)

`src.matrix.thread-copy.copy.allThreads`; `src.matrix.roster-create-copy.copies.{filterMenu, filterAll,
filterUnread, filterFavourites}`; `shared.matrix-notification-copy.copy.{encryptedMentionsHelp,
roomModes.{inherit,all,mentions,nothing}, roomModeHelp.{all,mentions,nothing}}`.

### Notification menu (2, new)

`shared.matrix-notification-copy.copy.notifications` ("Notifications") and `.failed` ("Could not save
notification settings. Try again."). Both are #155's words, unchanged, in all five locales.

### Message search (15, new, renamed)

The producer reads only `*-copy.ts` and `copy.ts` modules, so it couldn't read the table inside
`src/matrix/roster-message-results.tsx`. The table moved, unchanged, into
`src/matrix/roster-message-results-copy.ts` (`copy`, read through `rosterSearchCopy(locale)`). The
component and `useRosterSearchCopy()` read it from there, so desktop renders the same words.

The phone's own coverage words (`phone.*`) have no desktop moment. The phone searches its SDK index, not
loaded history, so desktop's `privatePlaceholder` and `loaded` lines don't apply there. They are written
under `copy.phone` in the same module, in all five locales, from the wording the phone carried. Desktop
never reads them. `loaded` (three numbers) and desktop's `privatePlaceholder` are not exported.

Phone renames (prefix `src.matrix.roster-message-results.copy.` → `src.matrix.roster-message-results-copy.copy.`):

| Phone key now | Exported key | Args |
|---|---|---|
| `plain`, `device`, `latest`, `company`, `partial` | same leaf | none |
| `searched.one` + `searched.other` | `searched` (plural), `searched.count=1`, `searched.count=0` | `%lld` count |
| `skipped` | `skipped`, `skipped.count=1`, `skipped.count=0` | `%lld` count |
| `phone.privatePlaceholder`, `phone.historyIncomplete`, `phone.deviceUnavailable`, `phone.plainFailed` | same leaf | none |
| `phone.deviceChats.one` + `phone.deviceChats.other` | `phone.deviceChats` (plural), `.count=1`, `.count=0` | `%lld` count |
| `phone.earliestMatch` | same leaf | `%1$@` day |

The phone's `%d` / `%@` substitution in `ChatSearchPendingCopy.format` gives way to `AtumCopy` arguments
(`.number(count)`, `.string(day)`), the way it already reads `thread-copy` `replies`. English singular
grammar comes from the plural variations. The `count=1` exact keys keep the source branch for locales
with no `one` category.

### Phone trust (35)

#### Route (a): the phone reads desktop's existing key (13)

Each of these is a moment desktop already words. The phone drops its key and reads desktop's.

| Phone key (`shared.matrix-phone-trust-copy.copy.`) | Desktop key | en |
|---|---|---|
| `confirmWaitingBody` | `src.matrix.security-copy.copies.waiting` | Continue on the other device. |
| `useKeyInstead` | `shared.matrix-approval-copy.copies.useKey` | Use recovery key |
| `incomingTitle` | `src.matrix.security-copy.copies.request` | Device verification |
| `confirmedToast` | `src.matrix.security-copy.copies.done` | Verification complete |
| `notConfirmedTitle` | `src.matrix.security-copy.copies.cancelled` | Verification cancelled |
| `peerCancelledBody` | `shared.matrix-approval-copy.copies.declined` | Your other device declined. |
| `timedOutBody` | `shared.matrix-approval-copy.copies.timeout` | That took too long — try again. |
| `unavailableBody` | `shared.matrix-approval-copy.copies.slow` | No answer yet. Your other device needs to be on, online and running Atum. |
| `keyTitle` | `src.matrix.security-copy.copies.recoveryTitle` | Recovery key |
| `verifyFirstBody` | `src.matrix.security-copy.copies.thisMacUnverified` | Not verified yet. Use your recovery key to verify it. |
| `retryNotReady` | `src.matrix.security-copy.copies.error` | That didn’t finish. Check your connection and the key, then try again. Some steps may already be done. |
| `readyBody` | `src.matrix.security-copy.copies.readySetUp` | Recovery is on. Keep your key safe. |
| `keyNotSaved` | `src.matrix.security-copy.copies.recoveryOff` | Not set up |

All 13 are already in the export, so these need no new keys. Desktop uses `cancelled` for every
verification that ends without a match (`security-panel.tsx`), so it covers mismatch, cancel and timeout
as the title. The phone keeps a body line under it for each cause.

#### Route (b): phone-only words in `shared/matrix-phone-trust-copy.ts` (22)

These are moments desktop doesn't have: this iPhone's emoji check, Save to Passwords, the Private chats
entry and the Private switch when a chat starts. The English starts from the phone's table, edited to
desktop's terms (`packages/atum-kit/STYLE.md` §15, `security-copy.ts`). The edits:

- "Confirm" becomes **"Verify"** (`confirmTitle`, `privatePeopleOnly`), and `mismatchBody` ends "so this
  iPhone wasn’t verified", matching approval-copy's "so this Mac wasn’t approved".
- "Encrypted end to end" becomes **"End-to-end encrypted"** (`person-info-copy`).
- Japanese uses 検証 for verify and **復旧キー** for recovery key (the phone had 確認 and 復元キー).
  Vietnamese uses xác minh and "biểu tượng" (`security-copy` `emoji`), and Simplified Chinese uses 表情.
- `incomingBodyUnnamed` folds into `incomingBody(device: string | null)`. This is approval-copy's pattern.

Keys: `confirmTitle`, `confirmStartBody`, `incomingBody` (`%1$@` device) + `incomingBody.device=null`,
`compareTitle`, `compareBody`, `mismatchBody`, `keyBody`, `saveToPasswords`, `keySavedToast`,
`existingBody`, `setUpElsewhereBody`, `retryBusy`, `retryStorage`, `securityTitle`, `securityLead`,
`thisIPhone`, `private`, `privateHelp`, `privateOneWay`, `privatePeopleOnly`, `privateNotReady`.

These keep their phone names, so the phone's only change is the
`incomingBodyUnnamed` → `incomingBody.device=null` rename (`{0}` becomes `%1$@`).

| Key | en |
|---|---|
| `confirmTitle` | Verify this iPhone |
| `confirmStartBody` | Compare emoji with Atum on another device you’re signed in to. |
| `incomingBody` | %1$@ asked to compare emoji with this iPhone. |
| `incomingBody.device=null` | Your other device asked to compare emoji with this iPhone. |
| `compareTitle` | Do these match your other device? |
| `compareBody` | Same emoji, in the same order. |
| `mismatchBody` | The emoji didn’t match, so this iPhone wasn’t verified. |
| `keyBody` | You’ll need it to read private chats on a new phone. |
| `saveToPasswords` | Save to Passwords |
| `keySavedToast` | Recovery key saved |
| `existingBody` | You already have a recovery key. Use it to unlock private chats on this iPhone. |
| `setUpElsewhereBody` | Set up security from another device you’re signed in to, or do it later. Your chats keep working. |
| `retryBusy` | Another step is still finishing. Try again in a moment. |
| `retryStorage` | This iPhone couldn’t keep the key safely. Try again. |
| `securityTitle` | Private chats |
| `securityLead` | Private chats are end-to-end encrypted. Set them up once on this iPhone. |
| `thisIPhone` | This iPhone |
| `private` | Private |
| `privateHelp` | End-to-end encrypted. Assistants can’t join. |
| `privateOneWay` | Can’t be turned off later. |
| `privatePeopleOnly` | Private chats can only include people Atum can verify. |
| `privateNotReady` | Private chats need setting up again on this iPhone. |

## Export

- Catalog 4229 → 4272 (+43 added, 0 refreshed, 0 removed) on the first export; 4317 → 4360 on main #197 (r3). `copy-contract.json` gains 43 parameter
  entries and 3 exact-value selectors (`searched`, `skipped`, `phone.deviceChats`, each `count=1` with a
  `count=0` alternative).
- Inventory: two new rows, `apps/desktop/src/matrix/roster-message-results-copy.ts` (`copy`) and
  `apps/desktop/shared/matrix-phone-trust-copy.ts` (`copy`).
- Glyphs, copy map and `atum-kit-tokens.json` are unchanged (`71aaba38…`). `schemaVersion` 1, 44 members,
  and all hashes match.

### For the phone repin

- **Manifest SHA-256: `3c52af7932f3923bbcda294c176c3417bc5259a3d8777ebd3a2ae208adab94c0`**, after the
  r3 merge with main #197 (waves 4m and 4n; see "Merge with main (#197, r3)"). Earlier 4l values were
  `e6fa4a19…` (first export) and `e15408b4…` (r2, on #190). Main `4f29e772` is
  `6500037e03667da6a8ae08ab9376736cf1d3682b57b4eb03796c85f5354444de`.
- `Localizable.xcstrings`: `13cb4f215febd374ad2ef7a7d8819e56d1608868f445f603d08cf646cf351312`
- `copy-contract.json`: `3076142f0b334cf160ce9910ef49cc5f88939cda2e3e145e3364f2da4324963e`
- `copy-inventory.json`: `66d44bbfc941c13328273de40240bd18891e8d13558bb6092a1e13f25dd72f03` (unchanged
  since r2)
- `glyphs.json` (unchanged): `3f97e2f47462e215ffc6573ece5df0ff51c765142c36e7add999e9a6177b0702`
- `phone-copy-map.json` (unchanged): `291f16ba278615663348a55f14a1df86b7fde5981807898fa3d4c89b88c31c32`
- No removals on desktop. On the phone, the renames above (the search prefix, `searched`/`deviceChats`
  plurals, `incomingBody.device=null`) and the 13 route (a) keys replace the phone's pending keys. The
  revision to pin is this PR's merge commit on main.

## Producer run (reproduction)

1. Scratch root: `git archive HEAD apps/desktop packages/atum-kit` from this branch, plus atum-app
   `chore/mobile-export-wave4l-keys`'s `packages/mobile-design-exports` (without `dist`).
2. Run dependencies, at desktop's lockfile versions: typescript 6.0.3, esbuild 0.28.1,
   @phosphor-icons/core 2.1.1, zod 4.6.6, nanostores 1.3.0, @nanostores/react 1.1.0 and react 19.2.7
   (Node 22.23.1).
3. Producer input changes (committed on the producer branch):
   - `phone-export-keys.json`: +43 keys (2 notification, 19 search, 22 trust).
   - `scripts/copy.mjs`: `POSITIONAL_SIGNATURES` gains
     `src.matrix.roster-message-results-copy.copy.loaded` (`messages,rooms,eligible`). Desktop's
     loaded-history line has three numbers and needs a converter now that the producer can read it.
     It is converted but never promoted.
   - `test/phone-export-keys.test.mjs`: a wave 4l test. It checks that all 43 keys are promoted and
     exported in five locales against desktop's source, their argument kinds and the plural and
     `device=null` branches. It also checks that `loaded` and desktop's `privatePlaceholder` stay
     home, and it checks both inventory rows.
   - `wave4l/spec.json` (43 added, no refresh, no removal) and `wave4l/README.md`.

   For this run only, the scratch copy's `glyph-map.json` gave the eleven still-unmapped aliases
   throwaway `circle` entries, as in wave 4k. `glyphs.json` is not spliced in this wave.
4. `node scripts/export.mjs` 0, `node scripts/export.mjs --check` 0, `node --test test/*.test.mjs` 51/51.
5. `node wave4/splice4.mjs <root> <this dist> wave4l/spec.json` printed
   `{"added":43,"refreshed":0,"removed":0,"strings":4272}`. Its staleness guard passed, so every entry
   the public catalog shares with the producer is unchanged. A trial run into a copy came out
   byte-identical to this dist.

## Merge with main (#190)

Desktop main moved from `a2f13858` to `222288e6` (trains #189 and #190). Merge commit `bf40b40f`, no rebase.

- **The one conflict, `src/matrix/roster-message-results.tsx`.** Main (#189) added a single string, `searchIn`
  ("Search in"), to the copy table that 4l had moved out. `roster-filter-button.tsx` reads it through
  `useRosterSearchCopy()`. Main changed nothing else in the file, so the resolution keeps 4l's `.tsx`. That
  file holds main's markup unchanged, with every string read through `rosterSearchCopy(locale)`. `searchIn`
  moved into `roster-message-results-copy.ts` with main's own five translations (en "Search in", vi "Tìm
  trong", ja "検索対象", zh "搜索范围", zh-Hant "搜尋範圍"). The copy test also checks that it is non-empty in
  every locale. Main deleted none of the strings 4l exported.
- **No key changes.** `searchIn` is a desktop roster-filter label and is not in `phone-export-keys.json`, so
  the producer reads it but doesn't promote it. The catalog stays at 4272, and `Localizable.xcstrings`,
  `copy-contract.json`, `phone-copy-map.json` and `glyphs.json` are byte-identical to the first 4l export.
- **Inventory +2 rows from main.** Main added two copy modules, `src/matrix/settings-index-copy.ts`
  (`copies`) and `shared/matrix-agent-screen-copy.ts` (`copy`). The splice takes the producer's
  inventory, so the re-splice lists them. They bring no exported keys. `copy-inventory.json` and the
  manifest are the only dist files that change.
- **Main's public catalog is stale for 4 keys, which this wave leaves alone.** #190 renamed Store to
  Discover in desktop source, but it didn't re-export. So `desktop.atum.discover.shelvesAria` ("Store
  shelves" → "Discover shelves"), `desktop.atum.discover.title`, `desktop.atum.nav.discover` and
  `src.matrix.workbench-copy.copy.seeAll` ("Store" → "Discover") differ between main's dist and the
  producer. `splice4.mjs`'s staleness guard therefore refuses main's dist. Decision: 4l doesn't refresh
  them. They are outside chat parity, and leaving them keeps the phone's catalog bytes for this wave
  unchanged. They need a refresh wave (spec `refresh`, same contracts) so that the phone says Discover
  as desktop does. Wave 4m (atum-app `46193b5c`) doesn't refresh them either.
  To re-splice on the merged tree, the producer branch carries `wave4l/splice4-drift.mjs`. It is
  `splice4.mjs` with one change: the final guard allows exactly those 4 keys, fails if the drifted set
  is any different, and leaves their public values as they are.
- The 23 public keys the producer no longer emits (old `person-info-copy`, `assistant-card`,
  `launch-copy.openAnyway`, `workbench-copy.openBesideWord`) were already absent from source at
  `a2f13858`. They are not new with this merge, and they are left for a removal wave.

### Re-run on the merged tree

Scratch root: `git archive bf40b40f apps/desktop packages/atum-kit`, the producer branch's package without
`dist`, the same run dependency versions (copied node_modules), Node 22.23.1, and the same eleven throwaway
`circle` glyph aliases.

| Check | Result | Exit |
|---|---|---|
| `node scripts/export.mjs` | wrote dist | 0 |
| `node scripts/export.mjs --check` | clean | 0 |
| `node --test --test-concurrency=1 test/*.test.mjs` | 51/51 | 0 |
| `splice4.mjs` against main's dist (`222288e6`) | refused: `still stale: desktop.atum.discover.shelvesAria` (main's drift, above) | 1 |
| `wave4l/splice4-drift.mjs` against main's dist | `{"added":43,"refreshed":0,"removed":0,"strings":4272}` | 0 |
| Splice output vs this branch's dist, run twice from fresh copies of main's dist | byte-identical (after the inventory was taken) | 0 |
| Manifest hashes | 44 members, all match | 0 |
| `packages/atum-kit` `node scripts/build.mjs --check` | clean | 0 |
| Phone importer `validate` (atum-mobile-client `scripts/import-design-exports`, read-only, loaded as a module) on this dist | ok | 0 |
| TypeScript 6.0.3, strict + `noUnused*`, on `roster-message-results-copy.ts` and its test | 0 errors in those files. The rest are from `@/i18n`'s app graph with no installed deps | 2 overall |
| `roster-message-results-copy.test.ts`, bundled with esbuild, run with node:assert stand-ins for `it`/`expect` | 1/1 | 0 |
| `python3 scripts/public_guard.py --base origin/main --head HEAD` | pass, on its own exit code | 0 |

Not run: vitest proper, whole-project `npm run typecheck` and lint, and the `.tsx` type check (they need the
full install, which can't finish on this host). `roster-message-results.tsx` and `roster-filter-button.tsx`
were read-checked. The `.tsx` is 4l's file unchanged, and `searchIn` is typed through `RosterSearchCopy`.

## Merge with main (#197, r3)

Desktop main moved from `222288e6` to `4f29e772`: wave 4m (#192, agent Screen, +20 keys) and wave 4n (#197,
Settings, Discover and Connections, +68 keys and 7 refreshes). Merge commit `e652729b`, no rebase.

- **The one conflict, `dist/manifest.json`.** The other three generated files (`Localizable.xcstrings`,
  `copy-contract.json`, `copy-inventory.json`) auto-merged, but none of the four was trusted as merged. All
  four are the splice's output: wave 4l's unchanged `wave4l/spec.json` applied to main's dist. The worktree's
  dist is byte-identical to that output (`diff -r`; `dist/README.md` is `export-ignore` and equal to main's).
- **Producer brought up to 4n.** atum-app `chore/mobile-export-wave4l-keys` merged
  `chore/mobile-export-wave4n-keys` (`f7974f0ccd`, which carries 4m's `46193b5c4e`) as `b989a01a2a`, then
  recorded the run in `wave4l/README.md` (`6d792b17bc`). Both conflicts were additive:
  `phone-export-keys.json` keeps 4l's 43 keys and appends 4m's and 4n's (4364 promoted, no duplicates), and the
  test file keeps all three wave tests. Still local only, not pushed.
- **The #190 drift is gone.** 4n refreshed the four Discover keys that r2 left stale, so plain `splice4.mjs`
  passes its staleness guard again (0 stale). `wave4l/splice4-drift.mjs` is no longer used.
- **Key counts.** Main (after 4n): 4317. 4l adds 43 (2 notification, 19 search, 22 trust), 0 refreshed, 0
  removed. Total 4360. No key from main is lost, and none of main's entries changes (checked key by key). All
  of r2's 4272 keys are present; the only values that differ from r2 are 4n's 7 Discover refreshes.
  `copy-contract.json` keeps main's entries and gains 4l's 43 parameter entries and 3 exact-value selectors.
  The xcstrings change against main is +1528 lines, 0 deleted (histogram diff).
- The same 23 public keys the producer no longer emits remain (see r2). They are left for a removal wave.

### Re-run on the merged tree

Scratch root: the merged tree's `apps/desktop` and `packages/atum-kit`, the producer branch's package without
`dist`, r2's run dependencies (copied node_modules, same versions), Node 22.23.1, and the same eleven throwaway
`circle` glyph aliases. No `npm install`.

| Check | Result | Exit |
|---|---|---|
| `node scripts/export.mjs` | wrote dist | 0 |
| `node scripts/export.mjs --check` | clean | 0 |
| `node --test --test-concurrency=1 test/*.test.mjs` | 53/53 (4l, 4m and 4n tests included) | 0 |
| `wave4/splice4.mjs` against main's dist (`4f29e772`), run twice from fresh copies | `{"added":43,"refreshed":0,"removed":0,"strings":4360}` each, staleness guard clean | 0 |
| The two splice outputs, and the worktree dist, `diff -r` | byte-identical | 0 |
| Key check against main's catalog | 0 lost, 0 changed, 43 added | 0 |
| Manifest hashes | `schemaVersion` 1, 44 members, all match | 0 |
| `packages/atum-kit` `node scripts/build.mjs --check` | clean | 0 |
| Phone importer `validate` (atum-mobile-client `scripts/import-design-exports` at `ba875638`, read-only) on this dist | ok, 45 files | 0 |
| Both 4l copy tests (`roster-message-results-copy.test.ts`, `matrix-phone-trust-copy.test.ts`), bundled with esbuild, `vitest` aliased to a node:assert shim | 3/3 cases | 0 each |
| TypeScript 6.0.3, strict + `noUnused*`, on the two 4l copy modules and their tests | 0 errors in those files. All 139 are in `@/i18n`'s app graph with no installed deps | 2 overall |
| `python3 scripts/public_guard.py --base origin/main --head HEAD` on `e652729b` | PASS, 6 new commits | 0 |

Not run: vitest proper (not in node_modules), whole-project `npm run typecheck` and lint, and the `.tsx` type
check. They need the full install, which can't finish on this host, and run in hosted CI. The merge changed no
4l TypeScript; main's edits to `mobile-copy.ts` and `mobile-device-copy.ts` came in without conflict.

## Checks

The checks and their exit codes are recorded in `docs/ports/mobile-export-wave4-copy.md` ("Wave 4l").

## CI fix (29 Nov)

The first hosted `client` run on PR #196 failed the client typecheck boundary: `roster-message-results-copy.test.ts` used vitest globals (`it`, `expect`) that the client tsconfig does not declare. Both new copy tests (`shared/matrix-phone-trust-copy.test.ts`, `src/matrix/roster-message-results-copy.test.ts`) now import `expect` and `it` from `vitest`, like their siblings. No copy or export change.
