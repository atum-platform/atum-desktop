# Work runtime 0.1.30

The macOS arm64 runtime comes from `atum-work` `feat/work-runtime-0.1.16` commit
`c81e5039ce17597b5302e7b32856363eae7cf9a3`. On top of `0.1.29`, it includes:

- **`REQ-LUNA-BG-TASK-01` Slice A (`#50`)**: adds macOS POSIX process-tree
  descendant reaping (`reapDescendantProcesses`) with `ps`-based PID + start-time
  identity checks, detached process-group teardown for Antigravity ACP sessions,
  and a guarded post-reply watchdog that protects live prior-turn daemon tools
  and revalidates pending replies/sync guards under permits before teardown.

The hosted `Atum Work archive` workflow run `47586976370` (`macos-15`, Node
`26.13.1`) built `atum-work-0.1.30-darwin-arm64.tar.gz` (`154,914,735` bytes,
SHA-256 `e98d63cb4b3be6ab48586e9b3ebaef99af79bfe79b7965e42e784a34375916f8`).
Place `atum-work-0.1.30-darwin-arm64.tar.gz` in the release inputs directory
(staged on the Mac mini at
`/Volumes/AtumRelease57/rel62-inputs/atum-work-0.1.30-darwin-arm64.tar.gz`) or
provide `ATUM_WORK_ARCHIVE` when assembling release inputs. The release resolver
verifies the checksum, attests the assembly copy, and passes that copy to
Desktop's pack hook.

Hosted `smoke.mjs` verification passed against this exact archive:

- `Fresh packaged HOME resolves automatic B1 orientation exactly.`
- `Packaged startup reports: ws-connected, providers-ready, threads-painted.`
- `Packaged arm64 runtime paired on loopback, rendered its brand title, skipped Welcome, and kept Connect off.`
