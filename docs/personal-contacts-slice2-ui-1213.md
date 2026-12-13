# Personal Contacts Slice 2 — Desktop UI (REQ-CONTACT-MANAGEMENT-01)

Branch `feat/desktop-contacts-slice2-ui-1213`, stacked on Slice 1 (`7af71276`, `atum.contacts/1`
wire types, IPC bridge and account-fenced store). Date: 2026-12-13 (ICT).

## What it adds

All code lives in `apps/desktop/src/matrix/contacts/`. Slice 1's wire and store files are unchanged.

| File | Role |
|---|---|
| `copy.ts` | The locked Neon 5-locale copy (`en`, `vi`, `ja`, `zh`, `zh-hant`), verbatim and NFC. Module-level `copies: Record<Locale, …>` so the export can read it as `src.matrix.contacts.copy.copies.*`. |
| `__fixtures__/copy-lock-v1.json` | The lock's tables parsed verbatim from `copy-contacts-v1-20261213`. `copy.test.ts` deep-compares every locale against it. |
| `use-personal-contacts.tsx` | `PersonalContactsProvider`: one `createPersonalContactsStore()` per window, bound to the signed-in `(userId, deviceId)`. `usePersonalContacts()` exposes `available`. |
| `model.ts` | Pure helpers: field checks on top of Slice 1's `sanitizeContactText`, mapping each outcome to its locked message, and search matching. |
| `contacts-dialog.tsx` | `PersonalContactsDialog`: four views, the saved list, Add contact (find a person), the contact card, and the save/edit editor. |
| `entry-points.tsx` | `PersonalContactsButton` (Chats roster) and `PersonalContactChatInfoSection` (1:1 DM info panel). |

Wiring:
- `app.tsx` wraps the identity-keyed `MatrixAccountView` in `PersonalContactsProvider`. The
  provider sits outside the key, so one store instance survives an account switch and gets
  rebound. The Contacts icon button sits in the Chats roster search row, between Chat
  preferences and New (`+`).
- `person-info-panel.tsx` renders the "Personal contact" section under the person's identity.
  This happens only for `info.kind === 'person'`, i.e. a 1:1 personal human DM per
  `personalChatActions`.

## Behaviour contracts

- **Fail-closed entry points.** `available` is true only when all of these hold: the store's
  owner and device match the signed-in identity, the book has answered authoritatively at least
  once (`hasAuthoritativeList`), and the status is not `disabled`. So with the platform flag OFF
  (`404` → `disabled`), while the first load is in flight, after a failed first load, or with no
  `contacts` bridge, both entry points render nothing and there are no broken buttons. An open
  dialog closes when `available` turns false. On window focus, a book that has not confirmed
  yet is re-asked at most once a minute (`PERSONAL_CONTACTS_RECHECK_MS`). A confirmed book
  refreshes only through Refresh or Retry.
- **Personal-only.** The roster button lives only in the personal Chats roster (`MatrixRoster`),
  not in Team Space, Work, Drive or the Store sidebars. The info-panel section only appears
  where `matrixConversationInfo` returns `person`, so never for assistant, app-bot, group,
  typed or Team Space rooms. It also excludes `notPeople()`: oneself, one's assistants and
  one's apps. Add contact offers one's own assistants only as a note, never as a save.
- **No cross-account leakage.** On an account switch the provider calls `bindAccount(next)`,
  and on sign-out `bindAccount(null)`. Both run in a layout effect, before child effects. The
  store resets synchronously and fences late answers by generation.
- **Errors never show as empty.** A failed first load shows `loadFailedTitle`/`loadFailedBody`
  with Retry, never `emptyTitle`. A failed refresh keeps the last book with `staleBanner` and
  Refresh.
- **Editor.** Fields are checked client-side with Slice 1's sanitizers. A blank field clears it
  (`null`). Over-limit fields show `errorAliasTooLong`, `errorRelationshipTooLong` or
  `errorNoteTooLong`, and refused characters show `errorInvalidCharacters`; in either case the
  platform is not called. Edits send only the changed fields, fenced by the contact's
  `revision`. An edit with nothing changed shows `errorNoChanges`. The relationship chips only
  fill the free-text box.
- **Outcomes.**
  - `conflict` with `current`: `errorConflictUpdated`, and the newer version loads (the editor
    refills; a save opens the card).
  - `conflict` with `current: null`, or `not_found` on edit/remove: `errorConflictRemoved`, and
    the dialog returns to the list.
  - `limit_reached`: `errorLimitReached`.
  - `subject_unavailable`: `errorSubjectUnavailable`.
  - `rate_limited`: `errorRateLimited`.
  - `unauthenticated`: `errorReauth`.
  - `unavailable`, `denied`, and `not_found` on save: `errorUnavailable`.
  - `invalid` and `too_large`: `errorInvalidCharacters`.
- **Remove** asks first, with `removeConfirmTitle`/`removeConfirmBody`. It is independent of
  Block and Delete chat and sends no Matrix command.
- **Message** opens the existing direct chat. If there isn't one, it starts a direct chat the
  same way Add friend does. Message is hidden when `subject.state === 'unavailable'`; that
  contact stays editable and removable and shows `subjectUnavailableBadge` with its detail.
- **Add contact** reuses `PersonSearch`: exact `@handle`, exact email (`CONTACTS-1A`), Matrix
  directory, plus the people already talked to. It never creates a DM and never touches OS
  contacts. Picking a person opens the editor with their display name prefilled as the alias;
  @handles and addresses are not prefilled.

## Mobile copy export: needs its own pin pass

`packages/mobile-design-exports/dist/` is a **reviewed snapshot**. Its README says it is not
regenerable in this repository. `scripts/public-boundary.json` pins the hashes of
`dist/Localizable.xcstrings` (`reviewed_blobs`) and `dist/manifest.json`
(`reviewed_secret_blobs`). If `dist/` is edited here without a matching reviewed pin update,
`public_guard.py` fails. So this slice **does not touch `dist/`**.

To ship the copy to iOS:
1. Run the producer (outside this repo, the same method as `docs/ports/mobile-export-wave4-copy.md`)
   over this tree. It should pick up `src.matrix.contacts.copy.copies.*` (61 keys: 55 top-level
   plus 6 under `relationshipPreset.*`, × 5 locales). `count` carries the Desktop `{count}`
   placeholder; the lock maps it to `%d` / `%@` on mobile. If the producer only scans
   `src/matrix/*.ts`, add the `contacts/` subfolder or mirror the table into `mobile-copy.ts`
   with the source named.
2. Land the regenerated `Localizable.xcstrings`, `copy-contract.json`, `copy-inventory.json` and
   `manifest.json` with updated `public-boundary.json` hashes, as a reviewed snapshot pin bump.
3. iOS keeps a `ContactsPendingCopy` that matches the same keys until it re-pins.

## Verification (2026-12-13)

- `vitest --project ui`: `src/matrix/contacts/` (copy, model, UI and Slice 1 store suites), the
  two new `app.test.tsx` Contacts cases, and the existing `person-info-panel.test.tsx`.
- `eslint --quiet` on every new and changed file; `tsc -p tsconfig.json --noEmit`;
  `tsc -p tsconfig.electron.json --noEmit`; `npm run check:boundary`; and `public_guard.py`
  from `7af71276` to `HEAD`.

## Deferred / follow-ups

- Mobile export pin pass (above).
- Team Space roles and authorized-agent facts are out of scope (Platform §5 decision 3–4).
- `0558` outbound email invites stay out of Add contact (Platform §5 decision 5).
- The roster button uses the existing `notebook` glyph; Atum Kit has no address-book glyph.
