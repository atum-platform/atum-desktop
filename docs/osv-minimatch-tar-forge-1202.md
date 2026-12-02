# OSV: minimatch, tar and node-forge pins (2026-12-02)

Branch `fix/osv-minimatch-1202` (PR #225). Records why the root `overrides` in
`package.json` look the way they do after the OSV scan flagged three packages.

## Root cause of the `npm ci` EUSAGE

CI runs Node 24 with npm 11.19.1. Two older overrides, `"minimatch@9": "11.0.1"`
and `"minimatch@10": "11.0.1"`, still forced exactly 11.0.1 for the `^9` and
`^10` requests from `@electron/universal`, `app-builder-lib` and
`@typescript-eslint/typescript-estree`. The first PR commit added a third override,
`"minimatch@^11": "11.0.8"`, and regenerated the lock with npm 10.9.8, which did
not flag the conflict. npm 11's `npm ci` did: the lock held 11.0.8, the overrides
asked for 11.0.1, and it reported `Missing: minimatch@11.0.1 from lock file`.

No package requests `minimatch@^11`, so the new override matched nothing.

## Decisions

| Advisory | Package | Decision |
| --- | --- | --- |
| GHSA-cf2h-pxjq-68xw, GHSA-c859-jr93-m5j4 | minimatch 11.0.1 | `minimatch@9` and `minimatch@10` overrides now say `11.0.8`; the unused `minimatch@^11` override is removed. One override family, one version. |
| GHSA-25mm-r35j-6hgm (high) | tar 7.5.22 | Pin `tar` to `7.5.21`. OSV marks the advisory as introduced in 7.5.22 and fixed in 8.0.0, so 7.5.21 is not affected. OSV also reports no advisory for 7.5.21 (GHSA-r292-9mhp-454m, the reason for the earlier bump, is fixed in 7.5.21). The consumers `app-builder-lib` (`tar@^7.5.7`) and `node-gyp` (`tar@^7.5.4`) stay on their declared major. Jumping to tar 8 (Node >=22 only, new major, untested by either consumer) was rejected. Revisit when the consumers declare `^8` or a 7.x backport exists. |
| GHSA-w73w-hhm4-q25p (low) | node-forge 1.4.3 | New override `node-forge: 1.4.4` (the fix release; `@anthropic-ai/sandbox-runtime` asks for `^1.4.0`). `.npmrc` already exempts `node-forge` from `min-release-age`. |

`.npmrc` already exempts `tar`, `minimatch` and `node-forge` from `min-release-age`.

## Lock regeneration

Use CI's npm, not the local default:

```bash
npx -y npm@11.19.1 install --package-lock-only --ignore-scripts
npx -y npm@11.19.1 update tar node-forge --package-lock-only --ignore-scripts
```

npm does not re-resolve existing lock entries when only `overrides` change, so the
`update` call is needed to move `tar` and `node-forge`. It nests `tar` under both
consumers; the lock was edited by hand to the hoisted shape (`node_modules/tar` and
`node_modules/tar/node_modules/yallist`), and a second `install --package-lock-only`
leaves it unchanged. `npm dedupe` cannot be used here (it reports an ERESOLVE peer
conflict that predates this change). npm 11 also drops the stray `"peer": true`
flag from the optional esbuild platform packages.

## Verification

- `npx -y npm@11.19.1 ci --dry-run --ignore-scripts`: passes. The same command on
  the previous PR head fails with `Missing: minimatch@11.0.1 from lock file`.
- The same dry run passes with npm 10.9.8.
- `osv-scanner` 2.3.8 (the CI pin) with the workflow's arguments: "No issues found".
  It also still prints a pre-existing unused ignore in `osv-scanner.toml`
  (`GHSA-fc5q-39xc-vjpf`); left alone, out of scope.
- No `node_modules` were installed; no build or test suite was run for this change.
