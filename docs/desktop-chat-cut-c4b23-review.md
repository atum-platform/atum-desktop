# Desktop chat C4B-2 and C4B-3 checkpoint

Reviewed the local stack through `4732484e35c1` against `4a6c82cf87bf`. The base tree matches the C4B-1 squash on main. Preserve both builder commits.

- Main rejects retired execution-policy writes, Mac setup and Mac preflights before checking account availability. The top-level invalid command check stays outside the operation catch. Live cloud moves keep their scope, disclosure, cancellation and retry checks.
- The owner sheet previously accepted a Mac-bound review for a cloud request. It now checks the returned principal and destination before retaining the signed review. The ordinary success test uses the real Mac-to-cloud fixture.
- The placement controller still receives moves already targeting this Mac. Until commit, no running host may be present to renew that executor. Reuse the existing credential lead time, catalog binding and call pacer only for a pending target. Cancellation, dormant custody and moves to cloud do not opt in. The retired setup path and its 24-hour preparation record stay unused. No vault migration.
- The renderer accepts only own entries in the formatting tag table. Unknown tags such as `constructor` retain their visible children without constructing an invalid React element.

Focused tests reproduced both message-rendering failures, four stale IPC refusals, four missing target renewal behaviors and the wrong-destination review. The corrected renderer, IPC and placement suites passed locally. The checkpoint requires exact-commit verification and separate release assembly against a reconciled private lock. This review makes no release or 50% reduction claim.
