import type { MatrixMessage } from '../../shared/matrix'

import { textMatchesChatSearch } from './chat-search-matches'
import { historyMessageText } from './history-message-text'
import { MATRIX_TIMELINE_EVENT_BOUND, MATRIX_TIMELINE_SEARCH_PAGES, type MatrixTimelinePage } from './timeline-history'

export {
  $matrixHistoryReveal,
  clearExactMatrixHistoryReveal,
  clearMatrixHistoryReveal,
  companyHistoryRevealProjected,
  type MatrixHistoryReveal,
  revealMatrixHistoryMessage
} from './history-reveal'


/** The newest matching readable message in the loaded projection. */
export function findHistoryMessage(messages: readonly MatrixMessage[], query: string): MatrixMessage | undefined {
  return [...messages]
    .reverse()
    .find(
      message =>
        !message.redacted &&
        !message.decryptionFailed &&
        !message.attachment &&
        textMatchesChatSearch(historyMessageText(message.body), query)
    )
}

export interface MatrixHistorySearchProgress {
  phase: 'searching' | 'found' | 'complete' | 'capped' | 'cancelled'
  pages: number
  searched: number
  bound: number
  eventId?: string
}

export interface MatrixHistorySearchOptions {
  query: string
  messages(): readonly MatrixMessage[]
  loadPage(): Promise<MatrixTimelinePage>
  progress?(value: MatrixHistorySearchProgress): void
  signal?: AbortSignal
  /** Tests may choose a smaller limit; production can never exceed the product bound. */
  maxPages?: number
}

/**
 * Search encrypted history through the SDK's local decrypted timeline, one bounded page at a
 * time. It stops at the first newly reachable result, the room's beginning, or the hard cap.
 */
export async function searchOlderMatrixHistory(
  options: MatrixHistorySearchOptions
): Promise<MatrixHistorySearchProgress> {
  const maxPages = Math.max(0, Math.min(options.maxPages ?? MATRIX_TIMELINE_SEARCH_PAGES, MATRIX_TIMELINE_SEARCH_PAGES))
  const report = (value: MatrixHistorySearchProgress) => {
    options.progress?.(value)

    return value
  }
  const view = (phase: MatrixHistorySearchProgress['phase'], pages: number, eventId?: string) => ({
    phase,
    pages,
    searched: Math.min(options.messages().length, MATRIX_TIMELINE_EVENT_BOUND),
    bound: MATRIX_TIMELINE_EVENT_BOUND,
    ...(eventId ? { eventId } : {})
  })

  const loaded = findHistoryMessage(options.messages(), options.query)

  if (loaded) {
    return report(view('found', 0, loaded.id))
  }

  for (let pages = 1; pages <= maxPages; pages++) {
    if (options.signal?.aborted) {
      return report(view('cancelled', pages - 1))
    }

    report(view('searching', pages - 1))
    const page = await options.loadPage()

    if (options.signal?.aborted) {
      return report(view('cancelled', pages))
    }

    const match = findHistoryMessage(options.messages(), options.query)

    if (match) {
      return report(view('found', pages, match.id))
    }

    if (!page.hasMore) {
      return report(view(page.capped ? 'capped' : 'complete', pages))
    }
  }

  return report(view('capped', maxPages))
}

export { historyMessageText }
