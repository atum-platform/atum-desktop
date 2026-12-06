# Unified welcome sign-in on desktop (REQ-AUTH-UNIFIED-WELCOME-01 Slice 3)

Date: 2026-12-06 · Branch: `feat/auth-unified-welcome-desktop-slice3` (from `main` @ `ffd3b17d`)

The sign-in window now offers four ways in. Each one goes straight to its page in the browser,
using MAS's `atum_entry` hint. Slice 1 is live on production MAS
(template set `atum-2026-12-06-unified-welcome-entry`). It reads the hint on the ordinary
`GET /authorize` request. The contract is atum-platform `docs/contracts/auth-entry-hint.md`.

## What people see (`apps/desktop/src/matrix/sign-in.tsx`)

- **Continue with Apple**, then **Continue with Google**, then **Continue with email**. This is
  the iPhone order. Under the buttons sits a quiet line: "New to Atum? **Create an account**".
- The Apple button follows Apple's Sign in with Apple guidelines: a black button on the light
  theme and a white one on the dark theme, with the Apple logo in the text colour
  (`components/brand/apple-mark.tsx`, `.atum-apple-button` in `styles.css`). It is the first
  button, with the same `h-10 w-full rounded-full` size, shape and weight as the Google
  button, so it is never less prominent.
- Waiting, cancelling (Escape or Cancel) and failure copy now cover Apple too. A new account's
  wait appears on the email button.
- When main learns that the server takes no email sign-in, only Apple and Google remain. The
  line under them reads "Continue with Apple or Google to create your account". The
  `passwordUnavailable` and `createUnavailable` copy mentions Apple or Google.
- New copy keys in all five locales (en, vi, ja, zh, zh-hant): `continueWithApple`, using
  Apple's own approved title in each language, and `failedApple`. `newHereGoogle` is renamed
  to `newHereProvider`.

## Main process

- `MatrixSignInMethod` is `'apple' | 'google' | 'email' | 'create'` (`shared/matrix.ts`).
  `parseMatrixSignInMethod` accepts `apple` (`ipc-policy.ts`).
- `authorizeNative({ entry })` adds `atum_entry=<method>` to the URL that `openid-client`
  builds (`authorization.ts`). `create` no longer sends `prompt=create`, because the contract
  says that parameter routes to MAS's registration chooser first. PKCE, state, nonce, the
  loopback callback, cancellation, timeout and the issuer check are unchanged. MAS still owns
  the grant. When MAS can't honour a hint (an older template set, a custom homeserver, a
  method that is turned off), it shows its ordinary chooser.
- `MatrixAccount.signInOwner` opens `login.authorizationUrl` directly. Only a fresh sign-in
  sends the hint. Owner-device repair and signing in again over an ended session
  (`matrix_session_ended`) send **no** hint. Both have to re-prove whoever owns this Mac, so
  MAS's chooser (or its live browser session) decides. Repair accepts any method except
  `create`.
- `authorizeNative` checks `entry` against the contract's four values itself
  (`matrix_sign_in_entry_invalid`), so a caller outside the IPC boundary cannot forward anything
  else onto the URL.
- **Deleted:** `matrixSignInEntry`, the server-side `/authorize` probe and the HTML scrape for a
  sole `/upstream/authorize/<ULID>` link. It broke once MAS offered both Apple and Google: with
  two providers there was no sole provider, so "Continue with Google" fell back to the MAS
  chooser. `takesRegistration` (discovery's `prompt=create`) is deleted with it.
- **Replaced:** the email-availability probe no longer opens a throwaway authorization grant to
  scrape the login page. It reads the hidden marker on MAS's public home page instead:
  `data-atum-email-login="on|off"` (atum-platform `deploy/chat/signup_state.py`). If the
  marker is missing, the request fails or the Mac is offline, the answer is `unknown` and the
  window keeps every way in.

## Known follow-ups (not in this change)

- Nothing produces `matrix_password_unavailable` any more. Main's handler, the renderer copy
  and the owner-repair error list still recognise it. They are harmless, but they could be
  removed in a later clean-up.
- Live acceptance on a Mac with an installed build: Apple goes straight to Apple, Google goes
  straight to Google (the fixed regression), email lands on MAS's email page, and create
  lands on `/register/password`. This needs the desktop release train.

## Verification (run from `apps/desktop`)

| Check | Result |
| --- | --- |
| `npm run typecheck` (boundary, renderer, consumer-browser and electron `tsc`) | Passed, exit 0 |
| `vitest run` `sign-in-entry`, `authorization`, `account-owner-repair`, `sign-in` | 4 files, 68 tests passed |
| `vitest run` `account-domain`, `ipc-policy`, `main-owner-device-repair` | 3 files, 356 tests passed |
| `vitest run src/matrix/app.test.tsx` | 523 tests. A full run had 3 failures, all tests that expected Google as the first way in. Those 3 were fixed and re-run with 4 other sign-in tests (7 passed). An earlier run under heavy host load had 11 timeouts, all in unrelated local-chat tests. They passed on the re-run. |
| `vitest run` `account-unavailable`, `sign-in`, `ipc-policy` | Passed |
| ESLint on the touched files | 0 errors. The only warnings are older padding warnings in `ipc-policy.ts` and the existing test files. |
| Review R1 fixes: `vitest run` `account-domain`, `authorization`, `account-owner-repair`; electron `tsc` | 312 tests passed; `tsc` passed |
| `git diff --check` | Passed |
| `scripts/public_guard.py --base origin/main` | Run on the commit (see the hand-off report) |

Not run: the full desktop suite, packaged app or E2E tests, and a live MAS sign-in from an
installed build.
