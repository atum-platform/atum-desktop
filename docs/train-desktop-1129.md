# November 29 desktop test build train

The train starts at `e1aa2e8e`, the merge of desktop #179. It contains
three merge commits, in this order. All three merged cleanly.

| Merge | Source branch | Behavior |
| --- | --- | --- |
| `d68cc7f8` | `fix/mac-reach-agent-path` (#180) | Retries native Mac SSH routes and recovers from stale endpoint metadata. |
| `6c18a1c2` | `fix/model-sync-macs` | Refreshes the assistant's plan selection when the model picker regains focus. |
| `e72eddb6` | `feat/agent-place-icon` | Shows where the assistant is working beside its name in the roster and title bar. |

The Work runtime pin moves from `0.1.22` to `0.1.23` in `d590acb5`.
Use the matching arm64 tarball as `ATUM_WORK_ARCHIVE` when packaging.
The archive checksum and staging results are in the [Work pin notes](work-runtime-0.1.23-1129.md).

## Local verification

| Check | Result |
| --- | --- |
| `npm run typecheck --workspace apps/desktop` | Passed client boundary and all three TypeScript projects. |
| `npm run lint --workspace apps/desktop` | Passed with 0 errors and 4,289 warnings. |
| `npm run build --workspace apps/desktop` | Passed the canonical build and the brand gate for all three renderers. The local build used vault-only key storage because no Atum Keys provisioning profile was set. |
| Focused Vitest suites | 703 tests passed across native SSH, model picker, agent place and icon, title bar, and Matrix composition. |
| Work runtime verification | The archive matched the workflow manifest. Desktop staging verified arm64, wrote the runtime pin, and the staged binary returned `t3 v0.1.23`. The bundled runtime, Matrix after-pack, and Work signature suites passed all 47 tests. |
| `python3 scripts/public_guard.py --base origin/main --head HEAD` | Passed. |

The coordinator owns the push and desktop test build.

## Follow-up train (#195)

The first-sign-in provisioning test passed on `origin/main` (`222288e6`)
and the Add contacts branch (#128). It failed on the owner-language branch (#167) and
the assembled `train/desktop-1129c` head with the same argument mismatch
reported by the hosted client job. Commit `073e28cd` added the pending browser
language as the third argument to `ensureDomainAssistant` while the enrollment
test still expected a two-argument call.

The regression test now checks both a saved Vietnamese sign-in preference and
an older account record with no saved preference. Both cases still require one
provisioning call before the first enrollment request.

On Node 24, both provisioning cases passed and desktop typecheck passed all
three projects. The full Electron Matrix run passed 9,560 tests, skipped 34,
and had four local integration failures. Each failing case passed in a
single-worker rerun covering agent content, Work preview, or Mac job startup.
The full renderer Matrix run passed 6,975 tests and had one pet-stroll timeout.
All 20 pet-stroll tests passed in a single-worker rerun.
