# Forward a Drive file: Share access or Send a copy (2026-12-02)

**Owner:** 12-01 "forwarding gives live, revocable access"; 12-03 "go with your judgement on all", which made
**Share access** the default; 12-03 "so should we be building the app screens for it?" → yes.

**Contract:** `atum.identity-forward/1`, vendored in `contracts/atum-identity-forward-v1/` (platform
`494cecfa1e`). The public outbound guard reads a bare 12-digit run as an identifier, so in each fixture UUID
whose last group is all digits, the first digit of that group becomes `f`. Every other byte is upstream's. `VENDORED.json` keeps both the platform pin (`sha256`,
the same as `PINNED-SHA256`) and this copy's digest (`publicCopySha256`). Applying the same rewrite to
upstream reproduces the copy exactly (checked when vendoring). The desktop has
no protocol package, so `shared/matrix-drive-share.ts` mirrors the closed zod shapes of
`packages/protocol/src/identity-forward.ts`. `electron/matrix/drive-share.test.ts` checks the mirror against
every valid and illegal fixture in the pack and pins the digest.

## The gate

Nothing appears unless `/me` answers with the response header `Atum-Identity-Forward: 1`.
`readDomainIdentity` (`electron/matrix/domain.ts`) records it as `identityForward: true`. Main answers the
window's `available` request from it, and refuses every other request while it is absent. The renderer
keeps the answer in `$driveShareAvailable` (`src/matrix/drive-share-store.ts`); a "not known now" answer
keeps the last one. There is no client flag. The header is off in production today, so the feature is
hidden there.

While the gate is closed, a share message falls back to the event's constant body ("Shared a Drive item
with you in Atum."). The Drive menu has no "Send to…", and the info panel has no "Shared by me".

## What was built

| Surface | Behaviour |
|---|---|
| Drive item menu | "Send to…" on a file (ready Drive, not local-only) opens the Forward picker for that file. |
| Forward picker | Drive mode on `MatrixForwardDialog`. It offers **Share access** (default) or **Send a copy**, lists only two-person chats with a person, and states "Copies already downloaded stay with them." next to Share access. Refusals show their own words, such as "Already shared.". |
| Share access | Main: outbox entry first → `POST /drive-shares/prepare` → the hidden SDK sends **exactly** the returned event with transaction ID `atum-ds-<requestId>` → `POST …/confirm`. |
| Send a copy | Main reads the Drive row (rechecked, ≤ 50 MiB) and sends it through the existing `attach` path as an ordinary file message. |
| Transcript card | `io.atum.drive_share` messages render `MatrixDriveShareCard`. The name and state come only from the authenticated receipt (`GET /drive-shares/{id}`), never from the event. Sender: "Shared, can be revoked" + **Stop sharing** (confirmed once, with the copies line). Recipient: **Open**. Revoked: "Access was removed". Anything else: "Not available". |
| Open | Main calls `open`, then streams `GET /atum/drive-shares/{id}/content` in 4 MiB **ranges** with `Atum-Drive-Share-Grant`. It requires `206` and the exact `Content-Range` for each range. An expired or stale credential is renewed once through `open`. Any other refusal stops the download before the next range. The file is written to `Downloads/<name>.atum-part`, renamed, then opened. |
| Shared by me | The person chat's info panel lists the files still shared with that person, each with Stop sharing. It is hidden when the list is empty. |
| Forward of a share | Refused. The SDK's `forward` rejects any event carrying the marker, and the message has no Forward action. |

## Idempotency (contract section 7)

- The request ID is written to the per-account outbox (`account.driveShareOutbox`) **before** prepare. A retry,
  a lost reply or a restart resumes with the same request ID, so prepare replays and the same transaction ID
  returns the same Matrix event. Once an event ID is known, it is never sent again; only confirm is retried.
- The first time the capability is seen in a run, main resumes every outbox entry
  (`MatrixDriveShares.resume`). Entries older than 24 h are dropped, matching the platform sweeper.
- A double click shares one run. `grant_exists` shows "Already shared." and sends nothing.
- A refusal that a retry cannot change (4xx other than 429) clears the entry. An outage keeps it.

## Decisions made here

- **Item ID** = `<resource.space>!<resource.opaque>` from the Drive engine's own metadata. If `opaque` already
  starts with `<space>!`, it is passed through unchanged. The platform validates ownership.
- **Two-person check** is done three times: the renderer lists only person DMs (`directPartner`), main checks its
  room snapshot, and the SDK checks the live member list. The platform's room evidence stays the authority.
- **Send a copy** is limited to the same person DMs and to 50 MiB, and uses the existing attachment send. It
  makes no new upload path.
- **Revoke** uses a fresh request ID per press. A repeat returns the terminal state.
- **Wording** follows the contract's client wording: "Share access" / "Send a copy" / "Stop sharing". The card
  says "Shared, can be revoked" and "Access was removed". The copy is in five locales in
  `src/matrix/drive-share-copy.ts`.
- **Known gap:** the matrix-js-sdk dedupes the transaction ID within one session. After an access-token
  rotation across a crash between send and the recorded event ID, a resend could create a second event that
  names the **same** grant. That is harmless, because the event grants nothing and confirm accepts only one
  event ID. It is recorded here instead of being guarded.
- **Not built:** a Drive-view "Share access" without a chat (the picker covers it), groups and folders
  (contract v1.1), and mobile copy export entries. The mobile export inventory is curated; add
  `drive-share-copy.ts` to it when the phone builds its card.

## Screenshots (playground, contract fixtures)

The gallery views `?view=drive-share` and `?view=drive-share-picker` live in
`src/matrix/playground/drive-share-gallery.tsx`. On current `main` the full playground entry fails to load
for an unrelated reason: `shared/browser/policy.ts` imports `node:net` in client code. These shots were
therefore taken from a one-off entry that mounts only the gallery with the app's styles.

| | |
|---|---|
| Card states (en) | ![cards](screenshots/forward-share/cards-en.png) |
| Picker, Share access default (en) | ![picker](screenshots/forward-share/picker-en.png) |
| Card states (vi) | ![cards vi](screenshots/forward-share/cards-vi.png) |
| Picker (vi) | ![picker vi](screenshots/forward-share/picker-vi.png) |
| Card states (ja) | ![cards ja](screenshots/forward-share/cards-ja.png) |

## Verification

From `apps/desktop`:

- `npx vitest run electron/matrix/drive-share.test.ts src/matrix/drive-share-card.test.tsx src/matrix/drive-share-send.test.ts`:
  the contract pack, prepare/confirm idempotency (lost confirm, lost send reply, double click, already shared),
  receipt states, ranged download (ranges, renewal, revoke between ranges, a whole-file answer refused), the
  `/me` header gate, the card states, the hidden gate, and the picker in both modes.
- Neighbouring suites still pass: Drive view, info panel, forward, message, domain, Drive IPC, ui-preload,
  app, and electron Drive.
- `npm run typecheck`, and eslint on the changed files (no new errors).
