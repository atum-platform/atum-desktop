# Plug-and-Play Wave A — Slice A4 (Desktop), 2026-12-14

Branch `feat/plug-and-play-a4-desktop`, cut from `origin/main` `2a08eee7b`. No migration.
Authority: plug-and-play platform plan Revision 3a §3 A4 (D-a1 to D-a6) and the Gemini 4 Neon
five-locale copy lock for A4/A5. The copy below is used verbatim from that lock.

## What changed

- **D-a1 — one frozen table for the legacy contained onboarding.**
  `shared/app-catalog.ts` adds `LEGACY_CONTAINED_APP_ONBOARDING`, a frozen two-row table holding the
  whole predicate: `{ app: 'moon', disclosure: 3, has_history: true }` and
  `{ app: 'andy', disclosure: 2, has_history: false }`. `usesContainedAppOnboarding` now reads only
  that table; behaviour is identical to the former slug checks (Andy's `has_history` absent still
  counts as no history). Every other app, and any other disclosure version of Moon or Andy, takes
  the generic reader by `has_history`, so an unknown disclosure still mismatches the shown version
  and setup fails closed (`src/matrix/app-bots/setup-card.tsx` `shownDisclosureVersion`).
  Tests: the table equals exactly those two rows and is frozen (a third row fails, a `push` throws);
  a third app advertising version 2 or 3 is never contained; crossed `has_history` and unknown
  versions take the generic reader.
- **D-a2 — kept.** `moonTermsURL`, `andyTermsURL` (all five locales in `src/matrix/mobile-copy.ts`)
  and the pinned copy export are untouched until Moon and Andy declare `about.terms_url` per the
  release matrix.
- **D-a3 / D-a4 — notice and note copy take the app's name.**
  - `src/matrix/app-bots/outcomes.ts`: `now_group` and `andy_group_declined` take `app`; `now_group`
    and `needs_intake` lose the Moon name and birth/chart wording; `andy_leaving` and
    `direct_only_leaving` are added (previously both fell back to `no_turn`). The three readers in
    `src/matrix/app.tsx` now pass the sender's catalog entry or look up the specific result's app ID.
    Notices prefer the trimmed bot display name, then the localized app name, then a title-cased
    catalog or action slug. A missing name uses the existing localized `botFallbackName`.
    This also keeps a room alias, the currently selected recipient, or Atum's own name from
    replacing the app that issued a notice.
  - `src/matrix/mobile-copy.ts` (`appBot.notice`, export source for iOS): `now_group`,
    `andy_group_declined`, `andy_leaving` become `(app: string) => string`; `needs_intake` reworded;
    `groups_unavailable` and `direct_only_leaving` added.
  - `shared/matrix-app-chat-copy.ts`: `andyGroupNote` becomes `(app: string) => string` (no current
    renderer consumer). The note and the six mobile notice formatters trim the argument and
    use the same localized fallback for a missing or blank name. Each still takes one string.
  - Frozen v1 wire codes `andy_group_declined` and `andy_leaving` are unchanged.
- **D-a5 — `chips.moon` deleted.** `rg` found no consumer outside `src/i18n/` and two tests
  (`vi-coverage.test.ts`, `intro-chips.test.tsx` fixture). Removed from `types.ts` and all five
  locales; the chip count assertion is now 3.
- **D-a6 — `APP_BOT_NOTICE_CODES` gains `direct_only_leaving`** (`src/matrix/sdk.ts`). A test in
  `sdk-plain-rooms.test.ts` shows it (and the other group/departure codes) is believed from the
  catalog's bot, and that an unknown code returns no authenticated notice, so the chat renders the
  event body as ordinary text.

## Mobile copy export: needs its own pin pass

`packages/mobile-design-exports/dist/` is a reviewed snapshot produced outside this repository and
pinned in `scripts/public-boundary.json`; this slice does **not** touch it (same rule as
`docs/personal-contacts-slice2-ui-1213.md`). To ship the copy to iOS (A5 `I-a7`, `I-c1`), the next
export wave re-runs the producer over this tree and re-pins. Expected contract changes under
`src.matrix.mobile-copy.mobileChatCopy.appBot.notice.*`:

- `now_group`, `andy_group_declined`, `andy_leaving`: gain one non-nullable `string` argument.
- `needs_intake`: words change, signature unchanged.
- `groups_unavailable`, `direct_only_leaving`: new keys, one non-nullable `string` argument.
- `shared.matrix-app-chat-copy.matrixAppChatCopy.andyGroupNote`: gains one `string` argument.

Then re-pin `P/client/client-source.lock` in a platform follow-up (plan §A4).

## Review regressions (2026-12-14)

The focused tests in `src/matrix/app.test.tsx` and `src/matrix/sdk-plain-rooms.test.ts` check
catalog naming with and without an action and preservation of an unknown notice's body.
`src/matrix/no-meta-notice-copy.test.ts` checks all 13 formatters in each of the five locales,
including missing, empty, whitespace-only and padded names. The review fixes change the notice
calls and a separate test block in two files also used by #382 and #383.

## Original verification (7ccb34236, Node 24, from `apps/desktop`)

- `vitest run shared/app-catalog shared/matrix-app-chat-copy src/matrix/app-bots src/matrix/mobile-copy.test.ts src/matrix/no-meta-notice-copy.test.ts src/matrix/vietnamese-copy-guard.test.tsx src/i18n src/components/chat/intro-chips.test.tsx src/matrix/sdk-plain-rooms.test.ts`:
  38 files, 792 tests passed.
- `npm run typecheck` (boundary check + three `tsc` projects): exit 0.
- `eslint --quiet` on every changed source and test file: exit 0.
- `bash scripts/pre-push-public origin/main HEAD` from the repo root: `PASS: 1 new commits; raw paths/modes,
  ancestry, identifiers, secrets and metadata` (gitleaks: no leaks found), exit 0.
- `git diff --check origin/main..HEAD`: clean.
