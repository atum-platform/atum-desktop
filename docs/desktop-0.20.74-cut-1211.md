# Desktop 0.20.74 cut (2026-12-11)

Desktop `0.20.74`, cut from `main` `3daa03a7`. Work stays `0.1.40` (`runtime-tools.json` unchanged), so only the Desktop app updates.

Contents since 0.20.73:
- #338: agent tool progress shows in Matrix chats again (owner: "I'd rather see the tool progress").
- #337: app chat chips re-read promptly after a bot reply and stay cached per chat.
- #339: app bots mark messages seen (`appBotRead`), and a chips-changed signal replaces state polling.
- #341: account-wide override push rule `atum.chat_chips` keeps that signal silent (same ID and shape as iOS 1.0.17).

Acceptance: hop 2, an in-app update from 0.20.73 to 0.20.74 on the Mac mini, then staged rollout 10 -> 50 -> 100.
Disk: the Mac mini's internal disk was cleared to the 12 GiB build floor by archiving `release-0.20.72-prod` and
`release-0.20.67-prod` to `/Volumes/My Book/Atum release archives/` (tar, verified by extract and diff).
