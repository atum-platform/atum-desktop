# Web client: typing indicator and agent Screen (6 December)

Branch `feat/web-typing-and-agent-screen`. Scope: `packages/browser-client` only.

## What changed

1. **Typing indicator.** The encrypted room reader shows the native `m.typing`
   three-dot indicator under the messages. It is a polite live region that is
   hidden and empty when nobody is typing, when no room is open and after sign-out
   or page hide. It names one to three people ("Linh and Minh are typing…"), then
   "Several people are typing…". The dots stop under reduced motion. Room options
   gain a "· typing…" cue. Their values and the selector signature are unchanged.
2. **Agent Screen.** With `displayUrl` or `deviceHubUrl` set in
   `runtime-config.json`, an active account and Matrix device, and a cloud agent
   selected, a Screen section moves through these states: checking, available
   (Watch), watching, in control (Hand back or Hand back and continue), evicted
   or lost (Reconnect, Hand back (force)), and refusal copy for owner only,
   unavailable and stale revision. Sign-out, page hide, switching agent and
   Close all tear it down cleanly.

## Native and reuse inventory

| Need | Reused | Browser gap |
| --- | --- | --- |
| Typing user IDs | `apps/desktop/shared/matrix-typing.ts` through the SDK snapshot (`apps/desktop/src/matrix/sdk.ts:1463`) | none (`runtime.ts` passes `typing` through) |
| Typing label rules and words | `apps/desktop/src/matrix/typing-indicator.tsx:22-56`, `chat-copy.ts:66-68` | about 15 pure lines in `src/typing-indicator.ts`, because those modules depend on React and i18n |
| Wire schemas | `apps/desktop/shared/matrix-agent-screen.ts` | none |
| Transport and noVNC raw channel | `apps/desktop/src/matrix/agent-screen/transport.ts` (`createAgentScreenTransport`) | `createBrowserAgentScreenBridge`, the browser counterpart of `electron/matrix/agent-screen.ts`, which cannot be bundled because it imports Electron |
| Control state and eviction bound | `apps/desktop/src/matrix/agent-screen/connection.ts` (reducer) | `AgentScreenController`, a DOM-free port of `pane.tsx` effects |
| Copy | `apps/desktop/shared/matrix-agent-screen-copy.ts` | a few web-only strings (Watch, Close, checking, stale revision) |
| Ask event and roster row | `use-status.ts:93` `agentScreenAskEvent`, `cloud-handoff-owner.ts:122` `rosterUser` | small ports, because the sources are a React module and a private function |
| Private room and continuation | SDK commands `findAssistantRoom` and `sendAgentScreenContinuation` (`sdk.ts:3671,3707`) | two narrow methods on `startBrowserRuntime` |
| noVNC 1.7.0 | unmodified, pinned. Built to `dist/novnc.js` and loaded lazily as an external, like the crypto WASM | none |

## Decisions

- The redeem frame follows desktop's canonical wire and fixtures:
  `{ op: "redeem", accessToken, ticket }`. The hub checks the bound Matrix
  device, so the token is required.
- The token is the owner's own Matrix/MAS device token from `BoundDevice`, and
  the owner principal comes from `DomainGrant.principal()` (a new non-secret
  getter). Nothing is logged or rendered.
- The Screen binds to the agent's private room, found through the SDK's
  `findAssistantRoom`. Hand back and continue is offered only when that room is
  open in the reader and has a qualifying ask. Otherwise the button is Hand back,
  as on desktop. New assistant rooms are plain by default, so the reader offers
  the bound room in its picker (plain only when the SDK projects `plainAgent`)
  and reads its ask through `assistantRoomMessages` (`src/runtime.ts`): that
  exact joined room only; an encrypted one keeps the decrypted-encrypted-only
  rule.
- `displayUrl` without an account grant is rejected (`configuration_required`).
  It cannot authenticate, and failing closed avoids a silently hidden feature.
- The web uses an explicit Watch, so it never opens a stream by itself. After
  Watch, it re-attaches by itself, as desktop does: back to watch on a 4000
  eviction, and stopping at Reconnect after more than 3 evictions within 10 s
  (shared reducer).
- `serve.mjs` adds `/novnc.js`, the display origin to `connect-src`, and
  `img-src data:` for the remote cursor. Production hosts need the same.

## Round 2 (Sol R1 review fixes)

| Finding | Fix | Regression test |
| --- | --- | --- |
| P1 stale-revision recovery raced the generation and looped acquire at the old revision | `AgentScreenController.mint`: on `stale_revision`, in the same operation and generation, read fresh status, apply it, then retry once with the new revision (re-acquire only a lease the fresh status still says is ours; a Take over against a moved lease falls back to watch). A second refusal stops at Reconnect. | `agent-screen.test.ts` "Round 2": retries once at revision 2; does not loop (2 acquires per user action) |
| P1 a failed RFB handshake stranded `attaching` with Reconnect disabled | The controller listens for noVNC `disconnect` too, and keeps its own setup timeout (bridge deadline, `setupMs`) until RFB `connect`. One `end()` per attach preserves raw tunnel codes (4000 back to watch, 4401 refused redemption); a noVNC-only disconnect is treated as lost (Reconnect), never as a clean re-attach. | handshake failure after first frame; setup timeout |
| P1 switching agent or closing during Take over could strand the human lease | The bridge never aborts an in-flight control acquisition on `close()`; if it resolves after close it releases the lease. Unredeemed control grants are released on `close()`, and a control stream closed before redeeming its ticket releases its lease. The controller releases a grant it abandons before dialing. Every release is revision checked, fire and forget, bounded by the deadline. | agent switch during acquire; close between grant and redeem; redeemed stream hands back by clean close only |
| P1 Hand back and continue unreachable in default plain assistant rooms | See the private room decision above. | `runtime.test.ts` room filter; `agent-screen.test.ts` plain room Hand back and continue with the same transaction ID on retry |
| P2 4+ typers: visible names froze | Visible names and the spoken label are tracked separately; an unchanged label is not re-announced. | `typing-indicator.test.ts` |
| P2 noVNC not declared; pako notice missing | `@novnc/novnc` `1.7.0` in the package and its lockfile workspace entry (already hoisted at 1.7.0, so no install); the vendored pako MIT notice is in the `dist/novnc.js` banner with noVNC's MPL-2.0 line. | `bundle.test.ts` |

`apps/desktop/src/novnc.d.ts` gains the noVNC `disconnect` event typing (additive).

## Verification (local, macOS)

| Command | Result |
| --- | --- |
| `npm --prefix packages/browser-client run typecheck` | pass |
| `npm --prefix packages/browser-client run test` | pass: 17 files, 158 tests after Round 2 (147 in Round 1; was 15 files, 99 tests) |
| `npm --prefix packages/browser-client run test:proof` | pass: 7 tests |
| `npm --prefix packages/browser-client run build` | pass (`dist/novnc.js` ESM checked with `node --check`; banner carries noVNC MPL-2.0 and pako MIT) |
| `git diff --check` | clean |

No live hub or controller was exercised. A browser run against an opted-in
controller remains the rollout check.

## Follow-ups

- Production web host headers: allow the display origin in `connect-src` and
  `data:` in `img-src`.
- Vietnamese locale for the web page, which is English-only today.
  `matrixAgentScreenText` already has `vi`.
