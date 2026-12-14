# Agent composer: one mic step-aside per turn (2026-12-14)

Owner report: "when I use agent chat on both desktop and mobile, the composer also has this blip where the old mic
button shows up and disappears repeatedly when agent starts answering… feels like duplicate composer renders."

This change fixes Desktop. Mobile is a separate client and needs its own fix.

## Root causes (Desktop)

1. **The send-to-turn gap (the blip).** The voice-note mic in the composer footer (`apps/desktop/src/matrix/app.tsx`,
   the `MatrixVoiceStart` gate beside `MatrixSendButton`) hid only while `sending`. `sending` clears when the server
   accepts the message (`sendMessage`'s `finally`). The agent's first typing comes later: Hermes debounces admission
   and only then starts `_keep_typing` (`gateway/platforms/base.py`). For that gap `cloudStop.shown` and `running`
   were both false, so the footer went **mic → hidden (sending) → mic (accepted) → hidden (Stop)**. Sending a voice
   note had the same gap: the ledge closes, the footer comes back with the mic, then Stop removes it.
2. **The model chip's "last turn fell back" state.** `matrixLatestAnswerFallback`
   (`apps/desktop/shared/matrix-subscription-fallback.ts`) counted an agent's interim remark (agent-turns/1.4,
   `interim: true`) as "the latest answer". A mid-turn remark cleared the chip's fell-back warning, and the turn's
   real answer could bring it back.

## Hypotheses ruled out

- **Duplicate composer mounts.** There are two `MatrixComposer` mounts: the room's and the thread panel's. Both are
  keyed by identity, device and room (plus thread root). No key or mount depends on `sending`, typing, `running`
  or `cloudStop`.
- **`cloudStop.shown` flicker mid-turn.** When typing lapses, the latch in `use-cloud-stop.ts` keeps Stop naming the
  question while it is the room's unanswered question. A confirmed progress line keeps naming its turn until a later
  non-interim agent message ends it (`matrixHideEndedTransientLines`). Interim remarks do not end it and do not
  answer the question (`matrixUnansweredOwnerMessage`). The new app test asserts that Stop stays through a typing
  lapse and an interim remark. The latch logic is unchanged.

## Fix

- The main cloud composer records the Matrix event ID at acceptance, before clearing `sending` or closing the
  voice ledge. Text, files, voice notes and confirmed Drive tasks use the existing bridge results. A plain edit
  arms nothing. An edit that asks again stays busy through the second memory check. A failed send arms nothing.
- `useMatrixComposerTurnHold` follows the accepted event through the gap before Stop and any lapse while the
  question is open. A single room-wide boolean missed a question and answer delivered together, and could
  release a follow-up on the previous turn's answer. The hook now checks the bound agent's actual reply,
  addressed notice, settled progress, failed or redacted question and Stop dismissal. A direct reply can
  arrive before the local echo. An unaddressed answer must follow the question in the timeline.
- The hold records transitions only on commit. Its one timer expires after 12 seconds without live activity
  and is cancelled on early release, live Stop or unmount. The room, owner and device keys isolate composers.
  Threads and people chats do not arm it.
- `useMatrixCloudStop` also returns `awaiting` for a Stop that lapses without a local send. A confirmed settled
  marker closes that wait. Stop targeting, its latch, and the no-reply banner keep their existing semantics.
- `matrixLatestAnswerFallback` skips interim remarks, as it already skipped working and switch lines.

The owner rules still hold: the mic sits beside Send and never in its place (2026-11-29), and stays beside a usable
Send while a draft is typed. A room that does not take voice notes has no mic, and the dictation mic is never drawn
(2026-12-12). Stop takes Send's slot during a live turn. Stop is never held by this change, and the mic returns once
the agent is idle.

## Verification

Run from `apps/desktop` with Node 24:

- `../../node_modules/.bin/vitest run src/matrix/composer-turn-hold.test.tsx` covers the full turn sequence (send,
  acceptance, typing, lapses, renewals, interim, answer). The mic changes exactly `[true, false, true]`. The tests also
  cover the hard cap, the early release, an unaccepted send, a people chat, and the end of a turn.
- `src/matrix/app.test.tsx` › "keeps the cloud mic aside for one whole agent turn…" runs the real composer through
  send → accepted → typing → lapse → interim → answer. Removing the mic gate produced one unexpected DOM mount.
  Additional cases cover batched sync, overlapping sends, edit re-ask, failed send, room and account switches,
  voice, file-only sends, and Stop dismissal. The hook tests check timer cleanup and same-millisecond sends.
- `shared/matrix-subscription-fallback.test.ts` › "keeps the last turn's state through the next turn's interim
  remarks…" fails without the interim skip.
- These suites all pass: full `app.test.tsx`, `voice-note/**`, `cloud-stop`, `use-cloud-stop`, `model-picker*`,
  `composer-dock`, `voice`, `typing-indicator`, `agent-desk`, and `matrix-work-consent-ask`.
- `npm run typecheck` (boundary check plus three `tsc` projects) passes. ESLint reports no errors on the touched files.
- `composer-footer.browser-proof.mjs` was not run: it needs a Vite server and a system Chrome. It never sends a
  message, and the hold is armed only by an accepted send.
