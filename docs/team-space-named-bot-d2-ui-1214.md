# Team Space named company bot — Desktop D2-ui (2026-12-14)

`REQ-TEAMSPACE-SLACK-UX-NAMED-BOT-01`, Desktop wave `D2-ui`, stacked on `D2-core` (`2c0034ba`).
Plan: Rev 4 §3.3–§3.5 and copy slots C-01–C-14.

## What changed

| Surface | Where | Behaviour |
|---|---|---|
| Profile store | `src/matrix/team-space/company-bot-store.ts` | One nanostore row per `teamSpaceKey(account, company)`; reads `readCompanyBotProfile` once (deduped), passes the Matrix identity parsed from the account key so main refuses cross-account answers. A write's answer replaces the row, so every surface repaints. Fallback name C-01/C-01b when unread. |
| Bot portrait | `company-bot-avatar.tsx` | Committed `mxc://` → bot's Matrix profile via the existing member-avatar media path; this window's own upload → local bytes; no portrait → deterministic preset `parseInt(companyId[0..8],16) mod 8`. |
| Preset picker | `company-bot-portrait-picker.tsx` | 8 presets (pack 1) as an arrow-key radiogroup, "Choose a photo" (existing `prepareBitmapPhoto` crop/validation), "Remove photo". Every choice uploads to Matrix media first; anything but `mxc://` is refused (C-14a copy). |
| Owner editor | `company-bot-settings.tsx`, mounted in Team Space Settings › AI | All members: name, `@…_bot`, portrait, model (plain name only, never an alias), state line. Owner (`canEdit`) only: name (1–40), portrait, instructions (`definition.soul`; other definition fields preserved untouched) saved with `expectedProfileRevision` (+ `expectedDefinitionRevision` when the definition changes). `revision_conflict` keeps the draft, "Reload and retry" re-reads and re-saves on the new revision with a new request ID. Handle: debounced advisory check (400 ms), explicit set, pending hold notice, `rename_too_soon` → days + next-eligible date. Members never receive or render `definition`. |
| Create with bot | `company-create-dialog.tsx` (step 2 of 5) | Optional name, handle, portrait. Sent as `bot` on the one create request (selects `Atum-Company-Wire: 1.12`); skipped step keeps 1.1. Portrait upload failure never blocks creation. `handle === null && handleStatus === 'unavailable'` → company is created, the dialog shows `createHandleUnavailableNotice`. |
| Named bot everywhere | `private-cos-chrome.tsx`, `conversation-sections.tsx`, `app.tsx`, `company-workspace.tsx`, `channel-overview.tsx` | Private chat row, header title, composer (C-03), working line, channel empty state, board/marketplace/channel panel now use the canonical name and portrait instead of the retired role label. |
| DM intro card | `company-bot-dm-intro.tsx`, transcript `leading` in `app.tsx` | Client-drawn at history start of the private chat: portrait, name, handle badge, role (C-05), prompt (C-06), visibility (C-07), "Open company board", and for the owner "Customize bot" → Settings › AI. |

All user-facing strings come verbatim from `shared/matrix-company-bot-copy.ts` (Neon, 5 locales).

## Decisions

- Create-time portrait uses the company bridge's existing `uploadAvatar` (the company has no ID yet, and the
  bot-profile upload IPC requires one); edit-time uses the bot-profile upload IPCs.
- No post-create default-preset commit: unset portraits render the deterministic preset locally on every client.
- The mention menu (`company-ai-mention.tsx`) still inserts the legacy text mention; the pill-bound mention is a
  separate wave and was left untouched.

## D2 review fixes (2026-12-14)

- The renderer inlines the eight JPEGs through Vite and decodes the upload bytes locally. This keeps the Matrix window’s existing image and connection policies intact. The desktop build also stages the same JPEGs under `company-bots` for the main-process preset reader.
- The account layer reuses `runBotCommsDomain` for identity, generation and session checks. Only reads may refresh and replay. Create and edit validate the media server against the signed-in Matrix identity before sending. A bot create requires the 1.12 response. The new workspace owns the collision notice so selecting it does not dismiss the message.
- Account changes retire cached reads and portraits. Settings rechecks ownership before displaying cached instructions. Loss of access drops the owner view. An older read cannot replace a newer write.
- The editor keeps only fields the owner changed. An unnamed bot can receive instructions or a portrait independently. A conflict retry needs a successful read and a fresh request ID. Changed handle candidates also receive fresh IDs, and pending holds update the shared profile revision.
- Focused renderer, IPC, account and contract tests cover these failures, including the workspace selection change and byte-for-byte JPEG decoding. Final verification covers the broader app suites, desktop typecheck, changed-file lint and public guard. Packaging and live service verification remain outside this local review.

## Verification

`src/matrix/team-space/company-bot.test.tsx` (owner edit + CAS conflict, member read-only, handle check / pending /
cooldown, presets + custom photo + remove, create with `1.12` incl. non-fatal unavailable handle, DM intro across
5 locales and light/dark). Existing Team Space / app tests updated for the extra create step and the named label.
