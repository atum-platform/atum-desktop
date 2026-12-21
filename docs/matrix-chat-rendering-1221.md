# Matrix chat rendering · 2026-12-21

Each mounted MatrixApp owns its snapshot store. The shell follows account identity and startup. The account view also needs listening state and agent or Team Space typing. The roster follows active room IDs for agent work and retries deferred cache writes on sync recovery. The chat and composer must see permission, encryption, reply, Stop, and edit eligibility changes. Only receipts and reactions can change a message without refreshing the composer. Typing in a human chat stays local to the indicators and roster.

## Scrolling

Matrix uses one virtual row per event. Pairing all other senders with the last owner post can put the entire channel in one row. The shared grouping helper still pairs turns by default and assigns stable transaction keys in both modes. TanStack Virtual anchors prepends by key, including the page that first crosses the threshold. The partially visible row stays still when it resizes. Direct lists retain their DOM anchor.

A zero-height resize can make the bottom follower lock again while the transcript is hidden. Retain the last measurements and restore the reading offset on the next visible resize. Explicit search jumps release follow mode. Clearing a completed jump leaves the reader there. Keeping an unread marker mounted does not request a jump.

## Regression checks

The snapshot and transcript tests cover isolated transitions, account reset, a long run of replies, hidden viewport recovery, reveal retirement, and both prepend paths. A headless Chromium run with variable-height rows also verified that a reader stayed on the same event at the same offset after hiding and restoring at a different height, while appending at the bottom continued to follow new events. This exercise uses a mounted transcript. Switching to a surface that unmounts the conversation still uses the existing room-entry behavior.

The roster compares the legacy runtime status through direct property access, as the composer and conversation do. This keeps protocol field names out of renderer string literals checked by the branding gate.
