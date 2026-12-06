# Desktop 0.20.63 roster preview continuity

REQ-ROSTER-PREVIEW-ELEMENTX-01 covers the desktop client. The affected sync tails
contained working-line roots, their redactions, and progress edits. The previous
worker could give up after three pages even when the cursor still pointed to
older history. The roster lost both the preview and its displayed time when the
live projection took over from the first-paint cache.

## Summary storage and reconciliation

The SDK host opens a versioned IndexedDB store in its existing device storage
partition, further namespaced by homeserver, user, and device. Joined-room
projection restores the latest validated event identity, its original timestamp,
and an accepted edit's identity when applicable. Clear-room display text is
bounded by the existing preview formatter. An encrypted or unconfirmed room
writes only event references and preview metadata. Encrypted text returns to the
live view when the SDK reacquires and decrypts the event. Until then, the row
shows the existing unreadable treatment at the saved timestamp. Main clears the
device partition during sign-out after stopping the SDK.

A history gap, failed lookup, or undecoded event preserves the validated pair.
Within connected timeline segments, event ordering comes from the Matrix SDK.
Across gaps, origin timestamp and event ID provide deterministic ordering.
The roster sorts using SDK room activity and displays the source message's
original time. A proven root redaction replaces the body with the localized
deletion at the original time while recovery looks for a predecessor. An edit
redaction drops the edited body and uses the original or another valid edit.
Membership and ignore changes fence outstanding preview requests. The existing
sealed roster snapshot remains the renderer's first-paint source.

## History recovery

Selected and visible rooms take priority. The SDK admits two rooms at a time and
yields after up to three 50-event pages per room. The next batch resumes the same
cursor. A missing cursor can start a native backward room-messages request
without a cursor. A creation event or an exhausted server response stops history
requests for that timeline. Failed or stalled pages back off with jitter, and
rate limits delay the other preview work for the same account. The request
validates the room, membership and captured timeline before admitting its result.

The regression suite uses sanitized Matrix events and a transactional
IndexedDB fixture. The incident replay supplies a 50-event sync tail followed by
more than 150 events of backward history. It covers assistant previews through
repeated SDK restarts and cold-to-live renderer handoff, along with encrypted
recovery, original and edit redactions, ignore and rejoin fencing, and rate
limits. Live homeserver acceptance after the producer rollout remains a separate
verification step.
