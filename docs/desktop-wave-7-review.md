# Desktop Wave 7 account dispatch

App disconnection can erase the local browser partition and revoke an executor.
The workspace starts that cleanup in the dispatch callback. Run it exactly once
after the account grant resolves, immediately before sending. If the dialog
binding expired during the read, cancel without sending or starting cleanup.
Keep the separate intake lifetime check on both sides of its request.

S1 and Store requests may refresh once after an authentication refusal. A new
access token for the original session is valid. A replacement session for the
same account cancels the old request, including a pending purchase. Pet requests
also discard late results and check the session again after chat renewal.
Journal keys and persisted records are unchanged.

The account domain tests delay grant resolution across a disconnect and replace
the session during S1, Store and pet requests. The focused cases passed locally.
Run the account and workspace suites together when changing dispatch timing.
