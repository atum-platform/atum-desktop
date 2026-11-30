# r17 desktop assembly (1 Dec)

Branch `feat/r17-desktop-assembly`, from main `da496acd` (#204, waves 4q and 4r). It assembles the desktop half of
the r17 phone release, which owns the mobile export the phone pins. Three pushed branches are merged in this order,
each as a merge commit:

1. `feat/mobile-export-wave4s-pets` (`6b3f800b`): the pets' sheets, `pet-sprites.json`, `pet-engine.json` and the
   four Roam switch keys. Clean merge.
2. `feat/mobile-export-asr-c1` (`f62d155c`, review r1 fixed): App Store blockers C1, the account deletion request
   flow, Sign in with Apple and linking, and the two-step sign-in interim words (36 added, 5 refreshed). The source
   files merged cleanly. In the dist, `manifest.json` conflicted, and the catalog and contract only merged at the
   text level. All three were reset to main plus wave 4s and **regenerated** with the export tooling (below). No hash
   was edited by hand.
3. `feat/drop-coming-soon-apps` (`0e8a371b`, owner request 30 Nov): removes the coming soon placeholders. Clean
   merge, no export change (checked by a fresh producer run on the final tree).

## Regeneration

The producer is private, and its branch names and commits stay out of this public repository. C1's producer inputs
were cut from wave 4p, and their `splice-c1.mjs` still carried wave 4p's fourteen-key drift set, which no longer holds
after wave 4q refreshed eight of those keys. The assembly producer therefore combines C1's inputs with wave 4s's
(which stack 4q and 4r) and the producer's current main (no overlap). The key-list conflicts were resolved by keeping
both sides (no duplicates). It adds `wave-r17/splice-c1-r17.mjs`, wave 4s's splice with only its header changed,
which keeps the six Add contacts keys (#195) as the known drift set.

The run used a scratch root with this tree's `apps/desktop`, `packages/atum-kit`, `packages/model-client` and root
config (`git archive` of the merge index), the producer package without `dist`, the eleven usual throwaway `circle`
glyph aliases (this run only), and `node_modules` borrowed from an installed desktop checkout.

- `export.mjs` 0, `export.mjs --check` 0, both on the C1 merge tree and again on the final tree.
- `splice-c1-r17.mjs <root> <dist> ../wave-asr-c1/spec.json` printed
  `{"added":36,"refreshed":5,"removed":0,"resources":0,"strings":4427,"members":50}`. A second run into a fresh copy
  of the wave 4s dist was byte-identical in all five files. The result is also semantically identical to the text
  merge of the two branches' catalogs and contracts.
- On the final tree, every catalog entry the snapshot shares with the producer matches except the six known drift
  keys, contracts agree, and `copy-inventory.json` and `phone-copy-map.json` equal the producer's. The 24 public keys the
  producer no longer generates and the 27 it generates but doesn't publish are the same gaps main already has.

## Key counts

main 4387 + wave 4s 4 + C1 36 = **4427**. None of main's, 4s's or C1's keys were dropped, and the two sets don't
overlap. Every entry carries all five locales (`en`, `vi`, `ja`, `zh`, `zh-Hant`). Every C1 entry equals the C1 branch
byte for byte, including the seven legal-pending ones (`deletionRows0Detail`, `deletionRows1Detail`,
`deletionRows2Detail`, `deletionConfirmBody`, `deletionRefundEligible`, `deletionRefundAction`, `deletionTimeline`).
Their pending marker (the source comment in `mobile-copy.ts` and the "Legal review pending" section of
`docs/ports/mobile-export-asr-c1-copy.md`) is kept unchanged. Every main entry C1 didn't refresh keeps its wave 4q/4r
wording.

## For the phone repin

- Manifest SHA-256: `a97df6927098ff8b40cd040b1fc7dd2e513a63536c5cb134d0166e175e3d9780` (50 members, all hashes
  match). This replaces both `cb8816fe…` (wave 4s alone) and `d405ab6b…` (C1 alone).
- `Localizable.xcstrings`: `8d3ffef488c969dca807014cf19f612a4084f1d6be0c237fa22257e1dc3d548b`
- `copy-contract.json`: `07c013849c24977819d42e76020b86a6d61207b3c12cf98434ee855d828b6a13`
- `copy-inventory.json`, `phone-copy-map.json` and the pet resources are unchanged from wave 4s.

## Rules

- No new user-facing economic maths: none of the 45 changed catalog entries mentions bonus, paid, VND, ₫ or a rate in
  any locale.
- The retired moniker isn't in the catalog. Its occurrences elsewhere in the repository (the legacy-name matcher,
  tests and docs) are exactly those on main. The assembly adds none.

## Checks

Run locally on the build volume with `node_modules` borrowed by an ignored symlink from an installed desktop checkout
(older lockfile; vitest 4.1.12, typescript 6.0.3). Nothing was installed.

- Producer (scratch root, `--test-concurrency=1`, one file at a time): `phone-export-keys` 23/23, `phone-chat-keys`
  3/3, `copy` 8/8, `pet-export` 4/4.
- Desktop Vitest, `--maxWorkers=1`: `mobile-copy`, `brand-copy`, `vietnamese-copy-guard`, `no-meta-notice-copy`,
  `roster-model`, `app-roster`, `discover-panel`, `store`, and `pet-engine` `boundary`/`decide`/`profile`. 297 of 298
  passed on the first run. `brand-copy`'s module-import test timed out at 15 s (18.7 s on this I/O-bound disk), then
  passed alone with `--testTimeout=180000`.
- ESLint on the 16 touched desktop TS files: 0 errors, 24 style warnings (blank lines, `document` global).
- `tsc -p apps/desktop --noEmit`: 6 errors, all `Cannot find module` (`lucide-react`, `@audio/encode-opus`,
  `effect/Schema`) from the borrowed older `node_modules`, in files this assembly doesn't touch. None in touched files.
  Hosted CI runs the full typecheck and lint on the real lockfile.
- `scripts/public_guard.py --base origin/main --head HEAD`: see the coordinator's handoff.

## Review r1 (HOLD) fixes

- **P1, deletion receipt recovery.** `docs/ports/mobile-export-asr-c1-copy.md` now tells the phone to keep the original
  bearer with the idempotency key and body, and never to replace it while an attempt is unconfirmed. After any
  ambiguous answer, a replay that gives no receipt (a bare `401`, another `4xx`, a repeat failure or missing stored
  data) shows `P.deletionUnconfirmed` + `P.deletionContact` and keeps the attempt; "Nothing was changed"
  (`P.deletionFailed`) is for a confirmed refusal of a first submission only. Both keys already exist in five locales,
  so no copy changed: the export, the manifest (`a97df692…`) and the 4427-key count are unchanged, and the seven
  legal-pending keys are untouched. Desktop maps none of these answers.
- **P2, Discover hid real apps.** Atum Discover dropped every unavailable entry with zero legacy modes, which also hid
  surface-only and Matrix-native apps (valid with no modes). `roster_state` is now part of the renderer's catalog
  entry types (`lib/atum-app-catalog.ts`, `lib/atum-app-surfaces.ts`) and carried through the bridge as given, and the
  panel filters on `appIsComingSoon` (`roster_state === 'coming_soon'`), as Matrix Discover does. Tests: a coming-soon
  entry is hidden; unavailable zero-mode surface-only and Matrix-native entries stay listed (disabled); the bridge keeps
  `roster_state` (`lib/atum-app-catalog.test.ts`, new).
- **P3, private producer refs.** The private producer's branch names and commit IDs are removed from this doc,
  `docs/ports/mobile-export-asr-c1-copy.md` (and its private platform branch name) and the wave 4s section of
  `docs/ports/mobile-export-wave4-copy.md`. Public export hashes and the manifest stay.

## Review r2 (targeted, HOLD) fixes — coordinator, 1 Dec

- **P1, replay precedence.** In the POST answer map, recovery now wins on every replay after an ambiguous answer:
  a repeat `5xx`/timeout no longer reaches the plain retry row, and a `409` without a stored receipt no longer
  resends again (that would loop). Both go to `P.deletionUnconfirmed` + `P.deletionContact` with the attempt kept
  (`P.retry` stays available while the stored bearer, key and body are complete). The *first submission* rows are
  marked as such, and the r1 disposition summary matches. No copy changed.
- **P2, shipped Discover path.** The public build ships no producer for the renderer's `appSurface.catalog` bridge,
  so the r1 test only pinned a renderer contract. The shipped Discover is the Matrix path (`matrix/app-roster.ts`,
  fed by `shared/app-catalog.ts`'s parser, which keeps `roster_state`). New test in `matrix/app-roster.test.ts`:
  a zero-mode surface-only app and a zero-mode Matrix-native app are listed next to a tagged `coming_soon`
  placeholder, which never draws. The bridge comment and test name no longer claim a shipped producer.

## Main merge after Discover revamp A — coordinator, 1 Dec

Main's Discover revamp A (state-sorted Apps sections) conflicted with this PR's coming-soon removal in
`matrix/store/discover-view.tsx` and `store.test.tsx`. Resolution: keep main's layout, and drop
`roster_state: 'coming_soon'` apps from `appMatches`, so the Apps "Coming soon" section, its rows, search hits
and sheets never appear (owner, 30 Nov 2026). Hires and skills keep their beta-gated "Coming soon" section. Three
store tests now assert the absence instead of the section. Focused vitest: store, discover panel, app roster and
catalog 228/229; the one failure (`store-try` draft test) is a 5 s timeout on a memory-starved Mac, in code this
merge doesn't touch → hosted CI decides.
