# Apple Mac bridge core

Slice 2A implements the frozen `atum.apple-mac/1` contract on macOS 14 and later. All five switches default off. The sender owns live-turn authorization, taint and result framing. This slice exposes trusted main-process IPC for a subsequent Settings UI.

## Authority and recovery

The active account generation owns the Aqua listener, pending approvals and native permission checks. The Hub carries signed Apple frames only. Generic Execute and Receipt paths must never transport these results. A legacy schema rejection removes both Apple Hello fields on the first retry. Closing a connection fences its outstanding responses.

The listener checks its private directory and socket modes and uses the Swift helper to read the peer UID on inherited descriptor 3. Seatbelt denies both filesystem access to the listener directory and direct Unix connections. The existing userData deny covers owner settings and ledgers.

In the single-instance Electron main process, synchronous ledger transactions reserve each write before inspection. A changed ledger inode invalidates cached state across account generations. Pending entries found on restart become terminal unknowns. Preserve a damaged ledger for recovery. Erasing it would remove duplicate-write protection.

OD-2 approval presents the full operation, target and values in a scrollable native dialog. All writes revalidate the prepared destination or item revision. EventKit refuses updates with attendees. Notes refuses locked notes and conservatively refuses append when replacing HTML could destroy attachments. Mail verifies the draft before saving and never sends. A timeout after dispatch, uncertain save or withdrawn access suppresses the echo and must not be retried.

## Verification and remaining release checks

Run the desktop electron Vitest project for `electron/matrix/device/` with `ATUM_APPLE_MAC_SPEC_DIR` pointing to the frozen v1 pack. It verifies the framed pack digest and 418 fixture decisions. The portable run verifies the local snapshot independently and skips only the external pack test. Stage the Swift binary first for the macOS status and real socket peer checks.

Local review also exercised the pinned JXA with synthetic applications and the actual interpreter, including locked notes, maximum-size payloads and forced timeouts. A temporary Seatbelt probe denied the socket and owner files. Both builder unpack patterns were checked with the staged executable. Release acceptance still needs a signed app on a test Mac for TCC attribution, native prompts and live application round trips, plus Developer ID and notarization checks.
