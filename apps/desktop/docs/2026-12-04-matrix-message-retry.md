# Retry a failed Matrix send

Desktop uses the Matrix SDK's original pending event and transaction when
the user selects **Try now**. For chats with detached pending events, the
SDK's native scheduler now has one message queue per room. A terminal
error in one conversation can clear that room's queue. Another room
still gets its own send attempt.
[Upstream queue selector](https://github.com/matrix-org/matrix-js-sdk/blob/ba4a5ccd06d80d9adfeeadadb3f8422938a009fd/src/scheduler.ts#L77)

A matching sync echo confirms the same pending event when the HTTP
response is lost. Resend requires the original transaction so a retry
uses the same endpoint and transaction ID. Connection failures and
server resource limits reach the message row as closed reason codes.
[Matrix transaction identifiers](https://spec.matrix.org/v1.19/client-server-api/#transaction-identifiers)

The device log in the reported incident exposed a generic retry error.
The regression tests reproduce distinct real-SDK failure paths with
synthetic rooms and HTTP responses. The installed incident's precise
underlying error remains unknown.

From `apps/desktop` with workspace dependencies installed, run:

```sh
npm exec -- vitest run --project ui src/matrix/sdk-plain-rooms.test.ts src/matrix/sdk-error-code.test.ts src/matrix/sdk-host-queue.test.ts --maxWorkers 1
npm exec -- vitest run --project ui src/matrix/app.test.tsx -t 'Try now|reason when a resend|lets the SDK retain' --maxWorkers 1
npm exec -- vitest run --project electron electron/matrix/ipc-policy.test.ts electron/matrix/sdk-host.test.ts electron/matrix/sdk-host-seam-boundary.test.ts --maxWorkers 1
npm run typecheck
```

The focused run covers cross-room queue isolation, a lost HTTP response
with a matching echo, missing transaction refusal, retry feedback, and
the Electron host boundary. Real-account delivery and installed-app
testing are separate acceptance steps.

On the Desktop integration checkout at base `01cee1cf`, all 190 focused
tests and typecheck passed on Node 24.21.0. The two-room regression failed
when run against the base SDK command and passed after the patch was
restored. Lint on the affected files reported zero errors and no warnings
on newly added lines.
