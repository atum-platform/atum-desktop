import { type Locale, useI18n } from '@/i18n'

/**
 * Eager micro-copy subset of `bot-comms-copy.ts` for verified assistant badges and request
 * attribution rows. Keeps the full 42 KiB peer-bot/guest-intro copy table out of startup.
 */
export interface BotCommsBadgeCopy {
  ownersAssistant(owner: string): string
  organizationAssistant(organization: string): string
  yourAssistant: string
  verifiedAssistant: string
  verified: string
  unverifiedAssistant: string
  inviteFrom: string
  attributionChecking: string
  attributionUnverified: string
  attributionError: string
  attributionRateLimited: string
  retry: string
}

export const BOT_COMMS_BADGE_COPY: Record<Locale, BotCommsBadgeCopy> = {
  en: {
    ownersAssistant: owner => `${owner}’s assistant`,
    organizationAssistant: organization => `Assistant from ${organization}`,
    yourAssistant: 'Your assistant',
    verifiedAssistant: 'Verified assistant',
    verified: 'Verified',
    unverifiedAssistant: 'Assistant',
    inviteFrom: 'Invitation from',
    attributionChecking: 'Checking whose assistant this is…',
    attributionUnverified: 'From an assistant. Atum couldn’t confirm who it belongs to.',
    attributionError: 'Couldn’t verify whether this is someone’s assistant.',
    attributionRateLimited: 'Too many checks right now. Try again in a moment.',
    retry: 'Retry'
  },
  vi: {
    ownersAssistant: owner => `Trợ lý của ${owner}`,
    organizationAssistant: organization => `Trợ lý của ${organization}`,
    yourAssistant: 'Trợ lý của bạn',
    verifiedAssistant: 'Trợ lý đã xác minh',
    verified: 'Đã xác minh',
    unverifiedAssistant: 'Trợ lý',
    inviteFrom: 'Lời mời từ',
    attributionChecking: 'Đang kiểm tra trợ lý này của ai…',
    attributionUnverified: 'Từ một trợ lý. Atum chưa xác nhận được trợ lý này của ai.',
    attributionError: 'Không xác minh được đây có phải trợ lý của ai đó không.',
    attributionRateLimited: 'Đang kiểm tra quá nhiều lần. Vui lòng thử lại sau giây lát.',
    retry: 'Thử lại'
  },
  ja: {
    ownersAssistant: owner => `${owner}さんのアシスタント`,
    organizationAssistant: organization => `${organization}のアシスタント`,
    yourAssistant: 'あなたのアシスタント',
    verifiedAssistant: '確認済みのアシスタント',
    verified: '確認済み',
    unverifiedAssistant: 'アシスタント',
    inviteFrom: '招待元',
    attributionChecking: '誰のアシスタントか確認しています…',
    attributionUnverified: 'アシスタントからの招待です。持ち主は確認できませんでした。',
    attributionError: '誰かのアシスタントかどうかを確認できませんでした。',
    attributionRateLimited: '確認が混み合っています。少し待ってからもう一度お試しください。',
    retry: '再試行'
  },
  zh: {
    ownersAssistant: owner => `${owner}的助手`,
    organizationAssistant: organization => `${organization}的助手`,
    yourAssistant: '你的助手',
    verifiedAssistant: '已验证的助手',
    verified: '已验证',
    unverifiedAssistant: '助手',
    inviteFrom: '邀请来自',
    attributionChecking: '正在确认这是谁的助手…',
    attributionUnverified: '来自一个助手。Atum 无法确认它属于谁。',
    attributionError: '无法验证这是否是某人的助手。',
    attributionRateLimited: '检查次数过多，请稍后再试。',
    retry: '重试'
  },
  'zh-hant': {
    ownersAssistant: owner => `${owner}的助理`,
    organizationAssistant: organization => `${organization}的助理`,
    yourAssistant: '你的助理',
    verifiedAssistant: '已驗證的助理',
    verified: '已驗證',
    unverifiedAssistant: '助理',
    inviteFrom: '邀請來自',
    attributionChecking: '正在確認這是誰的助理…',
    attributionUnverified: '來自一位助理。Atum 無法確認它屬於誰。',
    attributionError: '無法驗證這是否是某人的助理。',
    attributionRateLimited: '檢查次數過多，請稍後再試。',
    retry: '重試'
  }
}

export function useBotCommsBadgeCopy(): BotCommsBadgeCopy {
  const { locale } = useI18n()

  return BOT_COMMS_BADGE_COPY[locale]
}
