import type { Room } from 'matrix-js-sdk'

import type { MatrixRoomPreview } from '../../shared/matrix'

import type { RoomPreviewSummary } from './preview-summary-store'
import type { MatrixRoomPreviewMatch } from './room-preview'

export type PreviewResolution =
  | { state: 'resolved'; summary: RoomPreviewSummary }
  | { state: 'unresolved'; summary?: RoomPreviewSummary }
  | { state: 'invalidated'; summary: RoomPreviewSummary }

export function confirmedPreview(match: MatrixRoomPreviewMatch): RoomPreviewSummary | undefined {
  const { eventId, sender, event, replacementId, replacement, original } = match
  if (!eventId?.startsWith('$') || !sender || event.status != null || !Number.isFinite(match.preview.at) ||
      match.preview.kind === 'unreadable' || event.localRedactionEvent()) {
    return undefined
  }

  const confirmedEdit = replacementId?.startsWith('$') && replacement && replacement.status == null &&
    !replacement.localRedactionEvent()
  const preview = replacementId && !confirmedEdit ? original : match.preview

  return preview && {
    rootId: eventId,
    senderId: sender,
    preview,
    ...(replacementId && confirmedEdit
      ? { replacementId, replacementAt: replacement?.getTs(), original }
      : {})
  }
}

export function reconcilePreview(
  room: Room,
  known: RoomPreviewSummary | undefined,
  candidate: RoomPreviewSummary | undefined,
  redacted: ReadonlySet<string>
): PreviewResolution {
  if (known && candidate) {
    if (known.rootId === candidate.rootId) {
      if (known.replacementId && !redacted.has(known.replacementId) &&
          (candidate.replacementAt ?? -Infinity) < (known.replacementAt ?? -Infinity) &&
          candidate.preview.kind !== 'deleted') {
        return { state: 'unresolved', summary: known }
      }

      return { state: 'resolved', summary: candidate }
    }

    const order = room.getUnfilteredTimelineSet().compareEventOrdering(candidate.rootId, known.rootId) ||
      candidate.preview.at - known.preview.at ||
      candidate.rootId.localeCompare(known.rootId)
    const recoveringPredecessor = known.recovering && redacted.has(known.rootId)
    if (order > 0 || (recoveringPredecessor && candidate.preview.kind !== 'deleted')) {
      return { state: 'resolved', summary: candidate }
    }
  } else if (candidate) {
    return { state: 'resolved', summary: candidate }
  }

  return known?.recovering ? { state: 'invalidated', summary: known } : { state: 'unresolved', summary: known }
}

export function invalidatedPreview(
  summary: RoomPreviewSummary,
  target: string,
  transient: boolean
): RoomPreviewSummary | undefined {
  const { rootId, senderId, preview } = summary
  const clock = { own: preview.own, at: preview.at }
  if (target === rootId) {
    return transient ? undefined : { rootId, senderId, preview: { ...clock, kind: 'deleted' }, recovering: true }
  }

  const fallback: MatrixRoomPreview = summary.original ?? { ...clock, kind: 'unreadable' }
  return { rootId, senderId, preview: fallback, recovering: true }
}
