# Recovering temporary app outages on desktop

The catalog can succeed while one or more chat bots report `unavailable`.
The desktop used to keep that answer until another manual catalog refresh or
a focus change after five minutes. A chat reply alone could not restore the
app's page list.

The main process now schedules one quiet catalog check for the whole account
after 5, 15, 30, 60 and 120 seconds between attempts. A longer server wait
takes precedence. Each check uses the existing focus revalidation path.
An unchanged or failed read leaves the last catalog on screen. A changed
answer goes through the usual account, version, consent and view checks.
The timer stops on recovery, reset or exhaustion. A manual refresh replaces
the pending timer. Paused bots do not start this sequence.

On the panel home screen, Retry asks for a fresh catalog when the app is
unavailable. It stays disabled during a pending read. A menu failure on a
healthy app still retries only the menu. Guest Bot API rooms keep their
normal page access. Apps requiring a connection continue to offer Connect.
Recovering an unavailable bot leaves the user at the list even when the app
declares a default page. No app-specific rules or strings are needed.

## Verification

From `apps/desktop`, run
`vitest run --project electron electron/matrix/app-workspace.test.ts`.
The recovery cases cover an offline check followed by an unchanged response
and recovery, bounded delays, rate limiting, manual refresh, a paused bot
and a switch of accounts during a check.

Run `vitest run --project ui src/matrix/app-bots` for panel coverage,
including duplicate clicks, failed reads, guest recovery, unmounting,
and automatic recovery without opening a default page.

For installed verification, use a test catalog with one unavailable bot and
a second healthy app. Restore the first bot while its panel is open. Check
that the roster and page list recover without a focus change. Repeat with
the panel closed, and confirm the roster updates. No real service outage
or change to a user's grants is needed.
