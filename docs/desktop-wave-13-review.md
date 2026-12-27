# Desktop Wave 13 review

The review covers the four slices of Wave 13 (`REQ-NATIVE-SEAM-CUSTOM-CUT-01`) on top of Wave 12: the eager startup bundle cut, asynchronous Drive and disk-reserve I/O, visible-only polling with account render isolation, and the dead-code and seam cuts. The package version and overlay paths stay unchanged.

## Drive folder recovery

- A replaced default folder found by a native action (reveal, open, a listing) stops the engine and clears the listing at once, then rebinds in the queued step. Before, the lookup only queued the recovery; the publish that follows every lookup queued a second one, which found the folder already rebound and asked the person to choose a folder. The connect-failure path begins recovery the same way.
- A first connect that fails and releases the unused default folder publishes again once the folder is gone. The release now runs after the caller's publish, so the view kept naming a folder that no longer existed until something else published.

## Startup bundle

- KaTeX loads for every spelling the preprocessor turns into maths: `$`, `\(…\)`, `\[…\]`, the `[/math]` pair and both `math` fences. The gate looked only for `$` and a backtick fence, so the other forms rendered as raw text.
- `mobile-copy.ts` keeps a top-level `copy` table for the Connect-a-phone sheet. The phone export reads tables by name and fails when a promoted key disappears; moving the words to `mobile-setup-copy.ts` dropped 21 keys in each of five languages. The words still live in the setup file, and the table extraction for `mobile-copy.ts` and `drive-copy.ts` is identical to the base.
- The signed-in language is noted locally so the next launch loads its catalogue before the first frame. Japanese and Chinese catalogues are now lazy, and an account's language is unknown until main answers, so those accounts opened in the fallback language and switched a moment later. The note only selects a catalogue to load and never chooses a language.

## Account rendering

`$account` again carries drafts, the listening state, agent activity and room typing. Team Space, the workbench, the agent desk and attention read these through the account prop, so excluding them left drafts, typing lines and activity stale until an unrelated account change. The leaf slices added in this wave stay. Isolating these readers onto leaf slices is deferred until each one subscribes to its own slice.

## Polling

Scheduled-post availability restarts its five-minute wait from each answer again. A timer left running from mount ticks just before the answer turns five minutes old, which skipped every other recheck and delayed the recheck after an invalidation.

## Reviewed without change

The asynchronous folder reads and disk reserve, the seven clients on `fetchDomainJson`, the two writers on `writeFileDurably`, the lazy highlighter, the lazy profile sheet, feedback form and language switcher, the visible-interval helper and its other adopters, and the deleted files (no importers remain).

## Follow-ups

- Background sweep settings: a non-JSON 401 or 403 now reads as denied instead of unavailable. Nothing distinguishes the two today.
- Choosing two lazy languages in quick succession can apply the first one last.
- The test setup registers every catalogue, so the lazy loading path itself is not exercised by renderer tests.
- The feedback dialog unmounts when closed instead of animating out.

## Verification

Focused tests cover a replaced default folder found by a native action, the view after a released default folder, every maths spelling, the Connect-a-phone table's keys and identity in each language, live account fields beside the leaf slices, and the language note across sign-in and sign-out. Verify the committed revision with the desktop typecheck, changed-file lint, public guard, branding test, overlay comparison, Electron and renderer tests and the candidate bundle. Renderer tests exercise simulated DOM transitions and do not measure native frame timing.
