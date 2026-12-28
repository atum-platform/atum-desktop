import { type Locale, useI18n } from '@/i18n'

/**
 * Tiny chat/account-menu micro-copy split from `mobile-setup-copy.ts` so eager personal boot
 * does not load the full Element X mobile setup instructions table until the dialog opens.
 * Parity-tested against `mobileSetupCopy[locale].title` in `micro-copy-parity.test.ts`.
 */
export const mobileSetupTitle: Record<Locale, string> = {
  en: 'Use on phone',
  vi: 'Dùng trên điện thoại',
  ja: 'スマートフォンで使う',
  zh: '在手机上使用',
  'zh-hant': '在手機上使用'
}

export function useMobileSetupTitle(): string {
  return mobileSetupTitle[useI18n().locale]
}

export interface MatrixChatMicroCopy {
  edited: string
  readMarker: string
}

export const matrixChatMicroCopy: Record<Locale, MatrixChatMicroCopy> = {
  en: { edited: 'edited', readMarker: 'New messages' },
  vi: { edited: 'đã sửa', readMarker: 'Tin nhắn mới' },
  ja: { edited: '編集済み', readMarker: '新着メッセージ' },
  zh: { edited: '已编辑', readMarker: '新消息' },
  'zh-hant': { edited: '已編輯', readMarker: '新訊息' }
}
