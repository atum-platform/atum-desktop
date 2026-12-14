import { type MatrixEvent, MsgType, NotificationCountType, type Room } from 'matrix-js-sdk'

import { isVoiceTranscriptNoticeContent } from '../../shared/matrix-voice-transcript'

/** An edit cannot remove the original marker. Local redactions mask getOriginalContent with {}. */
export function isVoiceTranscriptEvent(event: MatrixEvent): boolean {
  return isVoiceTranscriptNoticeContent(event.getOriginalContent()) ||
    Boolean(event.localRedactionEvent?.() && isVoiceTranscriptNoticeContent(event.getClearContent?.() ?? event.getWireContent?.()))
}

/** SDK counts include thread notifications and can include malformed carriers (e.g. m.text
 * with an intentional mention). Discount only unread deliveries, once per event, retaining
 * counts for unseen history and leaving the SDK's own receipt and push state untouched. */
export function visibleNotificationCounts(
  room: Room,
  userId: string | null,
  events: readonly MatrixEvent[],
  project?: (event: MatrixEvent) => MatrixEvent,
  threadId?: string
) {
  const count = (type: NotificationCountType) => threadId
    ? room.getThreadUnreadNotificationCount(threadId, type)
    : room.getUnreadNotificationCount(type)
  let unreadNotifications = count(NotificationCountType.Total)
  let highlights = count(NotificationCountType.Highlight)
  if (!userId || (!unreadNotifications && !highlights)) {
    return { unreadNotifications, highlights }
  }

  const seen = new Set<string>()
  const discount = (raw: MatrixEvent) => {
    const event = project && raw.isDecryptionFailure() ? project(raw) : raw
    if (!isVoiceTranscriptEvent(event) || event.getSender() === userId || event.isRedacted()) {
      return
    }
    const id = event.getId()
    if (!id || id === threadId || seen.has(id) || room.hasUserReadEvent(userId, id)) {
      return
    }
    seen.add(id)
    const actions = raw.getPushActions() ?? room.client.getPushActionsForEvent(event)
    // Before push rules hydrate, ordinary notices are silent. Explicit mentions and
    // malformed chat messages may already be reflected in the server's counters.
    const content = event.getOriginalContent()
    const mentions = content['m.mentions']
    const named = (Array.isArray(mentions?.user_ids) && mentions.user_ids.includes(userId)) || mentions?.room === true
    if (actions ? actions.notify : named || content.msgtype !== MsgType.Notice) {
      unreadNotifications = Math.max(0, unreadNotifications - 1)
    }
    if (actions ? actions.tweaks.highlight : named) {
      highlights = Math.max(0, highlights - 1)
    }
  }
  events.forEach(discount)
  if (!threadId) {
    for (const thread of room.getThreads()) {
      thread.events.forEach(discount)
    }
  }
  return { unreadNotifications, highlights }
}
