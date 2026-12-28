/**
 * Header toggle tooltip/aria-label for the closed conversation info panel, split from
 * `person-info-copy.ts` so eager personal boot does not load the full panel copy table.
 * Parity-tested against `matrixPersonInfoCopy(locale).showInfo` in `micro-copy-parity.test.ts`.
 */
const showInfoByLocale: Record<string, string> = {
  en: 'Show conversation info',
  vi: 'Hiện thông tin hội thoại',
  ja: 'チャット情報を表示',
  zh: '显示会话信息',
  'zh-hant': '顯示對話資訊'
}

export function matrixPersonInfoShowLabel(locale: string): string {
  return showInfoByLocale[locale] ?? showInfoByLocale.en!
}
