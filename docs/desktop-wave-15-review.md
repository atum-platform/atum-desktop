# Desktop Wave 15 review

The production composer uses the same account and room binding as the protected-send tests.
An unmounted composer cannot release a send after authorization returns. The guard and
slash-command dispatch stay synchronous at the point of submission so a delayed import
cannot apply a command to a different workspace or overwrite a newer draft. The slash menu
and chat-memory dialogs still load separately. Approval cards and bot photos render their
primary content without waiting for a second component chunk.

Board capture uses the original version-8 request and card IDs across upgrades. It checks
the mounted account, room and public channel again after computing those IDs. Company AI
reads use the desktop capability and skip requests retired while the adapter was loading.

Async persona changes run in submission order per home. A queued refresh rechecks the
assistant and revision before starting. The next change reads the completed file and digest
pair. Independent homes can still proceed concurrently.

The focused chat-memory, Company AI and persona suites passed 106 tests, including
unmount during authorization and competing writes against one expected persona. The release
checks include the full chat suite, the desktop build with a 2,950 KiB eager script budget,
and verification of the generated Kit and mobile export artifacts.
