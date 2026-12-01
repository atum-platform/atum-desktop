import type { MatrixMessage } from '../../shared/matrix'

/**
 * Where the "New messages" line goes. Mattermost's "Mark as Unread" point comes first (`unreadFrom`:
 * the chosen message itself is the first unread one); then the first received top-level message after
 * the frozen fully-read marker; else the caller's fallback.
 */
export function matrixFirstUnreadMessageId(
  messages: readonly MatrixMessage[],
  markerEventId: string | undefined,
  fallback?: string,
  unreadFrom?: string
): string | undefined {
  if (unreadFrom && messages.some(message => message.id === unreadFrom && !message.thread)) {
    return unreadFrom
  }

  if (!markerEventId) {
    return fallback
  }

  const marker = messages.findIndex(message => message.id === markerEventId)

  if (marker < 0) {
    return fallback
  }

  return messages.slice(marker + 1).find(message => !message.own && !message.thread)?.id
}
