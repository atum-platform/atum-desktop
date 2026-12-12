# Chats composer and model picker: graft from T3 (2026-12-12)

Owner decision (2026-12-12, verbatim): Chats composer and model picker parity with Work, "B - I imagine mostly
just grafting straight from T3? As always we prefer grafting and adapting than hand rolling". Option B is one shared
composer and model picker for Chats and Work, not a restyle of Chats.

Branch `feat/chats-composer-graft` (from `origin/main` d25e123c). Slice 1 is in this branch; the rest is listed in
"What is left".

## Sources

- **T3 Code** (`pingdotgg/t3code`, MIT, Copyright (c) 2026 T3 Tools Inc.), tag `v0.1.11`
  (`59651c1761f6c63e9b6056839067066968e6a406`): the pin the Atum Kit already uses for its design layer. The files
  below are vendored byte for byte in `packages/atum-kit/t3/upstream/` and listed with SHA-256 in
  `packages/atum-kit/t3/PIN.json`; `npm run --workspace @atum/kit check` fails if they drift.
  Slice 1 added `ComposerControl.tsx`, `ComposerControlsBar.tsx`, `ChatComposer.tsx` and `ProviderModelPicker.tsx`
  to the existing `ComposerSurface.tsx`, `button.tsx`, `menu.tsx`, `popover.tsx`, `tooltip.tsx` and others.
- **Work** (`atum-platform/atum-work`, the T3 fork Atum Work runs): runtime branch `feat/work-runtime-0.1.16`
  (`a939e271`). It runs the same upstream composer with Work additions (project picker, autoswitch, resting
  controls). Paths below marked *Work* are on that branch; unmarked T3 paths are `v0.1.11` and in the kit's
  `t3/upstream/`.
- **Work picker kit**: `apps/desktop/vendor/t3-picker-kit/` (Work PR #29, source commit `c0a249fe`), Work's own
  build of T3's picker rail, rows, search and effort column as a React-peer library. Chats' model card already
  renders through it (`apps/desktop/src/matrix/shared-agent-model-picker.tsx:21`).

Licences: T3 Code is MIT. Each grafted file names its upstream file, tag and copyright in its header; the vendored
`LICENSE` is `packages/atum-kit/t3/upstream/LICENSE`; the notice is `packages/atum-kit/t3/THIRD-PARTY.md` and
`apps/desktop/third-party/app-components.json` (`t3code-design-system`, now naming `src/composer/`). No AGPL or
enterprise code is involved.

## Inventory

Legend: **graft** = taken as is; **graft + adapt** = taken with a named seam; **keep** = Chats-only behaviour that
stays in the desktop, reached through the composer's slots; **done earlier** = already grafted before this change.

### Composer shell

| Piece | T3 / Work | Chats | Decision |
| --- | --- | --- | --- |
| Card (glass, 16 px radius, outline, inset highlight) | `ComposerSurface.tsx:5` Shell, `:36` Host, `:52` Main | `apps/desktop/src/app/chat/composer/composer-surface.tsx:36`; paint in `apps/desktop/src/styles.css` "T3 composer" (`:7916`) | **done earlier** (owner 2026-11-24, option B): T3's recipe on T3's variables. Stays in the desktop for now: the same component also draws the older `atum` recipe and the pet chat box. Move to the kit in slice 2 (see below). |
| Editor (14/22.75, two lines tall) | `ChatComposer.tsx:3728` (placeholder, editor) | `apps/desktop/src/matrix/app.tsx:5025` (`ComposerPrimitive.Input`) | **keep**: assistant-ui's input carries Matrix drafts, IME, mentions, Up-to-edit, paste-to-stage. Only its paint is T3's. |
| Footer row: attach, project chip, then controls and primary actions | `ChatComposer.tsx:3806` (row), `:3818` (right group), `:3828` (controls) | was `composer-surface.tsx:83` on `origin/main` (`leading` / `actions`) | **graft + adapt** (slice 1): `packages/atum-kit/src/composer/composer-footer.tsx`. Seam: each slot is a node the host renders; upstream's measured overflow (`ComposerControlsBar.tsx:302`, `CompactComposerControlsMenu`) becomes a size container, because Chats has one control (the chip) to shrink, not blocks to move. |
| Control chip primitive | `ComposerControl.tsx:10`, `:26`, `:43` | was `PICKER_TRIGGER` in `apps/desktop/src/matrix/model-picker-style.ts:47` on `origin/main` | **graft + adapt** (slice 1): `packages/atum-kit/src/composer/composer-control.tsx`. Class recipe verbatim (the kit test reads it back from the vendored file). Seam: base-ui `useRender`/`mergeProps` → `forwardRef` button, so Radix `asChild` triggers work. |
| Attach "+" | *Work* `ComposerAttachmentStrip.tsx:765` `ComposerAttachButton` (T3 `:734`, paperclip; Work build shows `+`) | `apps/desktop/src/matrix/composer-plus.tsx:65` `ComposerPlusMenu` (menu: app screens, photos, files, routines, skills) | **keep** the menu (REQ-COMPOSER-UNIFIED-PLUS-01); it sits in the footer's `leading` slot. Its 28 px ghost look is already T3's (`styles.css` ghost rule). Slice 2: trigger on `ComposerControl` once the kit has `Button variant="ghost" size="icon-sm"`. |
| Project / folder chip | *Work* `ChatComposer.tsx:4084` `workProjectPicker` | none | **keep** (Work-only). The footer's `project` slot is where Work's chip goes. |
| Model chip with effort | `ProviderModelPicker.tsx:350`–`:450` (trigger), `:284` (label), `ComposerControlsBar.tsx:41`, `:217` (trigger classes), `ComposerModelEffort.tsx:86` `describeComposerEffort` (suffix) | was `apps/desktop/src/matrix/model-picker.tsx:3188` on `origin/main` (`button.PICKER_TRIGGER`) | **graft + adapt** (slice 1): `packages/atum-kit/src/composer/model-picker-trigger.tsx`, used at `model-picker.tsx:3187`. Seams: the host owns the popover (Radix) and passes mark, label, status and suffix as nodes; Radix `data-state=open` styled beside base-ui's `data-popup-open`. Chats keeps every label and warning rule (below). Effort stays inside the label ("GPT-6.1 Sol · High", `model-picker.tsx:3050`), not T3's glyph suffix (slice 2). |
| Effort glyph on the chip | `EffortGlyph.tsx:55`, `ComposerModelEffort.tsx:86` | none (effort is a word in the label) | **slice 2** (graft + adapt): needs Chats' effort levels mapped to T3's descriptor shape. |
| Permissions chip, overflow "…" menu | `ComposerFooterControls.tsx:21`, `:107`; `CompactComposerControlsMenu.tsx` | none | **not grafted**: Chats has no runtime modes. Nothing to adapt. |
| Dictation (mic) | `ComposerSpeechButton.tsx:108`, `:140` (recording pill) | `apps/desktop/src/matrix/voice.tsx:28` `MatrixVoiceDictation`; voice notes `voice-note/composer.tsx:176`, `:188` | **keep**: native macOS dictation and Matrix voice notes; they sit in the footer's `primary` slot. Superseded 2026-12-12: the dictation mic is retired and the voice note is the one mic (`docs/chats-picker-voice-parity-1212.md`). |
| Send / stop | `ComposerPrimaryActions.tsx:307` (actions group), send button and tooltip `:490` | `app.tsx:2466` `MatrixSendButton`, stop at `app.tsx:4908`; paint `.atum-composer-send` in `styles.css` | **done earlier** (paint is T3's 32 px round send). Behaviour **keep**: Matrix send, file send, edit save, cloud stop, Hermes cancel, Team Space scheduled send (`app.tsx:4952`). In slice 1 they moved into the footer's `primary` slot (T3's `gap-2`). |
| Attachments strip (staged photos and files) | `ComposerAttachmentStrip.tsx:141`, `:448` | `app.tsx:5248` (`data-matrix-staged-files`), `apps/desktop/src/matrix/composer-attachments.ts` | **keep**: Matrix media preparation, `data:` previews for the CSP, Bot API photo limits. Rendered in the surface's `top` slot. |
| Banners and notices | `ChatComposer.tsx:3481` `ComposerBannerStack` | `app.tsx:4824` (disk full), `NoticeBand`s, `no-reply-banner.tsx` | **keep**: Atum Kit `ak-notice`. |
| Slash / mention menu | `ChatComposer.tsx:3655` `ComposerCommandMenu` | `app.tsx:5220` `TeamSpaceMentionMenu`, Team Space slash list | **keep**: Matrix members and Team Space commands. |
| Reply / edit context | none (T3 has no replies) | `app.tsx:5233` `MatrixComposerContext` | **keep** (Chats-only). |
| Recipients, app-bot chips, consent | none | `app.tsx:4848` recipients, `:4886` `MatrixAppBotChatChips` (`app-bots/chat-chips-strip.tsx:113`), consent cards | **keep** (Chats-only), above the card. |

### Model picker

| Piece | T3 / Work | Chats | Decision |
| --- | --- | --- | --- |
| Trigger (chip) | `ProviderModelPicker.tsx:350` | `model-picker.tsx:3187` | **graft + adapt**, slice 1 (row above). |
| Popover card, rail, search, rows, effort column | `ModelPickerContent.tsx:335`, `ModelPickerSidebar.tsx`, `ModelListRow.tsx:15`, `ComposerModelEffort.tsx:525` | `shared-agent-model-picker.tsx:69`, `:215` via `vendor/t3-picker-kit/picker-kit.js` | **done earlier**: Work's own build of T3's picker, vendored with digests. Desktop owns eligibility and writes. |
| Shared measures and words | T3 geometry, measured 2026-11-24 | `apps/desktop/src/matrix/model-picker-spec.json`, `model-picker-labels.json` (+ `model-picker-digests.json`, which atum-work checks) | **done earlier**. The spec's `trigger` block equals `ComposerControl` `sm` at desktop widths (28 px, 8 px padding, 6 px gap, 14 px/500, 8 px radius). |
| Chip label rules: cold boot, re-auth, relay plans, fell-back warning, loading | none in T3 | `model-picker.tsx:2958` (`chipColdFailed`), `:2973` (`chipUnknown`), `:3002` (`chipDown`), `:3024` (`relayChip`), `:3035` (`chipWarning`), `:3079` (`chipLabel`); `docs/cold-boot-model-chip-p0-1210.md`, `docs/relay-chip-after-reauth-1211.md` | **keep**: computed exactly as before and passed into the grafted trigger as `label`, `mark`, `status` and the `data-matrix-model-*` attributes. |
| Relay plan models, subscriptions, consent | none | `model-picker.tsx:3358` `WorkConsentPickerPrompt`, `:3496` `SubscriptionConnectFlow` | **keep** (Chats-only), inside the card. |
| Settings-page model dropdown | none | `apps/desktop/src/matrix/model-picker-popover.tsx:199` (outline button) | **keep**: a form control on settings pages, not the composer chip. |

## Where the shared composer lives, and how Work consumes it

`packages/atum-kit/src/composer/` (package export `@atum/kit/composer`): `ComposerControl`, `ComposerControlIcon`,
`composerControlClassName`, `ComposerFooter`, `ComposerModelPickerTrigger` and `cn`. It is beside the Kit's tokens,
shell sheet and icon, which Chats and Work already share. The desktop imports it by source path (as
`lib/phosphor-icon.tsx` does, because worktrees link `node_modules` to a shared checkout) and its stylesheet adds the
folder as a Tailwind source.

Work does not fork it twice:

- Work already runs these T3 files natively. The kit's copies are adapted only at named seams and pinned to the same
  upstream tag; `t3/PIN.json` plus `test/composer.test.tsx` fail if the upstream recipe and the kit's copy part, so a
  re-pin re-syncs the graft instead of letting it drift.
- When Work needs something Atum adds to this layer (the footer's narrow-width container, the Radix-friendly
  trigger), it takes it the way it takes the shell today: vendored byte for byte from the Kit with a digest check
  (`dist/atum-shell.css`, `model-picker-spec.json`), or through the Work picker kit, whose build can export the
  composer chip and footer beside the rail and rows. Both directions keep one source per piece: T3 upstream for T3's
  code, the Kit for Atum's adaptations.

## Slice 1 (this branch)

1. Vendored the four upstream sources into `packages/atum-kit/t3/upstream/` and the pin (`sync-t3-design.mjs`
   `FILES`, `t3/PIN.json`). The bytes were taken from the local clone's `v0.1.11` tag; `ComposerSurface.tsx`'s
   recorded digest matched, so they equal the GitHub raw files the sync script fetches.
2. Added `packages/atum-kit/src/composer/` (the three grafts) and `packages/atum-kit/test/composer.test.tsx`.
   `clsx` and `tailwind-merge` became peer dependencies of the Kit (already in the root install).
3. `ComposerSurface recipe="t3"` renders its footer with the Kit's `ComposerFooter` and gained a `controls` slot
   (`composer-surface.tsx`). Chats passes the model picker as `controls` and dictation, send and stop as `actions`
   (`app.tsx`).
4. `MatrixModelPicker`'s chip is the Kit's `ComposerModelPickerTrigger` (`model-picker.tsx:3187`);
   `PICKER_TRIGGER` is gone.
5. `styles.css`: the footer maps T3's colour names (accent, foreground, muted-foreground, ring, background) to T3's
   `--app-theme-*` variables, as Work does; the footer padding and gap rules the Kit now owns are removed; Chats'
   leading slot keeps its 2 px gap ("+" and Team Space's "Aa"); the send button's 6 px margin is zeroed inside the
   primary slot (T3's `gap-2` spaces it).

Decisions taken without asking (recorded here):

- **No JS overflow measurement.** Upstream measures hidden blocks; Chats has only the chip to shrink, so a size
  container is the lean equivalent. Under a 15rem footer the chip hides its provider mark, then truncates its name.
- **T3's narrow-window type is kept.** `ComposerControl` is `text-base` (16 px) below Tailwind's `sm` (640 px) and 14 px
  above, as in Work. Chats' chip was 14 px at every width before.
- **Effort stays in the chip's label** (Chats' existing words) rather than T3's glyph; the trigger's `suffix` slot is
  ready for the glyph in slice 2.
- **The card component stays in the desktop** this slice: it also draws the `atum` recipe and the pet chat box, and
  moving it means moving `composerFill` and the glass tokens with it.

### Narrow widths

`apps/desktop/src/matrix/composer-footer.browser-proof.mjs` opens the playground's assistant chat in Chrome at
280, 400 and 700 px windows in light and dark, captures the composer, and fails if any visible footer control leaves
the row or overlaps another, or if the row scrolls. Run on 2026-12-12 for `chat-model-picker` and
`chat-plan-fell-back` (warning chip): no overlap in any of the 12 cases. At 280 px the footer is 188 px wide, the chip
drops its mark and truncates ("GPT-6 L…"); at 400 and 700 px it shows mark and full name.

### Verification (2026-12-12)

| Check | Result |
| --- | --- |
| `npm --workspace @atum/kit` vitest (8 files) | 54 passed |
| Kit `tsc -p packages/atum-kit --noEmit`, eslint `src test` | clean |
| `node packages/atum-kit/scripts/sync-t3-design.mjs --check` | OK |
| Desktop vitest: composer-surface, composer-dock, composer-plus, model-picker-style | 29 passed |
| Desktop vitest: model-picker, company-ai-composer-intake, composer-drop-zone, voice-note composer, app-bots composer actions, effort column, provider mark, work-consent picker, `src/matrix/pet` | 303 passed |
| Desktop vitest: model-picker-shelf, model-picker-popover, shared-agent-model-picker | passed |
| Desktop vitest: `src/matrix/app.test.tsx` | 590 passed |
| `npx tsc --noEmit -p apps/desktop` | clean |
| eslint on changed desktop files | 0 errors; warnings unchanged from `origin/main` (app.tsx 12, model-picker.tsx 21) |
| Browser proof 280/400/700, light and dark | no overlap (12 of 12, two scenarios) |
| `python3 scripts/public_guard.py --base origin/main --head HEAD` | PASS (2 commits; paths, ancestry, identifiers, secrets, metadata) |
| Desktop vitest: `scripts/third-party-notices.test.mjs` (catalog note changed) | 34 passed, 1 failed for an environmental reason: the shared `node_modules` used for this run lacks `apps/desktop/node_modules/react-router-dom`, which the lockfile pins (`package_not_installed`); unrelated to this change |

## Review round 2 (Sol R1 HOLD, 2026-12-12)

**P1: dictation's notice pushed the chip and the mic out of the composer.** `MatrixVoiceDictation` rendered its
notice (and its recording/transcribing activity) beside its button, inside the footer's `shrink-0` primary group,
so the group grew to the notice's text width and pushed the chip and the mic past the clipped edge (reproduced in
Chrome at 280 px: both gone). T3 keeps notices off the controls row, in its banner dock above the editor
(`ChatComposer.tsx` `ComposerBanner.Dock`). Adopted the same rule: `ComposerSurface recipe="t3"` has a
`composer-feedback` slot above the footer row, and `ComposerFeedback` (`composer-surface.tsx`) portals a footer
control's feedback into it (in place outside a `t3` surface). `voice.tsx` wraps its activity and notice in it.
Regression test: `voice.test.tsx` "shows its notice above the footer row" (fails on `3af3f90f`: the notice is
inside the footer).

**Found while proving it: the chip covered "+" at 280 px.** On `3af3f90f` the chip's upstream `min-w-13` (52 px)
overflowed its 8 px controls group and painted over the attach button; the proof missed it because it treated any
box inside another as a nested control. Fixes: the proof now exempts only DOM-nested controls; the footer's 28 px
ghost-icon rule (`styles.css`) also matches a Button inside a Tip (Tip replaces `data-slot`, so dictation and the
voice-note button were 36 px); under a 15rem footer the chip gives up `min-w-13` and truncates inside its group
(`composer-footer.tsx`). At 280 px the chip is now 24 px wide, a sliver of its name with the full name in its
accessible label; a mark-only chip at that width is a design follow-up (below).

**P2s.** `composer.test.tsx` compares `ComposerControl`'s classes per size against upstream's `cn` over upstream's
literals for that size (dropping `sm:text-sm` now fails), and the ref test mounts the button and checks the ref is
that button. The browser proof now runs EN and VI (the longest locale), clicks the mic so the notice shows, checks
the chip and the mic are inside the composer and topmost at their centre, clicks the mic again, opens the picker
from the keyboard, checks Escape returns focus to the chip, and opens it with a click. The playground's
`?voice=stt-off` offers dictation with speech-to-text off, for the proof.

Proof run (2026-12-12, `chat-model-picker`, 280/400/700 px x EN/VI x light/dark): 12 of 12 pass. Against the
`3af3f90f` sources it fails at the first case (mic cannot be clicked with the notice showing).

| Round 2 check | Result |
| --- | --- |
| Kit `npm run check` (build check, sync check, typecheck, vitest 8 files) | 54 passed, clean |
| Kit eslint `src test` | clean |
| Desktop vitest: voice, composer-surface, model-picker (+ popover, style, shelf, effort column, provider mark), shared-agent-model-picker, composer-dock, composer-plus, composer-drop-zone, company-ai-composer-intake, work-consent-picker, voice-note, playground fixtures, `app.test.tsx` | 18 files, 853 passed |
| `voice.test.tsx` regression against the `3af3f90f` sources | fails as intended (notice inside the footer) |
| `npx tsc --noEmit -p apps/desktop` | clean |
| eslint on changed desktop files | clean |
| Browser proof, 280/400/700 x EN/VI x light/dark | 12 of 12 pass |
| `python3 scripts/public_guard.py --base origin/main --head HEAD` | PASS |

## CI fix: the pet overlay bundle gate (2026-12-12)

Hosted `client` failed on `3af3f90f` in "Build canonical Matrix bundles" with
`matrix_pet_composition_denied:…/packages/atum-kit/src/composer/cn.ts`. The pet overlay renderer is a security
boundary: `apps/desktop/scripts/matrix-pet-composition.mjs` checks the built graph and admits only presentation
modules. The pet chat box (`src/matrix/pet/chat-box.tsx`) shares `composer-surface.tsx`, which imported the
`src/composer` barrel, so all five composer files (barrel, `cn`, footer, control, model chip) entered the pet.

- `composer-surface.tsx` now imports `src/composer/composer-footer` directly (it only renders the footer). The
  pet graph now holds just `cn.ts` (clsx + tailwind-merge) and `composer-footer.tsx` (markup and classes). Both
  were read and are pure presentation: no Electron, Matrix, network, storage or account access.
- `KIT_MODULE` and the `@atum/kit/` part of `ALLOWED` admit exactly `src/composer/(?:cn\.ts|composer-footer\.tsx)`;
  the barrel, the control and the model chip stay denied. The header comment, broken since the public snapshot,
  now explains the boundary and why these two files are allowed.
- `matrix-pet-composition.test.mjs` admits the two files (through both the graph check and the manifest check the
  ship-artifact audit uses) and proves the barrel, `model-picker-trigger.tsx` and `composer-control.tsx` are denied.

The pet renderer step of `build-matrix-candidate.mjs` was run alone (the same vite config, input and
`matrixPetCompositionEvidence` plugin), since the disk could not hold the full candidate build. It fails on
`b95b2834` with the CI error and passes with the fix. The manifest lists `@atum/kit/src/composer/cn.ts` and
`@atum/kit/src/composer/composer-footer.tsx` and no other composer file.

## What is left (slice 2 and later)

- Move the T3 card (`ComposerSurface` `t3` recipe and its "T3 composer" paint in `styles.css`) into the Kit, so the
  whole composer shell is one Kit component.
- Attach "+" trigger on the Kit's `ComposerControl` (needs T3's ghost `icon-sm` button in the Kit).
- Effort glyph suffix on the chip (`EffortGlyph`, `describeComposerEffort`), with Chats' levels mapped to T3's.
- **Open owner row: Work adopts the Kit component.** The owner's outcome is one composer and one model picker for
  Chats and Work. This branch puts the shared pieces in `@atum/kit/composer` and moves Chats onto them; Work does not
  consume them yet, so that outcome is not done. Work still has to take the Kit's footer, chip and (after slice 2)
  card, vendored or through the Work picker kit as described above.
- Narrowest footer: at 280 px the chip is 24 px, too narrow for its name. Showing the provider mark alone there
  (the reverse of today's mark-first drop) or T3's overflow menu is a design call for the UI/UX owner.

## Copy

No new strings. Every label in the footer and chip is an existing Chats string. T3 strings the grafted pieces would
carry that Chats does not have, for the copy owner if a later slice adopts them: "Attach files" (attach tooltip;
Chats' "+" opens a menu with its own words), "More composer controls" (overflow menu, not grafted), "Choose models"
and "{models}, {count} more" (multi-model chip, not grafted), "Unavailable" (badge on an unavailable model; Chats
shows its own warning words instead).
