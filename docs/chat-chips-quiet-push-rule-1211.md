# App-bot chips signal stays silent account-wide (2026-12-11)

App bots send `io.atum.chat_chips` (a body-less timeline event, `appBotChipsSignal`, #339) when their chips change.
No default push rule matches it, but a room the person set to "All messages" has a per-room rule that notifies on
every event type, so each signal could badge or notify there.

Fix (requested by Platform; Mobile does the same, whichever client signs in first installs it): Desktop installs,
once per session on the first live sync of the person's own account (only the human host, which alone gets `threadSupport`; never the hidden agent, app or app-bot engines), an account-level override
push rule `atum.chat_chips` with condition `event_match type = io.atum.chat_chips` and no actions. Override rules run
before room rules, so it holds even in All-messages rooms; real messages in those rooms still notify. The id has no
leading dot because `.`-prefixed ids are reserved for server-default rules.

Idempotent: the synced rules are read first and nothing is sent when a matching enabled rule exists; a disabled or
altered copy is repaired. Failures are ignored and retried next session.

Code: `ensureChatChipsQuietRule` in `apps/desktop/src/matrix/room-notification-mode.ts`, called from the sync handler
in `apps/desktop/src/matrix/sdk.ts`. Tests: `room-notification-mode.test.ts` (install, no-op when present, repair,
room rules untouched, stops after the session ends).

Review: Sol R1 HOLD (P1: hidden agent/app hosts would also write the rule to their own accounts) fixed by gating on the human host; P2s fixed (shared `APP_BOT_CHAT_CHIPS_SIGNAL` constant, test fake keeps the enabled state like Synapse, condition repair tested).
