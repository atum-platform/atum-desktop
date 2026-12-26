# Wave 2C neutral hooks review

Reviewed 5cf28974cbdd against 7022e53290f2. This checkpoint changes Python
runtime code and tests. It leaves the desktop application and external consumers
unchanged.

## Delivery and recovery

The SQLite coordination repository now carries the boot epoch with the owner
stamp. A boot sweep probes owner liveness before opening its write transaction.
It matches the observed stamp when claiming a reply and carries the source
event through adoption and retry. Runtime recovery checks that the attempt
count, error and timestamp still match the deadline calculation. A changed
deadline, foreign boot, or terminal row prevents a stale checkpoint. Matrix
re-records preserve the stored plan and use the exact observed row for a
cross-boot acknowledgement. Retention removes only terminal rows.

Matrix notice replay checks both the current descriptor validator and room
authorization. Route recovery retries after a transient failure. The claim
path records whether the original FIFO head already had a generation before
returning to the disk-full retry loop, which can also receive status flags. A deferred
follow-up returns to the head of the queue ahead of any newly staged message.
Admission setup and outcome hooks may be asynchronous. Their failures unwind
the session context without sending an ordinary agent error or repeating the
outcome callback.

## Scheduling and voice

Wallet marker updates and job transitions share the jobs lock. Fire hooks
cannot replace the claim identity or reserved execution fields. Deferring a
manual run leaves the future reminder intact. A scheduled one-shot retry
expires against its original due time. Terminal media refusal stops the batch
and prevents standalone delivery.

Stock voice enrichment keeps its existing override signature. With transcription
hooks installed the caller also collects per-clip outcomes. Conflicting provider
bindings and an unavailable transcriber produce the approved-provider failure
note. A malformed egress refusal fails closed.

## Verification

The focused regressions cover boot identity and process races, one-shot grace,
queue order, admission cleanup, provider consent, terminal refusal and notice
replay. The claimant subprocess uses UTF-8 for both ends of its text pipes.
Broad local checks use the repository's pooled runner with isolated reruns for
shared-process failures. The upstream disk-full backoff test exposed the
status-flag regression and passed unchanged after the fix.

Three sequence assertions in `test_resume_read_then_lock.py` failed on both
this checkout and a clean export of 7022e53290f2. The host was low on disk
space. A trace showed a `notification.show` frame after the resume snapshot.
All 12 cases passed in a diagnostic run with the low-space thresholds set to
zero. The repository keeps the real thresholds and upstream assertions.

The local directory run covered 6,949 files across the initial and resumed
batches. Before focused reruns it reported 77,675 passes, 2,308 skips and 65
failures. The run overlapped the fixes. The failure breakdown was

- 35 cases also failed on exports of 7022e53290f2. These included the three
  resume assertions, backup ownership, Git and worktree handling, directory
  metadata, local transfers, source builds and updater tests on macOS.
- 26 plugin cases passed on rerun with the CI toolchain's uv 0.13.5. The
  initial runner picked up Homebrew uv 0.9.18.
- Three timing or fixture failures passed in isolation. These involved backup
  restoration, concurrent compression and interrupted update recovery.
- The remaining failure was the disk-full claim regression described above.

The public guard and backend import checker passed. The diff introduces no
direct SQLite imports in gateway code. Hosted CI and end-to-end testing with
the consuming application remain separate checks before overlay removal.
