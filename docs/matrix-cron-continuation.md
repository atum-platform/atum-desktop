# Continuing Matrix cron deliveries

A Matrix room ID can identify either a direct message or a group. When a job's
origin matches its Matrix delivery target and has no stored chat type, the
in-channel delivery path asks the live Matrix adapter to classify the room.
This uses the same room identity as inbound messages and works for existing
jobs without migrating their configuration.

For a direct message, the scheduler uses the existing continuation mechanism
to append the labelled result to the conversation a plain reply will resume.
The append preserves prior messages and starts no model turn. For a group
without a scheduling user, or when the chat type cannot be resolved, the
scheduler delivers the message and skips transcript mirroring.

The scheduler regression uses a real Matrix adapter and a temporary session
store with offline room identity and send fixtures. It verifies that a plain
reply sees the cron result in the existing DM transcript and that delivery to
a group without a scheduling user creates no extra sessions.

Both Matrix cases reproduced the bug on the public base. After the fix,
`scripts/run_tests.sh` passed 158 tests across the scheduler, live delivery
confirmation, and thread session keying suites.
