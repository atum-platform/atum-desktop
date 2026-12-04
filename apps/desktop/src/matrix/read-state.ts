import { inMainTimelineForReceipt, ReceiptType, type Room } from 'matrix-js-sdk'

/**
 * Other people's synced public `m.read` receipts that sit on this exact event, oldest first.
 *
 * Exact placement is the Element X model: a reader's avatar goes under the message their
 * receipt names, not under every earlier message they passed on the way. Atum itself
 * acknowledges privately (`read-receipts.ts`), so nothing here is inferred from a local send.
 *
 * The SDK's `getReceiptsForEvent` cache is not used: when a later synthesized sender receipt
 * exists for the reader, the SDK drops the real receipt before caching it, and the reader
 * would vanish from the event its public receipt names. Each joined member's latest real
 * receipt (`ignoreSynthesized`) names its event directly. Thread receipts stay in their thread.
 */
export function publicReaderLookup(room: Room): (eventId: string) => string[] {
  const byEvent = new Map<string, { userId: string; ts: number }[]>()

  for (const { userId } of room.getJoinedMembers()) {
    const receipt = room.getReadReceiptForUserId(userId, true, ReceiptType.Read)

    if (!receipt || (receipt.data.thread_id !== undefined && receipt.data.thread_id !== 'main')) {
      continue
    }

    const reader = { userId, ts: receipt.data.ts }
    const readers = byEvent.get(receipt.eventId)

    if (readers) {
      readers.push(reader)
    } else {
      byEvent.set(receipt.eventId, [reader])
    }
  }

  return eventId => {
    const readers = byEvent.get(eventId)
    if (!readers) {return []}

    const event = room.findEventById(eventId)
    if (!event || event.status !== null || event.isDecryptionFailure() || !inMainTimelineForReceipt(event)) {
      return []
    }

    return readers
      .filter(reader => reader.userId !== event.getSender())
      .sort((left, right) => left.ts - right.ts || left.userId.localeCompare(right.userId))
      .map(reader => reader.userId)
  }
}
