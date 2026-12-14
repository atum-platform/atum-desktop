import { describe, expect, it } from 'vitest'

import type { DesktopLocale } from './desktop-locale'
import {
  compareUnicodeCodePoints,
  countUnicodeCodePoints,
  indexWinningVoiceTranscripts,
  isVoiceTranscriptNoticeContent,
  MATRIX_VOICE_TRANSCRIPT_KEY,
  MATRIX_VOICE_TRANSCRIPT_MAX_BODY_CODEPOINTS,
  MATRIX_VOICE_TRANSCRIPT_MAX_TEXT_CODEPOINTS,
  parseVoiceTranscriptContent,
  parseVoiceTranscriptEvent,
  parseVoiceTranscriptPayload,
  selectWinningVoiceTranscript
} from './matrix-voice-transcript'
import { matrixVoiceTranscriptCopy } from './matrix-voice-transcript-copy'

const ASTRAL_32000 = '🎤'.repeat(32_000)
const ASTRAL_32001 = '🎤'.repeat(32_001)

describe('atum.voice-transcript/1 frozen contract vectors', () => {
  describe('payload fixtures', () => {
    it('accepts payload-ready, payload-empty, and payload-failed', () => {
      expect(
        parseVoiceTranscriptPayload({
          v: 1,
          status: 'ready',
          text: 'Chào bạn, nhớ gửi báo cáo trước 5 giờ chiều nhé.'
        })
      ).toEqual({
        v: 1,
        status: 'ready',
        text: 'Chào bạn, nhớ gửi báo cáo trước 5 giờ chiều nhé.'
      })

      expect(parseVoiceTranscriptPayload({ v: 1, status: 'empty' })).toEqual({ v: 1, status: 'empty' })
      expect(parseVoiceTranscriptPayload({ v: 1, status: 'failed' })).toEqual({ v: 1, status: 'failed' })
    })

    it.each([
      ['payload-empty-with-text', { v: 1, status: 'empty', text: '' }],
      ['payload-failed-with-text', { v: 1, status: 'failed', text: 'transcription timed out' }],
      ['payload-future-v2', { v: 2, status: 'ready', text: 'Future schema transcript' }],
      ['payload-ready-extra-key', { v: 1, status: 'ready', text: 'Hello world', language: 'en' }],
      ['payload-ready-missing-text', { v: 1, status: 'ready' }],
      ['payload-ready-whitespace-text', { v: 1, status: 'ready', text: '   \t\n\u00a0  ' }]
    ])('rejects %s', (_name, payload) => {
      expect(parseVoiceTranscriptPayload(payload)).toBeNull()
    })
  })

  describe('content fixtures', () => {
    it('accepts content-ready, content-empty, content-failed, and content-ready-astral-32000', () => {
      expect(
        parseVoiceTranscriptContent({
          msgtype: 'm.notice',
          body: 'Voice transcript: Chào bạn, nhớ gửi báo cáo trước 5 giờ chiều nhé.',
          'm.relates_to': {
            rel_type: 'm.reference',
            event_id: '$audio_voice_001'
          },
          'm.mentions': {},
          'io.atum.voice_transcript': {
            v: 1,
            status: 'ready',
            text: 'Chào bạn, nhớ gửi báo cáo trước 5 giờ chiều nhé.'
          }
        })
      ).toEqual({
        targetEventId: '$audio_voice_001',
        body: 'Voice transcript: Chào bạn, nhớ gửi báo cáo trước 5 giờ chiều nhé.',
        payload: {
          v: 1,
          status: 'ready',
          text: 'Chào bạn, nhớ gửi báo cáo trước 5 giờ chiều nhé.'
        }
      })

      expect(
        parseVoiceTranscriptContent({
          msgtype: 'm.notice',
          body: 'No speech detected in voice message.',
          'm.relates_to': { rel_type: 'm.reference', event_id: '$audio_voice_001' },
          'io.atum.voice_transcript': { v: 1, status: 'empty' }
        })
      ).toEqual({
        targetEventId: '$audio_voice_001',
        body: 'No speech detected in voice message.',
        payload: { v: 1, status: 'empty' }
      })

      expect(
        parseVoiceTranscriptContent({
          msgtype: 'm.notice',
          body: 'Voice transcript unavailable.',
          'm.relates_to': { rel_type: 'm.reference', event_id: '$audio_voice_001' },
          'io.atum.voice_transcript': { v: 1, status: 'failed' }
        })
      ).toEqual({
        targetEventId: '$audio_voice_001',
        body: 'Voice transcript unavailable.',
        payload: { v: 1, status: 'failed' }
      })

      // Astral plane characters count by Unicode code points (32_000), NOT UTF-16 length (64_000).
      expect(ASTRAL_32000.length).toBe(64_000)
      expect(countUnicodeCodePoints(ASTRAL_32000)).toBe(MATRIX_VOICE_TRANSCRIPT_MAX_TEXT_CODEPOINTS)
      expect(
        parseVoiceTranscriptContent({
          msgtype: 'm.notice',
          body: 'Voice transcript (32000 code points).',
          'm.relates_to': { rel_type: 'm.reference', event_id: '$audio_voice_001' },
          'io.atum.voice_transcript': { v: 1, status: 'ready', text: ASTRAL_32000 }
        })?.payload
      ).toEqual({ v: 1, status: 'ready', text: ASTRAL_32000 })
    })

    it.each([
      [
        'content-ready-astral-32001',
        {
          msgtype: 'm.notice',
          body: 'Voice transcript (32001 code points).',
          'm.relates_to': { rel_type: 'm.reference', event_id: '$audio_voice_001' },
          'io.atum.voice_transcript': { v: 1, status: 'ready', text: ASTRAL_32001 }
        }
      ],
      [
        'content-formatted-body',
        {
          msgtype: 'm.notice',
          body: 'Voice transcript fallback',
          format: 'org.matrix.custom.html',
          formatted_body: '<p>No HTML allowed</p>',
          'm.relates_to': { rel_type: 'm.reference', event_id: '$audio_voice_001' },
          'io.atum.voice_transcript': { v: 1, status: 'ready', text: 'Plain text only' }
        }
      ],
      [
        'content-m-replace',
        {
          msgtype: 'm.notice',
          body: '* Updated transcript',
          'm.relates_to': { rel_type: 'm.replace', event_id: '$prior_transcript_notice' },
          'm.new_content': {
            msgtype: 'm.notice',
            body: 'Updated transcript',
            'io.atum.voice_transcript': { v: 1, status: 'ready', text: 'Updated transcript' }
          },
          'io.atum.voice_transcript': { v: 1, status: 'ready', text: 'Updated transcript' }
        }
      ],
      [
        'content-relation-extra-key',
        {
          msgtype: 'm.notice',
          body: 'Voice transcript fallback',
          'm.relates_to': {
            rel_type: 'm.reference',
            event_id: '$audio_voice_001',
            'm.in_reply_to': { event_id: '$audio_voice_001' }
          },
          'io.atum.voice_transcript': { v: 1, status: 'ready', text: 'Must carry only m.reference' }
        }
      ],
      [
        'content-whitespace-body',
        {
          msgtype: 'm.notice',
          body: '   \n\t ',
          'm.relates_to': { rel_type: 'm.reference', event_id: '$audio_voice_001' },
          'io.atum.voice_transcript': { v: 1, status: 'empty' }
        }
      ],
      [
        'content-wrong-msgtype',
        {
          msgtype: 'm.text',
          body: 'Voice transcript fallback',
          'm.relates_to': { rel_type: 'm.reference', event_id: '$audio_voice_001' },
          'io.atum.voice_transcript': { v: 1, status: 'ready', text: 'Should never use m.text' }
        }
      ]
    ])('rejects %s while keeping it fail-closed suppressed', (_name, content) => {
      expect(parseVoiceTranscriptContent(content)).toBeNull()
      expect(isVoiceTranscriptNoticeContent(content)).toBe(true)
    })

    it('enforces fallback body code point bound (1000 accept, 1001 reject)', () => {
      const okBody = '🎤'.repeat(MATRIX_VOICE_TRANSCRIPT_MAX_BODY_CODEPOINTS)
      const tooLongBody = '🎤'.repeat(MATRIX_VOICE_TRANSCRIPT_MAX_BODY_CODEPOINTS + 1)
      const base = {
        msgtype: 'm.notice',
        'm.relates_to': { rel_type: 'm.reference', event_id: '$audio_voice_001' },
        'io.atum.voice_transcript': { v: 1, status: 'empty' }
      }

      expect(parseVoiceTranscriptContent({ ...base, body: okBody })).not.toBeNull()
      expect(parseVoiceTranscriptContent({ ...base, body: tooLongBody })).toBeNull()
    })
  })

  describe('event fixtures', () => {
    it('accepts event-ready', () => {
      expect(
        parseVoiceTranscriptEvent({
          type: 'm.room.message',
          event_id: '$transcript_notice_001',
          room_id: '!voiceRoom001:matrix.atum.example',
          sender: '@alice:matrix.atum.example',
          origin_server_ts: 1797228000000,
          content: {
            msgtype: 'm.notice',
            body: 'Voice transcript: Meeting moved to 3pm.',
            'm.relates_to': { rel_type: 'm.reference', event_id: '$audio_voice_001' },
            'io.atum.voice_transcript': { v: 1, status: 'ready', text: 'Meeting moved to 3pm.' }
          }
        })
      ).toEqual({
        eventId: '$transcript_notice_001',
        originServerTs: 1797228000000,
        roomId: '!voiceRoom001:matrix.atum.example',
        sender: '@alice:matrix.atum.example',
        targetEventId: '$audio_voice_001',
        body: 'Voice transcript: Meeting moved to 3pm.',
        payload: { v: 1, status: 'ready', text: 'Meeting moved to 3pm.' }
      })
    })

    it('rejects event-state-key and event-wrong-type', () => {
      expect(
        parseVoiceTranscriptEvent({
          type: 'm.room.message',
          event_id: '$transcript_notice_state',
          room_id: '!voiceRoom001:matrix.atum.example',
          sender: '@alice:matrix.atum.example',
          state_key: '',
          origin_server_ts: 1797228000002,
          content: {
            msgtype: 'm.notice',
            body: 'Voice transcript unavailable.',
            'm.relates_to': { rel_type: 'm.reference', event_id: '$audio_voice_001' },
            'io.atum.voice_transcript': { v: 1, status: 'failed' }
          }
        })
      ).toBeNull()

      expect(
        parseVoiceTranscriptEvent({
          type: 'm.reaction',
          event_id: '$transcript_notice_bad_type',
          room_id: '!voiceRoom001:matrix.atum.example',
          sender: '@alice:matrix.atum.example',
          origin_server_ts: 1797228000001,
          content: {
            msgtype: 'm.notice',
            body: 'Voice transcript unavailable.',
            'm.relates_to': { rel_type: 'm.reference', event_id: '$audio_voice_001' },
            'io.atum.voice_transcript': { v: 1, status: 'failed' }
          }
        })
      ).toBeNull()
    })

    it('rejects nested forbidden fields and inherited prototype markers', () => {
      const nestedSecret = {
        type: 'm.room.message',
        event_id: '$transcript_nested_secret',
        origin_server_ts: 1797228000000,
        content: {
          msgtype: 'm.notice',
          body: 'Voice transcript: hi',
          'm.relates_to': { rel_type: 'm.reference', event_id: '$audio_voice_001' },
          'io.atum.voice_transcript': { v: 1, status: 'ready', text: 'hi' },
          extra: { nested: [{ access_token: 'secret' }] }
        }
      }
      expect(parseVoiceTranscriptEvent(nestedSecret)).toBeNull()

      const inheritedContent = Object.create({
        [MATRIX_VOICE_TRANSCRIPT_KEY]: { v: 1, status: 'ready', text: 'spoofed' }
      }) as Record<string, unknown>
      inheritedContent.msgtype = 'm.notice'
      inheritedContent.body = 'Ordinary notice'
      inheritedContent['m.relates_to'] = { rel_type: 'm.reference', event_id: '$audio_voice_001' }

      expect(isVoiceTranscriptNoticeContent(inheritedContent)).toBe(false)
      expect(parseVoiceTranscriptContent(inheritedContent)).toBeNull()

      const inheritedPayload = Object.create({ v: 1, status: 'empty' })
      expect(parseVoiceTranscriptPayload(inheritedPayload)).toBeNull()
    })
  })

  describe('winner selection vectors', () => {
    it('winner-highest-ts: highest origin_server_ts wins regardless of input order', () => {
      const candidates = [
        {
          type: 'm.room.message',
          event_id: '$transcript_retry_ready',
          origin_server_ts: 1797228020000,
          content: {
            msgtype: 'm.notice',
            body: 'Voice transcript: Confirmed for Tuesday.',
            'm.relates_to': { rel_type: 'm.reference', event_id: '$audio_voice_001' },
            'io.atum.voice_transcript': { v: 1, status: 'ready', text: 'Confirmed for Tuesday.' }
          }
        },
        {
          type: 'm.room.message',
          event_id: '$transcript_initial_failed',
          origin_server_ts: 1797228010000,
          content: {
            msgtype: 'm.notice',
            body: 'Voice transcript unavailable.',
            'm.relates_to': { rel_type: 'm.reference', event_id: '$audio_voice_001' },
            'io.atum.voice_transcript': { v: 1, status: 'failed' }
          }
        }
      ]

      const winner = selectWinningVoiceTranscript(candidates, { targetEventId: '$audio_voice_001' })
      expect(winner?.eventId).toBe('$transcript_retry_ready')
      const { type: _type, ...missingType } = candidates[0]!
      expect(selectWinningVoiceTranscript([missingType])).toBeNull()
      expect(winner?.payload).toEqual({ v: 1, status: 'ready', text: 'Confirmed for Tuesday.' })
      expect(candidates.filter(c => isVoiceTranscriptNoticeContent(c.content)).map(c => c.event_id)).toEqual([
        '$transcript_retry_ready',
        '$transcript_initial_failed'
      ])
    })

    it('winner-tiebreak-event-id-desc: breaks ties by event_id descending in UTF-8/Unicode order', () => {
      expect(compareUnicodeCodePoints('$event_a', '$event_Z')).toBeGreaterThan(0)
      expect(compareUnicodeCodePoints('$event_Z', '$event_9')).toBeGreaterThan(0)

      const candidates = [
        {
          type: 'm.room.message',
          event_id: '$event_Z',
          origin_server_ts: 1797228050000,
          content: {
            msgtype: 'm.notice',
            body: 'Voice transcript: Uppercase Z',
            'm.relates_to': { rel_type: 'm.reference', event_id: '$audio_voice_001' },
            'io.atum.voice_transcript': { v: 1, status: 'ready', text: 'Uppercase Z' }
          }
        },
        {
          type: 'm.room.message',
          event_id: '$event_9',
          origin_server_ts: 1797228050000,
          content: {
            msgtype: 'm.notice',
            body: 'Voice transcript: Digit 9',
            'm.relates_to': { rel_type: 'm.reference', event_id: '$audio_voice_001' },
            'io.atum.voice_transcript': { v: 1, status: 'ready', text: 'Digit 9' }
          }
        },
        {
          type: 'm.room.message',
          event_id: '$event_a',
          origin_server_ts: 1797228050000,
          content: {
            msgtype: 'm.notice',
            body: 'Voice transcript: Lowercase a wins in UTF-8',
            'm.relates_to': { rel_type: 'm.reference', event_id: '$audio_voice_001' },
            'io.atum.voice_transcript': { v: 1, status: 'ready', text: 'Lowercase a wins in UTF-8' }
          }
        }
      ]

      const winner = selectWinningVoiceTranscript(candidates, { targetEventId: '$audio_voice_001' })
      expect(winner?.eventId).toBe('$event_a')
      expect(winner?.payload).toEqual({ v: 1, status: 'ready', text: 'Lowercase a wins in UTF-8' })
      expect(candidates.filter(c => isVoiceTranscriptNoticeContent(c.content)).map(c => c.event_id)).toEqual([
        '$event_Z',
        '$event_9',
        '$event_a'
      ])
    })

    it('winner-ignores-malformed-keeps-suppressed: ignores v2/m.replace/malformed while suppressing all carriers', () => {
      const candidates = [
        {
          type: 'm.room.message',
          event_id: '$valid_v1_ready',
          origin_server_ts: 1797228100000,
          content: {
            msgtype: 'm.notice',
            body: 'Voice transcript: Valid v1 transcript',
            'm.relates_to': { rel_type: 'm.reference', event_id: '$audio_voice_001' },
            'io.atum.voice_transcript': { v: 1, status: 'ready', text: 'Valid v1 transcript' }
          }
        },
        {
          type: 'm.room.message',
          event_id: '$future_v2_notice',
          origin_server_ts: 1797228200000,
          content: {
            msgtype: 'm.notice',
            body: 'Future v2 transcript',
            'm.relates_to': { rel_type: 'm.reference', event_id: '$audio_voice_001' },
            'io.atum.voice_transcript': { v: 2, status: 'ready', text: 'Future v2 transcript' }
          }
        },
        {
          type: 'm.room.message',
          event_id: '$illegal_m_replace_edit',
          origin_server_ts: 1797228300000,
          content: {
            msgtype: 'm.notice',
            body: '* Edited transcript',
            'm.relates_to': { rel_type: 'm.replace', event_id: '$valid_v1_ready' },
            'm.new_content': {
              msgtype: 'm.notice',
              body: 'Edited transcript',
              'io.atum.voice_transcript': { v: 1, status: 'ready', text: 'Edited transcript' }
            },
            'io.atum.voice_transcript': { v: 1, status: 'ready', text: 'Edited transcript' }
          }
        },
        {
          type: 'm.room.message',
          event_id: '$malformed_failed_with_text',
          origin_server_ts: 1797228400000,
          content: {
            msgtype: 'm.notice',
            body: 'Failed transcript',
            'm.relates_to': { rel_type: 'm.reference', event_id: '$audio_voice_001' },
            'io.atum.voice_transcript': { v: 1, status: 'failed', text: 'not allowed' }
          }
        },
        {
          type: 'm.room.message',
          event_id: '$ordinary_chat_message',
          origin_server_ts: 1797228500000,
          content: {
            msgtype: 'm.text',
            body: 'Regular chat message after the voice note.'
          }
        }
      ]

      const winner = selectWinningVoiceTranscript(candidates, { targetEventId: '$audio_voice_001' })
      expect(winner?.eventId).toBe('$valid_v1_ready')
      expect(winner?.payload).toEqual({ v: 1, status: 'ready', text: 'Valid v1 transcript' })
      expect(candidates.filter(c => isVoiceTranscriptNoticeContent(c.content)).map(c => c.event_id)).toEqual([
        '$valid_v1_ready',
        '$future_v2_notice',
        '$illegal_m_replace_edit',
        '$malformed_failed_with_text'
      ])

      const indexed = indexWinningVoiceTranscripts(candidates)
      expect(indexed.get('$audio_voice_001')).toEqual({
        status: 'ready',
        text: 'Valid v1 transcript',
        eventId: '$valid_v1_ready',
        originServerTs: 1797228100000
      })
    })

    it('winner-all-invalid-none: returns null when all candidates are invalid while keeping them suppressed', () => {
      const candidates = [
        {
          type: 'm.room.message',
          event_id: '$only_v2_candidate',
          origin_server_ts: 1797228600000,
          content: {
            msgtype: 'm.notice',
            body: 'Future v2 transcript',
            'm.relates_to': { rel_type: 'm.reference', event_id: '$audio_voice_001' },
            'io.atum.voice_transcript': { v: 2, status: 'ready', text: 'Future v2 transcript' }
          }
        },
        {
          type: 'm.room.message',
          event_id: '$only_malformed_null_payload',
          origin_server_ts: 1797228605000,
          content: {
            msgtype: 'm.notice',
            body: 'Corrupt transcript',
            'm.relates_to': { rel_type: 'm.reference', event_id: '$audio_voice_001' },
            'io.atum.voice_transcript': null
          }
        }
      ]

      expect(selectWinningVoiceTranscript(candidates, { targetEventId: '$audio_voice_001' })).toBeNull()
      expect(candidates.filter(c => isVoiceTranscriptNoticeContent(c.content)).map(c => c.event_id)).toEqual([
        '$only_v2_candidate',
        '$only_malformed_null_payload'
      ])
    })
  })
})

describe('matrixVoiceTranscriptCopy (5 locales)', () => {
  const locales: DesktopLocale[] = ['en', 'vi', 'ja', 'zh', 'zh-hant']

  it.each(locales)('provides non-empty localized strings for %s', locale => {
    const copy = matrixVoiceTranscriptCopy(locale)

    expect(copy.label.trim().length).toBeGreaterThan(0)
    expect(copy.showMore.trim().length).toBeGreaterThan(0)
    expect(copy.showLess.trim().length).toBeGreaterThan(0)
    expect(copy.showTranscript.trim().length).toBeGreaterThan(0)
    expect(copy.hideTranscript.trim().length).toBeGreaterThan(0)
    expect(copy.unavailable.trim().length).toBeGreaterThan(0)
  })

  it('uses distinct natural phrasing across all five locales', () => {
    const labels = new Set(locales.map(locale => matrixVoiceTranscriptCopy(locale).label))
    expect(labels.size).toBe(5)
  })
})
