# Refreshing connections on a Mac

A room needs to know which connections can run here even when the Mac is idle.
The four-minute refresh used to start a full Hermes dashboard to read five pieces
of information. A routine refresh with an unchanged agent placement now runs the
same five readers in a short-lived process. It reads the profile each time.
A key removal must be visible at the next refresh.

The first publication, a new binding, a move, explicit discovery and application
of a choice still use the dashboard. Neither path keeps credentials or results
in a new cache. The cheap read skips the channel registry, which contributes
nothing to provider selection. Its output contains only picker fields. The
existing picker, connection sanitizer, journal and signing path own the result.

A failed read cannot renew a lease. A successful empty read can clear a list.
The process shares the start limit with ordinary agent launches. Management
keeps the agent lock until the process has closed and discards obsolete reads
when the account, device or enrollment changes. A retry belongs to the same
account generation and device. Cadence, five-minute maximum freshness and
existing backoff are unchanged.

A Mac that keeps an agent's home without running it has no host to renew the
executor, so that credential lapses after an hour. The lapsed credential is
still the same enrollment. Both paths keep reading and publishing for it, as
they did before this change. A replaced or withdrawn enrollment still discards
the read. Reading the local profile needs no executor token.

## Verification

Use a disposable home, a complete Python runtime and a clean source tree.
The two Python opt-ins run synthetic sign-in, move and crash-recovery cases.
From the repository root in Bash with Node dependencies installed, set
`PY` to an absolute Python 3.14 interpreter with the project dependencies.

```bash
export ATUM_HOME_SOURCE="$PWD" ATUM_HOME_PYTHON="$PY" ATUM_SYNC_PYTHON="$PY"
cd apps/desktop
node ../../node_modules/vitest/vitest.mjs run --no-cache --maxWorkers=1 \
  electron/owned-background-children.test.ts \
  electron/matrix/{hermes-runtime*,full-hermes,hermes-codex*,hermes-setup,hermes-pages-transport}.test.ts \
  electron/matrix/{agent-runtime,hermes-start-limiter,connected-models,pages-management-transport,turn-lock,pages-providers,main-model-destinations,model-destinations}.test.ts \
  electron/matrix/agent-home-placement/*.test.ts
```

On 1 January 2027 the 52 files passed locally with 1,270 cases. Electron type
checking and the changed-file lint checks passed. The Python projection tests
send real JSON through the TypeScript picker. The process tests cover timeout,
cancellation, output limits, bad JSON and exit failure.

When the OS refuses a new pipe, Node can return a child without streams and
report the error on the next tick. Both launch paths now handle that error
and return their start slot. The regression test fails both starts, then
opens two simultaneous reads. On Node 22.23.2 a process with a 96-descriptor
limit and no remaining descriptors reproduced the missing streams and EMFILE.

For an installed comparison, use isolated profiles with matching settings and
no real data. Compare the ordered routes, model defaults and efforts. Record
all child CPU time, starts and freshness gaps under the same load. Never log
raw provider responses. When preparing a disposable copy, rebuild bytecode
for changed modules as the runtime packager does. A copied runtime can load
old unchecked bytecode even with Python's `-B` flag. An installed idle-power
improvement still requires a measured release.
