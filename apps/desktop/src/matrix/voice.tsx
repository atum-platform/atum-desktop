import { useStore } from '@nanostores/react'
import { useEffect, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { NoticeBand } from '@/components/ui/error-state'
import { Tip } from '@/components/ui/tooltip'
import { useI18n } from '@/i18n'
import { AudioLines, Loader2, VolumeX } from '@/lib/icons-core'
import type * as VoicePlaybackEngineModule from '@/lib/voice-playback-engine'
import { $voicePlayback } from '@/store/voice-playback'

// The separate dictation mic (MatrixVoiceDictation) was retired on 2026-12-12: the composer's one mic is the voice
// note (voice-note/composer.tsx), and speech to text is the OS keyboard's own dictation in the box.

type VoicePlaybackEngine = typeof VoicePlaybackEngineModule

let playbackEngine: VoicePlaybackEngine | null = null
let playbackEnginePromise: Promise<VoicePlaybackEngine> | null = null

function loadVoicePlaybackEngine(): Promise<VoicePlaybackEngine> {
  if (playbackEngine) {
    return Promise.resolve(playbackEngine)
  }

  playbackEnginePromise ??= import('@/lib/voice-playback-engine').then(module => {
    playbackEngine = module

    return module
  })

  return playbackEnginePromise
}

export interface MatrixReadAloudProps {
  roomId: string
  messageId: string
  text: string
  fail(): void
}

/** Reuses the one global playback owner but injects the exact native-owned
 * agent synthesis route, so no legacy active-profile lookup can run. This is the state and the
 * action; the button below and a message's "…" menu are two faces of it. Whoever uses it must
 * stay mounted while the audio plays (a closed menu does not): unmounting stops the audio. */
export function useMatrixReadAloud({ roomId, messageId, text, fail }: MatrixReadAloudProps) {
  const { t } = useI18n()
  const copy = t.assistant.thread
  const playback = useStore($voicePlayback)
  const [failed, setFailed] = useState(false)
  const mounted = useRef(true)
  const requestSeq = useRef(0)
  const starting = useRef(false)
  const playbackId = `${roomId}:${messageId}`
  const owned = playback.source === 'read-aloud' && playback.messageId === playbackId && playback.status !== 'idle'
  const preparing = owned && playback.status === 'preparing'
  const label = owned ? copy.stopReading : copy.readAloud
  const Icon = preparing ? Loader2 : owned ? VolumeX : AudioLines

  useEffect(() => {
    mounted.current = true

    return () => {
      mounted.current = false
      requestSeq.current += 1
      starting.current = false

      if ($voicePlayback.get().messageId === playbackId) {
        playbackEngine?.stopVoicePlayback()
      }
    }
  }, [playbackId])

  const read = async () => {
    if (owned) {
      requestSeq.current += 1
      starting.current = false
      playbackEngine?.stopVoicePlayback()

      return
    }

    const bridge = window.atumMatrix.voice

    if (!bridge || starting.current || $voicePlayback.get().status !== 'idle') {
      return
    }

    const seq = ++requestSeq.current
    starting.current = true
    setFailed(false)

    try {
      const engine = await loadVoicePlaybackEngine()

      if (!mounted.current || requestSeq.current !== seq || $voicePlayback.get().status !== 'idle') {
        return
      }

      starting.current = false
      await engine.playSpeechText(
        text,
        { messageId: playbackId, source: 'read-aloud' },
        {
          synthesize: speech => bridge.speak(roomId, speech)
        }
      )
    } catch {
      if (mounted.current) {
        setFailed(true)
        fail()
      }
    } finally {
      if (requestSeq.current === seq) {
        starting.current = false
      }
    }
  }

  return {
    Icon,
    available: Boolean(window.atumMatrix.voice),
    busy: !owned && playback.status !== 'idle',
    failed,
    failedLabel: copy.readAloudFailed,
    label,
    owned,
    preparing,
    preparingLabel: copy.preparingAudio,
    read: () => void read()
  }
}

export function MatrixReadAloud(props: MatrixReadAloudProps) {
  const reading = useMatrixReadAloud(props)
  const { Icon } = reading

  if (!reading.available) {
    return null
  }

  return (
    <div className="flex items-center gap-2" data-matrix-read-aloud data-reading={reading.owned || undefined}>
      <Tip label={reading.preparing ? reading.preparingLabel : reading.label}>
        <Button
          aria-label={reading.label}
          disabled={reading.busy}
          onClick={reading.read}
          size="icon-sm"
          type="button"
          variant="ghost"
        >
          <Icon aria-hidden className={reading.preparing ? 'animate-spin' : undefined} />
        </Button>
      </Tip>
      {reading.failed && (
        <NoticeBand role="status" tone="failure">
          {reading.failedLabel}
        </NoticeBand>
      )}
    </div>
  )
}
