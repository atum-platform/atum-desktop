# P1-Desktop-B: invite privacy, message previews, quiet hours for every chat

Status: built locally on `feat/p1-desktop-b-invite-privacy-notifications`. Not merged and not live. Release acceptance needs an installed desktop build and a check against the homeserver's invite guard.

## What changed

### Step 1: plumbing (commit `14ad388c`)

- **Invite privacy.** `shared/matrix-invite-privacy.ts` defines the global account data `io.atum.privacy.invites` with the exact schema `{ "mode": "everyone" | "contacts_only" | "friend_bots_off" }` that Synapse's invite guard reads. If the record is absent, the mode is `everyone`. If the record is malformed, Synapse refuses every invite, so the parser reports it as `invalid` instead of showing it as `everyone`. `src/matrix/invite-privacy.ts` projects `snapshot.invitePrivacy` and runs the `setInvitePrivacy` command: it writes the record, reads it back from the server, and fails when the read-back doesn't match. `electron/matrix/ipc-policy.ts` accepts only the three modes.
- **Quiet hours and Do not disturb apply to every chat.** Before this change, `electron/matrix/notifications.ts` applied them only to Team Space rooms. They now silence banners and sounds in personal DMs, people groups, assistants and Team Space.
- **Rich OS notifications.** `MatrixNotificationHint` carries an optional title, subtitle and body, each with a length limit. Main sanitizes all three again. The body is left out unless `io.atum.desktop.notification_previews` is on, the event decrypted, and the room is not Private CoS. Notifications have no inline reply action.

### Step 2: UI (this commit)

- **Settings › Privacy › Who can invite you** (`src/matrix/invite-privacy-settings.tsx`, mounted in `settings-revamp.tsx` directly below people discovery and keyed per identity). This is a `Select` with three options:
  - Everyone: "Anyone on Atum can invite you to a chat."
  - People I already chat with: "Only people you already share a chat with can invite you."
  - People only (no friends' assistants): "People can invite you, but their assistants can't."

  The row's help shows the description of the selected option. The picker is disabled while loading (`aria-busy`) and while the setting can't be written. During a save the picker stays locked and shows the pending choice and "Saving…" until sync returns the confirmed mode, with a 10 s cutoff. A failed save shows a failure `NoticeBand` and puts the saved mode back. A malformed server value shows an empty picker and an alert that nobody can invite the user until they pick an option. Any option repairs it, including Everyone.
- **Settings › Notifications › Show message previews.** This switch sits right below Sounds in `display-settings.tsx` and uses the existing synced display-preference hook. It is never optimistic and defaults to on. It is disabled while Notifications is off.
- **Copy.** In all five locales, quiet-hours help now says it silences banners and sounds from all chats, not only Team space. The Do not disturb help in `shared/matrix-presence-copy.ts` was corrected the same way. The invite privacy and preview strings are localized in `en`, `vi`, `ja`, `zh` and `zh-hant`.
- **Search.** The privacy search alias now matches `Invite privacy`, `Who can invite me` and `Invites`. The notifications alias matches `Message previews`. `invite-privacy` is added to the settings inventory.

## Decisions

- Each option's description appears as the row's help, not inside the dropdown items. The shared `SelectItem` puts its children inside `ItemText`, which would repeat the description in the trigger.
- The invalid state shows no selected value. Showing "Everyone" would hide the fact that Synapse is currently refusing every invite.

## Verification (local)

- UI vitest: `notification-policy`, `notification-settings`, `settings-revamp`, `settings-index`, `vietnamese-copy-guard`, `notifications`, `invite-privacy` and `display-preferences` all pass.
- Electron vitest: `notifications`, `ipc-policy`, `display-preferences`, `matrix-notification-policy`, `matrix-invite-privacy` and `matrix-notification-copy` all pass.
- `npm run typecheck` passes. ESLint on the changed files reports 0 errors. Two warnings remain on lines of `notification-policy-settings.tsx` that this change didn't touch.

## Follow-up

- Installed-app check: set each mode, then confirm that the homeserver's invite guard accepts or refuses an invite from a non-contact and from a friend's assistant.
- Cross-family review of Step 1 and Step 2 together before the PR.
