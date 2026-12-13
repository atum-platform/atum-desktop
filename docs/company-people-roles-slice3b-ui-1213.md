# Team Space People & roles, Slice 3B: UI and 5-locale copy (desktop) · December 13, 2026

`REQ-CONTACT-MANAGEMENT-01`, platform contract `0636_company_people_roles_v1`. Builds on the Slice 3A
foundation (`57961987`, `28bcfe3d`: wire contract, IPC, fenced store), which this slice does not
change. Built, not live: local commit only, no push, PR, CI or release from this lane.

## What changed

- `apps/desktop/src/matrix/company-people-roles/copy.ts`: the locked People & roles words, 72 keys in
  `en`, `vi`, `ja`, `zh` and `zh-hant` (the lock's `zh-Hant` column), generated 1:1 from the lock.
  `__fixtures__/copy-lock-v1.md` holds the lock's table rows verbatim; `copy.test.ts` checks all 360
  strings character for character, NFC, placeholders, and that no string carries wire jargon or
  mentions personal contacts, guest access or the address book.
- `context.tsx`: `CompanyPeopleRolesProvider` (mounted once per window in `MatrixApp`) owns one
  `createCompanyPeopleRolesStore` bound to the signed-in `(userId, deviceId)`; sign-out or an account
  switch calls `signOut()`. `useCompanyPeopleRolesScope` is called only by the Team Space workspace:
  in a layout effect it calls `setScope(owner, companyId, authorityGeneration)` for the company on
  screen and reads once. Its unmount (Chats, Work, Drive, Store, an app) withdraws the surface and
  closes the directory.
- `model.ts`: rows (names from the Team Space roster, never the opaque member reference; channel
  names from the channel directory), search and filters, lead and reporting lines, fail-closed
  availability, title checks (Slice 3A `sanitizeCompanyTitle`), changed-fields-only patches, and the
  mapping of every server outcome to locked words.
- `directory.tsx`: the directory (header, Refresh, search, All / Owners & admins / Channel leads,
  counts, role/You/Channel lead badges, title and Reports to lines, read-only hint for members; stale
  banner over the last roster, cold failure card, loading, search/filter/zero-member empties) and the
  owner/admin editor (read-only Team Space role, descriptive-only hint, job title with Clear and local
  validation, manager picker that excludes the person, Remove manager, busy lock, conflict recovery).
- `team-space-entry.tsx` + `team-space/company-menu.tsx` + `company-workspace.tsx`: the only entry
  point, a "People & roles" item in the Team Space company menu.

## Isolation and fail-closed rules

- The entry exists only while the Team Space company on screen has an authoritative roster
  (`status === 'ready'`, `snapshotDigest !== null`, viewer known, same company). Idle, loading,
  disabled, denied and cold errors hide it. Nothing outside the Team Space workspace binds a company.
- An open directory is tied to `(userId, deviceId, companyId, store generation)`. Leaving Team Space,
  switching company or account, signing out, or a `403`/`404` (store eviction) closes it, and it does
  not reopen when a new roster arrives.
- Edit controls show only for `viewer.role` `owner`/`admin`; the server checks again. Saves send only
  changed fields with `expectedRevision: descriptionRevision`. A no-op, an over-long title or bad
  characters never reach IPC. `409`: the editor shows the locked conflict line and holds Save until
  the person picks **Keep my changes** (their draft against the newer revision) or **Use latest**.
  `denied`/`not_found` close everything; `invalid`, `too_large`, `rate_limited`, `unauthenticated`
  and `unavailable` keep the form with the locked message.
- `deniedTitle`/`deniedBody` are carried for parity with mobile but not drawn on desktop: the
  hard contract closes the surface on `403` instead of showing a denied state.
  `featureUnavailableTitle`/`Body` are likewise carried (the entry is hidden while disabled).

## Mobile export pin

`packages/mobile-design-exports/dist/` is untouched; it is hashed and pinned in
`scripts/public-boundary.json`. Exporting these 72 keys to mobile is a separate, reviewed pin-pass
step (rebuild the export, update the pinned digest, re-pin `ios/Vendor/AtumDesign/copy-contract.json`).

## Verification

See the commit message for the exact commands and results (Vitest, eslint, both `tsc` configs,
`check-client-boundary.mjs`, trusted `public_guard.py`, `git diff --check`).
