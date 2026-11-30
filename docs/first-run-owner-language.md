# First-run language

## The first screen

A new install opens on one choice before the story and sign-in: **English** or
**Tiếng Việt**, with the Mac's language selected (another language Atum speaks
selects English; any other selects Atum's default, Vietnamese), and one
Continue. Picking switches the window at once; Continue stores it as the
window's language (`io.atum.desktop.language`) and keeps the choice
(`io.atum.desktop.language.first`) until the account takes it.
`apps/desktop/src/matrix/first-language.tsx` draws it; `MatrixAuthGate` in
`apps/desktop/src/matrix/app.tsx` shows it on a clean signed-out start (the
story's own rule: no sign-in error, story not yet played) when no window
language is stored. Existing installs never see it: they have played the story
or stored a language, and a signed-in start never reaches the gate.

The choice then sets all three together:

- **The app:** the window speaks it immediately, and from the first signed-in
  frame (`MatrixLanguageProjection`, `src/matrix/language.tsx`).
- **The account:** once signed in, the window writes it once as the account's
  language display preference, then follows the account again. Settings can
  change it later. Only this one first-screen choice seeds an account; the
  signed-out window key never does.
- **The assistants:** the sign-in request carries it
  (`atumMatrix.signIn(method, language)`), and main records it as the signup
  language instead of the browser's, so provisioning reports it through the
  owner-language headers below.

## Greeting language

The browser sign-in callback supplies the language preference used for initial
provisioning, unless the first screen's choice came with the sign-in. The
desktop sends a supported language through the existing owner-language headers
(`Atum-Language`, `Atum-Language-Source: reported`) and retries on the roster
read until the server acknowledges the stored value. The acknowledged version
belongs to the signed-in account. Until one is available, the greeting uses the
UI language, which on a new install is the first screen's choice. The greeting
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
acknowledgement. The window tests cover the first screen (fresh install only,
Mac language preselected, choice switches the window, stored, sent with the
sign-in, written to the account once), a Vietnamese greeting in an English UI,
the greeting seed in the chosen language, the UI-language fallback when the
account preference is absent, and a failed welcome request reaching the retry
and quiet line. The desktop typecheck, lint on touched files and outbound
public guard cover the source and release boundary.
