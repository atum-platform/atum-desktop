import type { DesktopLocale } from './desktop-locale'

/**
 * Five-locale copy for inline voice-message transcripts (`atum.voice-transcript/1`).
 * Kept concise and quiet inside the voice bubble. Every locale changes together.
 */
export interface MatrixVoiceTranscriptCopy {
  /** Compact heading / toggle label inside the voice bubble. */
  label: string
  /** Expand a long clamped transcript. */
  showMore: string
  /** Collapse an expanded long transcript back to preview lines. */
  showLess: string
  /** Accessible action label when a short transcript is collapsed. */
  showTranscript: string
  /** Accessible action label when a short transcript is expanded. */
  hideTranscript: string
  /** Quiet muted caption when `status === 'failed'`. */
  unavailable: string
}

const copies: Record<DesktopLocale, MatrixVoiceTranscriptCopy> = {
  en: {
    label: 'Transcript',
    showMore: 'Show more',
    showLess: 'Show less',
    showTranscript: 'Show transcript',
    hideTranscript: 'Hide transcript',
    unavailable: 'Transcript unavailable'
  },
  vi: {
    label: 'Bản chép lời',
    showMore: 'Xem thêm',
    showLess: 'Thu gọn',
    showTranscript: 'Hiện bản chép lời',
    hideTranscript: 'Ẩn bản chép lời',
    unavailable: 'Không có bản chép lời'
  },
  ja: {
    label: '文字起こし',
    showMore: '続きを読む',
    showLess: '折りたたむ',
    showTranscript: '文字起こしを表示',
    hideTranscript: '文字起こしを隠す',
    unavailable: '文字起こしを利用できません'
  },
  zh: {
    label: '语音转文字',
    showMore: '展开全文',
    showLess: '收起',
    showTranscript: '显示转写内容',
    hideTranscript: '隐藏转写内容',
    unavailable: '无法生成文字'
  },
  'zh-hant': {
    label: '語音轉文字',
    showMore: '展開全文',
    showLess: '收合',
    showTranscript: '顯示轉寫內容',
    hideTranscript: '隱藏轉寫內容',
    unavailable: '無法產生文字'
  }
}

export function matrixVoiceTranscriptCopy(locale: DesktopLocale): MatrixVoiceTranscriptCopy {
  return copies[locale] ?? copies.en
}
