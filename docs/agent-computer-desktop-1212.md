# Agent Computer in Desktop, 2026-12-12

Local implementation checkpoint for the first cloud slice. Production activation and installed-app acceptance remain open.

## Owner experience

Watch opens Computer on demand from the working line in the owner's private chat. No running browser is required. Closing it ends the subscription, and the next turn cannot reopen it. An open tab follows the next confirmed owner event, clearing the prior command before it changes over. A terminal step shows the agent's command, then its completed output, exit code when present and any truncation indicator. The output uses a dedicated read-only xterm. There is no input, history list or live foreground output.

A running browser remains available through the existing Screen viewer and its control lease. Stop and View running task keep their previous behavior. A Mac answering a cloud-roster agent uses the unsupported-route line, including while it holds the answering role. There is no change to the Mac Hermes process. The five locale tables live in the shared Computer copy module.

## Data and access

- The main process resolves the room agent and effective placement for the watch and rechecks on snapshot publication, frame delivery and native read. It verifies the owner window and main frame, account generation, Matrix user and device, current room, joined private pair with full membership, role, principal and exact owner event and thread. The managed signup room additionally requires the current roster's precise room ID. Company and app rooms are excluded. Pending, redacted, unproven and history-focused messages cannot select a prior command.
- Each cloud watch uses one JSON socket at the existing device hub's /v1/activity path. Native credentials accompany the first frame only. The request includes the Matrix device ID, both principals, room, explicit thread (empty on the main timeline) and owner event ID. The controller independently authorizes the owner and room. Screen tickets and browser control do not enter this stream.
- Only a turn control for the requested event establishes a stamp. It contains a lowercase SHA-256 instance fingerprint, decimal authority epoch, admission ID and positive execution generation. A tool must match the whole stamp and advance the sequence. A gap clears the stage until another proved turn control. Disconnection clears content. A replacement event requires a fresh socket.
- The one-step native buffer is memory-only. Command and output are independently capped at 64 KiB UTF-8. Changes notify the window without content and a fresh bound read fetches the step. Closing, navigation, renderer loss, sign-out, account or binding changes and quit discard the buffer. The stage is never registered as a terminal reader or posted into Matrix. The regular Hermes activity projection omits terminal and execute_code context, which can contain the full command. Other tool previews retain their bounds.
- The host must force Hermes redaction before the text leaves the sandbox. Desktop accepts only the closed activity schema. It cannot establish whether a producer has actually redacted arbitrary strings. The tunnel is not end-to-end encrypted.

## Computer tab reliability review, 2026-12-14

Computer defaults to Browser when display transport is available. Selecting Terminal starts the activity watch. Returning to Browser, including through Open computer or Take control, closes it. Without display transport, Computer opens Terminal directly.

The activity handshake must receive a turn or unavailable response within 27 seconds. Socket open and early tool frames leave that deadline in place. After the reply there is no idle timeout. Disconnected watches retry after 1.5, 3, 6 and then 12 seconds per attempt. Reconnect, window focus and online events retry immediately.

Desktop and browser-client share the display reducer. A 4401 drops the session and permits two automatic watch retries without an intervening status request. Repeated refusals stop at an enabled Reconnect. Desktop keeps release controls available for a known human holder even if the new watch fails. Hand back during an in-flight reconnect waits for the controller slot and uses the lease revision visible at the click. The controller still checks ownership and revision. Force release sends no chat continuation.

Local review covered the activity deadline, idle sockets, browser selection, retry limits and disconnected handback with simulated display sessions. The browser-client check passed, including its proof tests and build. Installed-app and production acceptance remain open.

## Local verification and remaining evidence

The Desktop typecheck, import boundary, lint (warnings remain), 504 focused native and UI cases and five selected app Watch/Stop cases passed. Checks exercise the native WebSocket client against loopback, the real activity projection and snapshot encoder, delayed reads, sender and membership changes, stamp and sequence handling, queued turns, reconnect boundaries, the read-back fence, browser controls and five locales. A separate local check replayed all five versioned cloud execution v2.4 activity fixtures through the same client. The outgoing JSON matched the request fixture and all four incoming frame projections matched. No private fixture data was copied into this repository.

Assembly still needs the controller and in-sandbox reader. Verify forced command and output masking with ordinary redaction disabled, exact sender and admission resolution on compressed sessions, and the two-second target on a live non-canary owner DM without a Screen. This checkpoint includes no deployment, packaging or hosted checks.
