# Desktop owner chat after company creation

On 2026-12-23 the S4 review reproduced an early open when the local private chat was ready but the owner onboarding response still reported preparation. A missing room ID had acted as a wildcard. A separate render effect could also open a provisional room while polling continued.

The bounded poll now owns selection. Only `ready` and `room_ready_greeting_pending` with a non-null room ID can proceed. The existing private CoS verifier must return that same room before and after selection. This allows an early user turn while the greeting is pending. Manual CoS entry cannot bypass the check during setup. Normal channel navigation cancels setup, including pending retry delays. A held or unsupported response uses channel discovery even when the create snapshot lacks a default channel ID.

The renderer supplies the initiating user and device to both onboarding calls. Retry sends only the owner onboarding request. Frozen company and private CoS payloads and the five locale tables are unchanged.

Local regression coverage includes missing, provisional and mismatched destinations, a binding lost during selection, delayed replies after external navigation or account changes, and unmount during backoff. The focused workspace and parent suites passed 42 tests before the checkpoint. Release acceptance still requires a live create, one owner chat, one greeting and a follow-up message.
