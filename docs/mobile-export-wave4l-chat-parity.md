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

- Catalog 4229 → 4272 (+43 added, 0 refreshed, 0 removed). `copy-contract.json` gains 43 parameter
  entries and 3 exact-value selectors (`searched`, `skipped`, `phone.deviceChats`, each `count=1` with a
  `count=0` alternative).
- Inventory: two new rows, `apps/desktop/src/matrix/roster-message-results-copy.ts` (`copy`) and
  `apps/desktop/shared/matrix-phone-trust-copy.ts` (`copy`).
- Glyphs, copy map and `atum-kit-tokens.json` are unchanged (`71aaba38…`). `schemaVersion` 1, 44 members,
  and all hashes match.

### For the phone repin

- **Manifest SHA-256: `e6fa4a19c16224cb3477715670dbbf07761ad89063e1ec23501251c61a41528d`** (main, after
  #185, is `ce15ade70cddafe5fea8f98d75088802d5f8940393022602f88cb7c3e0698a37`).
- `Localizable.xcstrings`: `ca4edb8a37d876bf9d72683c30512f94f55d7a29c8514386e9131dd3d0010729`
- `copy-contract.json`: `4f569a9ab53742ac41b30a820f7bc963d2001008cb042ec27411a574ffff2789`
- `copy-inventory.json`: `89bb490a7d7ea9e25bfcaa576b2f7b2153794cace806e39dd266db929c4b61d8`
- `glyphs.json` (unchanged): `3f97e2f47462e215ffc6573ece5df0ff51c765142c36e7add999e9a6177b0702`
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

## Checks

The checks and their exit codes are recorded in `docs/ports/mobile-export-wave4-copy.md` ("Wave 4l").
