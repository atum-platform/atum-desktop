import { DEFAULT_DESKTOP_LOCALE, type DesktopLocale, isDesktopLocale } from '../../shared/desktop-locale'

export interface AgentScreenPromptCopy {
  agentWaiting: (name: string) => string
  takeOver: string
}

const COPY: Record<DesktopLocale, AgentScreenPromptCopy> = {
  vi: { agentWaiting: name => `${name} đang chờ bạn`, takeOver: 'Nhận điều khiển' },
  en: { agentWaiting: name => `${name} is waiting for you`, takeOver: 'Take control' },
  ja: { agentWaiting: name => `${name}があなたの操作を待っています`, takeOver: '操作を引き継ぐ' },
  zh: { agentWaiting: name => `${name}正在等你操作`, takeOver: '接管控制' },
  'zh-hant': { agentWaiting: name => `${name}正在等你操作`, takeOver: '接管控制' }
}

export function agentScreenPromptCopy(locale: string): AgentScreenPromptCopy {
  return COPY[isDesktopLocale(locale) ? locale : DEFAULT_DESKTOP_LOCALE]
}
