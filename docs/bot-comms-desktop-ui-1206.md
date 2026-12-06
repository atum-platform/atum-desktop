# Friend's assistant attribution, warm intros and bot-to-bot chats: desktop UI (MSG-SLICE-4/5)

Date: 2026-12-06 · Requirement: `REQ-MSG-BOT-INFRA-01` Track A2-Desktop (UI and 5-locale copy)

Builds on the non-UI commit `89be08f1` (Track A1: shared contracts, main-process HTTP clients, IPC,
and the renderer stores `agent-attribution-store.ts`, `guest-intro-store.ts`, `peer-bots-store.ts`).
This change adds no networking or IPC of its own. Every read and write goes through those stores.

## What people see

### A friend's assistant, verified (MSG-SLICE-4)

- **Requests inbox** (`roster-conversations.tsx`). Each invitation row asks the attribution store
  about its inviter. `requestAttributionFor()` (`verified-assistant.tsx`) chooses the pill:
  1. The platform vouched for this exact assistant ID: a calm pill with a rosette, "Bob's assistant".
     It says "Assistant from Acme" for an organization owner, and "Your assistant" for one of the
     owner's own.
  2. One of the owner's own or a catalog assistant: the existing "From an assistant".
  3. An `@agent-<20hex>` on this server that the platform did not vouch for: a neutral "Assistant"
     pill, which never shows an owner's name.
  4. A person, a check still running, or a failed check: no pill.
- **Safe Invite Preview** (`ConversationMembership` → `InviteAttributionCard`). Shows the inviter's
  name and exact ID (selectable). For an assistant it shows one of:
  - "Verified · Bob's assistant", with the owner's ID only when `ownerMxid` is not null;
  - the neutral unverified line;
  - "Checking…";
  - when the check failed, a band saying "Couldn't verify whether this is someone's assistant." with
    **Retry**. A failure is never shown as "unverified" (AGENTS.md §3 rule 4).

  Accept, Decline and Decline & block are never disabled by the attribution state.
- **Direct chat header** (`app.tsx` → `MatrixDirectAssistantAttribution`). A joined one-to-one chat
  with a friend's assistant shows the verified pill once the platform vouches for it. Otherwise the
  header shows nothing extra.
- Owner names only ever come from the attribution answer for that exact ID. A Matrix display name,
  a room name or the shape of the ID never produces one (S1/S2).

### Guests & introductions (MSG-SLICE-4)

- New **"With other people"** section in `AssistantCard`. It appears only when the assistant has a
  platform record (`agent.assistantId` is a UUID) and the bridge exists. Its first row is
  **"Guests & introductions"** (`assistant-card/guest-intro-dialog.tsx`).
- The row's panel lists guests, each with "Up to $N/mo" and a pause switch (`updateGuest`). Every
  state is shown as itself:
  - loading;
  - none yet;
  - **not available for this account** (503). This never shows an empty list, and the Introduce
    button is hidden;
  - failure with **Retry**.
- **"Introduce to a friend…"** opens `GuestIntroDialog`:
  - The friend picker is local (`friend-picker.tsx`). It offers people from existing one-to-one chats,
    or accepts a typed full `@name:server`. It never offers assistants or the owner.
  - Monthly cover: $1, $2, $5 or $10 (default $10), or a custom amount from $0.01 to $10. This maps to
    `monthlyMicroUsd`.
  - A note of 1–2000 characters, with a counter.
  - A read-only preview of the server's first line, from `formatGuestIntroServerPrefix(ownerName)`.
    It is never prepended to the `introMessage` that is sent.
  - Disclosure: "You pay for your friend's conversations with this assistant, up to $N/month. You
    can pause them anytime."
  - Errors keep the form as it was and are each worded plainly: `invite_denied`, `rate_limited`
    (with "Try again in N s" when the server sends Retry-After), `disabled`, `unavailable`,
    `invalid`, `authentication`, `denied` and `room_audience_invalid`.

### Bot-to-bot chats (MSG-SLICE-5)

- The second row in the same section is **"Bot-to-bot chats"** (`assistant-card/peer-bots-panel.tsx`).
  It shows an attention dot while something needs approval.
- The panel shows "Each owner pays for their own assistant." It groups chats as **Needs your
  approval**, **Waiting for the other owner**, **Active**, and **Ended**. Ended chats are folded away.
  Each chat shows the other owner, the owner's own daily reply cap, the replies-in-a-row limit,
  "Waiting for funding" when `fundingReady === false`, and the owner's private instructions
  (`myScope`) behind a lock. No peer scope is ever declared, read or shown (S4).
- **Propose dialog**. It asks for:
  - the other owner (friend picker);
  - replies in a row (1, 2 or 3; default 3);
  - replies a day (1–200; default 20);
  - private instructions, labelled "Private to you — never shared…";
  - their assistant, optional and folded under "More options".

  The disclosure states who pays, the `max_depth` limit, the daily cap, and that either owner can
  end the chat. `usePeerBotProposalDraft` keeps one `requestId`: a retry reuses it, and changing any
  field makes a new one.
- **Accept dialog**. Shows the initiator, their assistant's verified pill when the platform vouches
  for it, and the depth limit they set (read-only). The owner sets their own daily cap and private
  instructions. The same disclosure is shown.
- **End / Decline dialog**. Has a checkbox "Also remove my assistant from the chat", on by default
  (`leaveRoom: true`).
- **Inside an invitation** (`PendingPeerBotInviteBanner`). When the inviter is an assistant on this
  server, the preview loads each cloud assistant's bot-to-bot list once
  (`usePeerBotInviteDiscovery`). If a pending incoming request matches the invitation's room, an
  inline card offers **Review & accept** (opens the Accept dialog) and **Decline** (ends the request).
  The Matrix invitation's own buttons stay as they are. Accepting the bot-to-bot request does not
  join the room on the owner's behalf.

## Copy

`src/matrix/bot-comms-copy.ts` holds every new string, typed `Record<Locale, BotCommsCopy>`, in
`en`, `vi`, `ja`, `zh` and `zh-hant`. Error copy is an exhaustive `Record` over the shared error-code
unions. Dollar amounts are written as US dollars in every locale. No model names appear. The
Vietnamese copy is in the glossary guard (`vietnamese-copy-guard.test.tsx`), which also checks that no
English is left in it.

## Not in this change

- "Who can invite you" (`io.atum.privacy.invites`) is built on `P1-Desktop-B`. This change does not
  touch it.
- There is no person/contact-menu shortcut to "Introduce…". The row lives in AssistantCard, which is
  reachable from Settings → Assistants and from chat info. The shortcut is optional follow-up work.
- The friend picker does not search the public directory. A friend not already in a one-to-one chat
  must be typed as a full ID.

## Verification

- `npx vitest run --project ui`, covering:
  - `bot-comms-ui.test.tsx` (21 tests: spoof-safe Requests pill, Safe Invite Preview
    verified/organization/error+Retry, the peer-bot invite banner and its accept payload, the header
    pill, guest 503/error/list/pause, the intro disclosure and payload, the intro error matrix,
    peer-bot 503/grouping/private scope, `requestId` reuse and rotation, revoke with `leaveRoom`, and
    5-locale key parity);
  - `assistant-card.test.tsx`, which gains the section gating tests;
  - `vietnamese-copy-guard.test.tsx`, `conversation-controls.test.tsx` and
    `roster-conversations.test.tsx`;
  - the A1 store suites.
- `npm run typecheck`, `npx eslint` on the changed files (0 errors),
  `python3 scripts/public_guard.py --base origin/main --head HEAD`, and
  `git diff --check origin/main..HEAD`.
