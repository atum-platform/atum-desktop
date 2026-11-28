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
