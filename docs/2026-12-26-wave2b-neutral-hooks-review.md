# Wave 2B neutral hooks review

Reviewed 99a7ca137866 against c61cceb315ab. The runtime remains Python-only.
No desktop application or external overlay changes are part of this checkpoint.

## Contracts and recovery

- Treat an explicitly configured bootstrap module as required. Missing modules
  and missing installers stop strict entry points. The default module remains optional.
- Keep auxiliary client caches separate when guards or route policies change.
  Apply async interception decisions once and close rejected clients. Skip ordinary
  exhausted credential pools before resolution while allowing independent routes.
- Restore newly introduced platform hints on reset by removing them. Keep
  forward references importable on Python versions with eager annotation evaluation.
- Isolate tool arguments from observers, guards and transformers. Deny a failed
  budget check. Apply write restrictions at the effect boundary, close refused or
  failed effects, and roll back a batch when its deadline expires between operations.
- Bound nested plugin calls by the earliest deadline. Recheck a connected
  server's configuration and keep managed diagnostics out of logs and tool errors.
  Require call-local evidence before retrying a recorded HTTP rejection.
- Convert provider terminal signals to settlement outcomes after clearing the
  executing stamp. Cancellation and keyboard interrupts continue to propagate.
  Fence interrupted requeue by target and generation. Never requeue only the
  head of a batch that still has started siblings.

## Verification

The focused tests exercise real SQLite claims, restart recovery, changed
checkpoint bytes, duplicate settlement, rollback, and exception cleanup. The
batch rollback fixture writes UTF-8 explicitly for Windows. The
upstream fallback credential-isolation test caught an extra client construction
and passed after restoring the pool precheck. The loopback HTTP lifecycle test
for mutual TLS and a custom CA also failed on an isolated export of the base
revision on macOS with the same test interpreter. Keep the upstream test enabled
and check its result on the hosted runner.

An external consumer still needs to install the hooks and verify its own
end-to-end behavior before retiring its overlays.
