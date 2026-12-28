# Desktop Wave 18 review — 2026-12-29

Base: `3a08112504e3`. Candidate: `3b218c0733`. Desktop remains at `0.20.101`.

- The native attachment button must never submit a draft. The textarea uses the existing height cap and keeps focus while editing is disabled.
- The roster search controller owns query cancellation. A second reset on lazy remount cancelled the first pasted query. The scope selector now mounts as soon as its module resolves so a Suspense delay cannot consume the plain-search debounce.
- Display messages and security actions require their own fields on plain records. Verification intents still allow an omitted ID. Nested object-valued `kept` data is withheld from the UI.
- The loopback proxy validates authorities before routing, owns CONNECT sockets during resolution and connection, and drains queued replies on tunnel shutdown. Stop fences late DNS answers. A successful agent-home creation supersedes any earlier access probe.

Before committing, Desktop typecheck and changed-file ESLint passed, as did the focused roster cases and 88 tests covering composer, display, security, subscriptions and egress. For release verification, run the Desktop build, check the static imports of `dist-matrix/matrix.html` against 1,250 KiB and inspect `matrix-main-modules.json` for `node-forge`. See [chat switching](desktop-chat-switch-flash-1227.md) for the separate frame check.
