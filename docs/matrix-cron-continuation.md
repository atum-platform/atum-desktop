# Continuing Matrix cron deliveries

A Matrix room ID can identify either a direct message or a group. When a job's
origin matches its Matrix delivery target and has no stored chat type, the
in-channel delivery path asks the live Matrix adapter to classify the room.
This uses the same room identity as inbound messages and works for existing
jobs without migrating their configuration.

For a direct message, the scheduler uses the existing continuation mechanism
to append the labelled result to the conversation a plain reply will resume.
The append preserves prior messages and starts no model turn. Matrix replies
in the room timeline, including direct replies to the delivered event, see
that one copy. For a new explicit Matrix thread, the thread's own history
starts with the reply.

Before this change, the scheduler also seeded a companion session keyed by
the delivered Matrix event ID. That seed could log “opened continuable thread”
even though the brief was sent to the timeline. The flat and companion seeds
each passed their resolved session ID directly to the transcript append.
The generic origin mirror was bypassed after a successful flat seed.

For a group without a scheduling user, or when the chat type cannot be
resolved, the scheduler delivers the message and skips transcript mirroring.

The scheduler regression uses a real Matrix adapter and a temporary session
store with offline room identity and send fixtures. It verifies that a plain
reply sees the cron result in the existing DM transcript and that delivery to
a group without a scheduling user creates no extra sessions.

An additional regression reads the physical transcript rows in temporary
SQLite for new and existing DMs. It found both a flat row and an event-keyed
row before the companion seed was removed. Both cases now store one copy,
and the next timeline reply reads it in the active DM session.
