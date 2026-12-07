# First-run language

## No language screen (since 2026-12-08, NF-1)

A new install opens straight on sign-in. There is no language screen and no
first-launch story in front of it. The signed-out window speaks the Mac's
language where Atum speaks it, or Vietnamese otherwise (`matrixLanguageConfig`,
`apps/desktop/src/matrix/language.tsx`). The language switcher stays in the
sign-in footer and in Settings, so the person can switch between English and
Tiếng Việt at any time. The choice is stored as the window's language
(`io.atum.desktop.language`).

An install's **first** sign-in carries the window's language as it stands,
mapped to English or Tiếng Việt (`firstSignInLanguage` and `firstLanguageFor`,
`apps/desktop/src/matrix/first-language.ts`). It is kept in
`io.atum.desktop.language.first` until the account takes it, and
`io.atum.welcome.played` is set so that later sign-ins on this install carry
nothing. That marker used to mean "the story has played", so every install that
saw the old story counts as having signed in before: an existing account never
has its language overwritten by an upgrade. A retry after a cancelled first
sign-in carries the language the window has at that moment.

The carried language then sets all three together:

- **The app:** the window speaks it from the first signed-in frame
  (`MatrixLanguageProjection`, `src/matrix/language.tsx`).
- **The account:** once signed in, the window writes it once as the account's
  language display preference, then follows the account again. Settings can
  change it later. Only that one first sign-in seeds an account. The
  signed-out window key never seeds an account by itself.
- **The assistants:** the sign-in request carries it
  (`atumMatrix.signIn(method, language)`), and main records it as the signup
  language instead of the browser's, so provisioning reports it through the
  owner-language headers below.

## Greeting language

The browser sign-in callback supplies the language preference used for initial
provisioning, unless the first sign-in carried the window's language. The
desktop sends a supported language through the existing owner-language headers
(`Atum-Language`, `Atum-Language-Source: reported`) and retries on the roster
read until the server acknowledges the stored value. The acknowledged version
belongs to the signed-in account. Until one is available, the greeting uses the
UI language, which on a new install is the language the first sign-in carried. The greeting
protocol still supports English and Vietnamese.

## A welcome request that fails to send

If the first welcome request fails to send, the first chat counts its wait as
if it had gone out (`$firstRunGreetingFailed`,
`src/matrix/first-run-greeting-sender.tsx`): after 20 s it asks once more
("Taking a little longer…"), and after another 20 s the quiet line with Try
again replaces the typing bubble. Before, the bubble stayed forever.

## Verification

The Electron tests exercise the callback, the chosen language winning over the
browser's at provisioning, the provisioning request and roster
acknowledgement. The window tests cover a new install opening straight on
sign-in in the Mac's language with the switcher in the footer, the first
sign-in carrying the window's language (a footer choice included, and English
for a window in another language), an existing install signing in without one,
the carried language written to the account once, a Vietnamese greeting in an
English UI, the greeting seed in the carried language, the UI-language
fallback when the account preference is absent, and a failed welcome request
reaching the retry and quiet line. The desktop typecheck, lint on touched files
and outbound public guard cover the source and release boundary.
