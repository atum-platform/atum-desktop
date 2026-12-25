# Desktop Wave 6 review, 2026-12-25

Reviewed the local stack from `90dac1faee` through `a9f70b43a8`. The platform
source lock at `ecf2abfc72` has 2,301 overlay paths and no deletions. None
overlap the stack or the fixes below. The chat transcript, Pages HTML and
preload, share-code helpers, local brain, SDK start and security exports remain
available to downstream consumers.

* Preserve Apple write IDs across restart. At 4,000 records the existing
  protocol refuses new effects with `unavailable` while continuing to handle
  retries. Expiring a request does not retire its effect ID. Reclaiming
  capacity safely requires a defined lifetime for duplicate suppression.
* Restrict display messages to JSON records and arrays. A 2 MiB byte view
  passed the old estimate even though its numeric keys alone exceed the
  16 MiB JSON limit. The regression test also checks exact UTF-8 boundaries,
  surrogate handling and cycles.
* Cache memory only when the files stay stable across the helper call.
  A concurrent edit after lock release or an applied change forces a fresh
  read on the next sync.
* Reset Work settings only after malformed content is successfully moved
  aside. Read and backup failures preserve the original. The supervisor
  test also checks the 120-second plugin timeout and disabled lazy installs.
* Use the login's cached `getconf` result for the Darwin temporary write
  root. A caller-supplied directory with the same path shape is insufficient.

Before commit the display and Apple regression tests failed on the original
stack. After the fixes, 68 focused Electron tests, 21 UI tests and both
real Electron display profiles passed. The coordinator owns publication
after the final local verification and hosted checks.
