# Desktop integration recovery

Google reads share one token refresh per account, generation, revision and grant.
Cancelling a read releases that caller only. A late 401 must preserve a newer token
from another read. Writes check the saved scope and source permission before
confirmation and check cancellation again after message preparation. Only an
absent scope list can use the legacy grant. An approval with an unrecognized
execution result must never appear confirmed.

The local brain supervisor waits for the old process group to exit before
reactivating a previously ready account. A closed engine pipe triggers shutdown
even if the engine still holds its datastore. The service then applies its
existing restart budget and replay gate. A failed initial start still needs
an explicit retry.

Each Mac host owns its reverse request IDs. A GUI verdict expires with that
host, even when its successor asks a question with the same ID. A broken
transport or a frame over 16 MiB stops the host and its reported command groups.
An interrupted command has an unknown outcome. Check its effects before retrying.
Overlapping wake and online events share a pending tunnel recovery.

Regression coverage includes an aborted refresh waiter, malformed saved scopes,
unexpected approval fields, a recycled GUI request ID, a split oversized frame,
overlapping recovery events, a missing runtime and a live engine losing stdout.
Run the desktop integration suites and the vendored local brain tests with the
pinned engine cached to include the datastore integration cases.
