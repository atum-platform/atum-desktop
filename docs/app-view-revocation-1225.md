# App view revocation and replacement sessions

An Electron app partition persists across account generations. When two
revocations overlap, the second can finish clearing the partition while the
first is still waiting for its guest to close. A new guest can then open and
write to that same partition.

`revokeApp` claims a partition epoch synchronously before closing the guest.
After teardown, only the current epoch may start cleanup or unblock the
partition. This also keeps an obsolete cleanup from cancelling downloads
belonging to a replacement. A failed cleanup leaves its partition blocked.

The delayed-close regression in `electron/app-view/controller.test.ts` opens
a replacement after the second revocation and then lets the first finish.
Storage and cache must each be cleared exactly once. The test reproduced a
second wipe before the fix and passed against the original implementation
and the corrected controller. The controller and app workspace suites passed
locally with 199 tests.
