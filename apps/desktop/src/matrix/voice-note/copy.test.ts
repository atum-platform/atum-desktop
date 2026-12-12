import { describe, expect, it } from 'vitest'

import { LOCALE_OPTIONS } from '@/i18n'

import { MATRIX_VOICE_TRANSCRIPTION_NAMES, type MatrixVoiceTranscriptionProvider } from '../../../shared/matrix-rich-content'

import { matrixVoiceNoteCopy } from './copy'

describe('the voice note copy', () => {
  // The composer names the provider from MATRIX_VOICE_TRANSCRIPTION_NAMES. The table repeats those names so
  // the mobile export can carry them, and the phone must say what desktop says.
  it.each(LOCALE_OPTIONS.map(({ id }) => id))('names every transcription provider as the composer does in %s', locale => {
    const copy = matrixVoiceNoteCopy(locale)
    const providers = Object.keys(MATRIX_VOICE_TRANSCRIPTION_NAMES) as MatrixVoiceTranscriptionProvider[]

    expect(Object.fromEntries(providers.map(provider => [provider, copy.transcriptionProvider(provider)])))
      .toEqual(MATRIX_VOICE_TRANSCRIPTION_NAMES)
  })

  it('names OpenRouter, which live assistant profiles advertise', () => {
    expect(matrixVoiceNoteCopy('en').transcriptionProvider('openrouter')).toBe('OpenRouter')
    expect(matrixVoiceNoteCopy('en').transcribeWith(MATRIX_VOICE_TRANSCRIPTION_NAMES.openrouter)).toBe('Transcribe with OpenRouter?')
  })
})
