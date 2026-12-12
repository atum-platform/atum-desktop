# Agent Computer pane: plan (2026-12-12)

**Status: plan only. Nothing is built until the owner has seen this.**

Owner, 2026-12-09: "the agent browser - i never see it do anything... perhaps when agent is doing terminal
work, it could display on the agent browser/ computer? I think we look into it first". Owner go for a plan,
2026-12-12: "go".

Request state: **not started** (this plan is the only output). Branch `docs/agent-computer-plan`.

## 1. Summary

The Screen tab is blank because it shows one thing only: the cloud agent's X11 desktop over noVNC, which
exists only when the agent drives a headed Chromium on a sandbox labelled `atum.bot-desktop-canary=1`.
Most agent work is terminal commands, file edits and headless browsing, and none of it reaches that tab.

Almost everything a useful pane needs already exists, in three separate on-demand places: the Screen tab,
read-only terminal tabs for background tasks, and tool events that Electron main already receives and
deliberately narrows to a label. The plan is to turn the Screen tab into one **Computer** tab that shows
whatever the agent is doing now (terminal, file edit or browser) beside a step list.

**Recommended slice 1 (Desktop only, no new dependency, no Platform or Work change):** the Computer tab,
fully fed for agents that run on this Mac from events main already has, and for cloud agents the existing
Screen plus a coarse step list from the existing working line. Cloud terminal output and file diffs need
one thin Platform slice (slice 2).

What was read: Desktop `origin/main` `d25e123c`; Platform `origin/main` `ef96158e3` (local clone, not
re-fetched); Work `a939e2719f` (the commit Work 0.1.39 and 0.1.40 ship,
`docs/work-runtime-0.1.40-1210.md`; 0.1.41 was not re-checked). No live controller, hub or agent was
exercised. External product behaviour is from public docs found by web search, not from use.

## 2. Adopt-first inventory

### 2.1 What we already have

Paths without a prefix are in this repo. `P:` is atum-platform, `W:` is atum-work.

| Need | Already exists | Where | State today |
|---|---|---|---|
| Live cloud browser, take over, hand back | noVNC viewer, lease reducer, owner-only hub tunnel | `apps/desktop/src/matrix/agent-screen/pane.tsx:70,165,182`; `connection.ts`; contract `apps/desktop/docs/agent-browser-screen-1128.md`; `P:client/packages/cloud-controller/src/display/protocol.ts:10-12` | Works, but only with a running Bot Desktop |
| Why it is blank | Display resolves only for a container labelled canary; desktop starts only with `ATUM_BOT_DESKTOP_CANARY=1` and 3 GiB | `P:client/packages/cloud-sandbox/host/native_display.py:48`; `P:client/packages/cloud-computer/native_desktop.py:15,52` | Canary only |
| Screen tab and its idle line | Workbench tab `screen`; idle copy "…opens here when it starts using the browser" | `apps/desktop/src/matrix/workbench.tsx:64,255,837,901`; `apps/desktop/shared/matrix-agent-screen-copy.ts:61` | On demand from Watch (`src/matrix/app.tsx:9642,10579`; owner ruling `docs/bot-screen-on-demand-1207.md`) |
| Read-only terminal view | xterm.js pane, stdin disabled, bounded native backlog (64 KB, 8 terminals), read plus subscribe bridge | `apps/desktop/src/matrix/terminal.tsx:62`; `apps/desktop/electron/matrix/terminals.ts:13-14,27`; `apps/desktop/shared/matrix-terminal.ts` | Only for an agent's **background** processes on this Mac, behind a "View running task" button (`app.tsx:10653`) |
| Live process output stream | Hermes `agent.terminal.output` and `terminal.close` | `tools/process_registry.py:718-722,792-798`; `tui_gateway/session_notifications.py:807-824`; `tui_gateway/contracts/events.py:792-804`; consumed at `apps/desktop/electron/matrix/hermes-executor.ts:183-209` | Background processes only. A foreground `terminal` call has no live chunks |
| Every step, with command, file and result | Hermes `tool.start` (stable id, `context`, full `args`) and `tool.complete` (`result`, `duration_s`, `inline_diff`, `edit`, `summary`) | `tui_gateway/tool_progress.py:398-407,432-470`; `tui_gateway/contracts/events.py:401-415,457-471` | Reaches Electron main on a Mac (`apps/desktop/electron/matrix/hermes-turn.ts:1102-1114`) and the cloud controller (`P:client/packages/cloud-controller/src/executor/hermes-control.ts:855-866`) |
| What the window is allowed to see of those steps | `MatrixHermesActivityProjection`: 12 tools, a fixed label, 160 characters of `context`; arguments and results are held back on purpose | `apps/desktop/electron/matrix/hermes-turn.ts:62-67,75-93,100`; `apps/desktop/shared/matrix-hermes-activity.ts:1-8` | This is the narrowing slice 1 widens, for the owner's own window only |
| Step list for cloud agents | The working line: activity category (`web`, `read`, `write`, `run`, …), plan items, narration. By contract never a tool name, argument or result | `apps/desktop/shared/matrix-progress-marker.ts:108-120`; `shared/matrix-status-line-copy.ts:36-48`; `shared/matrix-progress-line.ts:390-395,419` | In the room now |
| Tool lines in chat (#338) | Hermes gateway text lines: emoji, tool, 40-character preview; a terminal command as a one-line code block | `docs/matrix-tool-progress-visible-1211.md`; `apps/desktop/shared/matrix-turn-style.ts:35`; `gateway/run_turn_progress.py:268-289`; `gateway/display_config.py:17-18` | In the room now, as ordinary `m.text` with no marker, so not safely machine-readable |
| Diff and tool-row rendering | Upstream Hermes Desktop components | `apps/desktop/src/components/chat/diff-lines.tsx`; `src/components/assistant-ui/tool/`; `src/store/tool-diffs.ts` | In the bundle, unused by the Matrix shell |
| Web preview, documents | Preview offer, document and browser tabs | `apps/desktop/electron/matrix/workbench-preview.ts`; `workbench.tsx:913-975` | Stay as they are |
| Bot Desktop still frame | `display.thumbnail` (one JPEG, suppressed while a human holds control) | `tui_gateway/methods_display.py:60-78` | Needs the Bot Desktop too |
| Agent screenshots | `browser_vision` returns a `screenshot_path` | `tools/browser_tool.py:583` | Only when the agent chooses to look |
| Secret redaction | `redact_sensitive_text` | `agent/redact.py:913` | Used for narration, not for tool results |
| Work: agent browser with control | CDP screencast stream, "Take control / Release control", control arbitration | `W:apps/web/src/browser/ServerBrowserSurface.tsx:796`; `W:apps/server/src/preview/ServerBrowser.ts:223-225,2297-2310`; `ServerBrowserStream.ts:30`; `SessionControl.ts:26` | Complete, inside Work's own right panel |
| Work: terminals, diffs, files | PTY manager, output protocol, diff and file panels | `W:apps/server/src/terminal/Manager.ts`, `OutputProtocol.ts`; `W:apps/web/src/components/DiffPanel.tsx`, `RightPanelTabs.tsx`, `ThreadTerminalDrawer.tsx` | Complete, inside Work |

Work is shown in Desktop as the real T3 web UI in a native view with its own right panel
(`docs/work-panel-layout-1125.md`). **Work already is an agent computer.** Desktop should not rebuild it or
mirror its streams.

### 2.2 How others do it

| Product | What the owner sees | Take from it |
|---|---|---|
| Devin ([session tools](https://docs.devin.ai/work-with-devin/devin-session-tools), [interactive browser](https://docs.devin.ai/product-guides/interactive-browser)) | Shell, IDE and Browser tabs feeding one Progress view; choosing a step shows its commands, edits and browser activity | One step list drives one stage. This is the shape recommended here |
| Manus ([take over](https://help.manus.im/en/articles/11711218-how-can-i-take-over-manus-browser-or-vs-code), [cloud browser](https://manus.im/docs/features/cloud-browser)) | The agent's computer beside the chat; take over the browser for a CAPTCHA or code; trace steps afterwards | Take over is for verification moments only, as our Screen already does |
| ChatGPT agent ([launch post](https://openai.com/index/introducing-chatgpt-agent/), [help](https://help.openai.com/en/articles/11752874-chatgpt-agent)) | A virtual computer with a visual browser and a terminal; "Take over browser"; no screenshots are captured while the person is in control | Same privacy rule we already have in `display.thumbnail`. The help page now says the product is no longer available |
| Claude computer use ([tool docs](https://platform.claude.com/docs/en/agents-and-tools/tool-use/computer-use-tool)) | Reference implementation: a container desktop with a web viewer and an agent loop | Same architecture as our Bot Desktop; nothing more to adopt |

| Viewer | Licence | Decision |
|---|---|---|
| [xterm.js](https://github.com/xtermjs/xterm.js) `@xterm/xterm` ^6 | MIT | Already a dependency (`apps/desktop/package.json:95`). Use it |
| [noVNC](https://github.com/novnc/noVNC) 1.7.0 | MPL-2.0, unmodified and pinned | Already a dependency (`package.json:75`). Keep |
| [asciinema-player](https://docs.asciinema.org/manual/player/) | Apache-2.0 | Only if replay is ever wanted. Not adopted |
| Chrome DevTools `Page.startScreencast` | Protocol, no licence | Work already uses it. A candidate for a live local browser later; not in slice 1 |
| Hermes Desktop tool rows and diff lines | Inherited Hermes Agent code, MIT (`NOTICE`, `LICENSES/Hermes-Agent-MIT.txt`) | Reuse for file diffs |

No new dependency is needed for any slice below.

### 2.3 The thin custom gap

1. **One bounded projection, native side.** A small module that turns `tool.start`, `tool.complete` and
   `agent.terminal.output` into steps for the owner's own window: tool name, Hermes's `context`, state,
   duration, and for the current stage a capped command, output tail or diff. It is the existing
   `MatrixHermesActivityProjection` with wider, still fixed, limits. It lives in `apps/desktop/shared/`
   so the cloud controller, which builds from this repo's public pin, can reuse it in slice 2.
2. **One native store with read and subscribe**, copied from the shape of `MatrixTerminals`
   (`electron/matrix/terminals.ts`), so output never rides in the app snapshot.
3. **One tab**: step list, stage, and the existing noVNC pane and xterm pane mounted inside it.
4. **Slice 2 only:** one new operation on the existing owner-screen hub socket that streams the same
   projection for a cloud agent.

Everything else is configuration or reuse. No new protocol family, no recording, no replay store.

## 3. What the pane shows and when

One workbench tab, **Computer**, replaces **Screen**. Two parts: a step list and a stage. The stage follows
the newest step until the owner picks an older one; picking the newest returns to following.

| Agent is doing | Stage shows | Mac agent (Hermes on this Mac) | Cloud agent (executor) |
|---|---|---|---|
| Terminal command | Read-only xterm: the command, then its output | Slice 1. Command at start, output when the command ends. Background tasks stream live | Slice 1: step row only ("Running a task…"). Slice 2: command and output |
| File edit or write | Path and diff | Slice 1 (`inline_diff`, `edit`) | Slice 2 |
| File read or search | Path or query as a row, no stage change | Slice 1 | Slice 2 |
| Browser, headed | Live noVNC with Take over / Hand back | Not applicable | Slice 1 (existing Screen, when the Bot Desktop runs) |
| Browser, headless | Row with the page address; a still frame when one exists | Slice 1: row only | Slice 1: coarse row. Still frames are slice 3 |
| Thinking, between steps | Last stage stays, list shows the working line | Slice 1 | Slice 1 |
| Plan (todo tool) | Plan items at the top of the list | Slice 1 | Slice 1 (already in the working line) |

**Step list and the chat.** Steps are the same events as the chat's tool progress, in the same order. Watch
on the chat's working line opens the tab on the current step. Slice 1 adds no new chat rows.

**Opening.** On demand only, as the owner ruled on 2026-12-07. The change is that Watch is offered whenever
the agent is working, not only when its browser runs. See decision D1.

**Empty states.**

| Situation | Pane |
|---|---|
| Agent idle, a turn finished in this session | Last turn's steps stay, marked finished. The stage shows the last step |
| Agent idle, nothing in memory | One line saying the agent's work shows here while it works. No spinner, no fake screen |
| Cloud agent working, no Bot Desktop, before slice 2 | Coarse step list; a stage line saying terminal and files for cloud agents are not shown yet |
| Stream lost or refused | Existing Screen states (Reconnect, owner only, unavailable) unchanged |

**Local and cloud, and Work.**

| | Mac agent | Cloud agent | Work thread |
|---|---|---|---|
| Source of steps | Hermes gateway on this Mac, already in Electron main | Slice 1: the room's working line. Slice 2: controller over the device hub | Work's own UI |
| Leaves the Mac or the cloud | No | Slice 2: to the owner's signed-in device only | No |
| Browser | Headless; rows only | Live when the Bot Desktop runs | Work's preview pane with Take control |
| Terminal | Read-only | Read-only (slice 2) | Work's own terminals |
| Desktop work needed | Slice 1 | Slices 1 and 2 | None. No Computer tab in Work |

## 4. Data path and trust

| Stream | Path | Auth | Stored | In Matrix |
|---|---|---|---|---|
| Mac steps, command, output, diffs | Hermes gateway (loopback) → Electron main → IPC to the owner's window | Existing IPC sender and room-scope checks; foreign sessions are dropped (as tested in `apps/desktop/electron/matrix/hermes-executor.test.ts:186-197`) | Memory only, bounded, cleared on sign-out, account switch and quit | No |
| Cloud coarse steps (slice 1) | Working line already in the room | Room membership, `owner_private` marker | As today | Yes, as today. No new content |
| Cloud steps, command, output, diffs (slice 2) | Hermes → cloud controller → device hub → Electron main → window | Same as the Screen: the owner's Matrix/MAS device token in the first frame, owner and agent binding checked by hub and controller, token stays in main | Controller keeps the current turn in memory only | No |
| Cloud browser | Existing RFB tunnel | Existing single-use ticket and control lease | No | No |

Rules the build must keep:

- **Owner only.** The tab exists only in the owner's private chat with the agent, as the Screen does. Never
  in company or shared rooms, never for other members.
- **Never in the room.** Commands, output, diffs and frames are not posted as Matrix events. New assistant
  rooms are plain by default (`docs/web-typing-and-agent-screen-1206.md`), so anything posted there is
  stored readable on the homeserver and synced to every device. The hub tunnel is TLS to Atum
  infrastructure that already runs the agent, so it adds no new party. It is not end-to-end encrypted, and
  the plan does not claim it is.
- **Read-only terminal.** stdin stays disabled (`terminal.tsx:62`). No slice lets the owner type into the
  agent's terminal. To redirect the agent the owner uses chat or Stop.
- **Browser control is unchanged.** Take over and Hand back keep the existing lease and revision checks.
  No frames are taken while the owner is in control.
- **Bounded and ephemeral.** Fixed caps per step and per turn (proposed: 200 steps, 64 KB output tail per
  step, 256 KB of diff per turn), set in the shared projection. Nothing is written to disk.
- **Secrets.** Terminal output can contain a secret the agent printed. On the Mac it stays in the owner's
  own window. In slice 2 the controller redacts before sending. This widens what the window sees compared
  with the earlier rule in `shared/matrix-hermes-activity.ts:1-8`; that is decision D2.
- **Stop is unaffected.** Display failure never changes a turn, as today.

## 5. Slices

| # | Slice | Repo | Depends on | Acceptance | Risks |
|---|---|---|---|---|---|
| 1 | **Computer tab.** Screen becomes Computer. Shared projection, native store, step list, stage (xterm, diff, existing noVNC). Mac agents: steps, terminal, files. Cloud agents: existing Screen plus coarse steps. Watch offered on every working turn. Empty states. Agent background-task tabs fold into it | Desktop | Owner go on D1 to D3. Copy authored first (five locales) | See 5.1 | `app.tsx` and `workbench.tsx` are large and busy: one lane owns them. Foreground output appears only when a command ends. Cloud view is coarse until slice 2 |
| 2 | **Cloud activity stream.** One `activity` operation on the owner-screen socket; controller runs the slice 1 projection with redaction and a per-turn memory buffer; Desktop feeds the same store | Platform (controller, hub, contract pack), small Desktop adapter | Slice 1's shared projection file merged; Platform re-pin; D2 | Cloud agent's command, output tail and diff show in the tab within two seconds; a foreign owner, a company member and a wrong device are refused (same admission vectors as the Screen); nothing appears in the room; controller memory bounded | Hub upgrade budget is shared (ten per minute per IP, `apps/desktop/src/matrix/agent-screen/use-status.ts:7`): reuse the watch socket rather than a second one. Contract change needs a spec pack bump |
| 3 | **Cloud browser when no Bot Desktop runs.** Still frame per browser step, or widen the canary (D5) | Platform, Desktop | Slice 2 | A headless browsing step shows a frame under two seconds old, or the live Screen | Widening the canary costs memory (3 GiB gate) and money: owner call |
| 4 | **Live output for foreground commands.** Stream chunks while a `terminal` call runs | Hermes core in this repo; check upstream first | Slice 1 | Output of a long command appears while it runs | Touches the Hermes fork; prefer catching up to upstream over a patch |
| 5 | **Phone.** Export the tab's words and states | Desktop export, atum-app | Slices 1 and 2 | Phone shows the same states | Small screen: step list only is a likely first cut |

Work needs no slice. Slices 3 to 5 are listed so they are not lost; none is designed further here.

### 5.1 Slice 1 acceptance

- A Mac agent runs a terminal command: a step row appears within one second, the stage shows the command,
  and the output tail appears when it ends. A background task streams live in the same stage.
- A Mac agent edits a file: the row names the file and the stage shows the diff.
- A cloud agent works: the list shows its working-line steps and plan; the stage shows the live Screen when
  `running` is true, and otherwise the "not shown yet" line. The pane is never an unexplained blank.
- Idle: the last turn's steps stay until the next turn, sign-out or quit.
- Watch appears on every working turn and is the only way the tab opens. A closed tab stays closed.
- Nothing new is sent to any room or server. The renderer receives only the bounded projection. Events
  from another session or room never reach the window. Sign-out clears the store.
- Typing in the terminal stage does nothing. Take over and Hand back behave as before.
- All five locales. No new npm dependency. Desktop typecheck, lint, focused Vitest and the public guard pass.

### 5.2 Build order for slice 1

1. Lock the copy first: tab name, Watch, empty states and stage labels, in five locales.
2. One build lane owns `workbench.tsx`, `app.tsx`, `agent-screen/`, `terminal.tsx`, the new shared
   projection and the native store. These files overlap, so the UI and the plumbing are not split.
3. One cross-family review in a fresh task. Model routing follows the coordinator's playbook.

## 6. Open decisions for the owner

| # | Decision | Recommendation |
|---|---|---|
| D1 | Should the pane open by itself when the agent works? | **No.** Keep the 2026-12-07 ruling. Offer Watch on every working turn instead of only browser turns, so there is always something to open |
| D2 | May the owner's own window show real commands, output and diffs? Today they are held back on purpose | **Yes, for the owner's own window only.** Without it the pane cannot show terminal work. Never in the room; memory only; redacted when it leaves the cloud |
| D3 | Name of the tab | **Computer**, replacing Screen, with the final words set by the copy pass |
| D4 | May the owner type into the agent's terminal? | **No.** Read-only. Chat and Stop redirect the agent. Browser take over stays |
| D5 | Cloud browser when no Bot Desktop runs: still frames, or turn the Bot Desktop on for everyone | **Still frames (slice 3).** Turning the Bot Desktop on for all agents needs 3 GiB each and is new spend, so it needs an explicit yes |
| D6 | Order | **Slice 1, then slice 2 straight after.** If most of the agents the owner watches are cloud agents, start slice 2 as soon as slice 1's shared projection file is merged, so both land in one release |
| D7 | Keep or replay past turns | **Last turn in memory only.** No recording or replay |
| D8 | Company and shared rooms | **Not shown.** Owner's private chat with the agent only |
| D9 | Work | **No Desktop work.** Work's own right panel is its computer |

## 7. Known limits of this plan

- Whether the cloud sandbox wires `agent.terminal.output` to the controller was not checked; slice 2 must
  confirm it or fall back to output at completion.
- Platform and Work were read from local clones at the commits named in section 1, not from a fresh fetch.
- The caps in section 4 are proposals, not measured.
- The owner's mix of Mac and cloud agents is unknown, which is why D6 is conditional.
