import { useId, useState } from 'react'

import { useI18n } from '@/i18n'
import { ChevronDown, ChevronUp } from '@/lib/icons'

import { countUnicodeCodePoints, type MatrixVoiceTranscript } from '../../../shared/matrix-voice-transcript'
import { matrixVoiceTranscriptCopy } from '../../../shared/matrix-voice-transcript-copy'

/** Thresholds above which a `ready` transcript starts clamped to 3 lines with a Show more toggle. */
export const VOICE_TRANSCRIPT_LONG_CODEPOINTS = 140
export const VOICE_TRANSCRIPT_LONG_LINES = 3

export function isLongVoiceTranscript(text: string): boolean {
  if (countUnicodeCodePoints(text) > VOICE_TRANSCRIPT_LONG_CODEPOINTS) {
    return true
  }

  return text.split(/\r\n?|\n/u).length > VOICE_TRANSCRIPT_LONG_LINES
}

/**
 * Inline plain-text voice-message transcript (`atum.voice-transcript/1`) rendered inside
 * the referenced voice bubble:
 * - `ready`: literal plain text (never Markdown or HTML). Short transcripts are readable
 *   immediately and collapsible; long transcripts preview cleanly clamped to 3 lines with
 *   an accessible expand/collapse control (`aria-expanded`, `aria-controls`).
 * - `empty`: renders nothing extra on the voice bubble (frozen contract rule 4).
 * - `failed`: quiet localized muted caption (never raw JSON or error codes).
 */
export function MatrixVoiceTranscriptInline({ transcript }: { transcript: MatrixVoiceTranscript }) {
  const copy = matrixVoiceTranscriptCopy(useI18n().locale)
  const contentId = useId()
  const isLong = transcript.status === 'ready' && isLongVoiceTranscript(transcript.text)
  const [expanded, setExpanded] = useState(!isLong)

  if (transcript.status === 'empty') {
    return null
  }

  if (transcript.status === 'failed') {
    return (
      <div
        className="mt-2 border-t border-(--atum-line) pt-1.5 text-(length:--atum-t-label) text-(--atum-ink-muted)"
        data-matrix-voice-transcript="failed"
      >
        {copy.unavailable}
      </div>
    )
  }

  const ToggleIcon = expanded ? ChevronUp : ChevronDown

  if (isLong) {
    return (
      <div className="mt-2 border-t border-(--atum-line) pt-1.5" data-matrix-voice-transcript="ready">
        <div className="text-[11px] font-medium text-(--atum-ink-muted)">{copy.label}</div>
        <p
          className={`mt-1 whitespace-pre-wrap break-words text-(length:--atum-t-label) leading-relaxed text-(--atum-ink-soft)${expanded ? '' : ' line-clamp-3'}`}
          data-clamped={expanded ? 'false' : 'true'}
          data-matrix-voice-transcript-text
          id={contentId}
        >
          {transcript.text}
        </p>
        <button
          aria-controls={contentId}
          aria-expanded={expanded}
          className="mt-1 inline-flex items-center gap-1 rounded-(--ak-r-sm) text-[11px] font-medium text-(--atum-ink-muted) hover:text-(--atum-ink) focus-visible:outline-2 focus-visible:outline-(--atum-accent)"
          onClick={() => setExpanded(current => !current)}
          type="button"
        >
          <span>{expanded ? copy.showLess : copy.showMore}</span>
          <ToggleIcon aria-hidden className="size-3 shrink-0" />
        </button>
      </div>
    )
  }

  return (
    <div className="mt-2 border-t border-(--atum-line) pt-1.5" data-matrix-voice-transcript="ready">
      <button
        aria-controls={contentId}
        aria-expanded={expanded}
        aria-label={expanded ? copy.hideTranscript : copy.showTranscript}
        className="inline-flex items-center gap-1 rounded-(--ak-r-sm) text-[11px] font-medium text-(--atum-ink-muted) hover:text-(--atum-ink) focus-visible:outline-2 focus-visible:outline-(--atum-accent)"
        onClick={() => setExpanded(current => !current)}
        type="button"
      >
        <span>{copy.label}</span>
        <ToggleIcon aria-hidden className="size-3 shrink-0" />
      </button>
      {expanded && (
        <p
          className="mt-1 whitespace-pre-wrap break-words text-(length:--atum-t-label) leading-relaxed text-(--atum-ink-soft)"
          data-matrix-voice-transcript-text
          id={contentId}
        >
          {transcript.text}
        </p>
      )}
    </div>
  )
}
