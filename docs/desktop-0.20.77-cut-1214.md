# Desktop 0.20.77 + Work 0.1.42 cut (2026-12-14)

Desktop `0.20.77` pairs with freshly built and verified **Work `0.1.42`** (`atum-work-0.1.42-darwin-arm64.tar.gz`, Node `26.14.0`, commit `db6c7e0588f115790466f983d2ad92cdc168f2a0`, SHA-256 `823e77249f2756a7765399af00a191886e8f4fd340f6987d9a56bee982205be5`).

## Desktop changes since live 0.20.75
- Restart-to-update P0 fix (#349, #352, #353): never held by agent runs, remote/stale runs, or message sends; single Restart action; post-teardown safety check and clear refusal reporting.
- Preferences, picker parity, OpenRouter voice transcription, app-chat root tab & ink accent (#355–#373).
- Personal Contacts & Team Space People and Roles (#365), Contacts Discovery & Assistant Reachability `D0` + `D2` (#375) plus `D2` Unblock and persistent block-status read matching Platform `0645` (`#1229`).
- `RD-7` Desktop Work Phone Access & Pairing UI Slices 1–3 (#370, default OFF until rollout activation).
- `REQ-AGENT-INCOGNITO-01` Desktop `C1` Chat Memory controls & send-authority guard (#375).
- `REQ-WORK-COWORK-UPGRADE-01` `W1b-Desktop` atomic Drive replacement seam (#375, live replacement remains OFF until real-engine conflict-copy proof).

## Work 0.1.42 (`db6c7e0588f115790466f983d2ad92cdc168f2a0`)
- Includes `W0` full upstream `v0.1.15` (`4a68c84103`) rebase (`atum-work#72`–`#73`), `RD-7` Work Phone Door `W-U3a` + `W-U3b` (`atum-work#74`), `W1b-Work` durable panel state & naming (`atum-work#75`), and `W2a` write contract, broker, `ArtifactFileSync` & journal cursor (`atum-work#76`).
- Verified on `nms-mac-mini`:
  - Packaged browser smoke (`ws-connected`, `providers-ready`, `threads-painted`, brand title, Welcome skipped, Connect off) passed.
  - Mandatory `W0` §3.4(e) real-data SQLite migration rehearsal passed (`6/6` assertions on a disposable local backup copy of `statev2.sqlite`: `effect_sql_migrations` `113 -> 133`, `atum_sql_migrations` `1..6`, 1:1 user table row preservation, `PRAGMA integrity_check = ok`, `0` foreign-key violations, idempotent second boot; rehearsal copy deleted).
  - `stageWorkRuntime` check (`t3`, `LICENSE`, `licenses`, `client/index.html`, `node_modules`, `resource-monitor`, `lipo -verify_arch arm64`, `t3 theme set atum.json` -> `defaultTheme: "atum"`) passed.

## Rollout gates
- Stable promotion requires green CI on this exact cut, signed & notarized `arm64` DMG/ZIP from `nms-mac-mini`, and post-install acceptance (two-account MatrixRTC E2EE call acceptance -> `rtc-on`, plus interactive GUI checks).
