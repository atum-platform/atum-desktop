# OSV dependency fix: react-router and cross-spawn (1 Dec 2026)

The "Public dependency OSV scan" started failing on every PR after these advisories were published against `package-lock.json`:

| Advisory | Package | Before → after |
|---|---|---|
| GHSA-2rq8-3rm6-2w8f (High) | react-router (web) | 8.3.0 → 8.5.1 |
| GHSA-mjj8-rxh9-q8f5 (Medium) | react-router (web) | 8.3.0 → 8.5.1 |
| GHSA-2rq8-3rm6-2w8f (High) | react-router-dom / react-router (desktop) | 7.18.4 → 7.18.7 (floor `^7.18.5`) |
| GHSA-ghv9-86vm-4v8m (Critical, dev) | cross-spawn | 7.0.6 → 7.1.0 (root `overrides`) |

GHSA-fc5q-39xc-vjpf (picomatch) is a withdrawn advisory, so there was nothing to change for it.

The lockfile was refreshed with `npm install --package-lock-only`. That refresh also added a stray nested `ui-tui/node_modules/undici@6.29.0`, which has known advisories. It was removed, so `ui-tui` keeps resolving to the root `undici@6.29.1` through the existing `undici@^6` override, as on main. No app code changed. Hosted CI runs `npm ci`, the typecheck and the tests.
