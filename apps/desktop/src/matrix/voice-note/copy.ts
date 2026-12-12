import type { Locale } from '@/i18n'

import type { MatrixVoiceTranscriptionProvider } from '../../../shared/matrix-rich-content'

/**
 * The voice note's words: the composer's record, stop, review, discard and send controls, its states
 * and errors, the transcription consent line, and the player the review and the timeline share.
 *
 * English only for now. Any other language reads English, as desktop showed these words before they
 * moved here (they were literals in `composer.tsx` and `player.tsx`). The mobile export reads this
 * table the same way, so the phone shows the words desktop shows. Translations belong here.
 */
export interface MatrixVoiceNoteCopy {
  /** The composer's record button and its tooltip. */
  record: string
  discard: string
  stop: string
  send: string
  starting: string
  preparing: string
  /** Microphone denied or blocked, naming the Mac's System Settings. */
  microphoneDenied: string
  /**
   * The same line for the iPhone app, whose settings app is called Settings. Desktop never shows it; the
   * mobile export carries it so the phone has its own denied line.
   */
  microphoneDeniedPhone: string
  tooShort: string
  recordFailed: string
  sendFailed: string
  transcriptionUnavailable: string
  /** Asked before an assistant transcribes the note; `provider` is the service's display name. */
  transcribeWith: (provider: string) => string
  ok: string
  /** The consent line's decline. */
  notNow: string
  /**
   * A transcription provider's display name, the words `transcribeWith` is given. The names repeat
   * `MATRIX_VOICE_TRANSCRIPTION_NAMES` (`shared/matrix-rich-content.ts`), which the composer reads, so the
   * mobile export can carry them; `copy.test.ts` keeps the two the same. Product names stay as they are.
   */
  transcriptionProvider: (provider: MatrixVoiceTranscriptionProvider) => string
  play: string
  pause: string
  position: string
  playFailed: string
}

const transcriptionProviderNames: Record<MatrixVoiceTranscriptionProvider, string> = {
  deepinfra: 'DeepInfra',
  elevenlabs: 'ElevenLabs',
  groq: 'Groq',
  local: 'Local speech model',
  mistral: 'Mistral',
  nous: 'External speech provider',
  openai: 'OpenAI',
  openrouter: 'OpenRouter',
  xai: 'xAI'
}

const en: MatrixVoiceNoteCopy = {
  record: 'Record voice note',
  discard: 'Discard voice note',
  stop: 'Stop recording',
  send: 'Send voice note',
  starting: 'Starting microphone…',
  preparing: 'Preparing voice note…',
  microphoneDenied: 'Allow microphone access in System Settings, then try again.',
  microphoneDeniedPhone: 'Allow microphone access in Settings, then try again.',
  tooShort: 'Record for at least half a second.',
  recordFailed: 'Could not record. Try again.',
  sendFailed: 'Could not send. Try again.',
  transcriptionUnavailable: 'Voice transcription is unavailable.',
  transcribeWith: (provider: string) => `Transcribe with ${provider}?`,
  ok: 'OK',
  notNow: 'Not now',
  transcriptionProvider: (provider: MatrixVoiceTranscriptionProvider) => transcriptionProviderNames[provider],
  play: 'Play voice note',
  pause: 'Pause voice note',
  position: 'Voice note playback position',
  playFailed: 'Could not play. Try again.'
}

const copies: Partial<Record<Locale, MatrixVoiceNoteCopy>> = { en }

export function matrixVoiceNoteCopy(locale: Locale): MatrixVoiceNoteCopy {
  return copies[locale] ?? en
}
