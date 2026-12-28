import { DEFAULT_DESKTOP_LOCALE, type DesktopLocale, isDesktopLocale } from '../../shared/desktop-locale'

const COMPOSER_STEER: Record<DesktopLocale, (name: string) => string> = {
  vi: name => `Bảo ${name} đổi gì…`,
  en: name => `Tell ${name} what to change…`,
  ja: name => `${name}に変えてほしいことを伝える…`,
  zh: name => `告诉 ${name} 要改什么…`,
  'zh-hant': name => `告訴 ${name} 要改什麼…`
}

export function agentDeskComposerSteer(locale: string, name: string): string {
  return COMPOSER_STEER[isDesktopLocale(locale) ? locale : DEFAULT_DESKTOP_LOCALE](name)
}
