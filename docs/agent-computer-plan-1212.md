# Agent Computer pane: plan (2026-12-12, revision 2)

**Status: plan only. Nothing is built until the owner has seen this.**

Owner, 2026-12-09: "the agent browser - i never see it do anything... perhaps when agent is doing terminal
work, it could display on the agent browser/ computer? I think we look into it first". Owner go for a plan,
2026-12-12: "go".

Request state: **not started** (this plan is the only output). Branch `docs/agent-computer-plan`.
Revision 1 (`b0ae5424`) got a cross-family review: HOLD, four P1s. This revision resolves them (section 2).

## 1. Summary

The Screen tab shows one thing only: the cloud agent's X11 desktop over noVNC, which exists only when the
agent drives a headed Chromium on a sandbox labelled `atum.bot-desktop-canary=1`. Source cannot tell which
of two things the owner saw: no Bot Desktop at all, so Watch was never offered, or an open Screen that sat
idle. Either way, terminal commands, file edits and headless browsing never reach that tab.

The plan is to turn the Screen tab into one **Computer** tab. The first slice is deliberately small:
**one terminal command and its completed output, shown on the route the owner's agent actually runs on.**
A step list, files, diffs and live output follow in later slices.

Two things changed from revision 1:

- **The route decides the first slice.** An agent on S2 cloud and an agent on this Mac need different
  plumbing. A Mac-only first slice would leave an S2 agent's commands invisible, so decision D6 now asks
  which route the owner's agents run on.
- **Real commands and output reach the window only through a bounded, owner-only read** (section 5.2),
  never through the app snapshot, and only after Hermes's own redactor has run.

What was read: Desktop `origin/main` `d25e123c` plus this branch; Platform `origin/main` `ef96158e3`
(fetched 2026-12-12), whose client pin is Desktop `334120dc` (0.20.75) plus the Platform overlay
(`P:client/client-source.lock`); Work `origin/main` `2eba331ee0` (fetched; no Work change is proposed and
it was not re-read). **Nothing was exercised live**: no controller, hub, sandbox or agent. Section 8 lists
what that leaves unverified.

## 2. R2 changes

How each review finding was resolved. Every citation below was opened and checked in this revision.

| # | Finding | Resolution | Checked in code |
|---|---|---|---|
| P1.1 | Wrong cloud event source | The cloud source is now the agent container's **native Hermes gateway session**, not the controller session. An owner DM is admitted by `_admit_native`, which registers a live session whose source carries the room (`gateway/session_authority.py:659-669`, `:297-309`); the turn publishes `tool.start` and `tool.complete` on that session's event stream (`gateway/run_turn_progress.py:852,870`; same in the deployed overlay, `P:client/gateway/run_turn_progress.py:879,899`). The reader is the existing `session.events.since` (`gateway/session_controls.py:682-688`, needs `session:read`), present at the deployed pin. Section 3.2 lists the exact fields a native Matrix turn carries; diffs, durations and live chunks are **not** among them | Yes, in source. Not traced live |
| P1.2 | Watch-socket reuse fails when there is no Screen | Activity gets **its own operation, path and framing** (section 5.1): JSON text frames only, no ticket, no redeem, no lease, no display. It reuses the hub's token check and the controller's owner, agent and private-room check (`P:client/packages/cloud-controller/src/display/server.ts:21-27,96-108`), and the sandbox resolver with its canary-label test made optional (`P:client/packages/cloud-sandbox/host/native_display.py:47-51`). Acceptance is a real terminal command from a non-canary agent with no Screen open | Yes, in source |
| P1.3 | Desktop alone cannot deliver an ordered cloud step list | Dropped. The Matrix plugin keeps only the newest pending update in a 3-second window and stops at 47 revisions (`plugins/platforms/matrix/presentation.py:279-294`), and Desktop shows one line that is removed at turn end (`apps/desktop/shared/matrix-progress-line.ts:17-21`). The pane no longer reads the room at all. Slice 1 is one command plus its completed output on the watched route; the ordered list comes from the event stream in slice 2. #338's chat lines stay as they are and are never parsed. The privacy promise is now "**the pane publishes no additional room content**" | Yes |
| P1.4 | D2 needs an enforceable owner-window boundary | Section 5.2: a separate native store with its own read and subscribe, never the activity callback (`apps/desktop/electron/matrix/main.ts:17558-17563` copies into the app snapshot); the Screen's sender and private-DM checks (`main.ts:20342-20360`); a binding of account generation, device, room, agent and invocation, revoked on change; tests for a third member and for an account switch in flight; Hermes's command-aware redaction before anything leaves the Hermes process; and the read-back fence. Revision 1's claim that tool results are not redacted was wrong and is corrected in 3.1 | Yes |

P2s applied: D1, D3, D4, D7, D8, D9 kept; "View running task" stays, including after the chat turn ends
(`apps/desktop/electron/matrix/hermes-executor.test.ts:179-197`); D5 deferred until after the terminal
proof and reduced to showing an existing `browser_vision` frame with its age; live output can move ahead of
the step list (section 6); wording fixed (the two blank-Screen causes; the local projection's limit is 12
**rows**; concurrent calls are correlated by Hermes tool ID).

## 3. Adopt-first inventory

Paths without a prefix are in this repo. `P:` is atum-platform, `W:` is atum-work.

### 3.1 What we already have

| Need | Already exists | Where | State today |
|---|---|---|---|
| Live cloud browser, take over, hand back | noVNC viewer, lease reducer, owner-only hub tunnel | `apps/desktop/src/matrix/agent-screen/pane.tsx`; contract `apps/desktop/docs/agent-browser-screen-1128.md`; `P:client/packages/cloud-controller/src/display/protocol.ts:10-12` | Works, only with a running Bot Desktop. Unchanged by this plan |
| Why the Screen can be absent | Display resolves only for a container labelled canary | `P:client/packages/cloud-sandbox/host/native_display.py:47-51` | Canary only |
| Watch | Offered when the Screen is shown, running and eligible | `apps/desktop/src/matrix/app.tsx:10579`; owner ruling `docs/bot-screen-on-demand-1207.md` | On demand |
| **Cloud: every tool call of an owner DM turn** | Native gateway session event stream: `tool.start`, `tool.complete`, ordered by sequence, each with a stable tool ID | `gateway/run_turn_progress.py:44-71,852,870`; `gateway/run_turn_runner.py:187-201`; `gateway/session_events.py:38-90` | Published today on every native turn. Nobody outside the sandbox reads it |
| **Cloud: permission-checked reader** | `session.events.since` (replay by epoch and sequence), `session:read` capability | `gateway/session_controls.py:682-688`; `gateway/session_authority.py:213-249`; ring of 512 events or 4 MB per session, `tui_gateway/event_replay.py:30-36` | In the deployed pin |
| **Cloud: room to session** | `find_session_by_origin(platform, chat_id, user_id)` | `hermes_state_sessions.py:435-465` | Exists as a store method. No RPC verb returns a session by room (`session.list` has no room field, `gateway/session_controls.py:514-560`) |
| **Cloud: reach the gateway in the sandbox** | Controller execs a small guest script in the agent's container, mints a 30-second gateway ticket and tunnels the gateway socket | `P:client/packages/cloud-controller/src/display/native.ts:16-51,81-119`; `hermes_cli/gateway_client.py:226-259,263` | Used by the Screen today |
| **Cloud: who may watch** | Token to Matrix device; owner principal; agent's own room record; room must be `owner_dm` with exactly the owner and the agent | `P:client/packages/cloud-controller/src/display/server.ts:21-27,96-108` | Used by the Screen today |
| Mac: every tool call | `tool.start` and `tool.complete` already reach Electron main | `apps/desktop/electron/matrix/hermes-turn.ts:1102-1114` | Narrowed on purpose to a label (next row) |
| What the window may see today | `MatrixHermesActivityProjection`: 12 rows, a fixed label, 160 characters of detail. Completion is matched to the most recent running row of the same name, not by tool ID | `apps/desktop/electron/matrix/hermes-turn.ts:62-67,212`; `apps/desktop/shared/matrix-hermes-activity.ts:1-8` | Stays exactly as it is. It rides the app snapshot (`main.ts:17558-17563`), so it must not carry more |
| Read-only terminal view | xterm.js, stdin disabled, native backlog of 64 KB, read plus subscribe | `apps/desktop/src/matrix/terminal.tsx:62`; `apps/desktop/electron/matrix/terminals.ts:13-14,27` | Agent background tasks on this Mac, behind "View running task". Kept |
| Live process output | `agent.terminal.output`, `terminal.close` | `gateway/local_desktop_ui.py:125`; consumed at `apps/desktop/electron/matrix/hermes-executor.ts:183-209` | Background processes of a local desktop session only. A foreground `terminal` call has no live chunks on either route |
| **Secret redaction of terminal output** | `redact_terminal_output(output, command)`: command-aware, already applied to every foreground result before it is stored or published | `tools/terminal_tool_result.py:230-242`; `agent/redact.py:1199-1213` | In place. It follows the `security.redact_secrets` setting unless called with `force=True` (`gateway/run_notifications.py:1655-1656`) |
| Secret redaction of command text | `redact_sensitive_text(command, code_file=True)` | `tools/process_registry.py:2683-2684`; `agent/redact.py:913` | Applied to background-process results. **Not** applied to `tool.start` args (`gateway/session_tool_events.py:7-22`) |
| Tool lines in chat (#338) | Gateway text lines with a 40-character preview; a terminal command as a one-line code block | `gateway/run_turn_progress.py:268-289`; `docs/matrix-tool-progress-visible-1211.md` | In the room now as ordinary text. Kept, never parsed |
| Agent screenshot | `browser_vision` returns a `screenshot_path` | `tools/browser_tool.py:583` | Only when the agent chooses to look. Used by the deferred browser slice |
| Diff rendering | Upstream Hermes Desktop components | `apps/desktop/src/components/chat/diff-lines.tsx`; `src/store/tool-diffs.ts` | In the bundle; used from slice 2 |
| Work | Its own browser, terminals, diffs and files | `W:apps/web/src/browser/ServerBrowserSurface.tsx`; `W:apps/server/src/terminal/Manager.ts` | Complete inside Work. No Desktop work |

### 3.2 What a native Matrix turn publishes

From `gateway/run_turn_progress.py:44-71,845-876` and the deployed overlay copy
(`P:client/gateway/run_turn_progress.py:63-86,876-904`):

| Event | Carried on a native Matrix turn | Only on a local-viewer turn |
|---|---|---|
| `tool.start` | `tool_id`, `name`, `context` (80-character preview), `args` (bounded to 64 KB), `labels` | start time, edit snapshot |
| `tool.complete` | the same, plus `is_error` and `result` (text, bounded to 64 KB); `result_text` only under `/verbose` | `duration_s`, `inline_diff`, `todos` and `todo.updated` |
| Terminal chunks | none | `agent.terminal.output` for background processes |

So on S2 the pane can show a command (`args.command`) and its completed output and exit code (`result` is
the terminal tool's JSON, `tools/terminal_tool_result.py:258`). It cannot show a diff, a duration or live
output without a further gateway change. Those are later slices.

### 3.3 How others do it

| Product | What the owner sees | Take from it |
|---|---|---|
| Devin ([session tools](https://docs.devin.ai/work-with-devin/devin-session-tools)) | Shell, IDE and Browser tabs feeding one Progress view | One step list drives one stage: the shape slice 2 grows into |
| Manus ([take over](https://help.manus.im/en/articles/11711218-how-can-i-take-over-manus-browser-or-vs-code)) | The agent's computer beside the chat; take over for a CAPTCHA or code | Take over is for verification moments only, as our Screen does |
| ChatGPT agent ([launch post](https://openai.com/index/introducing-chatgpt-agent/)) | A virtual computer with a browser and a terminal; no screenshots while the person is in control | Same privacy rule we already have |

Viewers: [xterm.js](https://github.com/xtermjs/xterm.js) (MIT, `apps/desktop/package.json:95`) and
[noVNC](https://github.com/novnc/noVNC) (MPL-2.0, `package.json:75`) are already dependencies. **No new
dependency in any slice.** External behaviour is from public docs, not from use.

### 3.4 The thin custom gap

Slice 1 on S2 cloud:

1. **Sandbox resolver:** one parameter so the canary-label test applies to the Screen only
   (`native_display.py:47-51`). Everything else in `resolve` is reused as is.
2. **In-sandbox reader:** one more action in the existing guest script (`display/native.ts:16-51`). It finds
   the session with `find_session_by_origin`, polls `session.events.since` through the native gateway client,
   keeps only `terminal` tool events, redacts with Hermes's own functions and writes JSON lines. It runs
   inside the container, so unredacted text never leaves the sandbox. It needs no Hermes change and no
   re-pin: every function it calls is in the deployed pin.
3. **One `activity` operation** in the controller's display server and hub child, on its own path with its
   own schema (section 5.1), plus the contract-pack entry.
4. **Desktop:** one native store with read and subscribe, shaped like `MatrixTerminals`; one IPC registration
   beside the Screen's; a terminal stage in the tab.

Slice 1 on a Mac instead: item 4, plus a few lines in Hermes at the existing local-viewer enrichment seam
(`gateway/local_viewer_events.py:206-227`) to attach the redacted command and output. The redactor is
Python and Electron main cannot call it, so redaction has to happen in the Hermes process that produced the
text. Upstream should be checked for an equivalent field first; that was not done here.

No new protocol family, no recording, no replay store, no parsing of room messages.

## 4. What the pane shows

One workbench tab, **Computer**, replaces **Screen** (D3).

| Slice | Stage | List |
|---|---|---|
| 1 | The agent's latest terminal command in a read-only xterm, then its output and exit code when it ends. The existing noVNC Screen, unchanged, when a Bot Desktop runs; a small switch when both exist | None |
| 2 | The same, plus file edits as a diff | The turn's steps in order, from the event stream, matched by tool ID. Picking an older step shows it; picking the newest returns to following |
| later | Live output while a command runs; an existing browser frame with its age | Background tasks fold in |

**Opening.** On demand only (owner ruling 2026-12-07). Watch is offered whenever the agent is working, not
only when its browser runs (D1). A closed tab stays closed.

**"View running task" stays** as it is, including after the chat turn ends, because background output
continues past the turn.

**Empty states.**

| Situation | Pane |
|---|---|
| Agent working, no terminal command yet | One line saying the agent's terminal work shows here. No spinner, no fake screen |
| Command running | The command, and a line saying output appears when it finishes |
| Turn finished | The last command and output stay until the next turn, sign-out, account switch or quit |
| Access lost (room, account, device or agent changed) | Stage cleared, one line saying it is no longer available |
| Stream lost or refused | Reconnect, as the Screen does |
| Route not built yet (see D6) | One line saying terminal work for this kind of agent is not shown yet. Never an unexplained blank |

## 5. Data path and trust

### 5.1 Paths

| Stream | Path | Auth | Stored | In Matrix |
|---|---|---|---|---|
| S2 command and output (slice 1) | Native gateway session → in-sandbox reader (redacts) → controller → device hub → Electron main → window | The owner's Matrix/MAS device token in the first frame; owner principal, agent record and private-room check in the controller; token stays in main | Controller: nothing beyond the frame in transit. Hermes: its existing replay ring. Desktop main: memory, bounded | No additional room content |
| Mac command and output | Hermes gateway on this Mac (redacts) → Electron main → window | IPC sender and private-DM checks | Desktop main: memory, bounded | No additional room content |
| Cloud browser | Existing RFB tunnel, ticket and lease | Unchanged | No | No |

**The `activity` operation (S2).** A separate path beside `/v1/display` on the same hub and controller
socket (`P:client/packages/cloud-controller/src/device/hub-child.ts:261-274`, `display/server.ts:34-36`).
First frame: the token plus the owner and agent principals. After that the server sends JSON text frames
only: tool ID, state, redacted command, and on completion redacted output, exit code and a truncated flag.
There is no ticket, no redeem, no lease, no binary frame and no display lookup, so it works when no Screen
exists. Opened only while the tab is open; it counts against the same hub upgrade budget as the Screen
(`apps/desktop/src/matrix/agent-screen/use-status.ts:7`), so reconnects back off.

**Reading without side effects.** The reader polls `session.events.since` about once a second. That verb
only authorizes and reads the ring (`gateway/session_controls.py:682-688`); it attaches no viewer.
`session.resume` would attach one and is avoided until it is shown not to change where a Matrix turn's
approvals or replies go. Because the ring holds recent events, a Watch pressed mid-turn can still pick up
the running command, as long as the ring has not evicted it.

### 5.2 The owner-window boundary (D2)

These are requirements for the build, each with a test.

1. **Not through the snapshot.** The activity callback copies its payload into invocation state and
   publishes it in the app snapshot (`apps/desktop/electron/matrix/main.ts:17558-17563`). Commands and
   output never use it. `MatrixHermesActivityProjection` keeps its 12 rows and 160 characters.
2. **A separate bounded read and subscribe**, registered beside the Screen's IPC and reusing its checks:
   the sender check (`requireMatrixCaller`, `main.ts:20343`), the account scope (`agentScreenScope`,
   `main.ts:2132-2136`) and the private-DM check (`isAssistantRoom`: joined, exactly the owner and the
   agent, full member list loaded; `apps/desktop/shared/matrix-assistant-room.ts:83-99`).
3. **Bound and revocable.** Each subscription is bound to account key and generation, Matrix device, room,
   agent principal, and the invocation (Mac) or gateway instance (S2, `display/owner-display.ts:18-22`).
   Every delivery rechecks the binding. When it changes, main drops the buffer, closes the subscription and
   tells the window to clear. The existing hook is the scope check in `publish` (`main.ts:7583-7586`). On
   S2 the controller reruns its room check (`display/server.ts:96-108`) before each batch and closes the
   stream if the room is no longer a two-member owner DM.
4. **Redacted before it leaves Hermes.** Output through `redact_terminal_output(output, command,
   force=True)` and command text through `redact_sensitive_text(command, force=True, code_file=True)`, the
   functions Hermes already uses (`tools/terminal_tool_result.py:234-242`, `tools/process_registry.py:2684`),
   forced so the pane does not depend on the `security.redact_secrets` setting. Diffs get the same pass
   when slice 2 adds them. On S2 this runs inside the sandbox; on a Mac inside the Hermes process.
5. **Read-back fence.** Hermes can ask to read the owner's in-app terminal, and main answers with
   `terminal.read.respond` (`apps/desktop/electron/matrix/hermes-turn.ts:856-895`, `main.ts:17408`,
   `terminals.ts:168-190`). The Computer stage is a separate store with no respond path and is never
   registered with `MatrixTerminals`, so a selected or historical step can never become Hermes input.
6. **Bounded and ephemeral.** One command and 64 KB of output in slice 1 (the existing terminal backlog
   cap). Memory only; cleared on sign-out, account switch and quit.
7. **Unchanged:** owner's private chat only, never company or shared rooms (D8); read-only terminal, no
   typing (D4); Take over and Hand back keep their lease; display failure never changes a turn.

Tests the build must add:

- A third member joins the room while output is in flight: no further frame is delivered, the buffer is
  cleared, the window shows the cleared state. On both routes.
- Account switch while output is in flight: a frame produced under one account generation is never
  delivered to the next, and the store is empty afterwards.
- A foreign session, a foreign room and a wrong device are refused (the Screen's admission vectors and
  `hermes-executor.test.ts:179-197`).
- A command and an output containing a token-shaped secret arrive masked, with `security.redact_secrets`
  off.
- With a step shown in the Computer stage, a `terminal.read.request` gets today's answer and never the
  stage's content.
- The app snapshot contains no command or output text.

The hub tunnel is TLS to Atum infrastructure that already runs the agent. It is not end-to-end encrypted,
and the plan does not claim it is.

## 6. Slices

| # | Slice | Repo | Depends on | Acceptance |
|---|---|---|---|---|
| 1 | **One command and its completed output, on the watched route.** Computer tab with a terminal stage, the boundary in 5.2, Watch on every working turn, empty states. S2: resolver parameter, in-sandbox reader, `activity` operation. Mac: redacted fields at the Hermes local-viewer seam | S2: Platform and Desktop. Mac: Desktop and Hermes in this repo | Owner go on D1, D2, D3, D6. Copy authored first (five locales) | Section 6.1 |
| 2 | **Step list and files.** Ordered steps by event sequence and tool ID; file edits as diffs (S2 needs the gateway to publish a diff on native turns) | Desktop, then Hermes or the Platform overlay | Slice 1 | Several commands in one turn show in order; concurrent calls of one tool pair correctly; a diff shows for an edit |
| 3 | **Live output for foreground commands** | Hermes; check upstream first | Slice 1 | Output of a long command appears while it runs |
| 4 | **Fold background-task tabs into the tab.** Until then "View running task" stays | Desktop | Slice 2 | Same output, one place |
| 5 | **Browser with no Bot Desktop** (D5): show an existing `browser_vision` frame with its age. No per-step capture | Platform, Desktop | Slice 1 | A frame the agent already took shows with its age |
| 6 | **The other route**, then **phone** | As slice 1; atum-app | Slice 1 | Same acceptance on that route |

If completed-only output does not let the owner follow long commands, slice 3 moves ahead of slice 2.
Work needs no slice. Slices 2 to 6 are listed so they are not lost; none is designed further here.

### 6.1 Slice 1 acceptance

On S2 cloud (if D6 says cloud):

- A **non-canary** S2 agent with **no Screen open** runs a real terminal command from an owner DM. The
  command shows in the tab within two seconds of starting, and its output and exit code within two seconds
  of finishing.
- A foreign owner, a company member and a wrong device are refused. A room with a third member is refused.
- Nothing new is posted to any room. Controller memory holds no output after the frame is sent.

On this Mac (if D6 says Mac): the same command and output, within one second.

On either route:

- Every test listed in 5.2 passes.
- Watch appears on every working turn and is the only way the tab opens. A closed tab stays closed.
- Typing in the terminal stage does nothing. Take over and Hand back behave as before. "View running task"
  behaves as before.
- The route not built shows its one-line empty state.
- Five locales. No new npm dependency. Typecheck, lint, focused tests and the public guard pass; Platform
  contract fixtures updated.

### 6.2 Build order for slice 1

1. Lock the copy first: tab name, Watch, empty states and stage labels, in five locales.
2. S2: one Platform lane (resolver parameter, reader, `activity` operation, contract pack) and one Desktop
   lane (store, IPC, stage). The frame schema is agreed before either starts. Mac: one lane.
3. One cross-family review in a fresh task. Model routing follows the coordinator's playbook.

## 7. Open decisions for the owner

| # | Decision | Recommendation |
|---|---|---|
| D1 | Should the pane open by itself when the agent works? | **No.** Keep the 2026-12-07 ruling. Offer Watch on every working turn |
| D2 | May the owner's own window show real commands and output? Today they are held back on purpose | **Yes, but only with the boundary in 5.2**: a separate owner-only read bound to account, device, room and agent; revoked when any of them changes; forced redaction before the text leaves Hermes; memory only; never in the room or the app snapshot. If that boundary is not wanted, the answer is no and the pane cannot show terminal work |
| D3 | Name of the tab | **Computer**, replacing Screen; final words from the copy pass |
| D4 | May the owner type into the agent's terminal? | **No.** Read-only. Chat and Stop redirect the agent. Browser take over stays |
| D5 | Browser when no Bot Desktop runs | **Deferred** until the terminal proof is live. Then show a frame the agent already took, with its age. Turning the Bot Desktop on for every agent needs 3 GiB each and is new spend, so it needs an explicit yes |
| D6 | **Which route do the agents you watch run on: this Mac, or S2 cloud?** Slice 1 is built for that route first | **Tell us the route, or let us read it.** The app's roster already records it (`apps/desktop/electron/matrix/cloud-agent-placement.ts:6-9`), so the coordinator can read it on the owner's Mac instead of asking. If it is S2, slice 1 is the cloud path (Platform and Desktop). If it is this Mac, slice 1 is Desktop plus a small Hermes change. If both, cloud first: agents the platform creates are placed there (`cloud-agent-placement.ts:78-84`), and a Mac-only slice would leave them invisible. The owner's actual mix was not checked |
| D7 | Keep or replay past turns | **Last command in memory only.** No recording or replay |
| D8 | Company and shared rooms | **Not shown.** Owner's private chat with the agent only |
| D9 | Work | **No Desktop work.** Work's own right panel is its computer |

## 8. Verified and not verified

Verified by reading source at the commits in section 1: every file and line cited in sections 2, 3 and 5.

Not verified live. Slice 1 starts by checking these on a real S2 agent, before any UI is built:

- That the deployed S2 image matches Platform `ef96158e3` and its client pin.
- That an owner DM turn on a non-canary container shows up in `session.events.since` with the fields in
  3.2, and that the guest script can mint a gateway ticket there. The Screen proves the ticket and tunnel
  path on canary containers only.
- That `find_session_by_origin` returns the session whose stream the turn publishes to after a compression
  (the turn publishes to the lineage root, `gateway/session_authority.py:271-278`).
- That a second process can read the agent's session store read-only while the gateway runs.
- Whether a gateway ticket can be minted with `session:read` only. If not, the reader simply calls no write
  verb, and it runs as the agent's own user inside the sandbox.
- That polling once a second is light enough, and how often the replay ring has already evicted a running
  command when Watch is pressed late.
- On a Mac: that the owner's chat turns are local-viewer turns, so the enrichment seam is the right place.
- Whether upstream Hermes already has a redacted tool-event field to adopt instead of the Mac-route patch.

Other limits: the hub's forwarding was read only in `hub-child.ts`; the caps in 5.2 are proposals, not
measured; the contract-pack change needs a version bump that was not sized here.
