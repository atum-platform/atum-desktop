# OSV dependency fix: react-router and cross-spawn (1 Dec 2026)

The "Public dependency OSV scan" started failing on every PR after these advisories were published against `package-lock.json`:

| Advisory | Package | Before → after |
|---|---|---|
| GHSA-2rq8-3rm6-2w8f (High) | react-router (web) | 8.3.0 → 8.5.1 |
| GHSA-mjj8-rxh9-q8f5 (Medium) | react-router (web) | 8.3.0 → 8.5.1 |
| GHSA-2rq8-3rm6-2w8f (High) | react-router-dom / react-router (desktop) | 7.18.4 → 7.18.7 (floor `^7.18.5`) |
| GHSA-qhgm-jj2j-75wj (High) | react-router (desktop and web) | 7.18.4 → 7.18.7; 8.3.0 → 8.5.1 |
| GHSA-ghv9-86vm-4v8m (Critical, dev) | cross-spawn | 7.0.6 → 7.1.0 (root `overrides`) |

GHSA-fc5q-39xc-vjpf (picomatch) is a withdrawn advisory, so there was nothing to change for it.

PR #216 landed these versions before the audit of PR #220's earlier head. Running the same OSV Scanner 2.3.8 lockfile scan locally passed on `b95aa589` (main) and `cb4a94d8` (PR #218).

The earlier lock refresh needed a manual removal of a nested `undici@6.29.0` entry. npm 10 subsequently rejected the lock under Node 22 because the TUI still requested that exact version. The TUI now pins `6.29.1` to match the root override. `npm install --package-lock-only` keeps the patched root resolution and no nested copy. Hosted CI runs `npm ci`, the typecheck and the tests.
