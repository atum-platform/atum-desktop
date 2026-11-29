import { useStore } from '@nanostores/react'

import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { type Locale, useI18n } from '@/i18n'
import { $activeProfile, $profileAliases, $profiles, profileDisplayName } from '@/store/profile'

import { PAGE_INSET_X } from '../layout-constants'

import type { SettingsView } from './types'

/**
 * Scoped Hermes pages (settings revamp plan, "Separate Hermes desktop renderer", slice 3). A page whose values belong to one
 * Hermes profile names that profile before anything is edited, so an app-wide heading never reads as "every profile". A
 * deep link to an editor this renderer does not have says so by name, with the way back, instead of silently landing on
 * the default page.
 */

interface ScopeCopy {
  forProfile(name: string): string
  unavailableTitle: string
  unavailableBody: string
  openSettings: string
}

const COPY: Record<Locale, ScopeCopy> = {
  en: {
    forProfile: name => `For the ${name} profile`,
    unavailableTitle: 'This setting isn’t here',
    unavailableBody: 'It may have moved, or need a newer Atum.',
    openSettings: 'Open Settings'
  },
  vi: {
    forProfile: name => `Cho hồ sơ ${name}`,
    unavailableTitle: 'Cài đặt này không có ở đây',
    unavailableBody: 'Có thể nó đã được chuyển đi, hoặc cần bản Atum mới hơn.',
    openSettings: 'Mở Cài đặt'
  },
  ja: {
    forProfile: name => `プロファイル「${name}」用`,
    unavailableTitle: 'この設定はここにありません',
    unavailableBody: '移動したか、新しい Atum が必要な可能性があります。',
    openSettings: '設定を開く'
  },
  zh: {
    forProfile: name => `用于配置文件“${name}”`,
    unavailableTitle: '这里没有这项设置',
    unavailableBody: '它可能已移动，或需要更新的 Atum。',
    openSettings: '打开设置'
  },
  'zh-hant': {
    forProfile: name => `用於設定檔「${name}」`,
    unavailableTitle: '這裡沒有這項設定',
    unavailableBody: '它可能已移動，或需要更新的 Atum。',
    openSettings: '開啟設定'
  }
}

export function settingsScopeCopy(locale: Locale): ScopeCopy {
  return COPY[locale] ?? COPY.en
}

/**
 * Pages whose values are one profile's own: its config sections (Appearance is the whole renderer's), its providers and
 * keys, its plugins. Archived chats list every profile and the gateway chooses its own profiles, so neither is here.
 */
export function settingsViewIsProfileScoped(view: SettingsView): boolean {
  if (view.startsWith('config:')) {
    return view !== 'config:appearance'
  }

  return view === 'providers' || view === 'keys' || view === 'plugins'
}

/** "For the work profile": shown above a profile's own page once there is more than one profile to confuse it with. */
export function ProfileScopeLine({ view }: { view: SettingsView }) {
  const { locale } = useI18n()
  const active = useStore($activeProfile)
  const profiles = useStore($profiles)
  const aliases = useStore($profileAliases)

  if (!settingsViewIsProfileScoped(view) || profiles.length < 2) {
    return null
  }

  return (
    <p
      className={`${PAGE_INSET_X} pb-2 text-[length:var(--conversation-caption-font-size)] text-(--ui-text-tertiary)`}
      data-settings-profile-scope={active}
    >
      {settingsScopeCopy(locale).forProfile(profileDisplayName(active, aliases))}
    </p>
  )
}

/** A `?tab=` this renderer has no editor for: its name for the state, one line, and the way back to Settings. */
export function UnavailableSettingsPage({ onOpenSettings }: { onOpenSettings(): void }) {
  const { locale } = useI18n()
  const copy = settingsScopeCopy(locale)

  return (
    <div className={PAGE_INSET_X} data-settings-unavailable role="status">
      <EmptyState description={copy.unavailableBody} title={copy.unavailableTitle} />
      <div className="flex justify-center">
        <Button onClick={onOpenSettings} size="sm" type="button" variant="textStrong">
          {copy.openSettings}
        </Button>
      </div>
    </div>
  )
}
