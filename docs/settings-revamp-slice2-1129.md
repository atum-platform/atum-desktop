# One Settings window, slice 2 (November 29)

Owner request SETTINGS-REVAMP-1127. Plan of record:
`docs/plans/2026-11-27-settings-revamp.md` on the atum-app branch `docs/settings-revamp`. Slice 1 is
`docs/settings-revamp-slice1-1129.md` (desktop #187). The owner approved the plan and mockups on November 27.

Plan row 2: *App sections: move Connections, Devices, Privacy, Billing, Appearance and versions; integrate first-run
links.* Acceptance: one account projection across the first chat, the picker and Settings. Tests cover no plans, a
disconnected Mac, an identity change, old Protons/Device/recovery links and opted-out reporting. Money and deletion use
fixtures.

## What changed, per section

| Section | Change |
| --- | --- |
| Connections | Ordered as mockup st-03: **AI plans** first (plans, OpenCode Go, "Pick the best plan automatically"). Then **Apps & data**: your chats and home tools, Google, video consent, browser import and apps. **Knowledge sources** come last. "Your Macs" moved out to Devices & Macs. The plan rows now read the one account projection (below). |
| Devices & Macs | Now holds **Your Macs** (the same rows, moved from Connections), beside This Mac and Work on this Mac. **Permissions** is one "macOS permissions" row that unfolds the existing macOS permission list (mockup st-05). That list (`permissions-settings.tsx`) was not mounted in the revamp before. Keep awake and the device controls (Stop, standing grants) are unchanged. |
| Privacy & security | Gains **Reporting** ("Share usage data"), which was under Help. Diagnostic consent is a privacy choice, separate from the installed build. An opted-out install shows the switch off. |
| Billing & Protons | Unchanged content (personal wallet). Old `protons` links and the palette's "Protons" land here. |
| Appearance | Unchanged content. Reachable by name from the palette ("Theme", "Dark mode"). |
| General (versions) | The version and its update stay first in General, per the owner's amendment and desktop #162. `versions` and `about` links land on that row. |
| Help | Feedback, contact and legal only. Sharing usage moved to Privacy. |

## One account projection

`accountPlanUse()` in `src/app/connections/view.ts` decides what a plan row says, in the first chat and in Settings › AI
plans:

- **Ready**: the account registry (`$accountConnections`, which the picker also reads) says the plan is connected or was last
  seen on any Mac. This Mac's own native status also counts, so a plan signed in here never shows "Connect" while the
  registry read is still on its way.
- **Signing in**: a sign-in is in flight. Both places say "Finish in your browser", and neither offers a second Connect.
- **Connect**: anything else. A plan that **needs attention** keeps its Connect (its fix), whatever this Mac reports.

What follows from that:

- A plan saved on another Mac now shows **Ready in the first chat**. Before, only this Mac's status counted there.
- The OpenCode Go key that Settings reads is written to the same store the first chat reads.

The picker was already reading `$accountConnections`. It is unchanged. One gap remains: for the few seconds before the
registry reflects a plan just signed in on this Mac, the picker can still offer Connect.

## Links from elsewhere (row-precise)

The plan asks old and outside links to land on the exact row. `SETTINGS_ROW_ROUTES` in `src/matrix/settings-index.ts`
names each one. The window opens the section and scrolls that row into view. Nothing is written.

| Link | Lands on |
| --- | --- |
| `recovery` (recovery item, account menu, "restore messages") | Privacy & security › recovery key |
| `signedInDevices` (unverified device, "review devices") | Privacy & security › signed-in devices |
| `aiPlans` (plan sign-in, picker plug, own-model under cloud-only, first chat) | Connections › AI plans |
| `knowledgeSources` (the Mac sources band) | Connections › Knowledge sources |
| `yourMacs` (a "Can use" row with something to fix, the assistant's device list) | Devices & Macs › Your Macs |
| `macPermissions` | Devices & Macs › macOS permissions, already unfolded |
| `reporting` | Privacy & security › Reporting |
| `versions`, `about` | General › Updates |

The older aliases from slice 1 (`protons`, `devices`, `cloud`, `subscriptions`, …) still resolve to their sections.

`openMatrixConnections()` (`src/matrix/connections-request.ts`) now goes through the one Settings request
(`requestMatrixSettings`). The separate `$matrixConnectionsRequests` counter and its effect in `app.tsx` are gone.

## First-run and other short links

Each place below has one quiet link and no tour:

- **First chat**: "Manage in Settings" under the plan rows. It opens Connections › AI plans.
- **Picker plug**: opens Connections › AI plans.
- **Assistant panel › devices**: a "Devices & Macs" row under the device list. It opens Your Macs. Live status and Stop stay
  in the panel.
- **Store**: the Store gear's Settings section already links Billing & Protons (slice 1). The Store shows no balance, by
  the owner's rule.
- **Command palette**: typing an old label ("Subscriptions", "Your Macs", "Device", "Protons", "About", "Recovery key", …)
  shows "Settings › *section*" and opens it directly. These entries are `searchOnly`: they never appear on the empty
  palette. The table is `SETTINGS_SEARCH_ALIASES`.

## Decisions

- **Versions stay in General.** The plan drew a separate "Versions & updates" section, but the owner's later amendment and
  #162 put the version in General. `versions` and `about` links are aliases to that row.
- **`subscriptions` copy kept.** The picker's connect chooser dialog also uses that key, so Settings' heading got its own
  key (`aiPlans`) instead of a rename.
- **Mac rows tip unchanged.** The shared Your Macs tip still mentions "the sources above". It is shared copy that the phone
  export reads, so it was left alone. Rewording it is a small follow-up.
- **macOS permissions folded.** Seven rows, each with a help line, would be a wall of text on Devices. One row unfolds them,
  as mockup st-05 draws.
- **No Drive link in this slice.** Drive's own reconnect stays in place. A Drive › Google connection link belongs to slice 3
  (Drive entrances).

## Checks (local)

See the commit message for the final table. Summary:

- typecheck (boundary, renderer, consumer-browser, electron)
- eslint on the changed files: 0 errors
- touched suites, plus `src/matrix/founder` and the settings suites
- a wide run over `src/matrix`, `src/app/connections`, `src/app/work` and the design contract: 471 files, 7,762 tests passed
- the renderer brand gate (the three renderer builds and `renderer-brand.mjs`)
- the public guard

## Evidence

Screenshots are in the lane's evidence folder (kept outside the repo, `settings-revamp-s2-1129/`): every moved section, light
and dark, at 1440 × 900 @2x. `shoot.mjs` there reproduces them against the design playground. The playground needs a
scratch Vite config that aliases `node:net` to a stub (the known issue from slice 1); no repo change was made for it.

## What remains

| Item | Slice |
| --- | --- |
| Atum models provider page (mockup st-04) | Needs the real-model-names catalog contract (slice 4 with the native provider entry) |
| Picker reads this Mac's native status too (the few-second gap above) | Small follow-up |
| Reword the shared Your Macs tip for its new home | Small follow-up (shared copy, phone export) |
| Team Space, Drive, Store and assistant card entrances; Hermes renderer pages | 3 (shipped, see `docs/settings-revamp-slice3-1129.md`) |
| Native Work route handoff | 4 |
| Migration rehearsal, Vietnamese and narrow sign-off | 5 |
