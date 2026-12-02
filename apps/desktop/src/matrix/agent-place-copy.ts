import { type Locale, useI18n } from '@/i18n'

import type { AgentPlace } from './agent-place'

/**
 * The place icon's one label: its tooltip and what a screen reader hears. Mac choice (2026-12-03):
 * a Mac reads as its name ("Mac mini"), "· Automatic" when the platform's order picked it, and
 * "· asleep" while it sleeps; a turn that fell back reads "Cloud · MacBook Pro asleep". No cost.
 */
interface AgentPlaceCopy {
  cloud: string
  /** The plan's last turn fell back to the cloud because this Mac was asleep. */
  cloudMacAsleep: (mac: string) => string
  /** The same, with several Macs meant and all asleep. */
  cloudMacsAsleep: string
  mac: (mac: string) => string
  macAutomatic: (mac: string) => string
  macOff: (mac: string) => string
  /** A Mac whose fact carries no name. */
  aMac: string
  /** The owner's Macs, when the window cannot tell which one answers. */
  macs: string
  macsOff: string
}

const en: AgentPlaceCopy = {
  cloud: 'Working in the cloud',
  cloudMacAsleep: mac => `Cloud · ${mac} asleep`,
  cloudMacsAsleep: 'Cloud · your Macs asleep',
  mac: mac => mac,
  macAutomatic: mac => `${mac} · Automatic`,
  macOff: mac => `${mac} · asleep`,
  aMac: 'a Mac',
  macs: 'Working on your Macs',
  macsOff: 'Works on your Macs, which are off'
}

const vi: AgentPlaceCopy = {
  cloud: 'Đang làm việc trên đám mây',
  cloudMacAsleep: mac => `Đám mây · ${mac} đang ngủ`,
  cloudMacsAsleep: 'Đám mây · các máy Mac đang ngủ',
  mac: mac => mac,
  macAutomatic: mac => `${mac} · Tự động`,
  macOff: mac => `${mac} · đang ngủ`,
  aMac: 'một máy Mac',
  macs: 'Đang làm việc trên các máy Mac của bạn',
  macsOff: 'Làm việc trên các máy Mac của bạn, các máy đang tắt'
}

const ja: AgentPlaceCopy = {
  cloud: 'クラウドで作業中',
  cloudMacAsleep: mac => `クラウド · ${mac} はスリープ中`,
  cloudMacsAsleep: 'クラウド · Mac はスリープ中',
  mac: mac => mac,
  macAutomatic: mac => `${mac} · 自動`,
  macOff: mac => `${mac} · スリープ中`,
  aMac: 'Mac',
  macs: 'お使いの Mac で作業中',
  macsOff: 'お使いの Mac で作業（現在オフ）'
}

const zh: AgentPlaceCopy = {
  cloud: '正在云端工作',
  cloudMacAsleep: mac => `云端 · ${mac} 睡眠中`,
  cloudMacsAsleep: '云端 · Mac 睡眠中',
  mac: mac => mac,
  macAutomatic: mac => `${mac} · 自动`,
  macOff: mac => `${mac} · 睡眠中`,
  aMac: '一台 Mac',
  macs: '正在你的 Mac 上工作',
  macsOff: '在你的 Mac 上工作（已关闭）'
}

const zhHant: AgentPlaceCopy = {
  cloud: '正在雲端工作',
  cloudMacAsleep: mac => `雲端 · ${mac} 睡眠中`,
  cloudMacsAsleep: '雲端 · Mac 睡眠中',
  mac: mac => mac,
  macAutomatic: mac => `${mac} · 自動`,
  macOff: mac => `${mac} · 睡眠中`,
  aMac: '一台 Mac',
  macs: '正在你的 Mac 上工作',
  macsOff: '在你的 Mac 上工作（已關閉）'
}

const COPY: Record<Locale, AgentPlaceCopy> = { en, vi, ja, zh, 'zh-hant': zhHant }

export function agentPlaceLabel(place: AgentPlace, locale: Locale): string {
  const copy = COPY[locale]

  if (place.kind === 'cloud') {
    if (!place.asleep) {
      return copy.cloud
    }

    return place.asleep.name ? copy.cloudMacAsleep(place.asleep.name) : copy.cloudMacsAsleep
  }

  if (place.kind === 'macs') {
    return place.online ? copy.macs : copy.macsOff
  }

  const name = place.name || copy.aMac

  if (!place.online) {
    return copy.macOff(name)
  }

  return place.automatic ? copy.macAutomatic(name) : copy.mac(name)
}

export function useAgentPlaceLabel(place: AgentPlace | undefined): string | undefined {
  const { locale } = useI18n()

  return place ? agentPlaceLabel(place, locale) : undefined
}
