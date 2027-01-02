# Matrix invitation handling (2027-01-02)

The live dispatcher receives invitations for other people in joined rooms.
Check the exact recipient before authorizing the inviter. This prevents an
unrelated invitation from making the assistant leave a room or record a DM.
Invitations for the assistant still follow the existing authorization rules.

The new test failed before the fix. All 166 tests passed on Python 3.14 with
`python -m pytest -q -o addopts="" tests/gateway/test_matrix{_pending_invite_auth,_dm_invite_recording,}.py`.
