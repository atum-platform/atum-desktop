import { lazy, type MutableRefObject, Suspense, useEffect, useRef } from 'react'

import { Button } from '@/components/ui/button'
import { Tip } from '@/components/ui/tooltip'
import { AudioLines } from '@/lib/icons-core'

export interface MatrixVoiceSessionActions {
  reviewing: boolean
  sendReview(check?: () => Promise<boolean>): void
}

/** Format a voice-note duration in `m:ss`. */
export function voiceTime(milliseconds: number): string {
  const seconds = Math.floor(milliseconds / 1000)

  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

/**
 * Lightweight voice-note record button kept eager in the composer so `voice-note/composer.tsx`
 * and `recording.ts` load only when a person actually starts recording.
 */
export const VOICE_NOTE_RECORD_LABEL = 'Record voice note'

export function MatrixVoiceStartButton({ onStart }: { onStart(): void }) {
  return (
    <Tip label={VOICE_NOTE_RECORD_LABEL}>
      <Button
        aria-label={VOICE_NOTE_RECORD_LABEL}
        data-matrix-voice-note-start
        onClick={onStart}
        size="icon"
        type="button"
        variant="ghost"
      >
        <AudioLines aria-hidden />
      </Button>
    </Tip>
  )
}

const LazyMatrixVoiceComposerSession = lazy(() =>
  import('./composer').then(module => ({ default: module.MatrixVoiceComposerSession }))
)

export function LazyMatrixVoiceLedgeHost(props: {
  actionsRef?: MutableRefObject<MatrixVoiceSessionActions | null>
  beforeSend?: () => Promise<boolean>
  disabled: boolean
  onIdle: () => void
  onSent?: (eventId: string) => void
  roomId: string
}) {
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  return (
    <Suspense fallback={null}>
      <LazyMatrixVoiceComposerSession {...props} />
    </Suspense>
  )
}
