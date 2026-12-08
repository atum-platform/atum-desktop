# New-user flow NF-1: cut the pre-chat gates (2026-12-08)

`REQ-NEW-USER-FLOW-LEAN-01`, slice `NF-1`. Owner decision **B1-A** (locked 2026-12-07 19:10 ICT)
and Astra amendment #5 (file-deletion boundary).

## What changed for people

- **No language screen.** A new install opens straight on sign-in, in the Mac's language (English or
  Tiếng Việt; another language Atum speaks reads as English, any other as Vietnamese). The language
  switcher stays in the sign-in footer and in Settings.
- **No 11.3 s eclipse story.** Sign-in is live and reachable from the first frame. The brand mark on
  the sign-in screen is the only brand moment. There is no splash timer and nothing blocks input.
- **No four-card orientation.** A new account lands straight in its live first chat. The assistant's
  welcome and the starter chips do the orienting. Help › How Atum works is gone with the cards, so no
  menu item is left that does nothing. Help keeps Atum Website.

## What was removed

| Area | Removed |
| --- | --- |
| Language gate | `MatrixFirstLanguage` and its copy/state (`first-language.tsx` is now `first-language.ts`, helpers only) |
| Story gate | `src/matrix/welcome-story.tsx`, `launch-eclipse/story.ts` (+ test), its CSS (`.atum-story*`), its `matrixShell.welcome{Line,Sub,Skip}` copy in 5 locales |
| Orientation | `orientation-gate.tsx` (+ test), `app/atum/orientation-cards.tsx` (+ test), `orientation-vignettes.tsx`, its CSS (`.atum-orient*` and the reduced-motion exemption), `atum.orientation` copy and the unused `atum.welcome` copy in 5 locales, `atumWelcomeShouldPlay` / `markAtumWelcomeSeen` |
| Help menu / IPC | `shared/matrix-orientation.ts` (`matrix-orientation:replay`), the preload `orientation` bridge, `MatrixUiBridge.orientation`, the `howAtumWorks` menu action and its copy in 5 locales |
| Dead shim | `matrix_password_unavailable`: nothing has thrown it since #273 deleted `matrixSignInEntry`. Removed main's handler, the sign-in notice and copy (`passwordUnavailable`, `createUnavailable`), the playground `sign-in-email-off` view and the owner-repair allowlist entry |
| Playground | the `first-launch` scenario (it now equals `signed-out`) |

`launch-eclipse/` itself stays: the cold-start launch screen (`startup-screen.tsx`) still uses it.
The Cormorant Garamond font files stay because the mobile design export ships them.

## Kept on purpose (Astra amendment #5)

The upstream Hermes onboarding files, `matrix-pages/connections.tsx` and `providers.tsx`,
`app/atum/{shell,username-gate,auth-view}.tsx`, `starter-*`, `first-run-*`, `startup-screen.tsx`, and
the sibling Wave 1C files (`execution-policy.ts`, `device/cloud-agent.ts`,
`in-flight-read-coalescer.ts`) are all untouched. NF-2 and NF-4 own the post-sign-in work.

## Language seeding without the screen

The language screen used to be the one choice that seeded a new account's language. Now an install's
first sign-in carries the window's language: the Mac's, or the footer's choice
(`firstSignInLanguage`, `src/matrix/first-language.ts`). The same keys are used, so the after-sign-in
path is unchanged (`io.atum.desktop.language.first` is written to the account once by
`MatrixLanguageProjection`). `io.atum.welcome.played` now marks that this install has started a first
sign-in. Every install that played the old story already has it, so an upgrade never overwrites an
existing account's language. Details: `docs/first-run-owner-language.md`.

## Upgrading installs

- `io.atum.welcome.played = 1` (played the story): sign-in opens directly and carries no language,
  the same as before.
- `hermes.desktop.atum.welcomeSeen` (saw the cards): nothing reads it any more. It is left in place
  and does no harm.
- `io.atum.desktop.language` / `.language.first`: read exactly as before.
- No stored keys at all: treated as a new install (sign-in in the Mac's language, first sign-in
  seeds the account).

Nothing new is written at startup. There is no migration and no blank frame. The `settled` placeholder
still covers the window until main's first snapshot arrives.

## Verification

See the commit message for exact commands and counts: Vitest, `typecheck`, ESLint on touched files,
and `public_guard.py`.

## Follow-ups

- `MatrixFrontReason` keeps `'menu'`: it is generic window-focus policy and has no menu caller now.
- `scripts/bench-first-run-welcome.mjs` now measures sign-in → generated welcome. Against an older
  baseline build it skips the orientation if one appears.
