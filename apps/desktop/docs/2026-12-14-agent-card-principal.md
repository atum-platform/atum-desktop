# Assistant card and peer invite identity

For guest introductions, peer chats, reach policy and contact blocks, the
existing bridge field `assistantId` carries the runtime principal. The card
requires a valid roster record UUID and a valid principal UUID. Keep record
IDs for routes such as definitions and routines that use the registry row.

An incoming proposal without a designated assistant can appear in several
peer lists. The account cache can retain a list after its agent leaves the
roster. Match the room only among current eligible principals during preview
and retries, and skip refreshes for removed siblings after a write. Changing
account, device, principal or room closes the previous consent dialog.

The regression test first reproduced a still-actionable invite after the
record disappeared, then an extra list request for the removed agent on
acceptance. All 50 tests in the bot communications UI, peer store and
transient retry suites passed after the fix. Keep distinct UUIDs in fixtures
and exercise the shared, unassigned invite when changing roster behavior.
