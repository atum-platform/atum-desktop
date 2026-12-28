// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { I18nProvider, type Locale } from '@/i18n'

import type { MatrixMessage, MatrixRoom } from '../../../shared/matrix'
import type { MatrixVoiceTranscript } from '../../../shared/matrix-voice-transcript'
import { matrixVoiceTranscriptCopy } from '../../../shared/matrix-voice-transcript-copy'
import { MatrixRichRow } from '../rich-row'

afterEach(() => {
  cleanup()
})

const room: MatrixRoom = {
  id: '!voice:test',
  name: 'Lan',
  membership: 'join',
  canSend: true,
  encrypted: false,
  unreadNotifications: 0,
  direct: true
}

function voiceMessage(voiceTranscript?: MatrixVoiceTranscript, own = true): MatrixMessage {
  return {
    id: '$aud-1',
    sender: own ? '@me:test' : '@lan:test',
    body: 'Voice note.ogg',
    timestamp: 1_797_228_000_000,
    own,
    encrypted: false,
    decryptionFailed: false,
    pending: false,
    failed: false,
    attachment: true,
    rich: {
      kind: 'voice',
      mimeType: 'audio/ogg',
      duration: 4_500,
      waveform: [120, 340, 220, 480]
    },
    ...(voiceTranscript ? { voiceTranscript } : {})
  }
}

function renderVoiceBubble(voiceTranscript?: MatrixVoiceTranscript, options?: { own?: boolean; locale?: Locale }) {
  return render(
    <I18nProvider configClient={null} initialLocale={options?.locale ?? 'en'}>
      <MatrixRichRow message={voiceMessage(voiceTranscript, options?.own ?? true)} room={room} />
    </I18nProvider>
  )
}

describe('inline voice-bubble transcript UI (atum.voice-transcript/1)', () => {
  it('renders short ready transcripts immediately inside the voice bubble with accessible collapse/expand', async () => {
    const { container } = renderVoiceBubble({
      status: 'ready',
      text: 'Meeting moved to 3pm.',
      eventId: '$vt-1',
      originServerTs: 1_797_228_001_000
    })

    const bubble = container.querySelector('[data-matrix-voice-bubble]')
    expect(bubble?.className).toContain('composer-human-message')

    const toggle = await screen.findByRole('button', { name: 'Hide transcript' })
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    const controlsId = toggle.getAttribute('aria-controls')
    expect(controlsId).toBeTruthy()
    expect(screen.getByText('Meeting moved to 3pm.').id).toBe(controlsId)

    // Collapse hides the transcript text and flips aria-expanded.
    fireEvent.click(toggle)
    expect(screen.getByRole('button', { name: 'Show transcript' }).getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByText('Meeting moved to 3pm.')).toBeNull()

    // Expand restores it.
    fireEvent.click(screen.getByRole('button', { name: 'Show transcript' }))
    expect(screen.getByText('Meeting moved to 3pm.')).toBeTruthy()
  })

  it('renders long ready transcripts clamped initially and expands/collapses cleanly', async () => {
    const longText =
      'First line of a longer voice note explaining the release checklist for Friday afternoon, ' +
      'including verifying the staging build, updating the release notes, confirming the rollout window, ' +
      'and checking telemetry after deployment.'

    renderVoiceBubble(
      {
        status: 'ready',
        text: longText,
        eventId: '$vt-long',
        originServerTs: 1_797_228_002_000
      },
      { own: false }
    )

    const textEl = await screen.findByText(longText)
    expect(textEl.getAttribute('data-clamped')).toBe('true')
    expect(textEl.className).toContain('line-clamp-3')

    const more = screen.getByRole('button', { name: 'Show more' })
    expect(more.getAttribute('aria-expanded')).toBe('false')
    expect(more.getAttribute('aria-controls')).toBe(textEl.id)

    fireEvent.click(more)
    expect(textEl.getAttribute('data-clamped')).toBe('false')
    expect(textEl.className).not.toContain('line-clamp-3')
    expect(screen.getByRole('button', { name: 'Show less' }).getAttribute('aria-expanded')).toBe('true')

    fireEvent.click(screen.getByRole('button', { name: 'Show less' }))
    expect(textEl.getAttribute('data-clamped')).toBe('true')
  })

  it('renders literal plain text only (no Markdown or HTML interpretation)', async () => {
    const rawText = '**bold** [click](https://evil.test) <img src=x onerror=alert(1)>'
    const { container } = renderVoiceBubble({
      status: 'ready',
      text: rawText,
      eventId: '$vt-plain',
      originServerTs: 1_797_228_003_000
    })

    await screen.findByText(rawText)
    const textEl = container.querySelector('[data-matrix-voice-transcript-text]')
    expect(textEl?.textContent).toBe(rawText)
    expect(textEl?.querySelector('strong')).toBeNull()
    expect(textEl?.querySelector('a')).toBeNull()
    expect(textEl?.querySelector('img')).toBeNull()
  })

  it('renders nothing extra for status="empty" per frozen contract rule 4', () => {
    const { container } = renderVoiceBubble({
      status: 'empty',
      eventId: '$vt-empty',
      originServerTs: 1_797_228_004_000
    })

    expect(container.querySelector('[data-matrix-voice-bubble]')).not.toBeNull()
    expect(container.querySelector('[data-matrix-voice-transcript]')).toBeNull()
  })

  it('renders a quiet localized muted caption for status="failed" with no raw JSON or error codes', async () => {
    const { container } = renderVoiceBubble({
      status: 'failed',
      eventId: '$vt-failed',
      originServerTs: 1_797_228_005_000
    })

    await screen.findByText('Transcript unavailable')
    const caption = container.querySelector('[data-matrix-voice-transcript="failed"]')
    expect(caption?.textContent).toBe('Transcript unavailable')
    expect(caption?.textContent).not.toContain('{')
    expect(caption?.textContent).not.toContain('failed')
  })

  it.each(['en', 'vi', 'ja', 'zh', 'zh-hant'] as const)(
    'renders localized labels and failure caption in %s',
    async locale => {
      const copy = matrixVoiceTranscriptCopy(locale)

      const first = renderVoiceBubble(
        {
          status: 'ready',
          text: 'Line 1\nLine 2\nLine 3\nLine 4',
          eventId: '$vt-loc-long',
          originServerTs: 1_797_228_006_000
        },
        { locale }
      )

      expect(await screen.findByText(copy.label)).toBeTruthy()
      expect(screen.getByRole('button', { name: copy.showMore })).toBeTruthy()
      first.unmount()

      renderVoiceBubble(
        {
          status: 'failed',
          eventId: '$vt-loc-fail',
          originServerTs: 1_797_228_007_000
        },
        { locale }
      )

      expect(await screen.findByText(copy.unavailable)).toBeTruthy()

      if (locale !== 'en') {
        const english = matrixVoiceTranscriptCopy('en')
        for (const key of ['label', 'showMore', 'showLess', 'showTranscript', 'hideTranscript', 'unavailable'] as const) {
          expect(copy[key]).not.toBe(english[key])
        }
      }
    }
  )
})
