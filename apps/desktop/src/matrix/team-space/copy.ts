import { useI18n } from '@/i18n'

import type { DesktopLocale } from '../../../shared/desktop-locale'
import { matrixCompanyCopy } from '../../../shared/matrix-company-copy'
import { matrixTeamSpaceCopy } from '../../../shared/matrix-team-space-copy'

export const BOT_DM_STATUS_COPY: Record<DesktopLocale, { paused: string; notAvailable: string; retry: string; open: string }> = {
  vi: { paused: 'Đã tạm dừng', notAvailable: 'Chưa sẵn sàng', retry: 'Thử lại', open: 'Mở' },
  en: { paused: 'Paused', notAvailable: 'Not available yet', retry: 'Retry', open: 'Open' },
  ja: { paused: '一時停止中', notAvailable: 'まだ利用できません', retry: '再試行', open: '開く' },
  zh: { paused: '已暂停', notAvailable: '暂不可用', retry: '重试', open: '打开' },
  'zh-hant': { paused: '已暫停', notAvailable: '暫不可用', retry: '重試', open: '開啟' }
}

/** Both copy tables Team Space draws from: the company workspace's and C1/C2's. */
export function useTeamSpaceCopy() {
  const { locale } = useI18n()

  return { company: matrixCompanyCopy(locale), locale, team: matrixTeamSpaceCopy(locale) }
}
