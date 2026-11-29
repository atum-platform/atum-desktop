# Work runtime 0.1.23 (2026-11-29)

Desktop pins the macOS arm64 Work runtime built from `atum-work` commit
`91385c9cbe06df68f3329aef6868c08483704655` on `feat/work-runtime-0.1.16`
with Node `26.13.1`. The hosted archive build and smoke test succeeded.
[Archive workflow run 46169803060](https://github.com/atum-platform/atum-work/actions/runs/46169803060)

The release includes provider autoswitch, unattended scheduled Claude drafts,
assistant thread continuation, local free-plan setup, editable design outputs,
and updated Work branding. [Work release train #24](https://github.com/atum-platform/atum-work/pull/24)

The workflow artifact `atum-work-v0.1.23-darwin-arm64` contains
`atum-work-0.1.23-darwin-arm64.tar.gz` and `SHA256SUMS`. The downloaded
tarball matched the manifest's SHA-256
`1cacaeb9466351089cf41ba2ea77bca045f91c390905409307737caf4e6f1619`.
Desktop packaging takes the tarball path from `ATUM_WORK_ARCHIVE` and
checks the hash before extracting the archive.

Desktop's Work staging verified the archive and the arm64 executable. It
wrote version `0.1.23` to `pin.json` with the staged executable's SHA-256
`87916476c1b2d592463680efbad30b4fa8c0bad91ecdeb6f40798a41be27e24e`.
The staged executable returned `t3 v0.1.23`.
