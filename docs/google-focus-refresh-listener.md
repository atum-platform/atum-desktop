# Google settings: focus refresh is ready when the account shows

Returning to Atum after browser OAuth refreshes the Google connection through a
window `focus` listener. The listener used to be attached in a passive effect,
which React may flush after it has already painted the account. A focus in that
gap was missed, so a stale "Connect Google" stayed visible even when the
refresh would have failed and hidden it. Required CI on PR 476 hit this once in
`does not offer Connect from a stale disconnected snapshot after Refresh fails`,
and a local 80-case copy reproduced it in 2 to 4 cases per run. Every failing
case had no listener yet and only the initial status read.

The listener is now attached in a layout effect, in the same commit that shows
the account. Its guards are unchanged: active pane, a known account state and
no pending account disconnect. It is still removed on unmount or when a guard
changes. The regression test now also requires that the focus event itself
starts the second status read.

## Verification

From `apps/desktop` with Node 24 active, run

```sh
node ../../node_modules/vitest/vitest.mjs run --project ui src/matrix/google-connection-settings.test.tsx
```

For the race, copy the test as an `it.each` over 80 or more cases and count
failures. The same copy that failed 10 of 240 cases on the old source passed
all of them with this change.
