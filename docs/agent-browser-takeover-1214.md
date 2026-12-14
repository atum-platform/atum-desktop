# Agent browser takeover review, 2026-12-14

REQ-AGENT-BROWSER-TAKEOVER-01. Local review of 6c6ee0b7. The desktop uses
the native Matrix account refresh, the existing display controller and noVNC.
There are no controller changes or new settings.

- A chat click gets a unique request number even after consumption. Browser
  focus advances independently of earlier Desk clicks. A second request can
  return from Terminal and acquire again. Ordinary turns do not open the tab.
- The room probe keeps its last successful result through a transient error.
  Changing the account, device, room or agent retires that proof. Explicit
  revocation removes the cached transport and cancels stale takeover intent.
- Hand back disables input and remote resizing immediately. The controller
  downgrades the open stream in place. A lost stream gets a single Watch
  attachment after confirmation. An idle open that still reports stopped
  returns to polling without dialing a stream.
- Each canvas has its own resize observer and paste listener. Hidden, zero-size
  and small hosts only scale the viewport. A visible controller can resize
  after a drag settles. Watch never requests a remote resize.
- Main checks the current Matrix user, device and access token when each socket
  opens. One RPC retry follows a 4401. A stream waits for refresh before
  notifying the pane. Two automatic retries are allowed across short-lived
  handshakes. A stable stream or manual reconnect starts a fresh budget.

Regression coverage includes a second chat takeover, explicit revocation,
scope re-entry, idle start, hidden canvas dimensions, lost and retained
handback streams, device changes during dial and repeated 4401 responses.
Local desktop tests, typecheck and lint passed during review. The final
commit also requires the public guard and a repeat of the focused checks.
The tests use simulated controller and RFB connections. Live viewport fit
and end-to-end latency still need installed-app acceptance.
