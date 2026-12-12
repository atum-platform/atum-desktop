# Desktop 0.20.76 cut (2026-12-12)

Desktop `0.20.76`, cut from `main` `bc7c4356`. Work stays `0.1.41` on the same archive 0.20.75 ships
(`runtime-tools.json` unchanged), as the updater analysis requires for the .75 -> .76 hop: the installed 0.20.75
judges the Work that 0.20.76 offers (`docs/updater-custom-vs-t3-1212.md`).

Owner P0 shipped here (Platform-confirmed sequencing: #349 alone as the P0):
- #349: restart-to-update is never held by agent runs, remote or stale runs, or message sends; one Restart
  (no "Update everything"); T3's interruption warning; install safety judged after teardown; the real refusal
  cause logged and shown. Takes effect for updates *from* 0.20.76 onward (the refusal runs in the installed app).

Also on `main` since 0.20.75 and riding along:
- #346: editing a sent message no longer leaves a photo queued for the next one.
- #347: incoming Matrix rich text renders, with bubble links legible (Platform's `html_full` producer flag stays off).

Acceptance: the in-app update 0.20.75 -> 0.20.76 on the Mac mini, then staged rollout. 0.20.75 itself is still on
beta at 10%, awaiting the owner's in-app Restart on the mini (stable stays 0.20.73 until it passes).

Copy (copy owner Neon, locked 2026-12-12): the #349 restart strings were corrected before this cut. "Agent browser" becomes "Atum's browser" (the check inspects Atum's built-in browser); the Work-pair refusal no longer promises a fixed build; the app-menu refusal drops "yet" (some refusals are permanent); VI drops the stiff "nó". ja/zh/zh-hant got the same browser accuracy fix and remain drafts.
