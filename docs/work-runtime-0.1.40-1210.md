# Work runtime 0.1.40

The macOS arm64 runtime comes from `atum-work` `feat/work-runtime-0.1.16` commit
`a939e2719f8b631fb5d2599c33ea0abc7da3d9f2`, the same commit as `0.1.39`. Only the version is new.

Why ship an unchanged runtime: Desktop 0.20.73 carries the fix for the owner P0
`REQ-UPDATER-FIRST-ATTEMPT-ROLLBACK-P0` (an in-app update with a paired Work update rolled back a healthy first
launch). The acceptance for that fix is an in-app update on the Mac mini **with a pending Work update**, so 0.20.73
pairs with a new Work version on purpose.

The hosted `Atum Work archive` workflow run `48545818239` (`macos-15`, `pin=v0.1.11`, `version=v0.1.40`, build and
smoke steps green) built `atum-work-0.1.40-darwin-arm64.tar.gz` (`155,356,094` bytes, SHA-256
`ff5a2704b8dd2647d521a08cdc4a238778bc15fedece021937600a0e4ed8b48a`; the same digest the workflow printed). Staged and
SHA-256 verified on the Mac mini at `/Volumes/AtumRelease57/rel73-inputs/atum-work-0.1.40-darwin-arm64.tar.gz`.
