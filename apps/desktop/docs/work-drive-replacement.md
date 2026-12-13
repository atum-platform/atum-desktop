# Work deliverable replacement and recovery

The live Drive adapter keeps replacement disabled. Enable it for a target only
after verifying atomic resource writes with If-Match, authoritative attempt
lookup, and conflict copies for unsynced owner saves on the real engine.
Without these guarantees Desktop uses exclusive native placement.

Each run has its own staging identity. Native staging records the validated
payload under the existing placement intent. Both a prepared retry and a
refused write reuse those bytes even if another run changes the output directory.

The host persists `prepared` before the commit hook and `pending_reconcile`
before sending the request. An interrupted send stays pending while the
adapter cannot determine its outcome. Look up the attempt by ID and resource.
Return the committed revision and matching attempt ID or hash on success.
Report `attemptOutcome: 'not_committed'` only when Drive rules out both an
in-flight write and a commit superseded by a later version. A local journal
snapshot alone cannot establish that result.

The host saves the new artifact receipt, the run's receipt and completion,
and removal of the intent in one durable write. Other runs can place siblings
while a write is unresolved. They cannot replace its intent. After a refusal,
the host records the sibling decision before resuming exclusive placement.
Status and open verify the requested run's own revision. Only a receipt still
waiting for its first synchronized copy can acquire a new inode.

The replacement suite uses native staging and a simulated Drive. It covers
lost replies, interrupted receipt writes, owner saves, overlapping runs, legacy
records and restart replay. Passing this suite leaves the real engine gate closed.
