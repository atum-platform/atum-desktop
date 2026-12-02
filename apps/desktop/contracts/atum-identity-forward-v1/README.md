# `atum.identity-forward/1`: a person sends one Drive item, and keeps the right to take it back

- **Status:** provider/consumer contract, written first (DR-3: a cross-home need goes through a contract change before any
  home builds). It adds no SQL, route, ingress code, client change, migration, deployment or activation. `contract.json`
  uses the checker's `frozen` enum for a pin-ready pack; once merged, any amendment is `v1.1` or `v2`.
- **Row:** Phase 2 of the identity/messaging audit (`_research/identity-messaging-ai-1201/AUDIT.md`, "Phased build plan",
  row 2: "Person sends one Drive item, independent of guest activation") and its "Grant on forward" paragraph.
- **Owner decisions, 2026-12-01:** contacts are one-way and the owner decides; one attributed first-contact request; each
  owner pays for their own agent; forwarding gives **live, revocable** access. This pack uses only the last. It has no
  model turn, no agent, no spend, no contact edge and no first-contact request: the grantor and the recipient already share
  a two-person direct room.
- **Consumers:** platform Shell and Drive ingress (providers), the public desktop, the public mobile apps.
  The atum-app runtime has no part in Phase 2.
- **Builds on** (every citation is at `743491b22`, platform `main` on 2026-12-02): the pieces in section 1.

## 0. Decisions made in this pack

| # | Decision | Why |
| --- | --- | --- |
| D-1 | The authority is **one SQL row**, a grant. The Matrix event carries only its ID. | `company-drive-files/1` already works this way: "the marker is not a bearer grant" (`spec/company-drive-files/v1/README.md:11`). A copied event then grants nothing. |
| D-2 | A grant names **one recipient person**, resolved by the platform from a verified two-person direct room. It does not follow the room. | Matrix membership and history "grant nothing" in `company-drive-files/1.2`. A named grantee is the audit's default for DMs. Groups are deferred (section 11). |
| D-3 | Bytes stream through a **new token-gated ingress route family** under service custody. **No OpenCloud ACL is written** for the recipient. | The ingress allows a human bearer to name only its own personal space (`spec/drive-identity/v2/README.md:266`), and it refuses every share write (`services/drive-ingress/src/ingress.ts:219`). A provider-native permission could not be exercised without widening that route policy for every Drive client. The token-gated broker family is already the precedent: `/atum/company-files/` and `/atum/task-files/` (`ingress.ts:861`, `:871`). This is the one deliberate departure from the audit's "prefer a provider-native named reader grant". It also makes "prior independent access survives" a testable zero: revoking performs no provider write. Section 12 records the escape hatch. |
| D-4 | Read-only, one **file**, live bytes (the item as it is when read), no expiry, no reshare, no edit. | Audit owner decision 4: revocable read for a Drive item; edit, reshare and live project access are separate choices. A folder needs a listing and a descendant rule and is `v1.1`. |
| D-5 | Activation happens on **confirmed delivery**, not on prepare and not on a client's say-so alone. | Audit: "Prepare an idempotent grant plus outbox record ... then activate on confirmed delivery." |
| D-6 | The open path rechecks the grant **revision** at the platform and again at the ingress, immediately before bytes. | Audit: "authenticated recipient resolution with a fresh revision check." |

## 1. Native pieces reused (nothing here is new infrastructure)

| Need | Reused piece | Where |
| --- | --- | --- |
| Who is the signed-in caller | Shell derives the actor from the introspected MAS issuer and subject; clients send identifiers, never a principal, payer or owner | `spec/team-space-authority/v1/README.md:3` |
| Which Drive does a person own | `atum_private.drive_mappings`: one personal OpenCloud space per human principal, written once, never client-writable | `supabase/migrations/0160_drive_identity.sql:31-60` |
| Item identity | The OpenCloud file ID `<space>!<node UUID>` that clients already hold, and the opaque resource `{storage, space, opaque}` | `spec/drive-identity/v2/README.md:266`; `spec/cloud-task-files/v1/README.md:5-12`; `0225_team_space_company_drive_files.sql:6-14` (`company_drive_resource_valid`) |
| A person's Matrix user ID, and the person behind it | Recorded once, never overwritten; the platform never derives it | `supabase/migrations/0177_human_matrix_users.sql:60` (`matrix_human_user_recorded`), `:68` (`matrix_human_user_record`) |
| Idempotent mutation | `unique(actor, request_id)` plus a hash of the exact input; a changed input under the same request ID conflicts | `0225_team_space_company_drive_files.sql:77`, `:383-390` (reserve) |
| Matrix transaction ID bound to the request | `atum-cf-<requestId>`, stable through retries; the pack here uses `atum-ds-<requestId>` | `0225...sql:442` (publish) |
| Reserve, then publish on a delivered event, with a recoverable "ready but unpublished" state | `company_drive_file_reserve`, `_publish` | `0225...sql:358-406`, `:425-461` |
| Short-lived exact stream credential, stored as a digest, at most 20 live per actor and file | `company_drive_file_grants`, `company_drive_issue_file_grant` | `0225...sql:90-97` (default `interval '120 seconds'`), `:341-356` |
| Ingress asks SQL before every byte | `company_drive_file_ingress_check` | `0225...sql:479-510` |
| A token-gated byte route that is neither a human Drive request nor an executor request | Ingress route families, off unless configured | `services/drive-ingress/src/ingress.ts:861` (company files), `:871` (task files) |
| A service reads one item of a person's personal space by resource and ETag | `readTaskFile` | `services/drive-ingress/src/task-files.ts:18`; custody in `spec/cloud-task-files/v1/README.md:21-30` |
| The ingress already lets a client **read** share state | `sharedWithMe` / `sharedByMe` and `GET` on the shares API are admitted; writes are refused | `ingress.ts:473`, `:487` |
| Trusted host proves who sent an event and who is in the room | `verify(room, event)` returning `sender`, `members`, `private`, fetched with the trusted host's own custody, never the caller's word | `services/gateway/atum_gateway/guest_authority.py:1-6`, `:30-34`; header of `0534_guest_contacts.sql:1-3` |
| An entitlement row with a revision that invalidates in-flight work | `guest_contacts.revision`; `guest_events` keyed by `(agent, room, event)` | `0534_guest_contacts.sql:8-23` |
| A room event that carries only a reference | `io.atum.company_file`, no `url`, no encrypted `file` | `spec/company-drive-files/v1.2/README.md` ("Matrix marker is still not a bearer grant"); `client/apps/desktop/shared/matrix-company-files.ts:1` |
| Revocation takes effect at the next byte, before cleanup | "SQL revocation therefore denies the next byte fetch while Matrix/Space cleanup remains pending" | `spec/company-drive-files/v1.2/README.md` ("One live predicate") |
| The desktop's forward already drops unknown product metadata | Forward allowlists display and media fields only | `apps/desktop/src/matrix/forward-content.ts:45` (public desktop repo, at `1675822c8a`, per the audit) |

What this pack adds: one table of grants, one table of stream credentials, five small functions, one ingress route family,
one room-event key. Nothing else.

### What mature products do, and what we copy

- **Google Drive in Chat.** Sending a file link is a separate act from granting access, and Drive asks at send time who
  should be able to open it; later joiners of a space inherit access, which is the part we do not copy
  ([Share files from Google Drive](https://support.google.com/drive/answer/2494822), [Send & share files in Google Chat](https://support.google.com/chat/answer/7651457)).
  **Copy:** access is granted at the moment of sending, to named people, by the service that owns the file. **Do not copy:**
  inheritance by later joiners.
- **Slack.** A private file is visible only to the people in the conversations it is shared into, and a `permalink_public`
  is a bearer URL that works for anyone ([files.sharedPublicURL](https://docs.slack.dev/reference/methods/files.sharedPublicURL),
  [Manage public file sharing](https://slack.com/help/articles/4412651915539-Manage-public-file-sharing)); unsharing a bearer link
  is a known weak point. **Copy:** the file stays with its owner and the message carries a reference. **Do not copy:** any link
  that works without an authenticated recipient. This contract never mints one.
- **Mattermost.** File access follows channel permissions, and its advisories show the failure modes: files reachable
  through the channel without the post that referenced them, and files reachable after the channel was archived
  ([CVE-2024-9155](https://tenable.com/cve/CVE-2024-9155), [GHSA-xgxj-j98c-59rv](https://github.com/advisories/GHSA-xgxj-j98c-59rv)).
  **Copy:** authorize every read against the current rule at the service, not once at send. Our `ingress_check` does that.

## 2. Copy and revocable access are two different actions

| | **Send a copy** | **Share access** (this contract) |
| --- | --- | --- |
| What travels | The bytes, as an ordinary Matrix file | A reference: a grant ID |
| Who can read after sending | The recipient, forever, wherever they keep it | The named recipient, only while the grant is `active` |
| Revocable | No. Delivered bytes cannot be recalled | Yes. The next open and the next stream byte are refused |
| Source of truth | The recipient's copy | The owner's Drive item, read live |
| Forwarded onward by the recipient | Copies again | Forwarding the event shares nothing: the marker is dropped by the forward allowlist, and a replayed event opens nothing for anyone but the named recipient |
| Client wording | "Send a copy" | "Share access" with "Stop sharing" |

Revoking never recalls what was already read, saved, previewed or screenshotted. Clients say so at the moment of choosing
"Share access" and again in the "Stop sharing" confirmation. The recipient's client also never offers to download-and-keep
without telling them that a saved copy is no longer revocable.

## 3. Routes

Base `/api/matrix/v1`, native domain bearer, wire header `Atum-Identity-Forward: 1`, responses `Cache-Control: no-store`.
Shell derives the actor from the introspected credential. Clients send identifiers from the directory and the Drive
listing, never a caller principal, payer, owner, path, URL, role or token (the `client_to_platform` forbidden list in
`contract.json`). `{id}` is the grant ID.

| Operation | Request | Success |
| --- | --- | --- |
| Prepare | `POST /drive-shares/prepare` `{requestId, roomId, recipientMatrixUser, itemId}` | `share.prepare.response` with the exact room event to send |
| Confirm delivery | `POST /drive-shares/{id}/confirm` `{grantId, roomId, eventId, matrixTransactionId}` | `share.confirm.response`, state `active` |
| Open | `POST /drive-shares/{id}/open` `{grantId}` | `share.open.response` with a 120-second stream grant |
| Revoke or cancel | `POST /drive-shares/{id}/revoke` `{grantId, requestId}` | `share.revoke.response` |
| Read one | `GET /drive-shares/{id}` | `share.receipt`, viewer-filtered |
| List mine | `GET /drive-shares?role=grantor\|recipient&limit&cursor` | `share.list.response` |
| Stream (ingress) | `GET /atum/drive-shares/{id}/content`, header `Atum-Drive-Share-Grant: <streamGrant.value>` | the file's bytes, `no-store`, no redirect, no signed URL |

The path ID and the body `grantId` must be equal (as `company_drive_file_publish` checks `fileId` against the path,
`0225...sql:443`); a mismatch is `matrix_400`.

## 4. Grant lifecycle

State machine `drive_share_grant` in `contract.json`:

```
prepared --delivery_confirmed--> active --grantor_revoked / system_revoked--> revoked
prepared --grantor_cancelled / orphan_reconciled--> cancelled
```

`revoked` and `cancelled` are terminal. A revoked grant is never reactivated; sharing again is a new grant with a new
request ID. `revision` starts at 1 and increases by 1 on every state change (prepared 1, active 2, revoked 3).

### 4.1 Prepare

The grantor's client sends `{requestId, roomId, recipientMatrixUser, itemId}`. One database transaction, after the trusted
host has produced the **room evidence** (below):

1. **Caller.** The caller's principal is the grantor. It must be an active human with an `active` `drive_mappings` row.
2. **Item.** `itemId` is `<space>!<node>`. The space must equal the caller's own `personal_space_id`
   (`0160_drive_identity.sql:58`). Anything else is `item_not_owned` (a company Space file already has its own audience;
   that is `company-drive-files`, not this contract). The trusted storage reader confirms the node exists, is a file, and
   records its display name. Missing or unreadable is `item_unavailable`.
3. **Recipient.** `recipientMatrixUser` resolves to exactly one active human principal through the recorded MXID
   (`0177...sql:60`). An agent, app bot, organization, unknown, suspended, self, or blocked-in-either-direction recipient is
   one answer, `recipient_unavailable`, so a block is not an oracle.
4. **Room evidence.** The trusted host fetches the room's state with its own custody (the pattern of
   `guest_authority.py:30-34`): the room is private (`invite` join rule) and its joined members are **exactly** the grantor's
   and the recipient's MXIDs. Otherwise `room_not_direct`. The client's claim is never evidence.
5. **Idempotency.** `unique(grantor, request_id)` with a SHA-256 of the exact normalized input. The same request ID and
   body returns the stored response with `replayed: true`. The same request ID with a different body is 409 `matrix_409`
  . A second request ID for the same `(grantor, item, recipient)` while a grant
   is `prepared` or `active` is 409 `grant_exists` carrying the existing `grantId`: the client shows "Already shared"
   and sends nothing.
6. **Write.** Insert the grant as `prepared`, revision 1, with the deterministic transaction ID
   `atum-ds-<requestId>`. No provider write, no stream credential, nothing the recipient can see or open.
7. **Limits.** At most 20 `prepared` grants and 200 created grants per grantor per day (`rate_limited`, 429 with
   `retryAfterSeconds`).

The response carries the **exact event content** to send (section 5), so no client builds it by hand. Platform, desktop and
mobile therefore cannot disagree about the event.

### 4.2 Send

The client sends `event` as an `m.room.message` into `roomId` with Matrix transaction ID `matrixTransactionId`. Matrix
returns the same event ID for the same transaction ID, so a lost reply is recovered by sending again, never by sending a
second event. The client keeps `{grantId, roomId, matrixTransactionId}` in its **durable outbox** until confirm succeeds.

### 4.3 Confirm delivery, then activate

`confirm` is callable only by the grantor, with the `roomId`, `eventId` and `matrixTransactionId` of the sent event.
The trusted host fetches the event and the room and requires: the event exists in that room; its sender is the grantor's
MXID; the room is still the exact two-person direct room of the grant; the transaction ID equals `atum-ds-<requestId>`.
Only then, in one transaction, the grant becomes `active` (revision 2) and records the room and event.

- **Encrypted rooms.** The platform has no key to the room, so it cannot read the event content. It verifies existence,
  sender, room, membership and the deterministic transaction ID, not the marker inside the event. That is sufficient:
  only the grantor can confirm, only the named recipient can open, and a grantor who confirms a wrong event only harms
  their own grant. This limitation is part of the contract. A client must not claim the platform "verified the message".
- **Replay.** The same confirm again returns `active` with `replayed: true`. A different `eventId` for an already active
  grant is 409 `delivery_unconfirmed`.
- **Prepared grants are never openable.** Until `active`, every open is `share_unavailable`.

### 4.4 Open

Section 6.

### 4.5 Revoke

The grantor revokes with `{grantId, requestId}`. In one transaction: `active` becomes `revoked`, or `prepared` becomes
`cancelled` (`grantor_cancelled`); revision increases; every outstanding stream credential of the grant is dead because
the ingress check compares the revision (section 6.3). A repeat returns the same terminal state with `replayed: true`.
The grantor's client may also post an ordinary message ("I stopped sharing ...") but nothing depends on it.
`system_revoked` is the same transition caused by the platform: the grantor or recipient principal entering account
deletion, becoming inactive, or a principal-level block between them. (Where the legacy `atum.blocks`, `0018:69`, is the only
block store, the open path checks it at read time; see section 10.)

### 4.6 Reconcile and orphans

There is no provider ACL to orphan, which is why D-3 keeps this small. The only orphan is a **prepared grant whose event
or whose confirm was lost.**

- A client with a durable outbox resumes after a restart: it re-sends the event with the **same transaction ID** (same
  event ID back), then confirms. Nothing is created twice.
- A `prepared` grant with no confirm for **24 hours** is moved to `cancelled` by the sweeper (`orphan_reconciled`). Nothing
  was ever openable, so cancelling is safe. If the event was in fact delivered, the recipient's card later answers
  `share_unavailable` and the grantor's list shows no active share. The grantor can share again. This is the known failure
  window, recorded rather than hidden; it needs the grantor's device to be wiped or lost for more than a day.
- The sweeper settles through the same function a revoke uses, so there is one cancellation path.
- Stream credentials expire in 120 seconds and are purged by age; they never need reconciliation.
- If the sweeper (or any caller) cannot reach Matrix or storage, the function fails closed with `provider_unavailable`
  and writes nothing.

## 5. What the room event carries

```json
{
  "msgtype": "m.text",
  "body": "Shared a Drive item with you in Atum.",
  "io.atum.drive_share": { "v": 1, "grant_id": "91000000-0000-4000-8000-f00000000001", "kind": "file" }
}
```

- **Carries:** the grant UUID and the item kind. The fallback `body` is one constant for every share, so a client that
  does not know the key shows a neutral line.
- **Never carries:** a bearer, a download key, a URL, an `mxc`, an encrypted `file`, a WebDAV or Graph reference, a space or
  resource ID, a path, an ETag, a size, a content type, **or the item's name or title.** The name reaches the recipient
  only in the authenticated `open` and `receipt` responses, so it never sits in room history, push payloads or search.
- The grant UUID is not secret and is not a capability. Knowing it, or holding the event, opens nothing for anyone but the
  recipient (section 6.1). Clients must not log it with a name.
- Unknown keys, `url`, `file`, `info`, names, sizes and anything matching `*token*`, `*secret*`, `*key*` are refused by
  `contract.json`. A client must send exactly this shape and must not forward the marker onward.
- No `m.relates_to` in v1: no thread, reply or edit semantics. A later minor may add them.

## 6. The authenticated open path

### 6.1 Recipient resolution

`POST /drive-shares/{id}/open` carries only the grant ID. The platform:

1. introspects the bearer and resolves the caller's principal (never from the body);
2. loads the grant; requires `state = active`;
3. requires `caller principal = grant.recipient` (fixed at prepare). **Anyone else, including the grantor's other
   contacts, a person with a copy of the event, a company admin or a room member, gets the same
   404 `share_unavailable` as for a grant ID that never existed.** The grantor may read a receipt but is not a recipient.
4. rechecks that grantor and recipient are still active principals and not blocked;
5. resolves the item through the grantor's current `drive_mappings` row and the stored resource; a deleted or moved item
   is 404 `item_unavailable` (the grant stays `active`; the owner can restore the item, or revoke);
6. mints one stream credential: 32 random bytes, base64url (43 characters), stored only as a SHA-256 digest bound to
   `(grant, recipient, revision)`, expiring in 120 seconds, with at most 20 live per `(grant, recipient)`
   (`0225...sql:341-356`), and returns it with `issuedAtMs` and `expiresAtMs`.

The response also carries the display name, size and content type the recipient may show. It carries no URL, space,
storage, path, owner or provider text. A grant is not tied to the room after it is confirmed: the recipient leaving the
room, or the room being archived, does not revoke it; the grantor's "Stop sharing" or a system revoke does. (Matrix
membership is not authority; `company-drive-files/1.2`.)

### 6.2 Streaming

The client's main process or native network layer (never the renderer, never Matrix) calls
`GET /atum/drive-shares/{id}/content` on the Drive ingress with `Atum-Drive-Share-Grant: <value>`. This is a new family
beside `/atum/company-files/` and `/atum/task-files/`, off unless configured, `503 provider_unavailable` otherwise. It is
neither a human Drive request nor an executor request, so it skips MAS introspection and the personal-space route policy
and keeps its own gate.

### 6.3 The fresh revision check, twice

The ingress calls `atum.drive_share_ingress_check(token_digest, grant_id)`. SQL returns `share.ingress_check.response`
only if **all** hold at that instant: the credential's digest matches and is unexpired; the grant is `active`; the grant's
**current revision equals the revision the credential was minted at**; the recipient and grantor are still active and not
blocked. Otherwise the ingress answers 403 with `revision_stale`, `share_revoked` or `stream_grant_expired` before reading
a byte. The check is repeated at the start of every ranged request, not once per credential, so a revoke between two
ranges stops the next range. The response gives the ingress the resource and name it must read with its private service
custody (`readTaskFile`, `task-files.ts:18`); it never gives the ingress a principal, an owner or a token.

Revoking therefore has a precise meaning: **no further byte is delivered after the revoke commits**, with no dependency on
Matrix or OpenCloud cleanup.

## 7. Idempotency summary

| Step | Key | Replay | Different input |
| --- | --- | --- | --- |
| Prepare | `(grantor, requestId)` + input hash | stored response, `replayed: true` | 409 `matrix_409`, no reason |
| Prepare, new request ID, same item and recipient | `(grantor, item, recipient)` while `prepared` or `active` | 409 `grant_exists` + `grantId` | n/a |
| Send | Matrix transaction `atum-ds-<requestId>` | same event ID | n/a |
| Confirm | `(grant)` + event ID | `active`, `replayed: true` | 409 `delivery_unconfirmed` |
| Revoke | `(grant)` + `requestId` | terminal state, `replayed: true` | 409 `grant_state_conflict` only for an impossible transition |
| Open | none: each open mints one new credential | n/a | n/a |

## 8. Error vocabulary

The envelope is `share.error.response`: `{schemaVersion: 1, error, reason, grantId?, retryAfterSeconds?}`. `error` is the
Shell's existing family (`matrix_400`, `_401`, `_403`, `_404`, `_409`, `_410`, `_429`, `_503`); `reason` is the typed detail
that other versioned operations carry in `details.reason` (`spec/team-space-authority/v1/README.md`, "Other versioned
operations"). A client handles the status even if a reason is absent. Bodies never contain provider text.

| `reason` | Status | Who sees it | Meaning and client behavior |
| --- | --- | --- | --- |
| `recipient_unavailable` | 404 | grantor | Unknown, not a person, suspended, self, or blocked either way. One answer on purpose. |
| `room_not_direct` | 403 | grantor | The room is not a private two-person room with exactly the grantor and recipient. |
| `item_not_owned` | 403 | grantor | The item is not in the caller's own personal Drive. |
| `item_unavailable` | 404 | grantor, recipient | The file is missing, moved or unreadable now. The grant is unchanged. |
| `grant_exists` | 409 | grantor | An active or prepared grant already covers this item and person; carries `grantId`. |
| `matrix_409` (request conflict) | 409 | grantor | The request ID was reused with a different body. |
| `delivery_unconfirmed` | 409 | grantor | The platform cannot verify that event in that room from that sender. Retry with the same transaction ID. |
| `share_unavailable` | 404 | anyone | Unknown grant, not yours, or not active yet. Never distinguishes these. |
| `share_revoked` | 410 | recipient, grantor | The grantor stopped sharing. The recipient's client shows "No longer shared". |
| `grant_state_conflict` | 409 | grantor | The transition is impossible, such as confirming a cancelled grant. |
| `stream_grant_expired` | 403 | ingress | The 120-second credential lapsed. Call open again. |
| `revision_stale` | 403 | ingress | The grant changed after the credential was minted. Call open again; it will say why. |
| `rate_limited` | 429 | grantor | Too many prepares. `retryAfterSeconds` set. |
| `provider_unavailable` | 503 | any | Matrix evidence, storage or the ingress family is unavailable. Fails closed. Retry later. |

Malformed body, unknown key or wire: 400 `matrix_400`. Missing or invalid bearer: 401 `matrix_401`.
A refusal never names whether another person is blocked, or whether a grant belongs to someone else.

## 9. Acceptance tests (exactly the audit's Phase 2 row)

Row: "B opens; C with copied event cannot; retry creates one share; revoke prevents another open; prior independent access
survives." Each is a scenario in `vectors/forward-share.vector.json`, and the provider's real-database test replays it.

1. **`b_opens`:** A prepares, sends, confirms; B opens and streams the file's bytes.
2. **`c_copied_event_cannot_open`:** C holds the very event (the grant ID) and calls `open`: 404 `share_unavailable`,
   identical to a grant that never existed. A stream credential minted for B and presented by C is refused. B is unaffected.
3. **`retry_creates_one_share`:** the same prepare twice returns one grant (`replayed: true`); a new request ID for the same
   item and person is `grant_exists`; confirm twice is one activation. Count after: one grant row, one Matrix event
   carrying the grant ID, no provider write.
4. **`revoke_prevents_next_open`:** after A revokes, B's `open` is 410 `share_revoked`, B's in-flight stream credential
   (minted at revision 2) is refused at revision 3 before any byte, and C still gets 404 `share_unavailable`. A second revoke
   replays.
5. **`prior_independent_access_survives`:** B already reads A's item by another route (a company Space membership or an
   earlier provider grant). Revoking this share performs **zero** provider ACL writes, and B's other access is unchanged.
   Because the contract never writes a provider ACL, the assertion is a count, not a comparison.

Two further scenarios pin the lifecycle: `orphan_prepared_is_cancelled` (a prepared grant is never openable, and after
24 hours the sweeper cancels it) and `confirm_needs_the_real_event` (only the grantor can confirm, and only for the real
event).

## 10. Ownership split

| Home | Owns | Does not own |
| --- | --- | --- |
| **Platform** (`atum-platform`: Shell, SQL, drive-ingress, gateway, `packages/protocol`, this pack) | Routes in section 3; `drive_share_*` SQL and the sweeper; the trusted-host room evidence call; the `/atum/drive-shares/` ingress family and its private storage read; revoke and system revoke; account-deletion step; the protocol schema and fixtures; the provider-side real-database test replaying the vector | Any client UI |
| **atum-app runtime** | Nothing in Phase 2. No model, no agent, no sandbox. | |
| **Public desktop** (`atum-desktop`) | The Forward picker's "Send a copy / Share access" choice for a Drive item; a send entry from the Drive view; the durable outbox (grantId, roomId, transaction ID) and its resume; rendering the card from the authenticated `receipt` (name never from the event); the open action and the stream call in the main process only; "Shared by me" with "Stop sharing"; the copy line about delivered copies. It must not forward the marker. | Deriving an event, a name or a state |
| **Public mobile** (`atum-mobile`, private repo) | First: receive, open and the revoked and unavailable states for a card. Then send parity. Same fixture, same copy. | A Drive route of its own |

Dependencies recorded, not built here:

- **Block precedence (Phase 1 row).** `atum.blocks` is keyed by legacy `auth.users` (`0018_conversation_safety_kernel.sql:69`);
  a principal-level block is a Phase 1 and 4 deliverable. Until it exists, the open path calls one function
  `atum_private.drive_share_blocked(grantor, recipient)` that reads the legacy table through the principal's recorded
  legacy link where one exists and is otherwise false. When the principal-level store lands, only that function changes.
- **Account deletion** (`0573_account_deletion_erasure.sql`, `spec/account-deletion/v1`): add a step that moves a deleted
  principal's grants to `revoked` (`system_revoked`). Until then, `drive_share_open` already refuses a non-`active` grantor
  or recipient, so access ends anyway; the step makes the state honest.

## 11. Not in v1 (deferred, each additive)

- Folders and descendants (`kind` widens by an enum value in `v1.1`).
- Groups. A group share needs explicit audience semantics. Audit recommendation, recorded here: snapshot of the **named
  recipients at send time**; people who join later request access. This is a new grant type, not a wider DM grant.
- Expiry, edit, reshare, comments, an "anyone with the link" mode (never; D-1).
- Agent recipients (Phase 3: a task-scoped grantee with its own resolver and the same ingress checks).
- A principal-level contact graph and first-contact request (owner decisions 1 and 2): independent of this contract.
- Per-item usage and bandwidth metering. Phase 2 spends no Protons; the grantor's Drive quota is unchanged because no copy
  is made. If egress is ever metered, that is a new owner decision, not an implicit one.

## 12. Open questions for the owner

1. **D-3 departure.** Confirm that Phase 2 ships without a provider-native OpenCloud reader grant. The alternative is to
   write a Graph permission (`POST .../items/{id}/invite`, `DELETE .../permissions/{id}`, the calls
   `services/drive-ingress/src/company-space.ts:440` and `:407` already make for Spaces) as a second enforcement layer. It
   costs: a second revocation surface, orphan and independent-access reconciliation, the recipient seeing the item in their
   own `sharedWithMe` list before any open, and a recipient-scoped ingress route that this pack avoids. It gains: a
   provider-visible record of the share in the owner's native Drive. If the owner wants it, it is an additive `v1.1`
   (`providerBinding`), not a change to this pack.
2. **Whether "Share access" should be the default** for a Drive item in the Forward picker (audit owner decision 4
   recommends it). This pack is neutral; the clients' default is the owner's call.

## 13. Migration sketch (no migration file yet)

**Number.** Main's latest is `0581` (`0581_apple_reconciliation_followups.sql`); `0580` stays reserved for the capture
gateway (`docs/PLAN-OF-RECORD.md:246`). Team Space wave 2 (#987, branch `feat/team-space-w2-platform`, still open)
holds `0582`–`0585` (`0582_team_space_search`, `0583_team_space_moderation`, `0584_team_space_scheduled_posts`,
`0585_team_space_schema6_membership_plan`). The first free number is **`0586`**. Re-check `origin/main` and open PRs at
build time and take the next number above everything claimed. A new migration also needs the I1A lock's `migration_max`
bumped, or `verify/portable` fails.

**Tables (`atum_private`, RLS on, all privileges revoked, reached only through the functions):**

- `drive_share_grants`: `id uuid pk`, `grantor uuid → atum.principals`, `recipient uuid → atum.principals`,
  `resource jsonb` (checked with the existing `atum_private.company_drive_resource_valid`, reused as is),
  `item_name text`, `kind text check (kind = 'file')`, `request_id uuid`, `request_hash text`, `state text check in
  (prepared, active, revoked, cancelled)`, `revision bigint not null default 1`, `room text`, `grantor_mxid text`,
  `recipient_mxid text`, `event text`, `matrix_transaction text`, timestamps and `end_reason text`. Constraints in the
  style of `company_drive_files` (`0225...sql:54-86`): `unique (grantor, request_id)`; a partial unique index on
  `(grantor, recipient, resource)` where `state in ('prepared','active')`; `(state in ('active','revoked')) = (event is
  not null)` so an activated row always has its evidence; `grantor <> recipient`.
- `drive_share_stream_grants`: `id`, `grant uuid`, `actor uuid`, `revision bigint`, `token_digest text unique`,
  `created_at`, `expires_at default now() + interval '120 seconds'`. A copy of `company_drive_file_grants`
  (`0225...sql:90-97`) with the revision added.

**Functions (`atum`, `security definer`, `search_path=pg_catalog,pg_temp`, service-role only except the ingress check):**

- `drive_share_prepare(p_actor, p_input jsonb, p_evidence jsonb)`: sections 4.1 steps 1-7.
- `drive_share_confirm(p_actor, p_grant, p_input jsonb, p_evidence jsonb)`: section 4.3.
- `drive_share_open(p_actor, p_grant, p_token_digest)`: section 6.1; returns name, size, expiry.
- `drive_share_revoke(p_actor, p_grant, p_request)` and `drive_share_cancel_orphans(p_limit)`: one internal transition.
- `drive_share_read(p_actor, p_grant)` and `drive_share_list(p_actor, p_role, p_limit, p_cursor)`.
- `drive_share_ingress_check(p_token_digest, p_grant)`: section 6.3, granted to the ingress role the way
  `company_drive_file_ingress_check` is (`0225...sql:479`).
- `atum_private.drive_share_blocked(p_grantor, p_recipient)`: section 10.

Reuse, do not rewrite: `company_drive_resource_valid`, the digest-grant pattern, `matrix_human_user_recorded`,
`drive_mappings`, the request-hash idempotency block of `company_drive_file_reserve`.

**Not added:** an outbox (nothing external is written), a provider ACL table (D-3), a contact table, a spend table, any
change to `drive_mappings`, the personal-space route policy or `0534`.

## 14. Verification

```bash
python3 spec/_tools/contract_pack.py spec/identity-forward/v1
node spec/_tools/contract_pack.mjs spec/identity-forward/v1
pnpm --filter @atum/protocol exec vitest run test/identity-forward.test.ts
pnpm --filter @atum/protocol typecheck
```

`packages/protocol/src/identity-forward.ts` mirrors the pack with Zod. Its test loads every fixture and the vector, so a
schema drift fails in one place. The vector `vectors/forward-share.vector.json` is the single file all three clients load.
