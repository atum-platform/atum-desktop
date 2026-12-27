# Desktop Wave 11 startup and persistence review

REQ-NATIVE-SEAM-CUSTOM-CUT-01 covers the desktop changes from `b87f728dd3` through `90cea5dc96` and this local correction. The app remains at 0.20.98.

## Persistence and wire contracts

- Checkout and store journal writes propagate a failed directory sync after rename on POSIX. The new contents may already be visible when the caller receives the error. Windows and other best-effort writers retain optional directory sync. Only the creator of an exclusive temporary file cleans it up.
- Keep the empty avatar default for older agent records. Validate assistant IDs before Zod projects the preferences map. A reserved upload response must include a valid grant when reserving a file. A status lookup still accepts the reserved state without a grant.
- Company files still require an HTTPS root origin. The shared HTTP reader expects a JSON media type. A claims-closed response with a missing JSON content type falls back to the generic refusal.

## Async reads and startup

- SQLite copies use private temporary directories and exclusive files. Copy only regular files through opened descriptors and tolerate missing sidecars. Check live files before SQLite opens them. This preflight cannot make a live SQLite open atomic against concurrent path replacement. Queries still run synchronously.
- Recheck cancellation and browser consent after reading history. Discard a Drive manifest if the account revision changes during filesystem work. The browser tests exercise the production async paths with synthetic data. Agent-home adoption still uses its synchronous evidence scan. The unused parallel implementation had no callers.
- Load the welcome and its Google action together. Keep the opened guest host mounted across room switches. Keep the focused search row, adjacent tab stops and endpoints mounted when virtualizing results.

## Verification

Regression cases cover failed journal sync, wire compatibility, private copies and sidecars, cancellation, consent withdrawal, account changes, first-render actions, guest lifetime and keyboard navigation. Recheck the desktop boundary, all three TypeScript projects, changed-file lint, public guard, candidate build, affected Electron, shared and UI suites and private overlay paths on the committed revision. Simulated renderer tests do not measure native focus timing or cold-start latency.
