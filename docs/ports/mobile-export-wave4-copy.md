# Wave 4 phone copy in the mobile design snapshot

The reviewed mobile snapshot gains the copy the iPhone needs to port desktop's work since
12 Nov 2026 (tracker atum-mobile#47, wave 4 lane W4-C), in all five locales (en, vi, ja, zh,
zh-Hant), so the phone can repin once. Owner ruling: phone copy comes only from this export,
worded as desktop's own. The method is the one waves 1 and 3 used
(`docs/ports/mobile-export-wave1-copy.md`, `docs/ports/mobile-export-wave3-copy.md`):

- Keys the export already reads are promoted under their desktop key path.
- Where the export cannot read a table (here Work's `app/work/copy.ts` and `relay-copy.ts`, which
  sit outside `src/matrix`, and i18n scopes other than `atum`, `common`, `timeline`, `dm`), the
  words are copied exactly into `mobileScreensCopy` in `apps/desktop/src/matrix/mobile-copy.ts`,
  with the source named beside them. A script generated them by evaluating the desktop modules
  (each formatter body comes from calling the desktop function with sentinel arguments), then
  checked 605 calls of the copies against the desktop functions, over edge arguments in every
  locale. None of it was typed by hand.

The phone does not rebuild T3 Work session viewing (the T3 Code mobile app pairs with the Mac
through T3's own pairing), so from Work only the relay, plan and consent words that the phone's
Atum chats show are exported. "Left out" below lists the rest and why.

## Counts

- **Added: 199 catalog entries** (184 keys, plus 15 exact-count and absent-argument branches),
  all new to the public snapshot.
- **Refreshed: 1.** `desktop.atum.roster.searchPlaceholder`, the short Search field (#48), in all
  five locales. Argument contract unchanged.
- **Removed: 2.** Desktop dropped them, so the producer can no longer emit them:
  - `src.matrix.drive-copy.matrixDriveCopy.browser.allFiles` ("All files"). Desktop's Finder Drive
    (#43, `12fb6944`) names the whole Drive "Atum Drive" under Locations. The replacement is
    `browser.drive`, added below.
  - `src.matrix.model-picker-copy.COPY.chatgptCloudNotReady` ("Not ready for your assistants yet").
    D6 (#97, `bbc84060`) greys ChatGPT in an assistant's picker with one line. The replacement is
    `COPY.chatgptInWork`, added below. Its Open Work action is Mac-only and stays out.

  Neither key was a target in `phone-copy-map.json`, so the copy map is unchanged. Both are
  recorded in the producer's `deprecated` list with a reason and their replacement.

The catalog goes from 3884 to 4081 entries. `copy-contract.json` gains 199 parameter entries and
5 exact-value selectors, and loses the 2 removed keys. `copy-inventory.json` is now the
producer's inventory for this tree. It lists the new sources the added keys come from
(`chatgpt-training-copy.ts`, `shared/matrix-agent-desk-copy.ts`), the status line's
`matrixApprovalWaitCopy` table and the sources that came in since the last refresh. It also
records the two partial-locale tables (see "Producer changes"). The manifest keeps its
membership, with new hashes for the catalog, the contract and the inventory.

## Added, by item

`MS` = `src.matrix.mobile-copy.mobileScreensCopy`.

| Item | Entries | Keys |
|---|---:|---:|
| Work and relay (#96, #97, #99) | 53 | 43 |
| Drive (#44, #45) | 53 | 53 |
| Side panel (#51) | 36 | 34 |
| Google consent and Connections (#62) | 19 | 19 |
| Turn status (#63) | 11 | 9 |
| Plan cues (#52, #97) | 11 | 10 |
| Researcher hire (#100) | 9 | 9 |
| Agent card (#95) | 4 | 4 |
| Alerts bell (#48) | 2 | 2 |
| Stop (#46, #87) | 1 | 1 |
| **Total** | **199** | **184** |

- **Work and relay** (`MS.relay.*`, `MS.work.*`, from `app/work/relay-copy.ts` and `copy.ts`):
  the picker's greyed-row notes `relay.greyed.{connect,allow,google,encrypted}` and the Allow fix
  `relay.fixAllow` (relay-copy `fix.allow`); the fallback line `relay.fallback(model, why)` with
  `relay.fallbackWhy.{mac_off,consent_off,switch_off,limit,other}`; the turn lines
  `relay.{waiting,needsOk,limitHeld,stopping,stopped,queued,late,empty,failed}` and `relay.stop`;
  the composer chip `relay.chipLimit` and `relay.chipGreyed.*`; the usage/reset line
  `relay.{usageUsed,usageLimit,usageUnknown}`; the consent sheet in its chats wording
  `relay.{consentChatsLine,consentScheduled}`, `MS.work.consent.{title,assistants,macs,otherMac,allow,save,cancel,granted,revoke,failed,none}`;
  and the plan's Settings row title `MS.work.planRow` (copy.ts `connect.rowTitle`).
- **Drive**: the search scope bar `matrixDriveCopy.searchScope.{title,drive,searching}` (#45);
  file status `sync.{synced,pending,paused,conflict,error,uploading}` (#45); Columns and Gallery
  `columnView`, `galleryView`, Group By `groups.*` (title, none, kind, modified, size, the 12
  `kinds`, 4 `dates`, 8 `sizes`) and the 12 `itemKinds` (#44); and `browser.drive` ("Atum Drive"),
  the replacement for the removed `browser.allFiles`.
- **Side panel** (`shared.matrix-agent-desk-copy.matrixAgentDeskCopy.*`, #51): the browser frame's
  address bar `src.matrix.workbench-copy.copy.searchWeb`; the desk `desk`, `working`, `waiting`,
  `onDevice`, `minutes`, `stop`, `steerHint`, `queueHint`, `ask`, `routine`, `composerSteer`,
  `watch`, `more`, `less`; Files `files`, `sentHere`, `save`, `saveShort`, `openDrive`,
  `onItsComputer`, `back`; devices `devices`, `usingNow`; controls `controls`, `notifications`,
  `moreControls`, `allSettings`, `pause`, `controlFailed`, `computerOff`; routines `routines`,
  `paused`, `nextRun`.
- **Google consent and Connections** (`src.matrix.chatgpt-training-copy.COPY.*`, #62): the
  training-off confirmation `title`, `checkbox`, `helper`, `transfer`, `confirm`, `keep`,
  `saving`, `failed`, `stale`; Connections `rowTitle`, `connectedAnotherMac`, `confirmedOn`,
  `notConfirmed`, `readFailed`, `tryAgain`; revoke `revoke`, `revoking`, `revokePending`,
  `revokeFailed`. `checkbox` and `transfer` are the platform's hashed wording
  (`chatgpt-google-v1`, `chatgpt-google-transfer-v1`).
- **Turn status** (#63, `shared.matrix-status-line-copy.*`): the tool code's
  `matrixToolActivityCopy.{read,write,web,run,look,draw,delegate}`, the heartbeat
  `matrixProgressCopy.heartbeat` with `minutes=0` and `minutes=1`, and the approval code's
  `matrixApprovalWaitCopy`.
- **Plan cues** (#52, #97, `src.matrix.model-picker-copy.COPY.*`): the fallback answer line
  `fallbackAnswer` and `fallbackWhy.{offline,limit,slow,other}`; the once-only Google switch
  `googleSwitched` and its `model=null` branch; the chip's `planUnavailable.{mac_offline,no_mac,reconnect}`;
  and D6's `chatgptInWork`.
- **Researcher hire** (#100): `src.matrix.roster-create-copy.copies.{readyToHire,hirePrice,hiring,hired,hireFailed}`
  (the listing, the seat price line, the hire states) and `MS.shell.{agentHireConfirm,agentHireShort,agentAccountRefused,agentLimitRefused}`
  (i18n `matrixShell`, the Hire button, too few Protons and the two refusals listing-hire.tsx
  shows). The sheet's Back, Done, Retry and Top up are already exported (`desktop.common.*`,
  `desktop.atum.discover.topUp`), as is the name refusal (`MS.shell.agentNameRefused`).
- **Agent card** (#95): `src.matrix.assistant-card.copy.assistantCardCopies.{longPersona,personaConflict}`
  and the persona's section headings `MS.assistantCard.{personaWho,personaWhat}`
  (`shared/matrix-assistant-persona.ts` `PERSONA_WHO`, `PERSONA_WHAT`). They are English in every
  locale because the card writes them into the persona file.
- **Alerts bell** (#48): `src.matrix.attention-copy.copies.{notifications,nothing}`. The count
  phrase was already exported.
- **Stop** (#46, #87): `MS.cloud.stopping` (i18n `cloud.stopping`). A scheduled run's Stop (#87)
  adds no words of its own. It uses `cloud.stopping` while the stop is pending and the
  already-exported `matrixAgentStatusCopy.stopped` ("Stopped.") once it is done.

## Argument kinds

Every other added entry takes no argument.

- `%@` string: `relay.fallback(model, why)`; `relay.fallbackWhy.{consent_off,switch_off,limit,other}(plan)`;
  `relay.chipGreyed.*(plan)`; `relay.late(at)`; `work.consent.granted(since)` (a formatted date);
  desk `desk`, `ask`, `composerSteer` (name), `onDevice` (device), `save` (file name), `nextRun`
  (a formatted time); `hirePrice` (a formatted Proton amount), `hiring`, `hired`, `hireFailed`
  (name); `chatgpt-training-copy.COPY.confirmedOn` (a formatted date);
  `model-picker-copy.COPY.fallbackWhy.*` and `planUnavailable.*` (plan).
- Nullable string, with an absent-argument branch the phone selects when it has no value:
  `relay.limitHeld(plan, at?)` and `relay.chipLimit(plan, at?)` (`.at=null`),
  `relay.usageLimit(at?)` (`.at=null`), `COPY.googleSwitched(model?)` (`.model=null`, "Atum's model").
- `%lld` number with exact selectors (`exactValues`, count-one plus the zero alternative):
  `matrixProgressCopy.heartbeat(minutes)`, desk `minutes(count)`, `work.consent.otherMac(index)`,
  and `relay.usageUsed(percent, at?)`. That one has both a number and a nullable string, so it has
  four exact branches (`.percent=1`, `.percent=0`, `.at=null.percent=1`, `.at=null.percent=0`)
  next to `.at=null`. In its format strings the percent sign is `%%`.
- Words, not formatters: relay-copy's `greyed.*` and `fallbackWhy.mac_off` are desktop formatters
  that never use the plan they are given. Here they are plain words.

## Keys the phone rekeys at the repin

| Phone had | Export now carries |
|---|---|
| `src.matrix.drive-copy.matrixDriveCopy.browser.allFiles` | `src.matrix.drive-copy.matrixDriveCopy.browser.drive` ("Atum Drive") |
| `src.matrix.model-picker-copy.COPY.chatgptCloudNotReady` | `src.matrix.model-picker-copy.COPY.chatgptInWork` |

The producer's `phone-chat-keys.json` names `browser.drive` in place of `browser.allFiles`.

## Left out

Placeholders or anything that could leak (EX-ST-RM): none of the added words is a placeholder,
a fixture, a demo value or an address. The outbound guard's identifier patterns find nothing new.
Ruling 1: no added entry shows a VND amount, a paid/bonus split or a rate. The hire price is a
Proton amount per month, like the Store's monthly hire. The picker's per-token `shelfPrice*`
stays out.

Only meaningful on a Mac:

- `matrixAgentDeskCopy.onThisMac` ("On this Mac") and `chatgpt-training-copy.COPY.connectedThisMac`
  ("… used through this Mac"); Drive `sync.localOnly` ("Only on this Mac").
- `matrixAgentDeskCopy.pauseHint`: Pause's hover tooltip, which the owner ruled is never panel
  text. The phone has no hover.
- `model-picker-copy.COPY.openWork` and relay-copy `openWork` ("Open Work"): they open the Work
  page on the Mac.
- The inline "Stop target unavailable" tooltip (#87, an en/vi ternary in `app.tsx`, not a table).

Work strings not exported (the phone's Atum chats do not show them):

- `copy.ts` `rail`, `title`, `view.*`, `retry`, `addProtons`, `pill.*`, `line.*`, `switchLabel`,
  `enrollTitle`, `enrollBody`, `allow`, `notNow`, `close`, `working`, `stopping(name)`,
  `pillWorking`, `anAssistant`, `settings.*`, `reconnect`: the Work page, its title pill and its
  enrollment on the Mac, which is T3 Work session viewing.
- `copy.ts` `planSwitch.{label,help,named,change}`: this Mac's own per-Mac plan switch in Mac
  Settings. `planSwitchOffLine` is the cloud's refusal text, so the phone gets it in the message.
- `copy.ts` `connect.{title,line,action,skip,rowOffer,rowConnected,manage}`: the Connect step and
  its Settings row run T3's own Codex sign-in inside Work on the Mac ("Connected on this Mac").
  Only `connect.rowTitle` is exported, as `MS.work.planRow`.
- `copy.ts` `consent.line`, `consent.scheduled`: the consent sheet's Work-scope wording (work the
  assistants start on the Mac). The Atum chats use the chats scope (`relay.consentChatsLine`,
  `relay.consentScheduled`). Also `consent.thisMac` ("This Mac"): the phone is not a Mac. Other
  Macs are named by their own names, or by `otherMac` when unnamed.
- relay-copy `fix.connect`: it opens Work's Connect step on the Mac. `sharedContext` (O14): drawn
  in Work above the T3 thread, not in an Atum chat. `WORK_RELAY_PLAN_NAMES` ("ChatGPT", "Claude",
  "Antigravity") are product names, never translated. The phone passes the plan name in.
  `workRelayTime` is a time formatter, not copy.

Not in this wave's items, held back: the rest of the new desktop copy since 12 Nov
(`matrix-google-write-copy`, `matrix-native-mac-copy`, the video consent card and
`matrixVideoConsentWaitCopy`, `matrixProgressCopy.done`, `agent-status-copy` lines, the
picker's effort, shelf and sign-in words, and the other Finder Drive words: `listView`,
`gridView`, `viewMode`, `search`, `searchEmpty`, `quickLook`, `forward`, `preview.*`,
`browser.{favorites,locations,recentFiles}`). `roster-create-copy.makeYourOwn` is defined but no
desktop screen draws it. #52's Model Armor, first-48-hours and wallet-hold lanes are backend
only (`agent/`, `cron/`). They add no desktop words. The wallet hold reaches the chat through
the already-exported `matrixAgentStatusCopy.unfunded` and `trialExpired`.

## Desktop wording to review across locales

- Work's `copy.ts` and `relay-copy.ts` have English and Vietnamese only. ja, zh and zh-Hant
  repeat the English, as the desktop shows them (50 of the 53 entries; the other 3 differ only in
  plural form). `chatgpt-training-copy.ts` reads English in ja, zh and zh-Hant on purpose: the
  platform records the wording per language. Translating either belongs in desktop first.
- The persona headings are English in every locale by design (see "Agent card").
- Two fallback vocabularies: relay-copy says "Nguyệt Thực answered · ChatGPT limit reached"
  (vi "… hết lượt dùng"), while the picker's fallback line says "Answered with a fallback" ·
  "ChatGPT reached its limit" (vi "… đã chạm giới hạn"). relay-copy's held line says "hết lượt".
- The consent sheet's scheduled switch is "Also for scheduled tasks" in Work scope and "Also for
  scheduled work" in chats scope. vi uses "Cả việc theo lịch" for both.

## Producer changes (private atum-app, branch `chore/mobile-export-wave4-keys`, local)

- `phone-export-keys.json`: +199 keys, −2 removed keys (moved to `deprecated` with reason and
  replacement). `phone-chat-keys.json`: `browser.allFiles` → `browser.drive`.
- `scripts/copy.mjs`: desktop now has two tables written in some locales only: the Google write
  card's `copies` (en, vi) and `MATRIX_VIDEO_CONSENT_SENTENCES` (the platform's hashed en/vi
  sentences). The producer used to fail on any partial table. It now records these two by exact
  source and table in the inventory ("Partial locale table, not exported") and still fails on any
  other partial table. A new test checks that both are recorded and never exported. (Wave 4h
  exports the card's `copies`, with desktop's English fallback; see "Wave 4h" below.)
- `wave4/spec.json` and `wave4/splice4.mjs`: wave 3's splice, which also takes the producer's
  inventory and checks that every entry shared with the producer is now byte-identical.

## Validation

- Producer: `scripts/export.mjs` run on this checkout's `apps/desktop/src`, `apps/desktop/shared`
  and `packages/atum-kit`. `export.mjs --check` is clean and all 45 producer tests pass (44 plus
  the new partial-table test). For that run only, four desktop glyph aliases the producer's
  `glyph-map.json` does not map yet (`Checks`, `Forward`, `LayoutGallery`, `LayoutGroups`, from
  #44 and the Finder Drive) were given throwaway mappings. That changes only `glyphs.json`,
  which this change does not touch. Mapping them properly is a separate design-export step.
- Splice: `splice4.mjs` added 199, refreshed 1 and removed 2 (4081 entries). A semantic diff of
  the old and new catalog and contract shows exactly those keys changed. Every other entry the
  snapshot shares with the producer is byte-identical to the producer's, and the copy map equals
  the producer's.
- The 45 generated `mobileScreensCopy` leaves match the desktop modules in all five locales
  (605 comparisons, edge arguments included).
- Desktop: `tsc -p . --noEmit` in `apps/desktop` passes. `vitest run` of
  `src/matrix/mobile-copy.test.ts`, `src/i18n/brand-copy.test.ts`,
  `src/matrix/vietnamese-copy-guard.test.tsx` and `src/matrix/no-meta-notice-copy.test.ts`: 47
  passed. `packages/atum-kit/scripts/build.mjs --check` is clean.
- Outbound guard: `bash scripts/pre-push-public eb808c46 HEAD` (the base branch's checker and
  policy) and `scripts/public_guard.py --base origin/main` both pass: 1 new commit, paths, modes,
  ancestry, identifiers, secrets (gitleaks 8.30.1, no leaks) and metadata. No new identifier enters any export file, so the wave 3 `reviewed_blobs`
  approval is not needed for this change. That digest (`58c6280d…`) now names the previous
  catalog bytes. The new catalog is `5af60ddb3fc05617c308accf423c7b9e13df2ddb391c566bc36014e50d02f11a`
  if the coordinator wants to record it.

Publication (push, PR, merge), the producer branch's push and the real phone repin are
coordinator steps.

## Fix: app-icon manifest hash (23 Nov)

The phone importer rejected `c2d71828` and every desktop revision since `57bdc29f` (11 Nov).
That commit restored the real Atum-owned artwork in `dist/app-icon/atum-app-icon-1024.png`
(SHA-256 `cf67ad54…47248eb`, which matches its own `.json` sidecar). But `dist/manifest.json` still
recorded the snapshot placeholder's hash (`8b5b59a6…cc23f4`). The manifest entry now matches the
bytes on disk, and every other `dist/` file already matched. The manifest SHA-256 goes from
`2ea06dd3…aaff1` to `be38f8aa…2dead`. Follow-up: `export.mjs --check` and the public guards
don't hash `dist/` files against the manifest, so this drift went unnoticed. That check belongs
in the producer (atum-app).

## Wave 4b: relay questions and scheduled plan usage (#103, #104)

Follow-up for the phone's "Work plan rows + consent" lane: the phone-visible copy desktop added
between `46f5a518` and `784f608f`, by the same method as above (generated into
`mobileScreensCopy.relay` by evaluating the desktop modules, producer run, `splice4.mjs` with
`wave4b/spec.json` on atum-app `chore/mobile-export-wave4b-keys`).

- **Added: 5 entries (3 keys).** `MS.relay.waitingForAnswer` and `MS.relay.invalidAnswer`, the
  turn line while a relay turn waits on the assistant's question and after a reply that did not
  answer it (i18n `sidebar.row.waitingForAnswer`, existing, now drawn by `relay-chrome.tsx`;
  `sidebar.row.invalidAnswer`, new in #104; all five locales on desktop).
  `MS.relay.usageScheduled(runs)` (relay-copy, #103), number with exact `runs=1` / `runs=0`
  branches; desktop has en and vi, the other locales repeat the English as desktop shows them.
  En says "1 scheduled runs" for one run, exactly as desktop does.
- **Refreshed / removed: none.** Every other entry the snapshot shares with the producer is still
  byte-identical to it; the inventory and copy map are unchanged.
- **Not exported:** the Settings rows' titles "ChatGPT" and "Claude" (product names, hard-coded),
  the usage line's `·` composition and its date format (`workRelayUsageText` logic, not words),
  and the gate's T3-side prompt and thread titles ("Current owner request:", "Scheduled job …",
  "Scheduled: …", "Assistant conversation"), which only Work shows. No new partial-locale table.
- Checks: producer `export.mjs --check` clean, producer tests 45/45 (one earlier run had 2
  timing failures that did not recur in two full reruns); 44 manifest hashes match their files;
  desktop `tsc -p . --noEmit` and the copy vitest files pass; outbound guard passes (see the commit).

## Wave 4c: Work connections and relay for every plan (#106)

Desktop `f1d10cf0` (#106) moved the plan's connection and consent out of Work into
`app/connections/` (connecting a plan covers every assistant, scheduled turns included, and this
Mac's switch is the off switch). Same method as above; producer inputs on atum-app
`chore/mobile-export-wave4c-keys`.

- **Added: 1.** `shared.matrix-agent-desk-copy.matrixAgentDeskCopy.pauseHint` ("Still answers
  you. Starts nothing on its own."), which desktop has in all five locales. Wave 4 left it out
  because it is Pause's hover tooltip; the phone now has a test waiting for it.
- **Removed: 14.** `MS.work.planRow` and `MS.work.consent.{title,assistants,macs,otherMac
  (+ index=0, index=1),allow,save,cancel,granted,revoke,failed,none}`: #106 deleted their source
  (`work/copy.ts` `connect.*` and `consent.*`, and the consent sheet `plan-consent.tsx`). They are
  deleted from `mobileScreensCopy` and recorded as deprecated in the producer, with no replacement
  in the export.
- **Refreshed: none.** Every other shared entry still matches the producer byte for byte; the
  inventory and copy map are unchanged. Catalog: 4086 → 4110 entries (+38, −14).
- **Added: 37 Connections entries (25 keys), by coordinator decision.** The words of
  `app/connections/copy.ts`, which desktop has in English and Vietnamese only, follow the
  `relay.usageScheduled` precedent: en and vi from desktop, and ja, zh and zh-Hant a fallback
  that repeats the English, as desktop shows them (marked in `mobile-copy.ts`). Under
  `MS.connections`: `subscriptions`, `dataAndTools`, `onMacs(names)`, `lastSeen(names)`,
  `notConnected`, `inCloud`, `needsAttention`, `connect`, `manage`, `ownerChats.{title,line}`,
  `homeTools.line`, `sheet.{title,line,consent,continue,notNow,needsMac,close}`,
  `progress.{signingIn,done,failed,tryAgain}` and `picker.{use,inWork}`. `sheet.consent` is the
  consent sentence ("Your assistants can use this plan through this Mac."). The six formatters of
  the plan (`sheet.title`, `sheet.line`, `progress.signingIn`, `progress.done`, `progress.failed`,
  `picker.use`) keep desktop's argument: a choice of `codex`, `claude`, `antigravity`, exported as
  one entry per plan (`….plan=codex` and so on), since `sheet.line` names the plan's maker.
  `onMacs` and `lastSeen` take the Macs' names (`%1$@`). Left out as Mac-only: `thisMac`,
  `mac.{label,help,otherHelp}` (this Mac's switch) and `picker.openWork`. Not copy:
  `ACCOUNT_PLAN_NAMES` (product names).
- **#107 and #108** (merged into this branch): #107's only new words are Work's title band on
  the Mac (`work/copy.ts` `band.*`: the Work/Code mode switch, show/hide threads, New thread),
  which is Work session UI and stays out. #108 is the 0.20.52 release prep. Neither changes an
  exported entry. #107 adds one desktop glyph alias (`PenNib`) that the producer cannot map yet.
- **Still exported but no longer drawn by desktop:** relay `greyed.allow`, `chipGreyed.allow`,
  `fixAllow`, `consentChatsLine`, `consentScheduled`. relay-copy still defines them, so they stay
  until desktop removes them.
- Checks: producer `export.mjs --check` clean, tests 45/45 (same throwaway glyph-map entries as
  above, plus `PenNib`); the Connections copies match `connectionsCopy` in all five locales (215
  comparisons); 44 manifest hashes match; desktop `tsc -p . --noEmit` and the copy vitest files pass;
  outbound guard passes.

## Wave 4d: Team Space revamp pass 1 (#114)

Desktop `677b746d` (#114; #111 at `863079c8` changes no copy). Its new words are in
`src/matrix/team-space/revamp-copy.ts`, a five-locale table the producer reads directly, so they are
promoted under their desktop path and nothing goes into `mobileScreensCopy`. Producer inputs are on atum-app
`chore/mobile-export-wave4d-keys`.

- **Added: 23 entries (21 keys)**, `src.matrix.team-space.revamp-copy.copy.*`: `search`,
  `searchFor(query)`, `searchMessagesFor(query)`, `settingsSections`, `people`, `workspace`, `ai`,
  `billing`, `hiringPreparing`, `companyWallet`, `openWallet`, `preparingChannel`, `channelFailed`,
  `tryAgain`, `privateChiefOfStaff`, `noMatches`, `suggested`, `suggestedHint`,
  `showAllActivity(count)` (number, exact `count=1` / `count=0` branches), `showLessActivity`,
  `boardViews`. The file's header says "Desktop only"; the coordinator ruled that the phone's Team Space
  must match desktop as rendered.
- **Removed: 1.** `shared.matrix-company-copy.copy.channelOpenFailed`. #114 retired it from the channel
  pane; nothing draws it now, though the table still defines it. It is replaced by `channelFailed` and
  `tryAgain`, and recorded as deprecated with those replacements.
- **Narrowed, kept:** `matrix-company-board-copy.copy.chiefOfStaff` is still the shared Chief of Staff in
  channels; the private row, header and composer now use `privateChiefOfStaff`. `matrix-company-copy.copy.convergeFailed`
  is still the overview notice; the channel pane's preparing line is now `preparingChannel`. The board's
  `myTasks` and `emptyMyTasks` are no longer drawn, but they were never exported.
- **Refreshed: none.** Every other shared entry still matches the producer byte for byte, including after
  #111–#113. The inventory gains `revamp-copy.ts`. Catalog: 4110 → 4132 entries.

### Phone parity of #114's behaviours

| Behaviour | Phone | Why |
|---|---|---|
| One right pane (thread, pins, info, search results and task details share it; opening one closes the others) | No | It is a layout rule for a side pane. On the phone each of these is its own pushed screen or sheet already. |
| Header search (the box at the top filters the list; Enter or "Search “…”" runs company message search; search leaves settings) | Yes | Same entry point and words (`searchFor`, `searchMessagesFor`, `noMatches`). If the phone's settings still offer search, they should drop it. |
| Sectioned, role-aware settings (People, Workspace, AI, Billing, one at a time; Billing for owners and admins; falls back when a role changes; AI says "Company hiring is being prepared" while the Marketplace is hidden) | Yes | The phone can show the sections as a list. Role gating and the fallback are product rules, not layout. |
| Board/List and Mine (two views plus a Mine filter in both; a saved "My tasks" opens as List with Mine; compact cards; a see-through Suggested lane with its hint; task details with the latest change, Undo and "Show all activity (n)") | Yes | The Mine filter and List suit the phone first. The Board columns are optional on a narrow screen. The words and the migration of "My tasks" apply either way. |
| Channel opening / "Preparing your channel…" / "Couldn’t open this channel." with Try again (one line, one action; a failed open replaces the old transcript and is held per company and room) | Yes | These are state rules and words. They apply the same way on the phone. |
| Private Chief of Staff label ("Chief of Staff" in channels, "Private Chief of Staff" for the person's own row, header and composer) | Yes | Naming only. The phone shows both rows. |
| Narrow sidebar (names keep most of the row, the status shortens first) | No | It is the desktop sidebar's layout. |

- Checks: producer `export.mjs --check` clean and tests 45/45. As before, six desktop glyph aliases the
  producer cannot map yet got throwaway mappings (`Checks`, `Forward`, `LayoutGallery`, `LayoutGroups`,
  `PenNib`, and `Laptop` from #112–#113); `glyphs.json` is not spliced. All 44 manifest hashes match. Desktop
  `tsc -p . --noEmit` and the copy vitest files pass. The outbound guard passes.

## Wave 4e: Team Space Board/List and Mine (follow-up to #114)

The phone repin (W4-D4) found that the Board/List and Mine controls use two words the export
didn't have yet. Producer inputs are on atum-app `chore/mobile-export-wave4e-keys`.

- **Added: 2.** `shared.matrix-company-board-copy.copy.list` ("List") and `…copy.mine` ("Mine"). Desktop has
  both translated in all five locales, so no English fallback applies (vi "Danh sách" / "Của tôi",
  ja "リスト" / "自分", zh "列表" / "我的", zh-Hant "清單" / "我的"). `…copy.board` was already exported.
- **Refreshed / removed: none.** Catalog: 4132 → 4134 entries. Inventory and copy map unchanged.

### The six unmapped glyph aliases

Desktop knows these aliases only as Phosphor icons (`src/lib/icons.ts`). It has no SF Symbol names, and the
public export carries no alias-to-Phosphor file. The SF Symbol map is the producer's `glyph-map.json` in atum-app.
None of the six is mapped there yet, so each wave's run uses throwaway entries and does not ship `glyphs.json`.

| Alias | Phosphor | Desktop draws it | Candidate SF Symbol (for review) |
|---|---|---|---|
| `Checks` | `checks` | nowhere (defined only) | `checkmark` (as `Check`), or leave unmapped |
| `Forward` | `share-fat` | message menu Forward | `arrowshape.turn.up.right` |
| `LayoutGallery` | `slideshow` | Drive's Gallery view | `rectangle.split.3x1` or `photo.on.rectangle` |
| `LayoutGroups` | `rows` | Drive's Group By | `rectangle.grid.1x2` (`PanelBottom` shares Phosphor `rows` but maps to a panel glyph) |
| `PenNib` | `pen-nib` | nowhere since #107's switch to `Laptop` | `pencil.tip`, or leave unmapped |
| `Laptop` | `laptop` | the Work destination in the Mac shell | `laptopcomputer` |

Mapping them changes `glyphs.json`, a design-export decision. This wave doesn't change it.

## Wave 4f: the picker's thinking levels (#119)

Desktop #119 (`2365efe8`) moved the picker's thinking heading, levels and taglines into
`apps/desktop/src/matrix/model-picker-labels.json`, which `model-picker-copy.ts` imports and spreads
(`pickerLabels`). The producer could not load that import: its resolver appended `.ts` to every relative import
(atum-app `scripts/copy.mjs`, then line 168), so `export.mjs --check` stopped on
`model-picker-labels.json.ts`. Producer inputs are on atum-app `chore/mobile-export-wave4f-keys`.

- **Producer fix** (atum-app `packages/mobile-design-exports/scripts/copy.mjs`): a `.json` import in a copy
  module is now read with Node's own JSON loader (`createRequire`, lines 3 and 11; the branch at lines 172–177).
  It must sit inside the desktop app. TypeScript's `esModuleInterop` (line 157; line 113 for the type program,
  with `resolveJsonModule`) gives the default import, as `apps/desktop/tsconfig.json:9,15` does on desktop. The new
  test `test/json-copy-source.test.mjs` checks every `labels.json`-backed key in all five locales against the
  JSON. It fails on the old resolver with the same error, and passes now.
- **No phone-visible change** to the seven existing keys (`COPY.effort`, `efforts.{low,medium,high}`,
  `taglines.{everyday,hard,flagship}`): each is byte-identical in all five locales.
- **Added: 4.** `src.matrix.model-picker-copy.COPY.efforts.{none,minimal,xhigh,max}`, next to `efforts.*`.
  `pickerLabels` now fills every level the JSON has (`model-picker-copy.ts:136–142`; type at line 23). The agent
  picker still draws only `low`/`medium`/`high` (`MATRIX_EFFORTS`, `shared/matrix-models.ts:237`;
  `model-picker-effort-column.tsx:143`), so desktop behaviour is unchanged. The words are the JSON's exactly:
  - `none` (`model-picker-labels.json:13`): Off / Tắt / オフ / 关闭 / 關閉
  - `minimal` (`:14`): Instant / Tức thì / 即答 / 即时 / 即時
  - `xhigh` (`:30`): Extra thorough / Rất kỹ / さらにじっくり / 更深入 / 更深入
  - `max` (`:37`): Maximum / Tối đa / 最大 / 最大 / 最大
- **"Loading models…"** was already exported (`COPY.modelsLoading`, `model-picker-copy.ts:170` en), so nothing
  was added for it.
- **Refreshed / removed: none.** Catalog: 4134 → 4138 entries. Inventory and copy map unchanged.
- Checks: producer `export.mjs --check` 0 and tests 46/46. As before, six glyph aliases got throwaway mappings
  for the run; `glyphs.json` is not spliced. Desktop `tsc -p . --noEmit` 0. The model-picker and copy vitest
  files pass, 180 tests. All 44 manifest hashes match. The outbound guard passes.

## Wave 4g: the beta gate's "Coming soon" (#132)

W4-C7. Desktop #132 (`70464afa`, merged at `f60b25d6`) greys Team Space, hires and skills as "Coming soon"
for accounts without beta features. The phone has to show the same state with the same words. Desktop
added no strings for it (`apps/desktop/docs/beta-features-2026-11-25.md`). Every place reuses two i18n
keys in the `surfaces` scope:

| Key | Desktop draws it |
|---|---|
| `t.surfaces.comingSoon` | the rail's greyed Team space popover title (`app/atum/shell-surface.tsx:209`), the Team Space page title (`matrix/workspace.tsx:363`), the Store card's and sheet's disabled action (`store/discover-view.tsx:257,608`, `store-card.tsx`, `store-detail.tsx`), and the new-assistant sheet's listing button (`agent-roster.tsx:615`, `listing-hire.tsx`), which covers the Researcher hire |
| `t.surfaces.comingSoonHelp` | the rail popover's line (`shell-surface.tsx:272`) and the Team Space page's description (`workspace.tsx:363`) |

The export read only the `atum`, `common`, `timeline` and `dm` scopes, so neither key was in it. The
producer now reads `surfaces` too (atum-app `scripts/copy.mjs` `I18N_SCOPES`), and both keys are promoted
under their own desktop path. Nothing goes into `mobileScreensCopy`. Producer inputs are on atum-app
`chore/mobile-export-wave4g-keys` (`d266144b`).

- **Added: 2.** Both are plain words with no arguments. Desktop has all five locales:
  - `desktop.surfaces.comingSoon`: Coming soon / Sắp có / 近日公開 / 即将推出 / 即將推出
  - `desktop.surfaces.comingSoonHelp`: This place is not ready yet. / Chỗ này chưa sẵn sàng. /
    この場所はまだ利用できません。 / 此处尚未就绪。 / 此處尚未就緒。
- **Removed: 3.** Desktop `e8ce4357` (Kit on T3 step 3, "no Mac is full") removed the disk alerts, so the
  producer can no longer emit `src.matrix.attention-copy.copies.items.disk_critical` ("Mac is out of
  space"), `items.disk_low` ("Mac almost full") and `snooze` ("Remind me later"). They are recorded as
  deprecated with no replacement. None was a `phone-copy-map.json` target, and the phone's main branch
  does not read them.
- **Refreshed: none.** Every other entry the snapshot shares with the producer is still byte-identical.
  Catalog: 4138 → 4137 entries. `copy-contract.json` adds 2 entries and drops 3, with no exact selectors.
  `copy-inventory.json` lists `surfaces` in the five i18n rows and adds `src/matrix/rail-badge-copy.ts`
  (new in `e8ce4357`; listed, nothing from it exported). The copy map is unchanged.
- **Already exported, so not added:** the plain "Coming soon" in other tables
  (`desktop.atum.discover.comingSoon`, `desktop.atum.workspace.launcherComingSoon`, same words in all five
  locales), and the phone's combined rail label `src.matrix.mobile-device-copy.mobileDeviceCopy.teamSpaceSoon`
  ("Team space · Coming soon"). The phone should draw the gate with the `desktop.surfaces.*` keys, as desktop
  does. The listing button's spoken name (`${comingSoon} ${title}`) is a composition, not a new word.
- **Held back:** the rest of the scope, `surfaces.{needsSetup,needsUpdate,needsUpdateHelp}`. No phone flow
  needs them yet.

### For the phone repin

- Manifest SHA-256: `8a9f52066a4990850ca3c242e1915da29d166e2adfa2c22f3250b15598d8eacb` (was
  `2f1c4ea3c95f4b9612817198956306851e2951b123d3873cc851b8d59fa64dc1`).
- Changed file hashes: `Localizable.xcstrings` `7b1b70d0c20109b87a3b29147710dda72a13fe6c5eeef86045bb0430ce9ad52d`,
  `copy-contract.json` `9b20a768b5835643183b71eec26c8bc4d9f7066fd6e102b54d51612acbbdeecb`,
  `copy-inventory.json` `7efc62100014be889525c0c21022e4e05cacd8318547a652923ee657b7d51643`.
  `schemaVersion` stays 1, and the manifest keeps its 44 members.
- Rekeys: none. The phone only gains the two keys, and the three removed keys need nothing from it.
- Which items are greyed is the platform's `betaFeatures: true` on `/me`, the same reader desktop uses
  (`shared/beta-features.ts`). The Shell does not return it yet, so every account sees "Coming soon" until
  it does.

### Checks

- Producer: `export.mjs` and `export.mjs --check` exit 0 on this tree's `apps/desktop` and
  `packages/atum-kit`. Tests pass 47 of 47, including the new beta-gate test, which pins both keys in all
  five locales against the desktop source and fails if any other `desktop.surfaces.*` key is exported.
  Eight glyph aliases the producer cannot map yet got throwaway entries for the run only: the six above,
  plus `Paperclip` and `UserPlus` from `e8ce4357`. `glyphs.json` is not spliced.
- Splice: `wave4/splice4.mjs` with `wave4g/spec.json` added 2, refreshed 0 and removed 3. All 44 manifest
  hashes match their files.
- No desktop source changed, so desktop typecheck, lint and vitest have nothing new to cover. The outbound
  guard results are in the commit.

## Wave 4h: Google write cards for Work (#134)

Desktop #134 (merged at `6bd26341`) shows Work's Google writes on the owner's confirmation card, next to the
assistants' ones, and changed `apps/desktop/src/matrix/google-write-card-copy.ts`. The phone needs the same words
to show these cards and let the owner approve or decline. Producer inputs are on atum-app
`chore/mobile-export-wave4h-keys` (`42d51de7`), run on this tree (`3f56c918`).

The card's own words sit in its `copies` table (`google-write-card-copy.ts:54–155`), written in en and vi only.
Its reader returns `copies[locale] ?? copies.en` (`:157–159`), so desktop shows the English in ja, zh and zh-Hant.
Until now the producer recorded this table as partial and never exported it (see "Producer changes" above). It
now reads it the way desktop does, which is wave 4's rule for Work's en/vi copy ("Desktop wording to review
across locales"): ja, zh and zh-Hant repeat the English. In the producer, the table moves from
`PARTIAL_LOCALE_TABLES` to a new `ENGLISH_FALLBACK_TABLES` in `scripts/copy.mjs`. Any other partial table still
fails generation, and `MATRIX_VIDEO_CONSENT_SENTENCES` stays recorded and unexported.

- **Added: 50.** None takes arguments, and none has exact selectors.
  - 36 under `src.matrix.google-write-card-copy.copies.`: the 24 that #134 added, plus 12 the card already had
    that were never exported because the table was partial.
  - 14 under `shared.matrix-google-write-copy.MATRIX_GOOGLE_WRITE_COPY.`
    (`shared/matrix-google-write-copy.ts:40–115`). These are the question for an email or event and the 11
    field names the card draws (`google-write-card.tsx:183–219`). They are written in all five locales.
- **Held back:** the card's spread copies of the shared words (`copies.question.{send_email,create_event,
  update_event}`, `copies.labels.{from,to,…}`), so the phone reads each word from one place. Also held back are
  the shared table's fields the card does not draw (`labels.{from,calendar,notes,current,after,noInvitations}`),
  and the dialog's `confirm.*` and `cancel`.
- **Refreshed / removed: none.** Catalog: 4137 → 4187 entries. `copy-contract.json` adds 50 entries. The
  `copy-inventory.json` row for `google-write-card-copy.ts` now lists `copies` with the note "English fallback
  table (ja, zh, zh-Hant read en, as desktop does): copies". The copy map is unchanged. A semantic diff of the
  catalog and the contract shows exactly the 50 added keys and no other change.

| Key (`C` = `src.matrix.google-write-card-copy.copies`) | en | vi |
|---|---|---|
| `C.question.create_draft` | Save this draft in Gmail? | Lưu thư nháp này trong Gmail? |
| `C.question.update_draft` | Update this Gmail draft? | Cập nhật thư nháp Gmail này? |
| `C.question.create_label` | Create this Gmail label? | Tạo nhãn Gmail này? |
| `C.mailbox.archive` | Archive this in Gmail? | Lưu trữ mục này trong Gmail? |
| `C.mailbox.unarchive` | Move this back to your Gmail inbox? | Đưa mục này về hộp thư đến Gmail? |
| `C.mailbox.mark_read` | Mark this as read in Gmail? | Đánh dấu đã đọc trong Gmail? |
| `C.mailbox.mark_unread` | Mark this as unread in Gmail? | Đánh dấu chưa đọc trong Gmail? |
| `C.mailbox.star` | Star this in Gmail? | Gắn sao trong Gmail? |
| `C.mailbox.unstar` | Remove the star in Gmail? | Bỏ gắn sao trong Gmail? |
| `C.mailbox.trash` | Move this to the Gmail trash? | Chuyển mục này vào thùng rác Gmail? |
| `C.mailbox.untrash` | Take this out of the Gmail trash? | Lấy mục này ra khỏi thùng rác Gmail? |
| `C.mailbox.add_labels` | Add these Gmail labels? | Thêm các nhãn Gmail này? |
| `C.mailbox.remove_labels` | Remove these Gmail labels? | Gỡ các nhãn Gmail này? |
| `C.labels.name` | Name | Tên |
| `C.labels.labels` | Labels | Nhãn |
| `C.labels.appliesTo` | Applies to | Áp dụng cho |
| `C.labels.conversation` | The whole conversation | Cả cuộc trò chuyện |
| `C.labels.oneEmail` | One email | Một email |
| `C.work.source` | From Work on this Mac | Từ Work trên máy Mac này |
| `C.work.approved` | Approved. | Đã duyệt. |
| `C.work.declined` | Declined. Nothing was changed. | Đã từ chối. Không có gì thay đổi. |
| `C.work.superseded` | A newer request from Work replaced this one. | Một yêu cầu mới hơn từ Work đã thay thế yêu cầu này. |
| `C.work.expired` | This request expired. | Yêu cầu này đã hết hạn. |
| `C.work.changed` | This doesn’t match what Work asked for, so it can’t be approved here. | Nội dung này không khớp với yêu cầu của Work nên không thể duyệt ở đây. |
| `C.approve` · `C.decline` | Approve · Decline | Duyệt · Từ chối |
| `C.approving` · `C.declining` | Approving… · Declining… | Đang duyệt… · Đang từ chối… |
| `C.labels.quote` | Quoted message | Tin nhắn được trích dẫn |
| `C.labels.truncated` | The quoted message is shortened. | Tin nhắn trích dẫn đã được rút gọn. |
| `C.approved` | Approved. Your assistant will carry it out. | Đã duyệt. Trợ lý sẽ thực hiện việc này. |
| `C.declined` | Declined. Your assistant won’t do this. | Đã từ chối. Trợ lý sẽ không thực hiện việc này. |
| `C.superseded` | A newer request replaced this one. | Một yêu cầu mới hơn đã thay thế yêu cầu này. |
| `C.closed` | This request is no longer waiting for you. | Yêu cầu này không còn chờ bạn nữa. |
| `C.changed` | This draft doesn’t match what your assistant proposed, so it can’t be approved here. Ask for a fresh one. | Bản nháp này không khớp với đề xuất của trợ lý nên không thể duyệt ở đây. Hãy nhờ soạn lại. |
| `C.retry` | Couldn’t reach Atum. Try again. | Không kết nối được với Atum. Hãy thử lại. |

| Key (`W` = `shared.matrix-google-write-copy.MATRIX_GOOGLE_WRITE_COPY`) | en | vi |
|---|---|---|
| `W.message.send-email` | Send this email? | Gửi email này? |
| `W.message.create-event` | Add this event to your calendar? | Thêm sự kiện này vào lịch? |
| `W.message.update-event` | Save these changes to your calendar? | Lưu thay đổi này vào lịch? |
| `W.labels.to` · `cc` · `bcc` | To · Cc · Bcc | Đến · Cc · Bcc |
| `W.labels.subject` | Subject | Tiêu đề |
| `W.labels.forwarded` | Forwarded message | Thư được chuyển tiếp |
| `W.labels.attachments` | Attachments | Tệp đính kèm |
| `W.labels.inReplyTo` | Replies in the same conversation. | Trả lời trong cùng cuộc trò chuyện. |
| `W.labels.title` | Title | Tên |
| `W.labels.start` · `end` | Start · End | Bắt đầu · Kết thúc |
| `W.labels.location` | Location | Địa điểm |

### Desktop wording to review across locales

- **English fallback.** All 36 `C.*` keys read English in ja, zh and zh-Hant, as desktop shows them. Translating
  them belongs in desktop first.
- **A mixed-language card.** On desktop the whole card is English in ja, zh and zh-Hant: `copies.en` spreads
  the shared table's English question and labels. The 14 `W.*` keys carry the shared table's own ja, zh and
  zh-Hant words, which desktop's main-process write dialog shows. A phone card built from these keys therefore
  shows translated questions and field names next to English actions and states in those three locales. For
  exact desktop parity in those locales, the phone can read the `en` localization of the `W.*` keys. The real
  fix is the desktop translation of `copies`.

### Phone wording the export does not have yet

Desktop's provenance line is `C.work.source`, "From Work on this Mac" / "Từ Work trên máy Mac này". On the
phone, "this Mac" would point at the phone, so the phone needs "From Work on your Mac". Desktop source was not
changed in this wave, and phone copy comes only from this export (owner ruling, top of this doc). So the phone
lane should not type the words itself. The pattern for words only the phone shows is the desktop phone table,
`apps/desktop/src/matrix/mobile-device-copy.ts` and its `.trace.json` (`teamSpaceSoon` is one such key).
Follow-up for desktop:

- Add a phone key there (suggested name `workGoogleWriteSource`), in all five locales. en "From Work on your
  Mac". vi "Từ Work trên máy Mac của bạn" (suggested, to be reviewed). ja, zh and zh-Hant fall back to English,
  as `C.*` does, unless desktop translates them.
- Then export it in a following wave.

Until that lands, the phone's Work card has no correct provenance words in the export.

Phone mapping notes, from `google-write-card.tsx:393`: a Work card that settles as `closed` shows `C.work.expired`.
An assistant's card that settles as `expired` shows `C.closed`. The other states map to the same name
(`C.work.<state>` for Work, `C.<state>` for an assistant). `C.work.source` is drawn only on Work's card (`:427`).

### For the phone repin

- Manifest SHA-256: `e9136dc388da23f8c88fddfff22d9b63db60abd53023182d8ee6e450bc874c39` (was
  `8a9f52066a4990850ca3c242e1915da29d166e2adfa2c22f3250b15598d8eacb`).
- Changed file hashes: `Localizable.xcstrings` `eca4f73011571be5e78d3eda11a15dd9acc94c4eef1a7b4fc2cf93096d75bee6`,
  `copy-contract.json` `198fcf28decca8f94f97487fbd32b8ed2ccb006912614d7f20536afd7b9ad79d`,
  `copy-inventory.json` `ed5b5624767ee88e0c3f7ff7144f67cbec6339f1c0cda16eee809976a5f35001`.
  `schemaVersion` stays 1, and the manifest keeps its 44 members.
- Rekeys: none. The phone only gains keys.

### Checks

- Producer: `export.mjs` and `export.mjs --check` exit 0 in a scratch root holding this tree's `apps/desktop`
  and `packages/atum-kit` (`git archive 3f56c918`). Tests pass 48 of 48. That includes the new Google write
  card test, which:
  - pins all 50 keys in en and vi against the desktop source;
  - checks that ja, zh and zh-Hant of the 36 card words are the English, and that the shared words are
    desktop's own in every locale;
  - fails if any other key of either table is exported;
  - checks the inventory row.

  The partial-table test now covers only the video consent table. The same eight glyph aliases as wave 4g got
  throwaway entries for the run only. `glyphs.json` is not spliced.
- Splice: `wave4/splice4.mjs` with `wave4h/spec.json` added 50, refreshed 0 and removed 0. All 44 manifest
  hashes match their files.
- No desktop source changed, so desktop typecheck, lint and vitest have nothing new to cover. The outbound
  guard results are in the commit.

## Merge of desktop main `3424194e` into waves 4g + 4h (28 Nov)

PR #135 had fallen 20 commits behind main. `origin/main` (`3424194e`) is merged in with a merge commit. No
`dist/` file conflicted, because main has not touched `packages/mobile-design-exports` or this doc since the
merge base `52b0d1aa`. The only conflict was `apps/desktop/docs/beta-features-2026-11-25.md`. That file keeps
main's two new rows (composer paperclip, assistant card Skills, #145) and main's "Checked and left alone"
note, and adds this branch's sentence on `desktop.surfaces.{comingSoon,comingSoonHelp}` reaching the phone.

The export was then regenerated, not hand-merged. The producer is wave 4h's (atum-app
`chore/mobile-export-wave4h-keys` `42d51de7`, unchanged). It ran in a scratch root holding the merged tree's
`apps/desktop` and `packages/atum-kit` (`git write-tree` of the staged merge). After that,
`wave4/splice4.mjs` ran with an empty spec (`{"families":{},"refresh":{},"remove":{}}`).

### What the regenerated export carries, against the previous head `c0245fd`

- **Catalog, contract and copy map: unchanged.** The splice reports 0 added, 0 refreshed and 0 removed, so
  the catalog keeps 4187 entries. Every entry the snapshot shares with the producer is byte-identical.
  `Localizable.xcstrings` keeps `eca4f730…`, so no new identifier is involved and the `reviewed_blobs`
  question doesn't arise.
- **Inventory: +1 source.** `apps/desktop/src/matrix/room-upgrade-copy.ts` (`copies`, #160) is new on main.
- The producer was also run on `c0245fd`'s own tree as a baseline. Its catalog, contract and copy map equal
  the merged tree's, and only the inventory row above differs.

### Phone-relevant words main added that the export does not carry yet

The phone key list (`phone-export-keys.json`) picks keys one by one. Main's new words are not on it, so this
merge exports none of them. Adding any of them is a new wave (4i) in the producer, which needs a key list
change and a test. On main's sources, compared with `c0245fd`, the producer reads 26 new catalog leaves, sees 2
changed and finds none removed:

| Desktop change | Readable by the producer now | Keys |
|---|---|---|
| #160 room upgrade | yes, 7 | `src.matrix.room-upgrade-copy.copies.{continues,earlier,join,moved,open,unavailable,unconfirmed}` |
| #155 notification modes | yes, 8 new + 2 changed | `shared.matrix-notification-copy.copy.{roomModes.{all,inherit,mentions,nothing},roomModeHelp.{all,mentions,nothing},encryptedMentionsHelp}`; changed: `copy.accountLevel` ("Team space thread messages"), `copy.accountLevelHelp` |
| #156 threads and pins | yes, 1 | `src.matrix.thread-copy.copy.allThreads` |
| #154 roster filter | yes, 5 | `src.matrix.roster-create-copy.copies.{filterMenu,filterAll,filterUnread,filterFavourites,filterLowPriority}` |
| Agent panel, consistency audit (#147) | yes, 5 | `shared.matrix-agent-desk-copy.matrixAgentDeskCopy.{filesUnavailable,noFiles,nothingScheduled,scheduleUnavailable,tryAgain}` |
| #145 Coming soon entry points | already exported | reuses `desktop.surfaces.{comingSoon,comingSoonHelp}` (wave 4g) |
| #157 voice, polls, location, stickers | no | the words sit inline in `poll/row.tsx`, `rich-content-dialog.tsx`, `rich-row.tsx` and `voice-note/*.tsx`, not in a copy table. They need lifting into a `-copy.ts` table, or copying into `mobileScreensCopy` |
| #148 plan pick, #150 New assistant | no | `src/app/connections/first-run-copy.ts` is outside the producer's `src/matrix` scan. Wave 4c's rule applies: copy into `mobileScreensCopy`. #150 adds no copy table keys |

None of the export's existing keys changed wording on main, so the phone needs no rekey for this merge.

### For the phone repin

- Manifest SHA-256: `726ec4a924e886e4e18a616608492d61097e54637c33b62856bd531d57a5fb75` (was
  `e9136dc388da23f8c88fddfff22d9b63db60abd53023182d8ee6e450bc874c39`).
- Changed file hash: `copy-inventory.json` `3abfab0efeed360435570dcd1a9adec03d123be9211a250daa33475b0c2110e1`.
  `Localizable.xcstrings` and `copy-contract.json` are unchanged.

### Checks

- Producer on the merged tree: `export.mjs` and `export.mjs --check` exit 0, and tests pass 48 of 48. The run
  needed desktop's own dependency versions in the scratch root (`zod` 4.6.6, `nanostores` 1.3.0,
  `@nanostores/react` 1.1.0, `react` 19.2.7, `@phosphor-icons/core` 2.1.1, `typescript` 6.0.3, `esbuild` 0.28.1).
  Wave 4g's eight glyph aliases got throwaway entries for the run only, plus `Funnel`, which is new from #154.
  `glyphs.json` is not spliced, and mapping `Funnel` properly is a separate design-export step.
- Producer on `c0245fd`: `export.mjs` and `--check` exit 0, without `Funnel`.
- Splice: 0 added, 0 refreshed, 0 removed. All 44 manifest hashes match their files.

## Wave 4i: desktop main's words after wave 4h (#145, #147, #148, #150, #154, #155, #156, #160)

This wave exports the words listed under "Phone-relevant words main added that the export does not carry
yet" above, plus four the W4-AC parity check asked for. It also adds the roster filter's glyph. The desktop
tree is this branch's (`feat/mobile-export-wave4i`), which branches from `feat/mobile-export-beta-gate`
`f218b9eb`. That commit already contains desktop main `1ceed177`, so no merge was needed. Producer inputs are
on atum-app `chore/mobile-export-wave4i-keys`, which branches from wave 4h's `42d51de7`. The record is in
`wave4i/README.md` there. The producer ran in a scratch root holding this tree's `apps/desktop` and
`packages/atum-kit` (`git archive f218b9eb`). After that, `wave4/splice4.mjs` ran with `wave4i/spec.json`, and
`wave4i/splice-glyphs.mjs` ran with `Funnel`.

### Producer changes

- **Scan.** `scripts/copy.mjs` gains `EXTRA_COPY_SOURCES`. It names copy tables outside the two scanned folders
  (`src/matrix` and `shared`) one file at a time. Its only entry is `src/app/connections/first-run-copy.ts`
  (#148). That file's only import is a type import, so it evaluates under the existing pure-inventory rules.
- **i18n scope.** `I18N_SCOPES` gains `matrixShell`. The paid hire's title, `t.matrixShell.agentHireTitle`
  (`agent-roster.tsx:855` and `:871`, #150), sits there and not in a copy table. The rest of the scope is read
  but held back by the key list.
- **Glyph.** `glyph-map.json` maps `Funnel` (#154's roster filter) to `line.3.horizontal.decrease`, which is
  iOS's standard filter glyph. The eight older unmapped aliases (see wave 4e and wave 4g) still got throwaway
  entries for the run only. `wave4i/splice-glyphs.mjs` copies only the named aliases into the public
  `glyphs.json`. Before it does, it checks that every alias already public maps exactly as the producer maps
  it. So no throwaway entry ships.
- **Test.** A new test pins all 37 keys in all five locales against desktop's source. It also checks each
  key's argument kind, the inventory row and the `matrixShell` scope rows. It fails if any other first-run or
  `matrixShell` key is exported, and it checks the `Funnel` mapping.

### Counts

- **Added: 37 keys.** Refreshed 0, removed 0. Catalog 4187 → 4224. `copy-contract.json` gains 37 parameter
  entries. Three of them take one string (`%1$@`), and none has exact selectors.
- **Inventory: 102 → 103 sources.** The new row is `apps/desktop/src/app/connections/first-run-copy.ts`
  (`FIRST_RUN_CONNECTIONS_COPY`). The five i18n rows also list `matrixShell`.
- **Glyphs: 245 → 246 aliases** (`Funnel`).
- **Copy map: unchanged.**
- **Locales.** Every key is written in all five locales on desktop, and none falls back to English. An
  independent check compared all 185 values with the public catalog. It bundled each source with esbuild,
  outside the producer's evaluator, and found 185 of 185 byte-identical.

| Desktop change | Keys |
|---|---|
| #160 room upgrade (7) | `src.matrix.room-upgrade-copy.copies.{continues,earlier,join,moved,open,unavailable,unconfirmed}` |
| #155 notification modes (10) | `shared.matrix-notification-copy.copy.{roomModes.{all,inherit,mentions,nothing},roomModeHelp.{all,mentions,nothing},encryptedMentionsHelp,accountLevel,accountLevelHelp}` |
| #156 threads (1) | `src.matrix.thread-copy.copy.allThreads` |
| #154 roster filter (5) | `src.matrix.roster-create-copy.copies.{filterMenu,filterAll,filterUnread,filterFavourites,filterLowPriority}` |
| #147 agent panel (5) | `shared.matrix-agent-desk-copy.matrixAgentDeskCopy.{filesUnavailable,noFiles,nothingScheduled,scheduleUnavailable,tryAgain}` |
| #145 composer plus menu (1) | `src.matrix.copy.copies.addSkills` ("Add a skill") |
| #150 paid hire title (1) | `desktop.matrixShell.agentHireTitle` ("Hire a new assistant") |
| #148 first-run Connections (7) | `src.app.connections.first-run-copy.FIRST_RUN_CONNECTIONS_COPY.{freeLine,finishInBrowser,autoTitle,autoLine,stopUsing,inUse,greetingWriting}`; `freeLine`, `inUse` and `greetingWriting` take one string |

`accountLevel` and `accountLevelHelp` count as added, not refreshed. The export never carried them before,
so they arrive in #155's wording: "Team space thread messages" and "Choose which replies can interrupt you in
threads." The rest of `FIRST_RUN_CONNECTIONS_COPY` (`header`, `ready`, `connect`, `connected`) is held back,
because the parity check didn't ask for it. Promoting it later is a key-list change only.

### Not exported, and why

- **#157 voice notes, polls, location and stickers.** These words are English JSX text and string literals
  inline in `.tsx`, not entries in a locale table. The producer reads only locale tables, so it cannot read
  them as desktop shows them. Desktop shows them in English in every locale. The exact strings:
  - `composer-plus.tsx:74–75`: "Create poll", "Share a place".
  - `poll/row.tsx`: "Could not load poll." (:27), "Could not update poll. Try again." (:43), "Poll closed" and
    "Results appear when closed" (:85), "End poll" (:88), "Try again" (:94).
  - `rich-content-dialog.tsx`:
    - titles: "Create poll" and "Share a place" (:55)
    - descriptions: "Add a question and at least two options." and "Enter the latitude and longitude of the
      place you want to share." (:57)
    - labels and placeholders: "Question" and "Latitude, longitude" (:61 and :65)
    - other words: "Add option" (:92), "Hide results until the poll closes" (:96), "Could not send. Try
      again." (:100), "Send" (:101)
  - `rich-row.tsx`: "Open location" (:91), "Could not open the map." (:94).
  - `voice-note/composer.tsx`:
    - errors: "Allow microphone access in System Settings, then try again." (:48 and :91), "Record for at
      least half a second." (:83), "Could not record. Try again." (:92), "Voice transcription is
      unavailable." (:135), "Could not send. Try again." (:150)
    - consent line: "Transcribe with {provider}?" (:198), "OK" (:201), "Not now" (:203)
    - controls: "Record voice note" (:168), "Discard voice note" (:208), "Stop recording" (:234), "Send voice
      note" (:240)
    - states: "Starting microphone…" and "Preparing voice note…" (:229)
    - the draft's file name: "Voice note.ogg" (:116)
  - `voice-note/player.tsx`: "Pause voice note" and "Play voice note" (:100), "Voice note playback position"
    (:111), "Could not play. Try again." (:130).
  - Not UI: `poll/model.ts:218` "Poll closed" is the `m.poll.end` fallback body sent over Matrix. Stickers draw
    no fixed words.

  **The smallest desktop-side move** is a new `apps/desktop/src/matrix/rich-content-copy.ts`. It would hold a
  `copies` table with the strings above under `en`, read as `copies[locale] ?? copies.en`, with `{provider}` as
  a formatter argument. The components would read it in place of the literals. Desktop would show exactly what
  it shows now, so nothing changes on screen. The producer would then list the file in
  `ENGLISH_FALLBACK_TABLES`, as it does for the Google write card, and promote the keys in a following wave.
  Translations belong in desktop after that. This lane did not edit desktop source.
- **#159 Cowork starters and status words** (Write, Analyze numbers, the blank-format preview and its
  settlement status). #159 only pins the Work runtime (`runtime-tools.json`, 0.1.21). These words ship inside
  that runtime, and no desktop copy table holds them (`git grep "Analyze numbers"` over `apps/desktop/src` and
  `apps/desktop/shared` finds nothing). The producer has no source to read. To export them, the Work runtime's
  own copy would need an export path first.
- **Still open from wave 4h:** the phone provenance key `workGoogleWriteSource` ("From Work on your Mac") does
  not exist on desktop yet.

### For the phone repin

- Manifest SHA-256: `814833c4d735de24bb856286bd3bc8b9af9d0a55e3f3b853f654fb6898c2e54c` (was
  `726ec4a924e886e4e18a616608492d61097e54637c33b62856bd531d57a5fb75`).
- Changed file hashes:
  - `Localizable.xcstrings`: `b3ec64475f173b1c636975b2d99603f2cd8d4e10d966ec057356d470a00af58f`
  - `copy-contract.json`: `5d849da78bcc8a6a71abb3ebc0b5978fc540d4bcbb120150b28626a0443fe2c8`
  - `copy-inventory.json`: `71e8e5dff0d0e01b4d2928fa9d3dde53500d392b68307ab6b6d363ef45e1d8bc`
  - `glyphs.json`: `ac5709f14a28384e33fb47889090f90389b35609657b95764449793cd1d5574f`
- `schemaVersion` stays 1, and the manifest keeps its 44 members.
- Rekeys: none. The phone only gains keys and one glyph alias.

### Checks

- Producer, in the scratch root: `export.mjs` and `export.mjs --check` exit 0, and tests pass 49 of 49
  (48 plus the new wave 4i test). The run used desktop's own dependency versions, as in the merge above, plus
  `clsx` 2.1.1 and `tailwind-merge` 3.5.0, which only the independent check's bundle needed.
- Splice: 37 added, 0 refreshed, 0 removed (4224 entries). The glyph splice added `Funnel`
  (`line.3.horizontal.decrease`), which makes 246 aliases. All 44 manifest hashes match their files.
- Against the producer, the public snapshot differs only in the known held-back keys of earlier waves. No
  entry the two share changed.
- No desktop source changed. The outbound guard results are in the commit.

## Waves 4i + 4j + dark own bubble, assembled (29 Nov)

Branch `feat/mobile-export-wave4ij-bubble`, from desktop main `da76ac34` (waves 4g + 4h merged as #135). It
carries three reviewed branches so the phone can repin once:

- `feat/dark-own-bubble` (`3676012e`): owner Decision 2. In dark, the own bubble is near-white with ink text,
  and the in-bubble ink roles apply in light too. Record: `docs/dark-own-bubble-1128.md`.
- `feat/mobile-export-wave4i` (`491ea8e8`): the 37 keys and the `Funnel` glyph above.
- `feat/mobile-export-w4w-readiness` (`adcf8ab3`): wave 4j, `mobileScreensCopy.connections.needsRenew`
  ("Connect again" / "Cần kết nối lại"). Record: `docs/mobile-export-w4w-readiness.md`.

The bubble and 4i merged without conflicts, and all 44 hashes still matched. Wave 4j conflicted on
`manifest.json`, and git also text-merged the catalog and contract. None of that was resolved by hand. Every
dist file kept the 4i + bubble version, and the 4j key was spliced in with the producer. The producer inputs
are on atum-app `chore/mobile-export-wave4ij-keys` (`b7802ebc`, local), which starts from wave 4i's
`0e98878e`. The record is in `wave4ij/README.md` there.

### What desktop main changed under the export

Main's agent card revamp (`59ab1bba`, #168/#169) landed after wave 4i's producer run. Wave 4i's producer
stopped on it, so the assembly needed two more input changes:

- **Retired keys, kept public.** Desktop dropped `assistantCardCopies.petChoose` ("Choose"), `purposeLabel`
  ("What does %1$@ help you with?") and `setupRow` ("Status"), so the producer can't emit them anymore. The
  phone still reads all three (`AssistantCard.swift`, `ConversationCopy.swift`). The producer records them as
  deprecated, with no replacement, and drops `purposeLabel` from its chat-key list. The splice removes
  nothing, so the public catalog keeps their last exported values, byte for byte as on main. Follow-up: the
  phone drops them, then a later wave removes them from the catalog.
- **One refresh.** `assistantCardCopies.routineCount.count=0` reads "None yet" in place of "No routines"
  (en only). This is desktop's own wording, and the contract is unchanged. The splice's staleness guard
  requires the refresh, because every entry the snapshot shares with the producer must match it.
- **Glyphs.** Main added four aliases the producer can't map yet: `CalendarCheck`, `Camera`,
  `CircleArrowDown` and `PuzzlePiece`. With the eight older ones, that makes twelve throwaway `circle`
  entries, for this run only. `glyphs.json` is not spliced, and every public alias (`Funnel` included) maps
  exactly as the producer maps it.

### Counts

- Catalog 4187 (main) → 4225: +37 (wave 4i) +1 (wave 4j), 1 refreshed, 0 removed. `copy-contract.json`
  gains the same 38 entries.
- Inventory: the producer's (`71e8e5df…`), unchanged from wave 4i. Glyphs 245 → 246 (`Funnel`). Copy map
  unchanged.
- The splice (`wave4/splice4.mjs` with `wave4ij/spec.json`) printed
  `{"added":1,"refreshed":1,"removed":0,"strings":4225}`. A trial run into a copy came out byte-identical.

### Own bubble tokens

`dist/atum-kit-tokens.json` equals `packages/atum-kit/dist/atum-kit-tokens.json`, and also the producer's
own output from this tree's `packages/atum-kit/tokens.json`. Its bubble values equal the source:

| Theme | `bubble-own` | `bubble-own-hover` | `on-bubble-own` |
|---|---|---|---|
| light | `#1b1d22` | `#2c2f36` | `#ffffff` |
| dark | `#ecedf0` | `#d6d8dd` | `#17181c` |

Measured WCAG contrast from the token values:

| Theme | Bubble vs ground / surface / chrome / raised / sunk | Text on bubble / on hover |
|---|---|---|
| light | 15.46 / 16.86 / 14.51 / 16.86 / 14.38 | 16.86 / 13.40 |
| dark | 15.15 / 13.89 / 16.00 / 12.73 / 12.05 | 15.15 / 12.44 |

Every value clears both floors: 3:1 for the bubble against its background and 4.5:1 for text on the bubble.

### For the phone repin

- **Manifest SHA-256: `9cad63984f16550400f3477ec99399f4f581b2b695f4d46f53d0216ffc275c3e`** (main is
  `726ec4a924e886e4e18a616608492d61097e54637c33b62856bd531d57a5fb75`). It supersedes both `814833c4…`
  (4i alone) and `84ef91aa…` (4j alone).
- `Localizable.xcstrings`: `fee24175f475f40912a0505181461a306c4c0c1d6f2b236ad21339147c89ed6e`
- `copy-contract.json`: `62775118483847c06bad871ed3303ec2a41a7f9276f2b83c461cd21be93af8a9`
- `copy-inventory.json`: `71e8e5dff0d0e01b4d2928fa9d3dde53500d392b68307ab6b6d363ef45e1d8bc`
- `glyphs.json`: `ac5709f14a28384e33fb47889090f90389b35609657b95764449793cd1d5574f`
- `atum-kit-tokens.json`: `71aaba3863620a2e758cad6e6981fd5fa164691679e25c768f0b983f9f6edc50`
- `schemaVersion` 1, 44 members, all hashes match. No rekeys or removals. The phone gains 38 keys, one
  glyph alias and the new bubble tokens, and one value is reworded ("None yet").

### Checks

- Producer, in a scratch root (this tree's `apps/desktop` and `packages/atum-kit` with 4j's `mobile-copy.ts`,
  and desktop's lockfile versions of the run dependencies): `export.mjs` 0, `--check` 0, tests 49/49.
- Desktop: `npm ci --ignore-scripts` with npm 11.17.0 on Node 24 (the engine pin excludes the local npm
  11.16, and npm 10 reports the lock out of sync). `tsc -p . --noEmit` in `apps/desktop` exits 0. It needs
  `NODE_OPTIONS=--max-old-space-size=8192`, because the default heap runs out. Vitest: the copy, notification,
  readiness, Vietnamese-guard and DM-bubble files, 10 files and 148 tests, all pass.
  `packages/atum-kit`: `build.mjs --check` 0, vitest 3 files and 19 tests pass.
- Outbound guard: `python3 scripts/public_guard.py --base origin/main --head HEAD` exits 0 (9 new commits:
  raw paths/modes, ancestry, identifiers, secrets, metadata). That needs `4ae03dc3`, a policy-only commit. It
  approves the exact own-bubble manifest blob from `d99a067e`, which gitleaks flags as `generic-api-key`; the
  flagged value is the SHA-256 of `atum-kit-tokens.json` (see `docs/ci-parity.md`). `feat/dark-own-bubble` alone
  fails the guard the same way, so this policy change lands first, as its own PR.

## Wave 4k: where the agent works (#182)

Branch `feat/mobile-export-agent-place`, from desktop main `c013e691`. That commit already holds #184
(waves 4i + 4j and the dark own bubble) and #182, the "where the agent works" icon beside an assistant's
name in the roster, the chat title bar and the card. Producer inputs are on atum-app
`chore/mobile-export-wave4k-keys`, which starts from wave 4ij's `b7802ebc`. The record is in
`wave4k/README.md` there. The UI port record covers the states, accessibility, glyphs, tokens and
placement. It is in `docs/mobile-export-wave4k-agent-place.md`.

### Counts

- **Added: 4 keys.** Refreshed 0, removed 0. Catalog 4225 → 4229. The keys are
  `src.matrix.agent-place-copy.COPY.{cloud,mac,macOff,aMac}`. `mac` and `macOff` take one string (the
  Mac's name, `%1$@`). Desktop writes all four in all five locales.
- **Inventory:** +1 source row, `apps/desktop/src/matrix/agent-place-copy.ts` (`COPY`).
- **Glyphs: 246 → 247.** `Laptop` → `laptopcomputer`, the MacBook place icon. This alias had been
  unmapped since wave 4e. Copy map unchanged.
- The staleness guard passed. No entry the public catalog shares with the producer changed under #182.
  #182's model-picker focus refresh adds no words. It is behaviour only: on the phone, re-read on
  `scenePhase == .active`.

### For the phone repin

- **Manifest SHA-256: `ce15ade70cddafe5fea8f98d75088802d5f8940393022602f88cb7c3e0698a37`** (was
  `9cad63984f16550400f3477ec99399f4f581b2b695f4d46f53d0216ffc275c3e`).
- `Localizable.xcstrings`: `3c42523aa6310063522a515438969179454be0e639c177e2854007b32bd3e4ef`
- `copy-contract.json`: `dd03dab5c410a8415c263f094e1ee47ab6405c0a94ffd0aefcee2ec9c64ef4ec`
- `copy-inventory.json`: `1ac981d471093a72f53f0a8726ce20226cf62019dbcce71e2154bc4920cf83d1`
- `glyphs.json`: `3f97e2f47462e215ffc6573ece5df0ff51c765142c36e7add999e9a6177b0702`
- `atum-kit-tokens.json` is unchanged. `schemaVersion` 1, 44 members, and all hashes match. No rekeys
  or removals.

### Checks

- Producer, in a scratch root (this tree's `apps/desktop` and `packages/atum-kit`, and desktop's lockfile
  versions of the run dependencies, on Node 22.23.1): `export.mjs` 0, `--check` 0, tests 50/50 (49 plus
  the new wave 4k test). Splice 4/0/0 (4229 strings) and the glyph splice (`Laptop`, 247 aliases). A trial
  run into a copy came out byte-identical, and all 44 manifest hashes match.
- The phone's own importer (`atum-mobile-client` `scripts/import-design-exports` `validate`) accepts this
  dist: manifest, hashes, membership and catalog.
- Desktop: `npm ci --ignore-scripts` with npm 11.17.0 on Node 24.18.0.
  - `npm run typecheck` in `apps/desktop` exits 0 (with `NODE_OPTIONS=--max-old-space-size=8192`).
  - `npm run lint` exits 0, with 0 errors and the existing warnings.
  - Vitest: `agent-place`, `agent-place-icon`, `agent-title-place`, `mobile-copy`,
    `vietnamese-copy-guard`, `brand-copy` and `no-meta-notice-copy`. That is 7 files and 71 tests, and
    all pass.
  - `packages/atum-kit` `build.mjs --check` exits 0.
- Outbound guard: `python3 scripts/public_guard.py --base origin/main --head HEAD` exits 0. It passes raw
  paths and modes, ancestry, identifiers, secrets (gitleaks, no leaks) and metadata. No policy change is
  needed. The manifest's `atum-kit-tokens.json` line is unchanged (the #183 approval named that value),
  and no export file gains a new identifier.

## Wave 4l: chat parity words (phone #119)

Branch `feat/mobile-export-wave4l-chat-parity`, from desktop main `a2f13858` (#185). Producer inputs are on
atum-app `chore/mobile-export-wave4l-keys`, which starts from wave 4k's `8bc04fd3`. Both are local only. The
UI port record, with each phone key's source and the phone renames, is in
`docs/mobile-export-wave4l-chat-parity.md`.

### Counts

- **Added: 43 keys.** Refreshed 0, removed 0. Catalog 4229 → 4272.
  - `shared.matrix-notification-copy.copy.{notifications,failed}` (#155's menu title and save failure).
  - 19 `src.matrix.roster-message-results-copy.copy.*` keys. Message search's table moved out of
    `roster-message-results.tsx` into a copy module, so its keys gain `-copy`. They include the phone's
    device-index coverage words under `phone.*`. Desktop's `loaded` and `privatePlaceholder` stay home.
  - 22 `shared.matrix-phone-trust-copy.copy.*` keys, from the new iPhone-only
    `shared/matrix-phone-trust-copy.ts`.
- 13 of the phone's 65 missing keys were already on main (waves 4g–4k). Another 13 phone trust keys now
  read existing `security-copy` and `approval-copy` keys.
- **Inventory:** +2 rows (`roster-message-results-copy.ts`, `matrix-phone-trust-copy.ts`). Glyphs, copy map
  and `atum-kit-tokens.json` are unchanged.

### For the phone repin

- **Manifest SHA-256: `e15408b4941d434509994db6205f7e2247c98673dfa62d5ac314001a2e353984`** after the merge with
  main #190 (first 4l export `e6fa4a19c16224cb3477715670dbbf07761ad89063e1ec23501251c61a41528d`; main before 4l was
  `ce15ade70cddafe5fea8f98d75088802d5f8940393022602f88cb7c3e0698a37`).
- `Localizable.xcstrings`: `ca4edb8a37d876bf9d72683c30512f94f55d7a29c8514386e9131dd3d0010729`
- `copy-contract.json`: `4f569a9ab53742ac41b30a820f7bc963d2001008cb042ec27411a574ffff2789`
- `copy-inventory.json`: `66d44bbfc941c13328273de40240bd18891e8d13558bb6092a1e13f25dd72f03` (+2 rows from main's
  `settings-index-copy.ts` and `matrix-agent-screen-copy.ts`; was `89bb490a…`)

### Checks

- Producer, in a scratch root (this tree's `apps/desktop` and `packages/atum-kit`, and desktop's lockfile
  versions of the run dependencies, on Node 22.23.1): `export.mjs` 0, `--check` 0, tests 51/51 (50 plus the
  new wave 4l test). Splice 43/0/0 (4272 strings). A trial run into a copy came out byte-identical, and all
  44 manifest hashes match.
- The phone's importer accepts this dist. `scripts/import-design-exports <8cf5a7d1> --source <this
  checkout>` exits 0, run in a throwaway detached copy of `feat/chat-parity-phone` (`ba875638`). There,
  `tests.test_copy_keys_in_pin` first reports 43 of the 111 literals still missing. Those are exactly the
  renames and route (a) keys. After the renames in the port record are applied, the copy-key test passes.
  The one remaining failure is `test_catalog_matches_the_copy_pin`, the revision and digest pin, which
  the separate phone repin lane updates.
- Desktop, scoped. A full `npm ci` (npm 11.17.0, Node 24.18.0) could not finish on this machine: the
  external build volume stalled at 885 packages and hit the 2-hour cap, and the internal disk ran under
  1.5 GB free. So these ran instead:
  - Vitest 4.1.12, with a minimal config (`@` alias, node environment):
    `matrix-phone-trust-copy`, `roster-message-results-copy` and `matrix-notification-copy`. That is 3 files
    and 4 tests, and all pass.
  - TypeScript 6.0.3, `strict` and `noUnused*`, on the touched copy modules and their tests: 0 errors in
    those files.
  - **Not run:** the whole-project `npm run typecheck`, `npm run lint`, and the `brand-copy`,
    `no-meta-notice-copy`, `vietnamese-copy-guard` and `mobile-copy` suites (they need the full
    dependency tree). Run them before the PR.
- Outbound guard: `python3 scripts/public_guard.py --base origin/main --head HEAD` exits 0.

### Merge with main (#190)

Merged `222288e6` (merge commit `bf40b40f`). Main's `searchIn` label moved into
`roster-message-results-copy.ts` with its five desktop translations. It isn't exported. Key count is
unchanged (4272). Only `copy-inventory.json` (+2 rows main added) and the manifest change. Main's dist is stale
for 4 Store → Discover keys from #190, so the re-splice used `wave4l/splice4-drift.mjs`, which allows
exactly those 4 and leaves them unrefreshed. They need a later refresh wave. The full check table is in
`docs/mobile-export-wave4l-chat-parity.md` ("Merge with main (#190)").

## Wave 4p: voice note

Branch `feat/mobile-export-voice-note`, from desktop main `422113ff` (#199). It exports the voice note's words so the
iPhone's recording lane (record, review, stop, discard, send) can pin them. Producer inputs are on atum-app
`chore/mobile-export-wave4p-keys` (`1524f5f2`), which starts from wave 4o's `5a1640a2`. Both are local only. The record
is in `wave4p/README.md` there.

**Why 4p.** The coordinator's brief called this wave "4o", but the producer already uses 4o for the chat look picker
record (`wave4o/`, no keys added). Naming this one 4p keeps the two `wave4*/` folders apart.

### Desktop change: a copy table, with the same words on screen

The export reads only locale tables. Wave 4i ("Not exported, and why") and wave 4n's gaps found these words as English
literals in `voice-note/composer.tsx` and `player.tsx`. This wave makes the move wave 4i recommended. The new
`apps/desktop/src/matrix/voice-note/copy.ts` holds them in an English-only `copies` table, read as
`copies[locale] ?? en`. The composer and the player read from it. Desktop shows exactly the words it showed before, in
every locale, so nothing changes on screen. The producer lists the file in `ENGLISH_FALLBACK_TABLES`, as it does for
the Google write card (wave 4h). vi, ja, zh and zh-Hant therefore repeat the English, as desktop shows them. No
translation was written. The inventory row says so: "English fallback table (vi, ja, zh, zh-Hant read en, as desktop
does): copies". Translations belong in desktop's table first, followed by a refresh wave.

### Counts

- **Added: 17 keys.** Refreshed 0, removed 0. Catalog **4360 → 4377**. `copy-contract.json` gains 17 parameter entries
  and no exact-value selectors.
- **Inventory:** +1 source row (`voice-note/copy.ts`). It also takes main's `model-picker-copy.ts` `THINKING_HEADING`
  table (#195), which isn't promoted.
- Glyphs, copy map and `atum-kit-tokens.json` are unchanged. No rekeys.

`V` = `src.matrix.voice-note.copy.copies`. The value is the same in en, vi, ja, zh and zh-Hant.

| Key | English (every locale) | Where desktop shows it |
|---|---|---|
| `V.record` | Record voice note | the start button and its tooltip |
| `V.stop` | Stop recording | the stop button while recording |
| `V.discard` | Discard voice note | the trash button (recording, review, errors) |
| `V.send` | Send voice note | the send button in review |
| `V.starting` | Starting microphone… | status before recording starts |
| `V.preparing` | Preparing voice note… | status after Stop, before review |
| `V.microphoneDenied` | Allow microphone access in System Settings, then try again. | microphone denied or blocked |
| `V.tooShort` | Record for at least half a second. | the recording was too short |
| `V.recordFailed` | Could not record. Try again. | the recorder failed (microphone unavailable) |
| `V.sendFailed` | Could not send. Try again. | the send failed, back in review |
| `V.transcriptionUnavailable` | Voice transcription is unavailable. | the assistant can't transcribe it |
| `V.transcribeWith` (`%1$@`, the provider's name) | Transcribe with %1$@? | the transcription consent line |
| `V.ok` | OK | the consent line's accept |
| `V.play` | Play voice note | the player (review and timeline) |
| `V.pause` | Pause voice note | the player |
| `V.position` | Voice note playback position | the player's scrubber |
| `V.playFailed` | Could not play. Try again. | the player failed to load |

Reused, not added: the consent line's **Not now** is the phone's existing `src.matrix.mobile-copy.mobilePhoneCopy.notNow`
(Để sau, あとで, 暂不, 暫不). The table's own `notNow` is held back. The duration is `m:ss` digits (`voiceTime`), with no
words. The timeline shows a voice note with the same player, so `play`, `pause`, `position` and `playFailed` cover it.

### Gaps, for the phone and for desktop

- **`V.microphoneDenied` names macOS's System Settings.** It is exported because the lane needs a denied line and the
  phone's words come only from this export. On iPhone the app is called Settings. Desktop should write a
  device-neutral line, or a phone line in `mobile-device-copy.ts`, before the phone shows this one as it stands.
  `mobileDeviceCopy.dictationPermissionDenied` is dictation's line (microphone plus speech recognition), not this one.
- **Not translated.** All 17 keys are English in every locale, as on desktop.
- **Provider names.** `transcribeWith`'s argument comes from `MATRIX_VOICE_TRANSCRIPTION_NAMES`
  (`shared/matrix-rich-content.ts`). Those are product names except "Local speech model", which is English and not in a
  locale table, so it isn't exported.
- **Not copy:** the draft's file name `Voice note.ogg` is wire data (the attachment's name), so it stays in
  `composer.tsx`.

### Producer changes the run on main needed

- **`src.matrix.chat-copy.copies.notSentOffline` is deprecated.** Desktop dc0deadd (#195) removed it, so the producer
  can't emit it on main. The phone still reads it, so the public catalog keeps its last value (the 59ab1bba
  precedent). Its replacement is `chat-copy.copies.errorOffline`, which is already public.
- **Fourteen public keys drifted after wave 4n and stay unrefreshed** (`wave4p/splice4-drift.mjs`, the same method
  as wave 4l's #190 re-splice). They need their own refresh wave:
  - `src.matrix.model-picker-copy.COPY.efforts.{none,minimal,low,medium,high,xhigh,max}` (#195, 4752d6f8). Quick and
    Balanced became Low and Medium, the provider's own words.
  - `src.matrix.model-picker-copy.COPY.shelfCostlyDetail` (#186). "GPT-6.1 Terra" became "Atum’s own models".
  - `desktop.atum.roster.addFriends` and `src.matrix.roster-create-copy.copies.{addFriend,addFriendBody,addFriendTitle,handleLabel,handlePlaceholder}`
    (#195, a5606a08). These are "Add contacts" and "@name or email". The phone must support email lookup before it
    takes these words.
- Two producer tests followed main: wave 4n's `shelfCostlyDetail` pin, and the JSON-backed source test. The JSON's
  `thinking` block is gone, so only the taglines are JSON-backed now.

### For the phone repin

- **Manifest SHA-256: `68f76b3c4153a8979694a821cd8b8b67a6acb2882953c2dfbd2766fcff8a851e`** (was
  `3c52af7932f3923bbcda294c176c3417bc5259a3d8777ebd3a2ae208adab94c0`).
- `Localizable.xcstrings`: `f58ab6d529348b7814d53b9ee517966fe6148e928059db5d3138db7ddc503954` (was `13cb4f21…`)
- `copy-contract.json`: `154631ad1aac978618c7a33980a8e3b01d358df6a953fbfb3368fbd3eaae0c57` (was `3076142f…`)
- `copy-inventory.json`: `aa198f17e57ec1a34353ed4985ee355110399729c38481bf5c776d9db7a7615e` (was `66d44bbf…`)
- `schemaVersion` 1, 44 members, and all hashes match.

### Checks

- **Producer.** Run in a scratch root holding this tree's `apps/desktop` and `packages/atum-kit` and the producer
  package without `dist`, with dependencies from an installed desktop checkout, on Node 22.23.1. The eleven usual
  throwaway `circle` glyph aliases were added for this run only.
  - `export.mjs` 0 and `--check` 0.
  - `node --test --test-concurrency=1 test/*.test.mjs` passed 55/55, including the new wave 4p test.
  - `wave4p/splice4-drift.mjs` printed `{"added":17,"refreshed":0,"removed":0,"strings":4377}`. Trial runs into
    fresh copies of main's dist came out byte-identical to each other and to this dist.
  - `packages/atum-kit` `build.mjs --check` exited 0.
- **Phone importer.** `validate()` from `atum-mobile` `scripts/import-design-exports` (`539a08d`) accepts this dist,
  all 45 files. It was called directly, so nothing was installed.
- **Desktop, scoped.** The host is short on memory, so these ran against a borrowed `node_modules` from an older
  lockfile:
  - ESLint 9.39.4 on `voice-note/copy.ts`, `composer.tsx` and `player.tsx`: 0 problems.
  - Vitest 4.1.12 on `voice-note/composer.test.tsx`, `rich-row.test.tsx`, `mobile-copy.test.ts`,
    `no-meta-notice-copy.test.ts`, `vietnamese-copy-guard.test.tsx` and `i18n/brand-copy.test.ts`: 6 files and 53 tests,
    and all pass.
  - TypeScript 6.0.3 with the renderer's `tsconfig.json`, on the touched files and what they import: 0 errors, except
    `voice-note/format.ts` (untouched). The borrowed tree lacks `@audio/encode-opus`.
  - **Not run:** the whole-project `npm run typecheck` and `npm run lint`. Hosted CI runs them.
- **Outbound guard:** `python3 scripts/public_guard.py --base origin/main --head HEAD` passed on `44c15abf` (1 new
  commit). It checks raw paths and modes, ancestry, identifiers, secrets (gitleaks found no leaks) and metadata.

## Wave 4q: refresh

Branch `feat/mobile-export-wave4q-refresh`, stacked on wave 4p (`feat/mobile-export-voice-note`, `78e331a4`) with desktop
main `af47d7fe` (#200) merged in. It refreshes the public keys wave 4p found stale and gives the phone its own
microphone line. Producer inputs are on atum-app `chore/mobile-export-wave4q-keys`, which starts from wave 4p's
`1524f5f2`. Both are local only. The record is in `wave4q/README.md` there.

### Desktop change: a phone line in the voice note's table

`V.microphoneDenied` names the Mac's System Settings. On iPhone the app is called Settings. Desktop's
`apps/desktop/src/matrix/voice-note/copy.ts` now also holds `microphoneDeniedPhone`: "Allow microphone access in
Settings, then try again." The composer and the player never read it, so desktop shows the same words as before. The
table is English only, so vi, ja, zh and zh-Hant repeat the English, as for the other 17 voice note keys. No
translation was written.

### Counts

- **Added 1, refreshed 8, removed 0.** Catalog **4377 → 4378**. `copy-contract.json` gains 1 parameter entry (no
  arguments) and no exact-value selectors. The inventory, glyphs, copy map and `atum-kit-tokens.json` are unchanged.
  The voice note's inventory row lists the `copies` table, not its keys. No rekeys.

`E` = `src.matrix.model-picker-copy.COPY.efforts`.

| Key | Was (en / vi) | Now | Desktop source |
|---|---|---|---|
| `E.none` | Off / Tắt | Off | #195, 4752d6f8 |
| `E.minimal` | Instant / Tức thì | Minimal | #195 |
| `E.low` | Quick / Nhanh | Low | #195 |
| `E.medium` | Balanced / Cân bằng | Medium | #195 |
| `E.high` | Thorough / Kỹ | High | #195 |
| `E.xhigh` | Extra thorough / Rất kỹ | Extra High | #195 |
| `E.max` | Maximum / Tối đa | Max | #195 |
| `src.matrix.model-picker-copy.COPY.shelfCostlyDetail` | Uses more Protons than GPT-6.1 Terra. | Uses more Protons than Atum’s own models. | #186, fcdc52e3 |
| `src.matrix.voice-note.copy.copies.microphoneDeniedPhone` (added) | — | Allow microphone access in Settings, then try again. | this branch |

- **The thinking levels are English in every locale.** That is how desktop shows them. `PROVIDER_EFFORT_LABELS` in
  `model-picker-copy.ts` holds the provider's own words, the same ones Work shows, and the owner decided on
  2026-11-29 not to translate them. Only the heading (`E`'s sibling `effort`, "Thinking") follows the app's
  language. So vi, ja, zh and zh-Hant lose their earlier translations (Nhanh, 速く, 快速 and so on). That matches
  desktop. It is not a missing translation.
- **`shelfCostlyDetail`** is translated on desktop in all five locales, and the export carries all five.
- **`microphoneDeniedPhone`** is English in all five locales, because desktop's table has no translations.

### Contact keys: not refreshed

`desktop.atum.roster.addFriends` and `src.matrix.roster-create-copy.copies.{addFriend,addFriendBody,addFriendTitle,handleLabel,handlePlaceholder}`
keep their wave 4n words ("Add friends", "Enter an @name", and so on). Desktop #195 (a5606a08) changed them to "Add
contacts" and "@name or email", because desktop finds people by exact email (`apps/desktop/src/matrix/people.ts:47-62`,
`:247-283`). The phone can't. On `atum-mobile` `abd0b9c9`:

- Add friend accepts only a handle. `HomeAddFriendPolicy.handle` (`ios/App/LiveRosterRows.swift:18-23`) trims the
  input, drops the `@` and builds a `NativeHandle`. `HomeScreen.swift:2397` reads it as `findableHandle`, and the
  button stays disabled without one (`:2299`).
- Start chat's query (`ios/Sources/AtumChat/StartChatQuery.swift:7-25`) is a handle, a Matrix ID or text. A typed
  email address is `.text`, which "finds no one new" (`:14`).
- The only lookup is by handle. `NativeDomainClient.aliasLookup(handle:)`
  (`ios/Sources/AtumNativeAPI/NativeDomainClient.swift:601-616`) sends `handle=` and nothing else.
- Company invites say so outright. `CompanyInvites.swift:130-131`: "the desktop's email row needs wire 1.9, which the
  phone does not send".

Taking the new words would put "@name or email" on a field that finds no one by email. The keys stay on the drift list
in `wave4q/splice4-drift.mjs`. Refresh them once the phone looks people up by email.

### Gaps

- **The six contact keys** above stay stale against desktop on purpose.
- **The phone must switch keys for the denied line.** `V.microphoneDenied` is still exported with the Mac's words,
  because wave 4p's lane may already pin it and dropping it would be a removal. The phone should read
  `V.microphoneDeniedPhone` instead. `V.microphoneDenied` can be retired once nothing on the phone reads it.
- **Not translated:** `microphoneDeniedPhone`, like the other voice note keys.
- `src.matrix.chat-copy.copies.notSentOffline` stays deprecated and frozen, as in wave 4p.

### For the phone repin

- **Manifest SHA-256: `fad3f9507fe34a51065cdb454832df0cdb65aef80fc5af33cec5e923a9515e55`** (was
  `68f76b3c4153a8979694a821cd8b8b67a6acb2882953c2dfbd2766fcff8a851e`).
- `Localizable.xcstrings`: `a2e5b76dbea1fef6809ac286ab7123e6e0d39445b5bb48c4a7874b691502e976` (was `f58ab6d5…`)
- `copy-contract.json`: `2fe2d8707924be3b1c8aa7f4a6c3865c3159c0f8bb6ef401d20e35f18017c45a` (was `154631ad…`)
- `copy-inventory.json`: unchanged, `aa198f17…`
- `schemaVersion` 1, 44 members, and all hashes match.
- No Swift source or test on the phone (`abd0b9c9`) spells out the old effort words. "GPT-6.1 Terra" shows up there
  only as a model's display name, not in the shelf line. So the refresh needs no phone test changes beyond the pin
  itself.

### Checks

- **Producer.** Run in a scratch root holding this tree's `apps/desktop` and `packages/atum-kit` (`git archive b8448094`)
  and the producer package without `dist`, with dependencies from an installed desktop checkout, on Node 22.23.1. The
  eleven usual throwaway `circle` glyph aliases were added for this run only.
  - `export.mjs` 0 and `--check` 0.
  - `node --test --test-concurrency=1 test/*.test.mjs` passed 56/56, including the new wave 4q test.
  - `wave4q/splice4-drift.mjs` printed `{"added":1,"refreshed":8,"removed":0,"strings":4378}`. Two trial runs into
    fresh copies of wave 4p's dist came out byte-identical to each other and to this dist.
  - `packages/atum-kit` `scripts/build.mjs --check` exited 0.
- **Phone importer.** `validate()` from `atum-mobile` `scripts/import-design-exports` (`abd0b9c9`) accepts this dist,
  all 45 files. It was called directly, so nothing was installed.
- **Desktop, scoped.** The borrowed `node_modules` is the same one wave 4p used.
  - ESLint 9.39.4 on `voice-note/copy.ts`, `composer.tsx` and `player.tsx`: 0 problems.
  - Vitest 4.1.12 on `voice-note/composer.test.tsx`, `rich-row.test.tsx`, `mobile-copy.test.ts`,
    `no-meta-notice-copy.test.ts`, `vietnamese-copy-guard.test.tsx` and `i18n/brand-copy.test.ts`: 6 files and 53
    tests, and all pass. The composer test still finds desktop's "System Settings" line.
  - **Not run:** the whole-project `npm run typecheck` and `npm run lint`. Hosted CI runs them.

## Wave 4r: voice note follow-ups

Branch `feat/mobile-export-wave4r-voice`, stacked on wave 4q (`feat/mobile-export-wave4q-refresh`, `b215b778`). The
iPhone's voice note UI (atum-mobile-client `feat/r17-voice-note-ui`, `345b88af`, `docs/ports/r17-voice-note-ui.md`,
"Gaps and follow-ups" 1 to 3) found three gaps in the export. This wave closes them. Producer inputs are on atum-app
`chore/mobile-export-wave4r-keys` (`12c450ac`), which starts from wave 4q's `53131de2`. Both are local only. The record
is in `wave4r/README.md` there.

### Desktop changes

- **The phone's microphone purpose string names voice notes.** `mobilePhoneCopy.microphoneUsage`
  (`apps/desktop/src/matrix/mobile-copy.ts`) becomes the iPhone's `NSMicrophoneUsageDescription`
  (`scripts/generate-info-plist-localization.py` on the phone). It described dictation only. The phone now also records
  voice notes, and a purpose string that leaves out a use of the microphone is the release blocker the phone lane
  recorded. It is reworded in all five locales. Desktop never shows this line, so nothing changes on desktop's screen.
- **The provider names join the voice note's table.** `MATRIX_VOICE_TRANSCRIPTION_NAMES`
  (`apps/desktop/shared/matrix-rich-content.ts`) isn't a copy table, and the producer only evaluates registered copy
  modules, so it can't be read where it is. `voice-note/copy.ts` now holds `transcriptionProvider(provider)`, a
  formatter whose argument is a `MatrixVoiceTranscriptionProvider`. It reads a `Record<MatrixVoiceTranscriptionProvider,
  string>` that repeats the eight names, so every provider must be named and nothing extra can be added. The composer
  still reads `MATRIX_VOICE_TRANSCRIPTION_NAMES`, so desktop shows exactly what it showed. The new
  `voice-note/copy.test.ts` keeps the two equal in every locale, and the producer's wave 4r test checks the same thing
  against the source.
  - *Why a formatter, not a nested object.* A nested object exports one key per id, ending in the id. For the local
    model, that key ends in the generic `.local` hostname suffix, and `scripts/public_guard.py` flags it as a new
    identifier. Under `docs/ci-parity.md` such a file can only land after a policy-only PR that approves its exact bytes
    in `reviewed_blobs`, and this lane opens no PRs. A choice formatter exports `…transcriptionProvider.provider=<id>`
    instead. That is the export's existing shape for a word chosen by an enum: 27 public keys already use it, and the
    phone's `AtumCopy` reads them by passing the value as text. So no exception was needed.
  - *Skipped alternative:* moving the names into a new `shared/*-copy.ts` and re-exporting them from
    `matrix-rich-content.ts`. That would give one source of truth, but it means rewriting a module the Electron main
    process and IPC policy import. It is a bigger change than an additions-only wave should make. The test-guarded copy
    is enough for now.
- **`notNow`** was already in the table (wave 4p held it back). It is now promoted. No desktop source change.

### Counts

- **Added 9, refreshed 1, removed 0.** Catalog **4378 → 4387**. `copy-contract.json` gains 9 parameter entries
  and no exact-value selectors. `notNow` has no arguments. Each provider key has one `choice` argument whose values are
  the eight ids, listed in TypeScript's union order (`local, openai, groq, mistral, elevenlabs, xai, deepinfra, nous`). The inventory, glyphs, copy map and `atum-kit-tokens.json` are unchanged. The
  voice note's inventory row still lists only the `copies` table. No rekeys.

`microphoneUsage` (`src.matrix.mobile-copy.mobilePhoneCopy.microphoneUsage`), refreshed:

| Locale | Was | Now |
|---|---|---|
| en | Atum uses the microphone to turn your speech into text when you tap the mic. | Atum uses the microphone to turn your speech into text and to record voice notes. |
| vi | Atum dùng micrô để chuyển giọng nói của bạn thành chữ khi bạn bấm nút micrô. | Atum dùng micrô để chuyển giọng nói của bạn thành chữ và để ghi âm tin nhắn thoại. |
| ja | Atum は、マイクボタンをタップしたときに、音声をテキストに変換するためにマイクを使用します。 | Atum は、音声をテキストに変換したり、ボイスメッセージを録音したりするためにマイクを使用します。 |
| zh | 当你点按麦克风按钮时，Atum 会使用麦克风将你的语音转换为文字。 | Atum 会使用麦克风将你的语音转换为文字，并录制语音消息。 |
| zh-Hant | 當你點按麥克風按鈕時，Atum 會使用麥克風將你的語音轉換為文字。 | Atum 會使用麥克風將你的語音轉換為文字，並錄製語音訊息。 |

Wording decisions. Apple asks for a short, specific sentence that says why the app uses the microphone. The new line
names both uses: dictation, as the old line did, and voice notes. It drops "when you tap the mic", because voice notes
start from their own button. Both uses still start only when the person asks. The vi, ja, zh and zh-Hant lines keep
their earlier wording for dictation. The voice note term is the usual messaging one in each language (tin nhắn thoại,
ボイスメッセージ, 语音消息, 語音訊息). Desktop has no translated "voice note" yet, because its voice note table is English
only. `ghi âm`, 録音 and 录制/錄製 are the recording verbs desktop's i18n already uses (`voice.microphoneStartFailed`,
`recordingFailed`). The Vietnamese glossary guard and the phone copy tests pass on the new lines.

Added (`V` = `src.matrix.voice-note.copy.copies`, the same English in every locale):

| Key | English (every locale) | Where |
|---|---|---|
| `V.notNow` | Not now | desktop's consent line decline (`composer.tsx:218`) |
| `V.transcriptionProvider.provider=<id>`, 8 keys (`choice`) | see below | `transcribeWith`'s argument |

The eight provider keys, by `<id>` (the value after `V.transcriptionProvider.provider=`):

| `<id>` | English (every locale) |
|---|---|
| `deepinfra` | DeepInfra |
| `elevenlabs` | ElevenLabs |
| `groq` | Groq |
| `local` | Local speech model |
| `mistral` | Mistral |
| `nous` | External speech provider |
| `openai` | OpenAI |
| `xai` | xAI |

Each `<id>` is a provider id the phone already has (`VoiceNoteProvider` raw values). The phone reads
`V.transcriptionProvider` with the id as its choice argument and passes the result to `V.transcribeWith`.

### Gaps

- **Not translated.** `V.notNow` and the two generic names ("Local speech model", "External speech provider") are
  English in every locale, because that is how desktop draws them. Product names stay as they are. Translations belong
  in `voice-note/copy.ts` first, followed by a refresh wave. `mobilePhoneCopy.notNow` (Để sau, あとで, 暂不, 暫不) stays
  exported. The phone should switch its consent line to `V.notNow` to match desktop. That puts English in vi/ja/zh until
  desktop translates.
- **Two copies of the provider names.** The table and `MATRIX_VOICE_TRANSCRIPTION_NAMES` both spell the names. Tests on
  both sides fail if they diverge. Folding them into one source is the skipped alternative above.
- **The phone must regenerate its Info.plist strings** (`generate-info-plist-localization.py`) after the repin, or the
  permission prompt keeps the old words.
- Carried over: the six contact keys (wave 4q), `V.microphoneDenied` until the phone reads `V.microphoneDeniedPhone`, and
  the frozen `chat-copy.copies.notSentOffline`.

### For the phone repin

- **Manifest SHA-256: `a1f8f9d118940e23ea26ed8f2e3db82ce800ac565dcb805c54f70fe9f4c666f8`** (was
  `fad3f9507fe34a51065cdb454832df0cdb65aef80fc5af33cec5e923a9515e55`).
- `Localizable.xcstrings`: `2fd969b3fc96010365f36b498b267483273047c8d4a32b63c1a577edd05a8626` (was `a2e5b76d…`)
- `copy-contract.json`: `f822e176b8002554b39ba5d683b2a0d0d225f751a4a4f012b374aff293377b5e` (was `2fe2d870…`)
- `copy-inventory.json`: unchanged, `aa198f17…`
- `schemaVersion` 1, 44 members, and all hashes match.
- Phone code to change after the repin (client `345b88af`): `VoiceNotePresentation.swift` `phoneNotNow` and
  `VoiceNoteProvider.displayName`, and their pins in `VoiceNotePresentationTests.swift:41,57`.

### Checks

- **Producer.** Run in a scratch root holding this tree's `apps/desktop`, `packages/atum-kit` and
  `packages/model-client`, the root `package.json` and ESLint config (`git archive` of tree `59a2f1ba`), and the
  producer package without `dist`. Dependencies came from the same installed desktop checkout as wave 4q, on Node
  22.23.1. The eleven usual throwaway `circle` glyph aliases were added for this run only.
  - `export.mjs` 0 and `--check` 0.
  - `node --test --test-concurrency=1 test/*.test.mjs` passed 57/57, including the new wave 4r test.
  - `wave4r/splice4-drift.mjs` printed `{"added":9,"refreshed":1,"removed":0,"strings":4387}`. Two trial runs into fresh
    copies of wave 4q's dist (`git archive b215b778`) came out byte-identical to each other and to this dist. The
    archive leaves out `dist/README.md` (`export-ignore`, not a manifest member).
  - `packages/atum-kit` `scripts/build.mjs --check` exited 0.
- **Phone importer.** `validate()` from atum-mobile-client `scripts/import-design-exports` (`345b88af`, read only)
  accepts this branch's export, read with `git archive` as the importer reads it: 45 files, 44 manifest entries. It
  was called directly, so nothing was installed.
- **Desktop, scoped**, with the borrowed `node_modules`. Its nested `minimatch/node_modules/brace-expansion` is a
  symlink into `/tmp/atum-siwa-lint-deps`, which had been cleared. It was restored with copies of brace-expansion
  1.1.21, balanced-match 1.0.2 and concat-map 0.0.1 from another local install. Without them, ESLint crashes before it
  lints anything.
  - ESLint 9.39.4 on `mobile-copy.ts`, `voice-note/copy.ts`, `voice-note/copy.test.ts` and `voice-note/composer.tsx`:
    0 problems.
  - Vitest 4.1.12 on `voice-note/copy.test.ts` (new), `voice-note/composer.test.tsx`, `rich-row.test.tsx`,
    `mobile-copy.test.ts`, `no-meta-notice-copy.test.ts`, `vietnamese-copy-guard.test.tsx` and
    `i18n/brand-copy.test.ts`: 7 files and 58 tests, and all pass.
  - **Not run:** the whole-project `npm run typecheck` and `npm run lint`. Hosted CI runs them.
- **Outbound guard:** `python3 scripts/public_guard.py --base origin/feat/mobile-export-wave4q-refresh --head HEAD`
  exited 0 on this branch's single wave 4r commit. It checks raw paths and modes, ancestry, identifiers, secrets
  (gitleaks 8.30.1 found no leaks) and metadata. An earlier draft shaped the names as a nested object, and the guard
  refused it: the `….local` key looks like a hostname to the guard. The formatter shape above replaced it before
  the commit was finalised. No `reviewed_blobs` entry was added.

## Wave 4s: pets

Branch `feat/mobile-export-wave4s-pets`, stacked on waves 4q and 4r (`feat/mobile-export-wave4q-refresh`, `3814bc0c`,
desktop #204). Producer inputs are on atum-app `chore/mobile-export-wave4s-pets`, which starts from wave 4r's
`12c450ac`. Both are local only. The record is in `wave4s/README.md` there.

Owner, 30 Nov, on the phone: the pet shows but does not roam as on desktop, cannot be touched and cannot be hidden. The
phone draws a still because the snapshot carried only the four Store previews (atum-mobile-client
`docs/ports/w4-ak2-pets-place-ui.md`, "Missing export"). This wave exports what the phone needs to draw, move and
answer the companion as desktop's chat stage does.

### Desktop change: the engine's tuning is exported, nothing else

`apps/desktop/shared/pet-engine/` is the engine the chat stage runs. Its boundary test keeps it free of DOM and React.
Eleven module-level constants it already had are now `export`ed, so the producer can read them at runtime instead of
copying numbers:

- `behaviour.ts`: `STROLL_MIN_FRACTION`, `STROLL_MIN_PX`, `STROLL_TOWARD_ROOM`, `GESTURE_CHANCE`, `TEMPO_RANGES`,
  `STATE_ALIASES`, `STATE_FALLBACKS`.
- `lane.ts`: `ROAM_REFERENCE_PX`, `ROAM_SIZE_EXPONENT`, `STRIDE_PER_LOOP`.
- `decide.ts`: `LEAP_DRIFT_PX`.

No value and no caller changed, so desktop's pet moves and reads exactly as before. ESLint and the engine and pet tests
pass (see Checks).

### Added resources (manifest 44 → 50 members)

All are additive. `schemaVersion` stays 1, and the phone importer's `validate()` accepts them as they are: it requires
only that every file is listed with a matching SHA-256 and has a safe path. **The manifest schema is not extended.**

| Path | What it is |
|---|---|
| `pets/<slug>/spritesheet.webp` (4) | `apps/desktop/assets/pets/<slug>/spritesheet.webp`, byte for byte. Lossless WebP, 1536 × 2912: eight 192 × 208 cells per row, 14 rows. iOS 14+ ImageIO decodes WebP, and the phone targets iOS 26. Draw cells with nearest-neighbour sampling, as the canvas does (`imageSmoothingEnabled = false`, `pet-sprite-canvas.tsx:299`). |
| `pet-sprites.json` | One item per bundled pet, keyed `pet/<slug>` like `store-art.json`. |
| `pet-engine.json` | The engine's behaviour numbers. |

`pet-sprites.json` → `items["pet/<slug>"]` holds what desktop's main hands the chat stage for a bundled pet
(`electron/matrix/pet-assets.ts:31` `readMatrixBundledPet`, which runs `hermes_cli/atum_pet_sprite.py`):
`displayName`, `frameW` 192, `frameH` 208, `framesPerState` 6, `framesByRow` (the real frame count per row),
`framesByState`, `loopMs` 1100, `size` (the pet's own multiplier), `stateRows` (row order in the sheet), `extraRows`,
`anchor` (`footY`, `centerX` in cell pixels), `bounds` (opaque box per row, in cell pixels), `locomotion`, and
`sizeClass` where `pet.json` declares one. It adds `resource`, `sha256`, `sheet` (`width`, `height`), `source`,
`manifest` and `manifestSha256`, so the phone can check what it decodes. The person's scale is never in it: that is
the binding's `scale`. Bailey and Mochi declare `sizeClass`, `anchor` and `bounds` in `pet.json`. For Gigi and Cookie
the reader derives anchor and bounds from the sheet's pixels (`agent/pet/payload.py:156`). The producer keeps the
reader's output as a checked derivative and fails as stale if a sheet or `pet.json` changes, like the Store PNGs.

| Pet | `size` | `sizeClass` | Chat-stage size at scale 1 | Walk speed |
|---|---:|---|---|---:|
| Gigi | 1 | none | 89 × 96 | 64.7 px/s |
| Cookie | 0.85 | none | 83 × 90 | 60.4 px/s |
| Bailey | 2 | 210 pt | 197 × 214 | 143.3 px/s |
| Mochi | 1.1 | 100 pt | 85 × 92 | 61.8 px/s |

The sizes are `stageSize(frame, sprite, 'window')` (`stage.tsx:129`, `profile.ts:58`). The walk speed is
`roamSpeed(width, loopMs)` (`stage.tsx:188`, `lane.ts:201`), which replaces the walk profile's 48 px/s for walking
pets. All four walk.

`pet-engine.json`, read from the engine's own exports (`sources` lists the seven files the bundle read):

- `profiles.{walk,hop,float,fly}`: `profileFor(locomotion)` (`profile.ts:36`): `restChance`, `hopChance`, `dwell`
  (`minMs`, `meanMs`, `maxMs`, an exponential draw clamped, `behaviour.ts:63`), `gestureChance`, `gestureWeights` and
  `perchGestureWeights` (ordered `{pose, weight}`, read cumulatively, `behaviour.ts:152`), `routineChance`, `routines`
  (the settle, stretch, patrol and lookout steps), `speedPxPerSecond`, `hopHeight`.
- `stage`: `maxHeight` (`lane` 220, `window` 240, `overlay` 260; the chat uses `window`) and `referenceOpaqueRatio`
  (119/208).
- `roam`: `defaultHeightPx` 96, `maxHeightPx` 180, `referencePx` 208, `sizeExponent` 0.4 (`roamSize`, the size for a pet
  without `sizeClass`), `controlGapPx` 8, `stridePerLoop` 0.8.
- `stroll`: `minFraction` 0.45, `minPx` 110, `towardRoom` 0.85 (`pickStrollTarget`, `behaviour.ts:92`).
- `leap`: `durationMs` 460, `runUpMinPx` 40, `driftPx` 16 (`decide.ts:27–32`).
- `sleepAfterMs` 180000, `tempo` (per pose `{min, max}` loop multiplier, `behaviour.ts:283`), `poses.aliases` and
  `poses.fallbacks` (sleep → lounging → waiting, carried → idle, `behaviour.ts:316`).
- `scale`: `default` 1 (`MATRIX_PET_DEFAULT_SCALE`), `drawDefault` 0.33. `bundledPets`: gigi, cookie, bailey, mochi.

### Behaviour the phone matches that desktop writes inline

These are literals in desktop's code, not constants, so they are recorded here rather than in the data.

- **Where she lives.** `agent-pet.tsx:116` reserves a 32 px row (`h-8`) above the composer, 40 px in from each side
  (`px-10`), max 700 px wide, and only while a pet shows or the picker is open. The stage itself is portalled to the
  chat pane (`data-pet-stage-root`, `shell-frame.tsx:279`), so she walks over the whole column's foot. The floor is the
  pane's bottom edge (`dom-world.ts:125`), and the composer is a perch she can hop onto
  (`dom-world.ts:155`). Nothing draws over her except full-chat layers (`stage.tsx:72`, z 25).
- **Start.** Her last resting place for that agent, from this Mac's `localStorage`
  (`atum.matrix.pet-stage-position.v1:<principal>`, `rest.ts:12`). Otherwise 18 % of the free width from the leading
  edge, on the floor (`rest.ts:111`). The position is local only and is never synced.
- **Work.** `decide.ts:446`: working → `run` in place, waiting → `waiting` with a "Your turn" bubble, failed → `failed`
  for 30 s (`presentation.ts:7`). Commands (wave, sit, lounge from the menu, or the pet chat's actions) hold their pose
  for 1800 ms (`decide.ts:295`). Sit is the `waiting` row and lounge the `lounging` row (`decide.ts:287`).
- **Walk rows.** A walk draws `running-right` or `running-left`, never mirrored. A sheet without them mirrors
  `running` (`pet-sprite-canvas.tsx:76`). The frame step is `loopMs × tempo / frames` for the row, never under 16 ms
  (`pet-sprite-canvas.tsx:285`).
- **Touch.** Press on the painted current row's bounds (`hit-box.ts:4`) to pick her up. She shows `carried` while
  held (`stage.tsx:512`). On release she settles on the nearest floor or perch (`rest.ts:75`) and stays put for
  1000 ms (`stage.tsx:584,593`). A press that moves less than 4 px is a click (`stage.tsx:553`). The click opens the
  pet chat, the menu's first item (`agent-pet.tsx:127`).
- **Still.** Reduce Motion, or an open menu or picker, keeps her standing and idle (`stage.tsx:412`,
  `decide.ts:383`). Idle past 3 min she sleeps (`stage.tsx:298`).
- **Roaming off** (`app.pet_roaming` false) docks her at one point beside the paw and turns off rests, hops,
  routines and gestures (`stage.tsx:353`, `dom-world.ts:133`).

### What each pet menu item does

Right-click on the pet (`menu.tsx:23`) and the paw popover's Actions (`menu.tsx:39`) show the same list, built in
`actions.ts:112`. On the phone this is the long-press menu.

| Item | Key (`src.matrix.pet-copy.petCopy.`) | Does | Disabled when |
|---|---|---|---|
| Chat with ‹name› | `chatWith` (string) | Opens the glass pet chat (`glass-chat.tsx`), a pet-scoped route, never an agent room send | no pet shown, or no chat route |
| Wave / Sit / Lounge | `wave`, `sit`, `lounge` | Sends that command to the stage once and closes the picker | no pet shown |
| Change companion | `change` | Opens the picker | never |
| Size | `size` | Opens the picker with the size slider focused | the agent has no chosen pet (`pet.ref`) |
| Pop out | `src.matrix.pet.overlay-copy.petOverlayCopy.popOut` | Moves her to a desktop-wide window. Mac only: the phone leaves it out | no pet shown |
| Hide / Show | `hide` when shown, `show` when not | Writes the agent's binding with `enabled` flipped | no binding, or the account can't edit |
| Pet Store | `store` | Opens Discover's apps (`app.tsx:6127`) | no Store |
| Settings | `settings` | Opens the assistant's card, where its pet and check-ins change (`app.tsx:9160`) | no handler |

The picker (`popover.tsx`) also has: pet thumbnails (`choose`, each writes `{ref, enabled: true, scale}`), `none`
(writes `{ref: null, enabled: false}`), a Show companion checkbox (`visible`, writes `enabled`), and the Size slider
(`size`, 0.1–3, step 0.01, shown as a whole percent, saved with `save`). Its status line uses `loading`, `saved`,
`offline`, `asset`, `visit`, `cache`, `unavailable`, `conflict` and `retry`. A failed action shows
`petOverlayCopy.failed`. The paw's state reads `hidden`, `asleep` or `visible`.

### Where hide, size and roaming are stored

- **Hide/Show and Size: the platform, per agent, synced through the account.** Both write the agent's pet binding
  `{ref, enabled, scale}` with `PUT /agents/<agent>/pet` and `expected_revision` (`agent-definition.ts:719`). Desktop
  accepts the write only if the reply is `explicit` and repeats `enabled` and `scale`. Desktop keeps a cached copy for
  offline reads, but the platform decides (`electron/matrix/pets.ts:44`). A hidden pet draws nothing. A thumbnail
  choice or the Show companion checkbox brings her back.
- **Roaming: the account's portable `app.pet_roaming`, synced** (`account-preferences-sync.tsx:281`). The Settings
  page's Roam switch writes it (`pet-settings.tsx:351`). The chat stage only reads it (`MatrixPetView.roaming`, absent
  means on).
- **Local only:** her resting position (`rest.ts:12`), and the pop-out's reply previews and window position
  (`electron/matrix/pet-overlay-preferences.ts:10`, "no platform preference or account sync"). The phone needs none of
  these.

### Copy

- **Added 4, refreshed 0, removed 0. Catalog 4387 → 4391.** `copy-contract.json` gains 4 parameter entries (no
  arguments). `copy-inventory.json` adds a `picks` list to each of the five i18n rows.
  `desktop.settings.appearance.pet.` + `roamTitle`, `roamDesc`, `on`, `off`: the Roam switch's words. Desktop's
  `settings` i18n scope can't be read whole (some locales lack keys), so the producer now reads named leaves of it
  (`I18N_PICKS`).

| Key | en | ja | zh | zh-Hant |
|---|---|---|---|---|
| `roamTitle` | Roam | 散歩 | 漫游 | 漫遊 |
| `roamDesc` | Let the pet wander the window on its own while idle. | アイドル中にペットがウィンドウ内を自由に歩き回ります。 | 空闲时让宠物自己在窗口内四处走动。 | 閒置時讓寵物自己在視窗內四處走動。 |
| `on` | On | オン | 开启 | 開啟 |
| `off` | Off | オフ | 关闭 | 關閉 |

  `vi` is the English. `vi.ts` has no `settings.appearance.pet` table, so desktop draws English there.
- **Already exported, now pinned for the phone.** Every pet menu, picker and pet chat key above was already public.
  The producer's `phone-chat-keys.json` now lists 41 of them with their argument kinds, plus the four new keys, so a
  desktop rename fails the producer instead of leaving the phone with a missing key. These are the 40 `petCopy` keys in
  the menu, picker and chat tables above and in the pet chat (`chatInput`, `send`, `sendFailed`, `thinking`, `busy`,
  `noProtons`, `topUp`, `missingPet`, `closeChat`, `listening`, `notSent`, `tryAgain`), plus `petOverlayCopy.failed`.

### Not exported, and why

- **The pop-out overlay** (`src/app/pet-overlay/use-screen-roam.ts`, `pet-overlay-app.tsx`): it moves a transparent
  window around the Mac's displays and Dock (`COMMIT_MS` 33, `SURFACE_REFRESH_MS` 4000, `PET_PADDING_BOTTOM` 24). The
  phone has no desktop. Its in-chat walk is the chat stage above, not this.
- **The chat stage's world model** (`dom-world.ts`, `surface-model.ts`) reads DOM markers. The phone builds its own
  world from its layout: floor, composer perch, and the areas she must not cover.
- **Personal (hatched) pets' bytes**: still no owner-authenticated route (the phone doc's "Missing route").
- **Hatching, photo drafts and the pet's own purchases**: not in this wave's phone scope. Their keys were already
  exported in wave 1.
- **The look rows** (`look-0`, `look-1`) are in the sheet and in `framesByRow`, but the chat stage never draws them.
- **`pet.json`'s `description`** is English-only data that desktop's stage doesn't show.

### Gaps

- `vi` shows the Roam words in English until desktop translates `settings.appearance.pet` in `vi.ts`. A refresh wave
  then carries them.
- The engine is exported as numbers, not code. The phone ports `decide.ts`, `motion.ts`, `lane.ts` and
  `behaviour.ts` and reads the numbers. A change to the engine's logic needs a phone change as well as a repin.

### For the phone repin

- **Manifest SHA-256: `cb8816fe51ec670cd50c1ef5b1c3c6bf4f4faa092b079f10b9fedeaa022a82c8`** (was
  `a1f8f9d118940e23ea26ed8f2e3db82ce800ac565dcb805c54f70fe9f4c666f8`). 50 members.
- New: `pet-engine.json` `2d82cd34…`, `pet-sprites.json` `6baac479…`, `pets/bailey/spritesheet.webp` `fae9a5f6…`,
  `pets/cookie/spritesheet.webp` `073a192d…`, `pets/gigi/spritesheet.webp` `7c06f7a9…`, `pets/mochi/spritesheet.webp`
  `709742b3…`.
- Changed: `Localizable.xcstrings` `84fca67d…` (was `2fd969b3…`), `copy-contract.json` `23d95382…` (was `f822e176…`),
  `copy-inventory.json` `e9a72d8b…` (was `aa198f17…`).
- The phone's `AtumDesign` package copies `Vendor/AtumDesign` as a folder (`ios/Package.swift:15`), so the new files
  ship with no project change. `AgentPetArt` can switch from the `store-art.json` still to the `pet-sprites.json` item
  of the same ID.

### Checks

- **Producer.** Run in a scratch root holding this branch's `apps/desktop`, `packages/atum-kit` and
  `packages/model-client`, the root `package.json` and ESLint config (`git archive` of the branch's tree), and the
  producer package without `dist`. Dependencies came from the same installed desktop checkout as waves 4q and 4r, on
  Node 22.23.1. The eleven usual throwaway `circle` glyph aliases were added for this run only.
  - `export.mjs` 0, `--check` 0, and `node --test --test-concurrency=1 test/*.test.mjs` 61/61, including the new
    `test/pet-export.test.mjs`.
  - `derive:pet-sprites` and `derive:pet-sprites:check` exited 0 in the atum-app worktree (desktop's reader, Python
    3.14.7, Pillow 12.1.1).
  - `wave4s/splice4-drift.mjs` printed `{"added":4,"refreshed":0,"removed":0,"resources":6,"strings":4391,"members":50}`.
    Two trial runs into fresh copies of this branch's base dist came out byte-identical.
- **Phone importer.** `validate()` from atum-mobile-client `scripts/import-design-exports` (main, read only) accepts
  this branch's export, read with `git archive` as the importer reads it: 51 files, 50 manifest entries. It was
  called directly, so nothing was installed.
- **Desktop, scoped**, with the borrowed `node_modules`:
  - ESLint 9.39.4 on `behaviour.ts`, `lane.ts` and `decide.ts`: 0 problems.
  - Vitest 4.1.12 on `shared/pet-engine/` (boundary, decide, profile), `src/matrix/pet/rest.test.ts`,
    `src/matrix/pet-roam.test.ts`, `src/matrix/pet-stroll.test.tsx`, `src/components/pet/roam-behavior.test.ts` and
    `src/matrix/pet/menu.test.tsx`: 8 files and 103 tests, and all pass.
  - **Not run:** the whole-project `npm run typecheck` and `npm run lint`. Hosted CI runs them.
- **Outbound guard:** `python3 scripts/public_guard.py --base origin/feat/mobile-export-wave4q-refresh --head HEAD`
  exited 0 on this branch's single wave 4s commit (raw paths and modes, ancestry, identifiers, secrets with gitleaks,
  and metadata). The four sheets are the same blobs as `apps/desktop/assets/pets/`, already public. No `reviewed_blobs`
  entry was added.
