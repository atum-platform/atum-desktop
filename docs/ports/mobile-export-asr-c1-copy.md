# App Store blockers C1: deletion, Sign in with Apple and two-step sign-in copy for the phone

Row **C1** of the App Store blockers plan (`atum-mobile` `docs/plans/2026-11-30-app-store-blockers.md`, section 3).
Branch `feat/mobile-export-asr-c1`, from desktop main `3d6262cc` (#209), whose export is wave 4p (manifest
`68f76b3c…`). Desktop's copy files stay the only source of the phone's words, in en, vi, ja, zh and zh-Hant. The
phone repins `packages/mobile-design-exports/dist/` through `atum-design.lock` / `DESIGN-PROVENANCE.md`.

Producer inputs are in the private producer, stacked on wave 4p's, and are kept out of this public repository. Their
record is the producer's `packages/mobile-design-exports/wave-asr-c1/README.md`.

Contracts the words follow: platform `spec/account-deletion/v1/` (§3 status/request/receipt, §5 what is kept, §7
errors), the D1 native profile (`spec/account-deletion/d1-native-profile.md`)
and `spec/apple-identity/v1/` (§4 sign-in, linking, email in use; §5 advertised methods; §6 revocation; §10 errors).

Desktop shows none of these words (desktop UI is out of scope: Settings › Account › Delete my account still drafts the
privacy email, and a Mac native deletion button is a separate product change). `legal-copy.ts` is unchanged, so the
desktop's email flow keeps its words.

## Changed keys (wording only; the keys are already public)

`D` = `src.matrix.mobile-device-copy.mobileDeviceCopy`. Each change updates all five locales in
`mobile-device-copy.ts`, the en/vi `effectiveSource` in `mobile-device-copy.trace.json`, and a `copyDispositions` note.

| Key | Was (en) | Now (en) | Why |
|---|---|---|---|
| `D.deletionRows0Detail` **(legal review pending)** | Account, encrypted server history, cloud workspace and enrolment. Deletion completes within 30 days. | Your account and profile, encrypted chat history on our servers, your Atum Drive files, and your assistants and cloud workspace. | Names the erased content (S1–S10). The deadline moved to `deletionTimeline`. |
| `D.deletionRows1Detail` **(legal review pending)** | Required billing records: up to 10 years. Backups: up to 30 days. Error reports … up to 90 days. Copies others received, local Mac memory and credentials may remain. | Required purchase and usage records: up to 10 years. Content-free deletion receipts: as long as those records. Records of which app was asked and when (no message text): 90 days after they’re settled. Backups: up to 30 days. Server logs: short-term, aiming for 30 days at most. Error reports and feedback that can’t be deleted per person: up to 90 days. Abuse reports are kept for safety. Messages and comments others already received, including apps in your chats and your comments on Atum updates posts, stay with them, and people who join later won’t see them. Memory and credentials kept only on your Mac stay until you remove them there. To remove website waitlist or contact messages, ask us. | Contract §5, every row: usage records follow the ledger; deletion receipts; app message records; logs; abuse reports; shared content others received (S8 hides it from later joiners); `localOnMac`; website forms on request (review r1 P2). |
| `D.deletionRows2Detail` **(legal review pending)** | Unused balance is removed. The server shows whether the fourteen-day refund conditions apply and links to the refund request before deletion. | If a purchase can be refunded, you can request the refund before you delete. Apple handles App Store refunds. Protons left in your balance end when your account is deleted. | Plan owner decision 3 (refund-first, recommended). The 14-day rule is the web's, and Apple decides App Store refunds. Terms §12: the rest ends at deletion. |
| `D.deletionReauthStatesAppleCodeUnavailableText` | Deletion can continue. You may need to disconnect Atum in Apple Settings. | Deletion can continue. Afterwards, remove Atum from Sign in with Apple in your Apple Account settings. | apple-identity §6 wording; Apple's own feature name per locale (Đăng nhập bằng Apple, Appleでサインイン, 通过 Apple 登录, 使用 Apple 登入). |
| `D.deletionProgressBody` | Deletion is in progress. You can check here until it is complete. | You’re signed out on this iPhone. Deletion is in progress, and you can check here until it’s complete. | The receipt screen is signed out and survives relaunch (plan §1 step 4). |

## New keys

`P` = `src.matrix.mobile-copy.mobilePhoneCopy`. 36 keys, every one in five locales. Two take one string argument
(`%1$@`); the rest take none. They are in `phone-export-keys.json` and, with their argument kinds,
`phone-chat-keys.json`.

### P1 native deletion

| Key | en | Where |
|---|---|---|
| `P.deletionTimeline` | We aim to finish within 24 hours. Deletion always completes within 30 days. | disclosure, under what's deleted |
| `P.deletionBalance` (`%1$@` = the phone's formatted Proton total) | Your balance: %1$@ Protons | disclosure, Protons row, **total only** |
| `P.deletionRefundEligible` | A purchase may be eligible for a refund. If you’d like a refund, you can request one before deleting. | when `protons.refundEligible` |
| `P.deletionRefundAction` | Request a refund | StoreKit refund sheet (App Store) or the support link (web) |
| `P.deletionBlockedTitle` | Before you delete your account | above `D.deletionStates*` blockers |
| `P.deletionConfirmBody` **(legal review pending)** | This can’t be undone. You’ll be signed out and won’t be able to sign in to this account again. Everything under “To be deleted” will be deleted, and what’s listed under “Retained” is kept as described. | the irreversible confirmation, under `P.deletionTitle`; it names `D.deletionRows{0,1}Label` in every locale (tested) |
| `P.deletionReauthWrongAccount` | That sign-in reached a different account. Sign in with the account you want to delete. | `403 reauth_subject_mismatch` |
| `P.deletionSubmitting` | Requesting deletion… | while the POST runs |
| `P.deletionUnconfirmed` | We couldn’t confirm your request. Your account may already be scheduled for deletion. Try again to find out. Trying again won’t send a second request. | any ambiguous POST answer: `5xx` (including `503 deletion_unavailable`), a timeout, or the connection lost after sending; retry resends the same key and body |
| `P.deletionAlreadyRequested` | Deletion was already requested for this account. | `409 already_requested` or `409 request_conflict` with no receipt to recover (see the state map) |
| `P.deletionUnavailable` | Account deletion isn’t available right now. Try again later. | the status `GET` answers `503` (feature off), before any request is sent; never for a POST |
| `P.deletionRateLimited` | Too many attempts. Wait a moment, then try again. | `429` |
| `P.deletionFailed` | Deletion wasn’t requested. Nothing was changed. Try again. | a refusal the server confirmed before accepting, on a first submission only: `400 invalid`, or another `4xx` not listed here. Never `request_conflict`, and never once an earlier submission was ambiguous (see recovery below) |
| `P.deletionStatusFailed` | Couldn’t load the deletion details. Try again. | the status GET failed |
| `P.deletionCompletesBy` (`%1$@` = `completesBy`, formatted by the phone) | Completes by %1$@ | the receipt; an inclusive deadline in every locale (vi `Hoàn tất chậm nhất vào`, ja `までに`, zh/zh-Hant `最迟/最遲`) |
| `P.deletionCheckProgress` | Check progress | the receipt's refresh action |
| `P.deletionProgressCheckFailed` | Couldn’t check progress. Deletion continues. Try again later. | progress GET failed (not a lost token) |
| `P.deletionCompleteBody` | You can close this screen. | under `D.deletionProgressStatesCompleteText` (Your account has been deleted.), which is the completion message |
| `P.deletionContact` | Lost track of a deletion, or have a question about one? Write to privacy@atumplatform.com. | the receipt's footer, and with `P.deletionUnconfirmed` when recovery after an ambiguous submission fails; the privacy contact is only for a lost receipt or an exception (§1 step 4) |

Reused unchanged: `P.deletionTitle` (the disclosure screen and the confirmation's question), `P.deletionHelp` (the disclosure screen), `D.deletionRows{0,1,2}Label`,
`D.deletionActionsDeletionReauthLabel`, `D.deletionStatesBlocked{Owner,Payout}Text`, `D.deletionStatesReconciliationText`,
`D.deletionReauth{Title,Body}`, `D.deletionReauthActionsDeletionProgressLabel`, `D.deletionReauthStates{Cancelled,NonceExpired}Text`
(`401 reauth_required`), `D.deletionProgressTitle`, `D.deletionProgressStates{Accepted,Complete,TokenLost,Replay}Text`,
`P.retry`, and `src.matrix.legal-copy.copy.{deleteAccountAction,deleteAccountConfirm}` (the Settings row and the
confirmation's button). The phone stops using `deleteAccountDialogBody`, `deleteAccountSubject`, `deleteAccountBody` and
`deleteAccountFailed` (the email flow); they stay public for desktop and older pins.

### POST answer → what the phone shows (review r1)

The phone keeps the idempotency key, the exact body, **the original bearer token that sent them** and any receipt in
the Keychain until it has a receipt or a confirmed refusal. It never discards or replaces that bearer (no sign-out, no
token refresh into its slot) while an attempt is unconfirmed: an accepted deletion revokes the account's sessions, so a
replay under a new or refreshed token can't reach the stored attempt. The database keeps a key only on an accepted
request (migration 0561: "a refused attempt leaves none"), so `request_conflict` means a deletion with that key was
accepted.

**After an ambiguous submission** (any row marked *ambiguous* below), "Nothing was changed" is never shown again for
that attempt. Every later answer that doesn't yield a receipt or progress — including a bare `401` (the accepted
deletion revoked the bearer), any other `4xx`, a missing stored bearer, key or body, or a replay that fails again —
shows `P.deletionUnconfirmed` + `P.deletionContact` (the privacy contact) and keeps the stored attempt. Only a receipt
(`202`, or progress from a `409` matched to a stored receipt) clears it. No new key is needed: both are already exported.

**Precedence (review r2):** on every replay (any POST after an *ambiguous* answer), the recovery row is checked first and
wins over every row below except a receipt: a repeat `5xx`/timeout does not use the plain retry row, and a `409` without a
stored receipt does not resend again (that would loop). The rows marked *first submission* apply only before any
ambiguous answer.

| Answer | Shows | Then |
|---|---|---|
| `202` | `D.deletionProgressStatesAcceptedText`, `D.deletionProgressBody`, `P.deletionCompletesBy` | store `requestId` + `statusToken`; signed-out receipt |
| `5xx` (any, including `503 deletion_unavailable`), timeout, connection lost after sending, on a *first submission* (*ambiguous*) | `P.deletionUnconfirmed` + `P.retry` | retry resends the same key and body under the same stored bearer. D1 may have fenced the account (state `deleting`) before a Matrix/Drive step failed, so never say nothing changed |
| **replay** after an *ambiguous* answer, any answer that is not a `202` or a `409` matching a stored receipt: bare `401`, any other `4xx`, a `409` without a stored receipt, a repeat `5xx`/timeout/connection loss, or the stored bearer, key or body is missing | `P.deletionUnconfirmed` + `P.deletionContact` (+ `P.retry` while the stored bearer, key and body are complete; retry resends them unchanged) | keep the stored attempt; never `P.deletionFailed`, never an automatic resend. Takes precedence over every row below |
| `409 already_requested` (`details.requestId` only) | with a stored valid receipt for that `requestId`: the receipt (progress) | |
| | otherwise, on a *first submission* with a stored unconfirmed key and body: resend them once (replay gives a `202` with a new token); a replay that answers `409` again without a receipt goes to the recovery row | |
| | otherwise: `P.deletionAlreadyRequested` + `P.deletionContact` | the lost-receipt contact (§3.5) |
| `409 request_conflict` | as `already_requested`: stored receipt → progress; first submission with original key and body → resend once (a replay → the recovery row); else `P.deletionAlreadyRequested` + `P.deletionContact` | never `P.deletionFailed` |
| `409 deletion_blocked` | `P.deletionBlockedTitle` + `D.deletionStates*` | |
| `401 reauth_required` (first submission only) | `D.deletionReauthStatesNonceExpiredText` | new nonce, reauth. After an ambiguous answer, a `401` of any kind is the recovery row above |
| `403 reauth_subject_mismatch` | `P.deletionReauthWrongAccount` | |
| `429` | `P.deletionRateLimited` | |
| `400 invalid`, any other `4xx`, on a first submission with no ambiguous answer before it | `P.deletionFailed` (the only "Nothing was changed") | drop the stored key, body and bearer |
| status `GET` `503` before any POST | `P.deletionUnavailable` | |

### P2 Sign in with Apple and linking

| Key | en | Where |
|---|---|---|
| `P.signInAppleUnavailable` | Sign in with Apple isn’t available right now. Try again later, or use another way to sign in. | Apple absent from `GET /sign-in` methods, or provider unavailable |
| `P.signInAppleRefused` | Apple didn’t complete the sign-in. Try again. | Apple refused |
| `P.signInEmailInUseTitle` | You already have an Atum account | verified-email collision (apple-identity §4.4) |
| `P.signInEmailInUseBody` | This email already belongs to an Atum account. Sign in to that account, then connect Apple in Settings › Account. | same |
| `P.signInEmailInUseAction` | Sign in to your account | same |
| `P.signInMethodsTitle` | Connected sign-in methods | Account › section title |
| `P.signInMethodsHelp` | You can sign in to this account with any connected method. | section footer |
| `P.signInMethodConnected` | Connected | a linked provider's row |
| `P.connectApple` | Connect Apple | row action and the confirmation's button |
| `P.appleLinkTitle` | Connect Apple to this account? | link confirmation |
| `P.appleLinkBody` | You’ll be able to sign in to this Atum account with Apple. Your current way to sign in keeps working. | link confirmation |
| `P.appleLinkDone` | Apple is connected. You can now sign in with Apple. | success |
| `P.appleLinkTaken` | This Apple Account is already connected to another Atum account. Nothing was changed. | link owned by another MAS user |
| `P.appleLinkWrongAccount` | That sign-in reached a different Atum account. Nothing was connected. Try again while signed in to this account. | the return bound to another subject |
| `P.appleLinkFailed` | Apple wasn’t connected. Try again. | any other failure |

Reused unchanged: `P.signInWithApple` (Continue with Apple, already in five locales), `D.signInActionsBrowserSignInLabel`
(Continue with Google), `D.welcomeActionsSignInLabel` (the generic hosted entry when discovery is down),
`D.signInStatesCancelledText` (cancelled), `D.signInStatesRegistrationClosedText` (`signup: "paused"`).

**Apple's button.** The HIG allows "Sign in with Apple", "Sign up with Apple" or "Continue with Apple", and asks for a
button at least as prominent as other providers'. P2 should draw the system `ASAuthorizationAppleIDButton` (type
`.continue`, style by appearance) beside a Google button of the same size and shape, and start the MAS flow from its
action. The system button localizes its own title, so the exported `signInWithApple` is then the accessibility label
and the fallback for a custom button. Its ja value is `Apple で続ける` (spaced) while `signInActionsBrowserSignInLabel`
is `Googleで続ける`. If P2 draws custom buttons, check both against Apple's system title on a device and align them in
desktop's tables first.

MAS's own pages (the chooser, the link confirmation and email-in-use pages) take their words from the platform's MAS
templates (`deploy/chat/mas-copy.json`, row A1), not from this export.

### Two-step sign-in interim wording (owner ask)

| Key | en | Where |
|---|---|---|
| `P.signInFinishingAccount` | Finishing sign-in with your Atum account | busy text while the second (account services) grant runs |
| `P.signInFinishAccount` | Finish account sign-in | the retry action when that grant fails (with `D.browserSignInStatesDomainUnavailableText`) |

## Legal review pending

Mark these in P1's review notes; do not ship them as final without legal sign-off (plan section 5, decisions 3 and 4):

- `D.deletionRows0Detail`, `P.deletionConfirmBody` (erasure scope: what is deleted, and the confirmation's
  reference back to it);
- `D.deletionRows1Detail` (retention caps and exceptions, every §5 row);
- `D.deletionRows2Detail`, `P.deletionRefundEligible`, `P.deletionRefundAction` (balance treatment: refund-first for
  eligible purchases, the rest ends at deletion);
- `P.deletionTimeline` (24-hour target, 30-day maximum, plan decision 1).

## Rules checked

- No paid/bonus split and no exchange rate: the only balance word is `deletionBalance`, a total. The test fails on
  bonus/paid/rate/VND words in every C1 string.
- The retired moniker appears nowhere in the changed or added strings (tested).

## Review r1 (Sol): HOLD, dispositions

| Finding | Disposition |
|---|---|
| **P1** a deletion error could falsely say nothing changed (D1 commits the fence and moves the account to `deleting` before a Matrix/Drive step can fail with `503`) | **Fixed.** `P.deletionConnectionLost` is replaced by `P.deletionUnconfirmed` ("We couldn’t confirm your request. Your account may already be scheduled for deletion. Try again to find out. Trying again won’t send a second request."), used for every ambiguous POST answer: any `5xx` including `503 deletion_unavailable`, a timeout, or a connection lost after sending. "Nothing was changed" is removed from `P.deletionUnavailable` (now only the status `GET`'s `503` before any request) and added to `P.deletionFailed`, which is reserved for a confirmed refusal before acceptance (`400 invalid`, other unlisted `4xx`). The test asserts both. |
| **P2** the confirmation overstated erasure, and the disclosure omitted retained records and shared content | **Fixed, legal review pending.** `P.deletionConfirmBody` no longer says "your data will be deleted"; it refers back to the disclosure's own rows by their labels (`D.deletionRows0Label` / `D.deletionRows1Label`, tested in all five locales). `D.deletionRows1Detail` now covers every server-side §5 row: content-free deletion receipts, app message records (no text), server logs, error reports and feedback, abuse reports, messages and comments others received (apps in the chat, Atum updates comments), Mac-only memory and credentials, and website forms on request. `D.deletionRows0Detail`, `D.deletionRows1Detail` and `P.deletionConfirmBody` join the legal-pending list. |
| **P2** receipt recovery documented for answers that can't supply it | **Fixed.** The new POST answer map above: `409 already_requested` (request ID only) and `409 request_conflict` (migration 0561 keeps a key only on an accepted request) show progress from a stored receipt, else (first submission only) resend the original key and body once, else `P.deletionAlreadyRequested` + `P.deletionContact`; on any replay after an ambiguous answer the recovery row (`P.deletionUnconfirmed` + `P.deletionContact`, attempt kept) takes precedence (review r2). `request_conflict` never maps to `P.deletionFailed`. |
| **P3** refund wording lost its optionality; vi deadline | **Fixed.** `P.deletionRefundEligible`: "A purchase may be eligible for a refund. If you’d like a refund, you can request one before deleting." "May" is kept in every locale (ja now `返金の対象となる可能性のある購入があります`). vi `deletionCompletesBy`: `Hoàn tất chậm nhất vào %1$@`. Checked: en "by", ja `までに`, zh `最迟`, zh-Hant `最遲` are already inclusive; `deletionTimeline` (within 30 days) reads inclusively in all five. |
| **P3** reuse `deletionTitle` and `deletionProgressStatesCompleteText` | **Fixed.** `P.deletionConfirmTitle` is removed; the confirmation's question is `P.deletionTitle`. `P.deletionCompleteBody` is trimmed to "You can close this screen." under `D.deletionProgressStatesCompleteText`. |

Key changes in r1: **removed** `P.deletionConfirmTitle`, `P.deletionConnectionLost`; **added** `P.deletionUnconfirmed`;
**reworded** `P.deletionConfirmBody`, `P.deletionUnavailable`, `P.deletionFailed`, `P.deletionRefundEligible`,
`P.deletionCompleteBody`, `P.deletionCompletesBy` (vi only), `D.deletionRows1Detail` (and its trace `effectiveSource`
en/vi and `copyDispositions` note; `deletionRows0Detail`'s note now says legal-pending). Net new keys 37 → 36.
Unchanged and noted: `P.deletionHelp` (pre-existing, "Required billing records may be retained") sits above the full
rows; it is not new wording, so it stays, but legal may want it aligned.

## Review r1 of the r17 assembly (#213): dispositions

| Finding | Disposition |
|---|---|
| **P1** receipt recovery could falsely say nothing changed: if the `202` was lost and the phone discarded or replaced the original bearer, the replay gets a bare `401`, and the catch-all mapped it to `P.deletionFailed` and dropped the saved attempt | **Fixed (guidance only, no copy change).** The phone now keeps the original bearer with the key and body and never replaces it while an attempt is unconfirmed. After any ambiguous answer, a replay that doesn't give a receipt (bare `401`, other `4xx`, repeat failure, missing stored data) shows `P.deletionUnconfirmed` + `P.deletionContact` and keeps the attempt. `P.deletionFailed` and `401 reauth_required` → reauth apply to a first submission only. Both shown keys already exist in five locales, so the export, the manifest and the 4427-key count are unchanged. The seven legal-pending keys are untouched. Desktop maps none of these answers (the desktop flow is the privacy email). |

## For the phone repin

- **Manifest SHA-256: `d405ab6b4c9741f9b75194f74374728be6d868663e1b302e5dd711047835ffc2`** (review r1; r0 was
  `fad5f84d…`; before C1
  `68f76b3c4153a8979694a821cd8b8b67a6acb2882953c2dfbd2766fcff8a851e`, wave 4p).
- `Localizable.xcstrings`: `9a0150788221ec8fcd3bdd315df63594d91b31ab4a8701ee87b5ecbea1ecb226`
- `copy-contract.json`: `0b640c65304e01cb09f3874c7480f9a632614a7890d429d9cf322436736ed3e4`
- `copy-inventory.json` and `phone-copy-map.json`: unchanged (no new source file, no new proposal mapping).
- Catalog 4377 → 4413 (36 added, 5 refreshed, 0 removed). `schemaVersion` 1, 44 members, and all hashes match.
- **Stacking.** Waves 4q, 4r and 4s (#204 and later) also change these files. Whichever lands second re-runs its splice
  on the other's dist; the C1 keys don't overlap theirs. The fourteen keys wave 4p left unrefreshed stay unrefreshed here.

## Checks

Run on the build volume, which was heavily I/O-bound (processes in disk wait), with `node_modules` borrowed by symlink
from an installed desktop checkout (older lockfile; typescript 6.0.3, vitest 4.1.12), Node 24.18.0. Nothing was
installed.

- **Producer** (scratch root, this tree's `apps/desktop` and `packages/atum-kit`, producer package without `dist`; the
  eleven usual throwaway `circle` glyph aliases, and the producer's vm timeout raised from 5 s for this slow disk only):
  - `export.mjs` 0 and `export.mjs --check` 0 (re-run for review r1, 30 Nov).
  - `node --test --test-concurrency=1`, one file at a time: `phone-export-keys.test.mjs` 21/21 (the C1 test now also
    checks the r1 rules below), `phone-chat-keys.test.mjs` 3/3,
    `copy.test.mjs` 8/8 (five-locale source and the trace's en/vi `effectiveSource`).
  - **Not completed:** the full producer suite. A 30-minute limit stopped it after ~25 tests, none failing. Run it on a
    faster host before publication.
- **Splice (review r1):** `wave-asr-c1/splice-c1.mjs` printed `{"added":36,"refreshed":5,"removed":0,"strings":4413}`. Two runs into
  copies of main's dist came out byte-identical to each other and to this dist. All 44 manifest hashes match. The
  wave 4p drift guard (fourteen known unrefreshed keys) still holds on main `3d6262cc`.
- **Desktop:**
  - Vitest 4.1.12: `mobile-copy.test.ts`, `i18n/brand-copy.test.ts`, `vietnamese-copy-guard.test.tsx` and
    `no-meta-notice-copy.test.ts` ran 4 files and 47 tests, and all pass.
  - TypeScript (re-run for r1): the renderer `tsconfig.json`, scoped to `mobile-copy.ts`, `mobile-device-copy.ts`, `legal-copy.ts`
    and their imports plus the ambient `src/*.d.ts`, found 0 errors.
  - ESLint on `mobile-copy.ts` and `mobile-device-copy.ts`: 0 problems.
  - **Not completed:** whole-project `tsc -p .` (V8 fatal error on this memory-starved host) and `npm run typecheck`
    / `npm run lint`. Hosted CI runs them. No desktop component changed, and the only new import is
    `shared/atum-company`, which `legal-copy.ts` already uses.
- Not run: the phone importer `validate()` and the outbound `public_guard.py`. Both are coordinator steps before
  publication.
