import { type Locale, useI18n } from '@/i18n'

const TITLES: Record<Locale, string> = {
  vi: 'Danh bạ',
  en: 'Contacts',
  ja: '連絡先',
  zh: '联系人',
  'zh-hant': '聯絡人'
}

export function personalContactsButtonTitle(locale: Locale): string {
  return TITLES[locale] ?? TITLES.en
}

export function usePersonalContactsButtonTitle(): string {
  return personalContactsButtonTitle(useI18n().locale)
}
