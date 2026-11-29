import { type Locale, useI18n } from '@/i18n'

import type { AgentPlace } from './agent-place'

/** The place icon's one label: its tooltip and what a screen reader hears. */
interface AgentPlaceCopy {
  cloud: string
  mac: (mac: string) => string
  macOff: (mac: string) => string
  /** A Mac whose fact carries no name. */
  aMac: string
  /** The owner's Macs, when the window cannot tell which one answers. */
  macs: string
  macsOff: string
}

const en: AgentPlaceCopy = {
  cloud: 'Working in the cloud',
  mac: mac => `Working on ${mac}`,
  macOff: mac => `Works on ${mac}, which is off`,
  aMac: 'a Mac',
  macs: 'Working on your Macs',
  macsOff: 'Works on your Macs, which are off'
}

const vi: AgentPlaceCopy = {
  cloud: 'Đang làm việc trên đám mây',
  mac: mac => `Đang làm việc trên ${mac}`,
  macOff: mac => `Làm việc trên ${mac}, máy đang tắt`,
  aMac: 'một máy Mac',
  macs: 'Đang làm việc trên các máy Mac của bạn',
  macsOff: 'Làm việc trên các máy Mac của bạn, các máy đang tắt'
}

const ja: AgentPlaceCopy = {
  cloud: 'クラウドで作業中',
  mac: mac => `${mac} で作業中`,
  macOff: mac => `${mac} で作業（現在オフ）`,
  aMac: 'Mac',
  macs: 'お使いの Mac で作業中',
  macsOff: 'お使いの Mac で作業（現在オフ）'
}

const zh: AgentPlaceCopy = {
  cloud: '正在云端工作',
  mac: mac => `正在 ${mac} 上工作`,
  macOff: mac => `在 ${mac} 上工作（已关闭）`,
  aMac: '一台 Mac',
  macs: '正在你的 Mac 上工作',
  macsOff: '在你的 Mac 上工作（已关闭）'
}

const zhHant: AgentPlaceCopy = {
  cloud: '正在雲端工作',
  mac: mac => `正在 ${mac} 上工作`,
  macOff: mac => `在 ${mac} 上工作（已關閉）`,
  aMac: '一台 Mac',
  macs: '正在你的 Mac 上工作',
  macsOff: '在你的 Mac 上工作（已關閉）'
}

const COPY: Record<Locale, AgentPlaceCopy> = { en, vi, ja, zh, 'zh-hant': zhHant }

export function agentPlaceLabel(place: AgentPlace, locale: Locale): string {
  const copy = COPY[locale]

  if (place.kind === 'cloud') {
    return copy.cloud
  }

  if (place.kind === 'macs') {
    return place.online ? copy.macs : copy.macsOff
  }

  const name = place.name || copy.aMac

  return place.online ? copy.mac(name) : copy.macOff(name)
}

export function useAgentPlaceLabel(place: AgentPlace | undefined): string | undefined {
  const { locale } = useI18n()

  return place ? agentPlaceLabel(place, locale) : undefined
}
