# Desktop Wave 17 review

The December 28, 2026 review of `2300bc480f` on `feat/desktop-wave-17` found
three failure paths in the asynchronous startup and refresh work:

- An unreadable account directory cannot establish that a Mac has multiple
  accounts. Defer migration in that case and exclude the active account stores
  from deletion even when a legacy override names one. Hermes's abortable
  `beforeOpen` hook waits for workspace startup and the shared migration.
  A pending migration blocks that launch; the next attempt retries after any
  credential cleanup. The chat window can still start. Work also registers
  its connector lifetime before manifest cleanup and checks it before syncing grants.
- A stale Drive marker result could detach a healthy engine after a newer read
  validated the folder. Check the binding, revision and listing again after
  each asynchronous probe before invalidating local state.
- A cloud enrollment renewed mid-pump could wait until the next interval for
  a fresh read. Coalesce those requests into one follow-up, discarded on stop.

The Drive and handoff regression tests reproduced both races before the fixes.
The render-isolation test now waits for both Markdown renders before recording
its baseline, and the Stop test mocks the extracted unanswered-message predicate.
The focused migration, Drive, cloud enrollment, Work, roster and overlay suites
passed locally. Comparing 94 schema bindings across the eight migrated modules
against `e0dce3bc43` found matching results for 8,943 probes with the same
Zod locale. Mini alone can produce generic default error messages; consume
issue codes and paths. The icon split preserved the original exports and
definitions. The roster still imports launch copy eagerly. Release verification includes the desktop type checks, candidate
build, 1,700 KiB static JavaScript budget and chat-switch tests. Local review
does not establish installed-app or production status.
