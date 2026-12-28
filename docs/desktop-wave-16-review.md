# Desktop Wave 16 reliability review

Concurrent host starts could overwrite another agent's home binding. The index
now checks the revision and live placement before replacing the file. Staging,
file sync and directory sync stay asynchronous. The final rename shares one
event-loop turn with the revision check because placement and repair also have
synchronous writers. A competing commit causes a fresh reconciliation.

Drive records the cleanup requirement before releasing a saved root. A PDF
lookup rechecks its lease after disk I/O. The native viewer tracks pending
placements before session readiness and Drive authorization, so hiding or
closing a preview wins even before a view exists.

The shell reads private room bindings from the live account store once loaded
and checks the current room before rendering its transcript. Presentation
filtering runs on the current messages even while the workspace loads. Slash
commands load with the company composer and dispatch synchronously. Account
changes invalidate loaded first-run state in the layout effect. Cancelled
mounts leave browser checkpoints available and cannot start a voice recording.

Work consent captures the account generation at the tap. Direct grants reach
the bridge synchronously, and only receipt validation loads afterward. A paused
plan requiring a fresh read checks the account after loading and after reading.
The tests cover immediate dispatch and a reset in the same turn as a grant.

Regression tests reproduced a lost binding, a closed lease returning a file
path and a hidden PDF appearing after a delayed show. All three passed after
the fixes. The cold Team Space tests allow time for both chunks. The personal
chat switch test still checks the panel, text and drafts synchronously.
The Founder shortcut test waits for the startup screen to release keyboard
ownership, then checks that the shell consumes the single Settings shortcut.
Before integration, verify the assembled build stays within 2,250 KiB of
eager JavaScript and compare the mobile manifest and both overlay inventories.
