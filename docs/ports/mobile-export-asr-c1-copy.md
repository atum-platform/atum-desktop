# App Store blockers C1: deletion, Sign in with Apple and two-step sign-in copy for the phone

Row **C1** of the App Store blockers plan (`atum-mobile` `docs/plans/2026-11-30-app-store-blockers.md`, section 3).
Branch `feat/mobile-export-asr-c1`, from desktop main `3d6262cc` (#209), whose export is wave 4p (manifest
`68f76b3c…`). Desktop's copy files stay the only source of the phone's words, in en, vi, ja, zh and zh-Hant. The
phone repins `packages/mobile-design-exports/dist/` through `atum-design.lock` / `DESIGN-PROVENANCE.md`.

Producer inputs are on the private atum-app branch `chore/mobile-export-asr-c1-keys` (from wave 4p's `1524f5f2`),
local only. Its record is `packages/mobile-design-exports/wave-asr-c1/README.md`.

Contracts the words follow: platform `spec/account-deletion/v1/` (§3 status/request/receipt, §5 what is kept, §7
errors), the D1 native profile (`spec/account-deletion/d1-native-profile.md`, branch `feat/asr-d1-account-deletion`)
and `spec/apple-identity/v1/` (§4 sign-in, linking, email in use; §5 advertised methods; §6 revocation; §10 errors).

Desktop shows none of these words (desktop UI is out of scope: Settings › Account › Delete my account still drafts the
privacy email, and a Mac native deletion button is a separate product change). `legal-copy.ts` is unchanged, so the
desktop's email flow keeps its words.

## Changed keys (wording only; the keys are already public)

`D` = `src.matrix.mobile-device-copy.mobileDeviceCopy`. Each change updates all five locales in
`mobile-device-copy.ts`, the en/vi `effectiveSource` in `mobile-device-copy.trace.json`, and a `copyDispositions` note.

| Key | Was (en) | Now (en) | Why |
|---|---|---|---|
| `D.deletionRows0Detail` | Account, encrypted server history, cloud workspace and enrolment. Deletion completes within 30 days. | Your account and profile, encrypted chat history on our servers, your Atum Drive files, and your assistants and cloud workspace. | Names the erased content (S1–S10). The deadline moved to `deletionTimeline`. |
| `D.deletionRows1Detail` **(legal review pending)** | Required billing records: up to 10 years. Backups: up to 30 days. Error reports … up to 90 days. Copies others received, local Mac memory and credentials may remain. | Required purchase and usage records: up to 10 years. Backups: up to 30 days. Error reports that can’t be deleted per person: up to 90 days. Copies already delivered to other people or devices are outside Atum’s recall. Memory and credentials kept only on your Mac stay until you remove them there. | Contract §5: usage records follow the ledger; delivered copies are outside recall; `localOnMac`. |
| `D.deletionRows2Detail` **(legal review pending)** | Unused balance is removed. The server shows whether the fourteen-day refund conditions apply and links to the refund request before deletion. | If a purchase can be refunded, you can request the refund before you delete. Apple handles App Store refunds. Protons left in your balance end when your account is deleted. | Plan owner decision 3 (refund-first, recommended). The 14-day rule is the web's, and Apple decides App Store refunds. Terms §12: the rest ends at deletion. |
| `D.deletionReauthStatesAppleCodeUnavailableText` | Deletion can continue. You may need to disconnect Atum in Apple Settings. | Deletion can continue. Afterwards, remove Atum from Sign in with Apple in your Apple Account settings. | apple-identity §6 wording; Apple's own feature name per locale (Đăng nhập bằng Apple, Appleでサインイン, 通过 Apple 登录, 使用 Apple 登入). |
| `D.deletionProgressBody` | Deletion is in progress. You can check here until it is complete. | You’re signed out on this iPhone. Deletion is in progress, and you can check here until it’s complete. | The receipt screen is signed out and survives relaunch (plan §1 step 4). |

## New keys

`P` = `src.matrix.mobile-copy.mobilePhoneCopy`. 37 keys, every one in five locales. Two take one string argument
(`%1$@`); the rest take none. They are in `phone-export-keys.json` and, with their argument kinds,
`phone-chat-keys.json`.

### P1 native deletion

| Key | en | Where |
|---|---|---|
| `P.deletionTimeline` | We aim to finish within 24 hours. Deletion always completes within 30 days. | disclosure, under what's deleted |
| `P.deletionBalance` (`%1$@` = the phone's formatted Proton total) | Your balance: %1$@ Protons | disclosure, Protons row, **total only** |
| `P.deletionRefundEligible` | A purchase may be eligible for a refund. Request it before you delete your account. | when `protons.refundEligible` |
| `P.deletionRefundAction` | Request a refund | StoreKit refund sheet (App Store) or the support link (web) |
| `P.deletionBlockedTitle` | Before you delete your account | above `D.deletionStates*` blockers |
| `P.deletionConfirmTitle` | Delete your account permanently? | the irreversible confirmation |
| `P.deletionConfirmBody` | This can’t be undone. You’ll be signed out, your data will be deleted, and you won’t be able to sign in to this account again. | the irreversible confirmation |
| `P.deletionReauthWrongAccount` | That sign-in reached a different account. Sign in with the account you want to delete. | `403 reauth_subject_mismatch` |
| `P.deletionSubmitting` | Requesting deletion… | while the POST runs |
| `P.deletionConnectionLost` | We couldn’t confirm your request. Check your connection, then try again. Trying again won’t send a second request. | lost `202`; retry resends the same key and body |
| `P.deletionAlreadyRequested` | Deletion was already requested for this account. | `409 already_requested`, then the receipt |
| `P.deletionUnavailable` | Account deletion isn’t available right now. Nothing was changed. Try again later. | `503 deletion_unavailable`, or the feature is off |
| `P.deletionRateLimited` | Too many attempts. Wait a moment, then try again. | `429` |
| `P.deletionFailed` | Deletion wasn’t requested. Try again. | `400 invalid`, `409 request_conflict`, anything else |
| `P.deletionStatusFailed` | Couldn’t load the deletion details. Try again. | the status GET failed |
| `P.deletionCompletesBy` (`%1$@` = `completesBy`, formatted by the phone) | Completes by %1$@ | the receipt |
| `P.deletionCheckProgress` | Check progress | the receipt's refresh action |
| `P.deletionProgressCheckFailed` | Couldn’t check progress. Deletion continues. Try again later. | progress GET failed (not a lost token) |
| `P.deletionCompleteBody` | Deletion is complete. You can close this screen. | under `D.deletionProgressStatesCompleteText` |
| `P.deletionContact` | Lost track of a deletion, or have a question about one? Write to privacy@atumplatform.com. | the receipt's footer; the privacy contact is only for a lost receipt or an exception (§1 step 4) |

Reused unchanged: `P.deletionTitle`, `P.deletionHelp` (the disclosure screen), `D.deletionRows{0,1,2}Label`,
`D.deletionActionsDeletionReauthLabel`, `D.deletionStatesBlocked{Owner,Payout}Text`, `D.deletionStatesReconciliationText`,
`D.deletionReauth{Title,Body}`, `D.deletionReauthActionsDeletionProgressLabel`, `D.deletionReauthStates{Cancelled,NonceExpired}Text`
(`401 reauth_required`), `D.deletionProgressTitle`, `D.deletionProgressStates{Accepted,Complete,TokenLost,Replay}Text`,
`P.retry`, and `src.matrix.legal-copy.copy.{deleteAccountAction,deleteAccountConfirm}` (the Settings row and the
confirmation's button). The phone stops using `deleteAccountDialogBody`, `deleteAccountSubject`, `deleteAccountBody` and
`deleteAccountFailed` (the email flow); they stay public for desktop and older pins.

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

- `D.deletionRows1Detail` (retention caps and exceptions);
- `D.deletionRows2Detail`, `P.deletionRefundEligible`, `P.deletionRefundAction` (balance treatment: refund-first for
  eligible purchases, the rest ends at deletion);
- `P.deletionTimeline` (24-hour target, 30-day maximum, plan decision 1).

## Rules checked

- No paid/bonus split and no exchange rate: the only balance word is `deletionBalance`, a total. The test fails on
  bonus/paid/rate/VND words in every C1 string.
- The retired moniker appears nowhere in the changed or added strings (tested).

## For the phone repin

- **Manifest SHA-256: `fad5f84d375d575f983fac1c54b6cdc6385bad22b2515ca090d595a41aba743a`** (was
  `68f76b3c4153a8979694a821cd8b8b67a6acb2882953c2dfbd2766fcff8a851e`, wave 4p).
- `Localizable.xcstrings`: `eec2956931da0b575e18c1f22b1d5755df0d4fef9ab631c2949c7dff1a4d941f`
- `copy-contract.json`: `df31c3e7192470e1569237722ea695aecfef3b8510a8aee4076daa0c00fc4d6d`
- `copy-inventory.json` and `phone-copy-map.json`: unchanged (no new source file, no new proposal mapping).
- Catalog 4377 → 4414 (37 added, 5 refreshed, 0 removed). `schemaVersion` 1, 44 members, and all hashes match.
- **Stacking.** Waves 4q, 4r and 4s (#204 and later) also change these files. Whichever lands second re-runs its splice
  on the other's dist; the C1 keys don't overlap theirs. The fourteen keys wave 4p left unrefreshed stay unrefreshed here.

## Checks

Run on the build volume, which was heavily I/O-bound (processes in disk wait), with `node_modules` borrowed by symlink
from an installed desktop checkout (older lockfile; typescript 6.0.3, vitest 4.1.12), Node 24.18.0. Nothing was
installed.

- **Producer** (scratch root, this tree's `apps/desktop` and `packages/atum-kit`, producer package without `dist`; the
  eleven usual throwaway `circle` glyph aliases, and the producer's vm timeout raised from 5 s for this slow disk only):
  - `export.mjs` 0 and `export.mjs --check` 0.
  - `node --test`: `phone-export-keys.test.mjs` 21/21 (with the new C1 test), `phone-chat-keys.test.mjs` 3/3,
    `copy.test.mjs` 8/8 (five-locale source and the trace's en/vi `effectiveSource`).
  - **Not completed:** the full producer suite. A 30-minute limit stopped it after ~25 tests, none failing. Run it on a
    faster host before publication.
- **Splice:** `wave-asr-c1/splice-c1.mjs` printed `{"added":37,"refreshed":5,"removed":0,"strings":4414}`. Two runs into
  copies of main's dist came out byte-identical to each other and to this dist. All 44 manifest hashes match. The
  wave 4p drift guard (fourteen known unrefreshed keys) still holds on main `3d6262cc`.
- **Desktop:**
  - Vitest 4.1.12: `mobile-copy.test.ts`, `i18n/brand-copy.test.ts`, `vietnamese-copy-guard.test.tsx` and
    `no-meta-notice-copy.test.ts` ran 4 files and 47 tests, and all pass.
  - TypeScript: the renderer `tsconfig.json`, scoped to `mobile-copy.ts`, `mobile-device-copy.ts`, `legal-copy.ts`
    and their imports plus the ambient `src/*.d.ts`, found 0 errors.
  - ESLint on `mobile-copy.ts` and `mobile-device-copy.ts`: 0 problems.
  - **Not completed:** whole-project `tsc -p .` (V8 fatal error on this memory-starved host) and `npm run typecheck`
    / `npm run lint`. Hosted CI runs them. No desktop component changed, and the only new import is
    `shared/atum-company`, which `legal-copy.ts` already uses.
- Not run: the phone importer `validate()` and the outbound `public_guard.py`. Both are coordinator steps before
  publication.
