# Assistant history after a short Matrix sync

**Owner request, 2026-11-29.** “Alfred’s conversation suddenly disappears? Intentional or bug.” The fix is verified locally and awaits release.

The installed desktop's selected-room pointer and joined-room cache agreed on the assistant's existing main room. Account data still listed a second DM. An older device cache held encrypted events in that second room and its October `earlier` marker. The main room's marker also dated to October. Its current cached tail consisted of two working lines, their `Turn ended` redactions, and a backwards pagination token. The transcript and room preview both suppress cleared working lines. The transcript's scroll handler requires a rendered message group, so the empty greeting left the tail in place.

The disk reserve warning and relay lease restarts are recorded in the incident logs. The retained sync data establishes the short timeline and the available pagination token. It does not establish which sync or restart first discarded the older local window. Runtime session history is a separate store from the Matrix transcript.

On the affected version, open the assistant and use its in-chat search (Command-F) for a distinctive phrase from the conversation. In-chat search already pages the selected Matrix room without requiring rendered rows.

The SDK now uses the existing scrollback path when a selected, joined private assistant room has only cleared working lines or no projected messages and can still paginate. It stops when a visible message arrives, the cursor stops advancing, the existing event bound is reached, or the room selection or timeline changes. The normal projection supplies the restored transcript and preview. The room marker, model, lease, and prior room remain untouched.

The SDK regression runs real Matrix room and pagination code against a fixture homeserver response. It starts with an empty tail, a state-only tail, or cleared working lines. Each case starts without a roster preview, crosses an older state-only page, and restores both the transcript and preview after the selected room receives a visible answer. It also checks that a fresh room whose creation is already visible makes no scrollback request.
