# Browser client

Browser-local Matrix client using matrix-js-sdk and the crypto WASM package.

Run `npm run typecheck`, `npm test` and `npm run build` in this workspace.
The proof helpers use disposable local services; private operational acceptance
receipts and machine-specific setup are excluded from this public projection.
A local test pass does not assert production authorization or deployment.

## Typing indicator

The encrypted room reader shows the native `m.typing` three-dot indicator below
the messages (`#typing-indicator`, a polite live region). The user IDs come from
the canonical SDK snapshot (`apps/desktop/shared/matrix-typing.ts`); the label
names one to three people, then "Several people are typing…". The dots stop
under `prefers-reduced-motion`. Room options show a quiet "· typing…" cue.

## Agent Screen (optional)

Set `displayUrl` (`wss://…/v1/display`) or `deviceHubUrl` (`wss://…/v1`, which
gains `/display`) in `runtime-config.json` to let the owner watch and take over
the selected cloud agent's browser (cloud-execution/2.3). Launch mode accepts
`wss:` only; proof mode also accepts a loopback `ws://127.0.0.1:<port>` or
`ws://localhost:<port>` hub. The Screen needs the account grant (`domain`).
Without either key, nothing changes.

- The page reuses desktop's wire schemas, transport seam, reducer and copy
  (`apps/desktop/shared/matrix-agent-screen*.ts`,
  `apps/desktop/src/matrix/agent-screen/{transport,connection}.ts`).
- Each WebSocket sends the owner's own Matrix/MAS access token and owner
  principal in its first JSON frame, as desktop main does. The RFB stream sends
  `{ op: "redeem", accessToken, ticket }`, then binary frames go to noVNC.
- noVNC 1.7.0 (MPL-2.0, unmodified) is built to `dist/novnc.js` and loaded only
  when a Screen opens. Serve it as `text/javascript`. Its banner carries the
  MIT notice of the pako noVNC vendors.
- Leaving during Take over (agent switch, Close, sign-out, page hide) never
  strands the agent: a control lease that no stream redeemed is released with a
  revision-checked `release`; a redeemed stream hands back by its clean close.
- Hand back and continue reads the ask from the agent's bound private room,
  plain (the default) or encrypted; the room picker offers that room.
- Hosts must allow the display origin in `connect-src` and `data:` in `img-src`
  (the remote cursor). `serve.mjs` does this for the local proof.
- Keyboard: while in control, noVNC receives every key. Shift+Esc moves focus
  back to the Screen's buttons.
