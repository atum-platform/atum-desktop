# Legacy Hello retries — 2026-12-14

When a hub rejects a signed Hello with `4400` before the challenge, the
desktop drops one offered extension per retry: sources, workspace, then the
relay byte limit. Each new Hello gets a fresh nonce, hash and signature.
Changed facts or five minutes of elapsed time restore the full offer on
the next dial.

During a controller rollback the first dial can reach a closed socket.
Counting that error and three progressively narrower Hellos as four network
failures took up to 18 seconds of backoff against a 15-second budget.
Each narrower offer now uses the jittered minimum (1–1.2 seconds) without
changing the network failure count. With one initial socket error the four
delays total at most 4.8 seconds. Rejection of the base Hello still backs off
normally.

The maximum-jitter rollback regression in `connection.test.ts` reproduced
18 seconds before the fix and passed afterward, alongside the cold-start case.
