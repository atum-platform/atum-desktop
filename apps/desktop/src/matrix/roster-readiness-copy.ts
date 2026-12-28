import { type Locale, useI18n } from '@/i18n'

/**
 * The five short readiness words the roster itself reads (`roster-conversations.tsx`): kept
 * separate from `launch-copy.ts` so cold startup does not bundle the full startup-screen copy
 * table while `launch-copy.ts` stays byte-identical for the mobile export contract.
 */
export interface RosterReadinessCopy {
  reconnectingTitle: string
  reconnectShort: string
  reconnect: string
  waitingUnlock: string
  signInAgainShort: string
}

const copies: Record<Locale, RosterReadinessCopy> = {
  en: {
    reconnectingTitle: 'Reconnecting…',
    reconnectShort: 'Needs to reconnect',
    reconnect: 'Reconnect',
    waitingUnlock: 'Waiting for this Mac to unlock',
    signInAgainShort: 'Needs you to sign in again'
  },
  vi: {
    reconnectingTitle: 'Đang kết nối lại…',
    reconnectShort: 'Cần kết nối lại',
    reconnect: 'Kết nối lại',
    waitingUnlock: 'Chờ mở khóa Mac này',
    signInAgainShort: 'Cần đăng nhập lại'
  },
  ja: {
    reconnectingTitle: '再接続しています…',
    reconnectShort: '再接続が必要です',
    reconnect: '再接続',
    waitingUnlock: 'この Mac のロック解除を待っています',
    signInAgainShort: 'もう一度ログインが必要です'
  },
  zh: {
    reconnectingTitle: '正在重新连接…',
    reconnectShort: '需要重新连接',
    reconnect: '重新连接',
    waitingUnlock: '等待这台 Mac 解锁',
    signInAgainShort: '需要重新登录'
  },
  'zh-hant': {
    reconnectingTitle: '正在重新連線…',
    reconnectShort: '需要重新連線',
    reconnect: '重新連線',
    waitingUnlock: '等待這台 Mac 解鎖',
    signInAgainShort: '需要重新登入'
  }
}

export function rosterReadinessCopy(locale: Locale): RosterReadinessCopy {
  return copies[locale]
}

export function useRosterReadinessCopy(): RosterReadinessCopy {
  return rosterReadinessCopy(useI18n().locale)
}
