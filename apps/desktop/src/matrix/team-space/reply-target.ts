/**
 * Mattermost's Collapsed Reply Threads: in a channel, Reply opens the message's thread (the reply goes
 * there and the message stays in the channel with its reply count). There is one Reply control, not a
 * quote-reply beside a separate thread button. Inside a thread, or outside Team Space, Reply keeps the
 * quoting reply it always had (existing quoted history is untouched either way).
 */
export function teamSpaceReplyActions({
  openThread,
  quote,
  teamSpace
}: {
  /** Present only where this message may open a thread (a channel message, not inside the thread pane). */
  openThread?: () => void
  quote?: () => void
  teamSpace: boolean
}): { onReply?: () => void; onThread?: () => void } {
  if (teamSpace && openThread) {
    return { onReply: openThread }
  }

  return { onReply: quote, onThread: openThread }
}
