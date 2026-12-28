import { type MutableRefObject, useCallback, useEffect, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Tip } from '@/components/ui/tooltip'
import { useI18n } from '@/i18n'
import { ArrowUp, AudioLines, Square, Trash2 } from '@/lib/icons'

import {
  MATRIX_VOICE_MIME,
  MATRIX_VOICE_TRANSCRIPTION_NAMES,
  matrixVoiceTranscriptionProvider,
  type MatrixVoiceTranscriptionProvider
} from '../../../shared/matrix-rich-content'
import { runMatrixCommand } from '../text-document-actions'

import { matrixVoiceNoteCopy } from './copy'
import { MatrixVoicePlayer, VoiceWaveform } from './player'
import { type MatrixVoiceRecording, startMatrixVoiceRecording } from './recording'
import { type MatrixVoiceSessionActions, voiceTime } from './trigger'

type RecordingResult = NonNullable<Awaited<MatrixVoiceRecording['result']>>

type State =
  | { kind: 'idle' | 'starting' | 'recording' | 'finishing' }
  | { kind: 'error'; message: string }
  | { kind: 'review' | 'sending'; recording: RecordingResult; error?: string; provider?: MatrixVoiceTranscriptionProvider }

/** `beforeSend` (per-chat memory pause, §9.2) may hold a reviewed note: it stays in review, unsent. */
export function useMatrixVoiceNote(roomId: string, onSent?: (eventId: string) => void, beforeSend?: () => Promise<boolean>) {
  const copy = matrixVoiceNoteCopy(useI18n().locale)
  const [state, setState] = useState<State>({ kind: 'idle' })
  const current = useRef<MatrixVoiceRecording | null>(null)
  const generation = useRef(0)
  const checking = useRef(false)

  const discardRecording = useCallback(() => {
    generation.current++
    current.current?.cancel()
    current.current = null
  }, [])

  useEffect(() => discardRecording, [discardRecording])

  const cancel = () => {
    discardRecording()
    setState({ kind: 'idle' })
  }

  const start = async () => {
    const id = ++generation.current
    setState({ kind: 'starting' })
    let consented = false

    try {
      if (!await window.atumMatrix.voice?.microphone(roomId, 'voiceNote')) {
        if (id === generation.current) {
          setState({ kind: 'error', message: copy.microphoneDenied })
        }

        return
      }

      consented = true

      if (id !== generation.current) {
        return
      }

      const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } })

      if (id !== generation.current) {
        stream.getTracks().forEach(track => track.stop())

        return
      }

      let recording: MatrixVoiceRecording

      try {
        recording = startMatrixVoiceRecording(stream)
      } catch (error) {
        stream.getTracks().forEach(track => track.stop())
        throw error
      }

      current.current = recording
      setState({ kind: 'recording' })
      const result = await recording.result

      if (id === generation.current) {
        current.current = null
        setState(result
          ? { kind: 'review', recording: result }
          : { kind: 'error', message: copy.tooShort })
      }
    } catch (error) {
      if (id === generation.current) {
        current.current = null
        setState({
          kind: 'error',
          message: error instanceof DOMException && error.name === 'NotAllowedError'
            ? copy.microphoneDenied
            : copy.recordFailed
        })
      }
    } finally {
      // The capture this consent opened has ended (or never began): tell main it is released.
      if (consented) {
        void Promise.resolve(window.atumMatrix.voice?.microphone(roomId, 'release')).catch(() => {})
      }
    }
  }

  const stop = () => {
    setState({ kind: 'finishing' })
    current.current?.stop()
  }

  const send = async (transcriptionProvider?: MatrixVoiceTranscriptionProvider, check = beforeSend) => {
    if (state.kind !== 'review' || checking.current) {
      return
    }

    const id = generation.current

    if (check) {
      checking.current = true

      try {
        if (!(await check().catch(() => false)) || id !== generation.current) {
          return
        }
      } finally {
        checking.current = false
      }
    }

    const { bytes, duration, waveform } = state.recording
    setState({ kind: 'sending', recording: state.recording })

    try {
      const result = await runMatrixCommand({
        kind: 'attach',
        roomId,
        name: 'Voice note.ogg',
        bytes,
        voiceNote: { duration, waveform },
        ...(transcriptionProvider ? { transcriptionProvider } : {})
      })

      if (id === generation.current) {
        if (result && typeof result === 'object' && 'kind' in result) {
          if (result.kind === 'transcriptionRequired' && 'provider' in result) {
            const provider = matrixVoiceTranscriptionProvider(result.provider)

            if (provider) {
              setState({ kind: 'review', recording: state.recording, provider })

              return
            }
          }

          if (result.kind === 'transcriptionUnavailable') {
            setState({ kind: 'review', recording: state.recording, error: copy.transcriptionUnavailable })

            return
          }
        }

        if (typeof result !== 'string') {
          throw new Error('matrix_voice_send_incomplete')
        }

        onSent?.(result)
        setState({ kind: 'idle' })
      }
    } catch {
      if (id === generation.current) {
        setState({ kind: 'review', recording: state.recording, error: copy.sendFailed })
      }
    }
  }

  const peaks = useCallback(() => current.current?.peaks() ?? [], [])

  const dismissConsent = () => {
    if (state.kind === 'review') {
      generation.current++
      setState({ kind: 'review', recording: state.recording })
    }
  }

  return { state, start, stop, cancel, send, peaks, dismissConsent }
}

/**
 * Voice notes are a secondary control beside the send arrow, never in its place (owner 2026-11-29:
 * "i don't like that the default send button is now the squiggly voice line - change it back"):
 * the same quiet ghost icon button as dictation, so the round ink button is always Send.
 */
export function MatrixVoiceStart({ start }: { start(): void }) {
  const copy = matrixVoiceNoteCopy(useI18n().locale)

  return (
    <Tip label={copy.record}>
      <Button aria-label={copy.record} data-matrix-voice-note-start onClick={start} size="icon" type="button" variant="ghost">
        <AudioLines aria-hidden />
      </Button>
    </Tip>
  )
}

export function MatrixVoiceLedge({ voice, disabled }: { voice: ReturnType<typeof useMatrixVoiceNote>; disabled: boolean }) {
  const { state, start, stop, cancel, send, peaks, dismissConsent } = voice
  const copy = matrixVoiceNoteCopy(useI18n().locale)
  const [meter, setMeter] = useState<{ elapsed: number; waveform: number[] }>({ elapsed: 0, waveform: [] })

  useEffect(() => {
    if (state.kind !== 'recording') {
      return
    }

    const began = performance.now()
    const timer = setInterval(() => setMeter({ elapsed: performance.now() - began, waveform: peaks() }), 120)

    return () => clearInterval(timer)
  }, [peaks, state.kind])

  const review = state.kind === 'review' || state.kind === 'sending' ? state : undefined
  const error = state.kind === 'error' ? state.message : review?.error
  const provider = review?.provider

  return (
    <div className="flex flex-col gap-2">
      {provider && (
        <div className="flex items-center gap-2 text-sm" data-matrix-voice-consent>
          <AudioLines aria-hidden className="size-4 shrink-0" />
          <span className="flex-1" role="status">{copy.transcribeWith(MATRIX_VOICE_TRANSCRIPTION_NAMES[provider])}</span>
          <button className="rounded-md bg-primary px-2 py-1 font-medium text-primary-foreground"
            disabled={disabled} onClick={() => void send(provider)} type="button">
            {copy.ok}
          </button>
          <button className="atum-icon-btn shrink-0 px-2 py-1" onClick={dismissConsent} type="button">{copy.notNow}</button>
        </div>
      )}
      <div className="flex items-center gap-2" data-matrix-voice-ledge>
        <button
          aria-label={copy.discard}
          className="atum-icon-btn grid size-8 shrink-0 place-items-center"
          disabled={state.kind === 'sending'}
          onClick={cancel}
          type="button"
        >
          <Trash2 aria-hidden className="size-4" />
        </button>
        {review ? (
          <MatrixVoicePlayer
            duration={review.recording.duration}
            load={async () => new Blob([review.recording.bytes], { type: MATRIX_VOICE_MIME })}
            waveform={review.recording.waveform}
          />
        ) : state.kind === 'recording' ? (
          <>
            <span aria-hidden className="size-2 rounded-full bg-red-500" />
            <span className="text-xs tabular-nums">{voiceTime(meter.elapsed)}</span>
            <VoiceWaveform waveform={meter.waveform} />
          </>
        ) : (
          <span className="flex-1 text-sm" role="status">{error ?? (state.kind === 'starting' ? copy.starting : copy.preparing)}</span>
        )}
        {review && error && <span className="text-xs" role="status">{error}</span>}
        {state.kind === 'error' && !disabled && <MatrixVoiceStart start={() => void start()} />}
        {state.kind === 'recording' && (
          <button aria-label={copy.stop} className="atum-composer-send" onClick={stop} type="button">
            <Square aria-hidden className="size-4" />
          </button>
        )}
        {review && (
          <button
            aria-label={copy.send}
            className="atum-composer-send"
            disabled={disabled || state.kind === 'sending' || Boolean(provider)}
            onClick={() => void send()}
            type="button"
          >
            <ArrowUp aria-hidden className="size-4" />
          </button>
        )}
      </div>
    </div>
  )
}

/** Self-contained voice recording session mounted lazily when the composer mic button is clicked. */
export function MatrixVoiceComposerSession({
  actionsRef,
  beforeSend,
  disabled,
  onIdle,
  onSent,
  roomId
}: {
  actionsRef?: MutableRefObject<MatrixVoiceSessionActions | null>
  beforeSend?: () => Promise<boolean>
  disabled: boolean
  onIdle: () => void
  onSent?: (eventId: string) => void
  roomId: string
}) {
  const voice = useMatrixVoiceNote(roomId, onSent, beforeSend)
  const sawNonIdle = useRef(false)
  const onIdleRef = useRef(onIdle)
  onIdleRef.current = onIdle

  if (voice.state.kind !== 'idle') {
    sawNonIdle.current = true
  }

  if (actionsRef) {
    actionsRef.current = {
      reviewing: voice.state.kind === 'review',
      sendReview: check => {
        if (voice.state.kind === 'review') {
          void voice.send(voice.state.provider, check)
        }
      }
    }
  }

  useEffect(() => () => {
    if (actionsRef) {
      actionsRef.current = null
    }
  }, [actionsRef])

  useEffect(() => {
    // StrictMode replays mount effects. Only the surviving mount may ask for the mic.
    let live = true
    queueMicrotask(() => { if (live) { void voice.start() } })
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- start once on mount
  }, [])

  useEffect(() => {
    if (sawNonIdle.current && voice.state.kind === 'idle') {
      onIdleRef.current()
    }
  }, [voice.state.kind])

  return <MatrixVoiceLedge disabled={disabled} voice={voice} />
}
