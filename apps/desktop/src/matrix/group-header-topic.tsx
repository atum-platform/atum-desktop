import { Tip } from '@/components/ui/tooltip'
import { useMediaQuery } from '@/hooks/use-media-query'

import type { MatrixRoom, MatrixSnapshot } from '../../shared/matrix'

import { personalGroupDetails } from './roster-model'

/**
 * A personal group's topic beside its name in the chat's header, as a Team Space channel's is:
 * one quiet line after a hairline, cut to fit, the whole topic in its tip. Nothing on a narrow
 * window, for a group with no topic, or for any other chat.
 */
export function MatrixGroupHeaderTopic({ room, snapshot }: { room: MatrixRoom; snapshot: MatrixSnapshot }) {
  const compact = useMediaQuery('(max-width: 780px)')
  const topic = room.topic?.trim()

  if (!topic || compact || !personalGroupDetails(room, snapshot)) {
    return null
  }

  return (
    <>
      <span aria-hidden className="h-4 w-px shrink-0 bg-(--atum-line)" />
      <Tip label={topic}>
        <span className="min-w-0 truncate text-[0.8125rem] text-(--atum-ink-muted)" data-matrix-group-header-topic>
          {topic}
        </span>
      </Tip>
    </>
  )
}
