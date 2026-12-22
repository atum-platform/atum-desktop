# Matrix chat recovery · C3A and S5

The native room cache can lag a successful create. Before creating a local bot DM, check the live pointer and look for unsynced joined rooms with the owner's marker. Recheck the pointer around the write to converge with a second device. Leave a losing room only when its history proves it empty. While waiting for sync, retain the room ID per account and device and verify it again after restart. The platform resolver retains authority to request a replacement. Capture selection before discovery so later navigation wins.

An empty selected transcript can span several pages of state or hidden events. Continue until a visible message, proven history start, no window progress, or the existing timeline bound. Retry transient reads at most five attempts per page with backoff and Matrix retry delays. Stop cancels those waits. Recheck membership, ignore changes, selection and timeline identity before applying results. Preview recovery reprojects after each page so an older fallback cannot displace a known newer preview.

Team Space defers the leave-and-forget decision while the SDK's crypto verdict is pending. A resolved mismatch still rejects the room. A rejected invite attempt releases its key even if the room snapshot changed during the join.

## Local regression evidence

Restored bot DM tests reproduced 21 failures before the fixes. The bot suites passed 121 tests afterward. Four targeted checks reproduced premature rejection, missed sparse history, failed preview retries and failed outage recovery. The SDK conversation and workspace suites then passed 216 tests with two skips. Repeat typecheck, lint, public guard, build, focused suites and overlay comparison on the assembled commit before release.

The broader run exposed outdated assertions for the retired personal label and setup line. The channel member and sidebar tests now require the bot name to stay visible during admission. The member list shares the sidebar's paused and unavailable labels and suppresses a second Retry until the first settles. A successful selected-room page already publishes its snapshot, so only interrupted recovery schedules a fresh pass. The 34 targeted membership and delivery checks passed.
